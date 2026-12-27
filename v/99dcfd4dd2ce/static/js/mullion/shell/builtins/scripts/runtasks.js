/* The server's tasks as runs (backend/tasks.py): what the run history shows of a run that is under way,
 * and what it keeps of one that ended without keeping itself (a call a card made, a run that failed or
 * was stopped, an item that writes no entry of its own).
 *
 * The calls of one run of an action share its id (`caller.run`); a call no run made is a run of its own.
 * A run is over once no task of it is running and -- where a page ran it -- the page has taken in what
 * came of it (`caller.settled`): until then it may still be taken up again, and its tasks are needed.
 * An over run is written into the history (history.js) and its tasks are then taken off the server.
 */

// Looked at this often while something runs or waits to be taken in.
const POLL_MS = 1500;
// Read once more at most this soon after the last reading.
const FRESH_MS = 800;
// While nothing runs, a list that is on the page still looks at this often: a run begun elsewhere (an item's run
// button, another tab) shows at once, not when the list is next pressed.
const IDLE_MS = 2500;
// A long answer is kept from its start.
const MAX_TEXT = 20000;

const live = { list: [], at: 0, seen: "", loading: null, timer: null };

const KINDS = { image: /\.(png|jpe?g|webp|gif|avif)$/i, video: /\.(mp4|webm|mov|mkv)$/i, audio: /\.(wav|mp3|ogg|flac|m4a|weba)$/i };
const kindOf = (src) => Object.keys(KINDS).find((kind) => KINDS[kind].test(src)) || "";

// The words of a ComfyUI run's outputs: each node's `text` (PreviewAny, a tagger), in the nodes' order.
const outputTexts = (outputs) =>
  Object.values(outputs && typeof outputs === "object" ? outputs : {}).flatMap((output) => {
    const text = output && output.text;
    return Array.isArray(text) ? text : [text];
  });

/** The words a finished task came to, whatever shape its module answers in (its files the server names). */
function saidBy(result) {
  const said = [...outputTexts(result?.outputs), result?.text, result?.answer?.response];
  return said.filter((one) => typeof one === "string" && one.trim());
}

// Why a task failed, or "". A relayed call that did not reach its program is answered, not an error
// (backend/handlers/relay_api.py), and failed all the same.
const errorOf = (task) => (task.state === "failed" ? String(task.error || "") || "failed" : String(task.result?.unreachable || ""));

/** The tasks by the run that sent them, each run's in the order they were sent. */
export function runsOf(tasks = live.list) {
  const runs = new Map();
  for (const task of [...tasks].sort((a, b) => a.created - b.created)) {
    const key = String(task.caller?.run || task.id);
    if (!runs.has(key)) runs.set(key, []);
    runs.get(key).push(task);
  }
  return [...runs].map(([key, sent]) => ({
    key,
    tasks: sent,
    running: sent.some((task) => task.state === "running"),
    over: sent.every((task) => task.state !== "running" && (!task.caller?.run || task.caller.settled)),
  }));
}

/** How far a running task got, as [key, args]: a ComfyUI run's stage (comfy:run's run), an Ollama pull's status. */
export function progressOf(task) {
  const { stage, values = {}, total, completed, status } = task?.progress || {};
  if (stage === "queued" && values.n > 0) return ["mu.runs.progress.ahead", { n: values.n }];
  if (stage === "steps" && values.max > 1) return ["mu.runs.progress.percent", { p: Math.floor((100 * values.value) / values.max) }];
  if (status) return ["mu.runs.progress.step", { step: total ? `${status} ${Math.floor((100 * completed) / total)}%` : status }];
  return ["mu.runs.state.running"];
}

/** What a run came to, in the fields of a history entry. */
export function entryOf(run) {
  const { tasks } = run;
  const first = tasks[0];
  const last = tasks[tasks.length - 1];
  const failed = tasks.map(errorOf).find(Boolean);
  const state = run.running ? "running" : failed ? "failed" : tasks.some((task) => task.state === "cancelled") ? "cancelled" : "done";
  const files = [...new Set(tasks.flatMap((task) => task.files || []))];
  const texts = tasks.flatMap((task) => saidBy(task.result)).map((text) => text.slice(0, MAX_TEXT));
  const until = run.running ? Date.now() / 1000 : Math.max(...tasks.map((task) => task.finished || task.created));
  return {
    app: String(first.caller?.type || ""),
    at: new Date(first.created * 1000).toISOString(),
    summary: "",
    output: texts.join(" / "),
    results: [...files.filter(kindOf).map((src) => ({ kind: kindOf(src), src })), ...texts.map((text) => ({ kind: "text", text }))],
    seconds: Math.round((until - first.created) * 10) / 10,
    state,
    error: failed || "",
    runId: run.key,
    kind: `${last.module}.${last.kind}`,
    model: String(tasks.map((task) => task.data?.name).find(Boolean) || ""),
    title: String(first.caller?.title || ""),
  };
}

export const runningTasks = (key) => (runsOf().find((run) => run.key === key)?.tasks || []).filter((task) => task.state === "running");

/** The tasks of a run that is no longer wanted on the server: those that have ended. */
export async function forget(api, run) {
  for (const task of run.tasks) if (task.state !== "running") await api.tasks.forget(task.id);
}

/** Read again the next time anything asks. */
export const stale = () => {
  live.at = 0;
};

/** The server's tasks read while the history is drawn: `read(runs)` is handed them, `redraw()` told when
 * they changed, and they are read again for as long as one is running or not yet taken in -- and, while `alive()`
 * says the list is still on the page, every IDLE_MS when none is (it is drawn again only when something changed). */
export function watch(api, { read, redraw, alive = () => false }) {
  if (typeof api?.tasks?.list !== "function" || live.loading || Date.now() - live.at < FRESH_MS) return;
  clearTimeout(live.timer);
  live.loading = api.tasks
    .list()
    .then(async (list) => {
      live.at = Date.now();
      live.list = list;
      const seen = JSON.stringify(list.map((task) => [task.id, task.state, task.progress, task.caller?.settled]));
      const changed = seen !== live.seen;
      live.seen = seen;
      await read(runsOf());
      if (runsOf().some((run) => !run.over)) {
        live.timer = setTimeout(() => {
          live.at = 0;
          redraw();
        }, POLL_MS);
      } else if (alive()) {
        live.timer = setTimeout(() => {
          live.at = 0;
          if (alive()) watch(api, { read, redraw, alive });
        }, IDLE_MS);
      }
      if (changed) redraw();
    })
    // (Without a server there are none, and nothing went wrong.)
    .catch((error) => error?.body?.unavailable || console.warn("[history] the server's tasks could not be read:", (error && error.message) || error))
    .finally(() => {
      live.loading = null;
    });
}
