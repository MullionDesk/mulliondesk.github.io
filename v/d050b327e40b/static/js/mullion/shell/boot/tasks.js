/* What the server still has for items of this layout from before the page was read (backend/tasks.py).
 *
 * A run of an action whose calls were sent is taken up again: the action is run once more, and what
 * it had sent is handed back to it instead of being sent (server.js), so that it writes its results
 * and goes on as it would have. A call no run made, and a run that cannot be gone through twice
 * (`resumable: false`), is only shown on its item while it lasts, and stopped from there.
 *
 * A run is taken up until it has ended on a page, which says so to the server; one no page will go
 * through again (its item gone, or the run one that cannot be) is said over once nothing of it runs.
 * While a page has a run, it holds a lock of the run's name, so another tab does not take it up as well. */
import { ITEM_TYPES, adoptAction, backend, endRun, fetchJSON, getItem, resumeAction, resumeRun, saveNow, scheduleSave } from "./deps.js";

const POLL_MS = 1000;

const listed = (state = "") => fetchJSON(`/api/tasks${state ? `?state=${state}` : ""}`, { cache: "no-store" }).then((body) => body.tasks);
const stop = (id) => fetchJSON("/api/tasks/cancel", { method: "POST", body: { id } }).catch(() => {});
const settle = (run) => fetchJSON("/api/tasks/settle", { method: "POST", body: { run } }).catch(() => {});

// A page being left ends its runs by their requests failing: those are not over, and are not said to be.
let leaving = false;
globalThis.addEventListener?.("pagehide", () => { leaving = true; });
globalThis.addEventListener?.("pageshow", () => { leaving = false; });

const lockName = (run) => `mullion-run-${run}`;
// The locks of the runs this page has, let go by their run ids.
const held = new Map();

/** A run sent its first call (items.actionHost): this page has it. */
export function runSent(run) {
  const locks = globalThis.navigator?.locks;
  if (!locks || held.has(run.id)) return;
  let release;
  const over = new Promise((resolve) => { release = resolve; });
  held.set(run.id, release);
  locks.request(lockName(run.id), () => over).catch(() => {});
}

function release(run) {
  held.get(run)?.();
  held.delete(run);
}

/** A run that had sent something ended: what it wrote is saved, then the server told it is taken in. */
export function runEnded(run) {
  endRun(run.id);
  if (leaving) return;
  scheduleSave();
  Promise.resolve(saveNow()).then(() => settle(run.id)).finally(() => release(run.id));
}

/** What a running task says of how far it got, as a message. */
function progressOf(task) {
  const { ahead, value, max } = task.progress || {};
  if (ahead > 0) return { key: "mu.task.ahead", args: { n: ahead } };
  if (max > 1) return { key: "mu.task.percent", args: { p: Math.floor((100 * value) / max) } };
  return { key: "mu.task.running" };
}

async function endedAs(id) {
  try {
    const { task } = await fetchJSON(`/api/tasks/get?id=${encodeURIComponent(id)}`, { cache: "no-store" });
    if (task.state === "failed") return { key: "mu.task.failed", args: { error: task.error } };
    return { key: task.state === "cancelled" ? "mu.task.cancelled" : "mu.task.ended" };
  } catch {
    return { key: "mu.task.ended" };
  }
}

const actionOf = (task) => task.caller.action || "run";

// A run is said over by the page that has it, or by one that finds nobody has.
function settleIfFree(run) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return settle(run);
  return locks.request(lockName(run), { ifAvailable: true }, (lock) => (lock ? settle(run) : undefined));
}

// The tasks of this layout's items: the runs to take up, by their id, the running tasks to show, and
// the runs nothing will take up that have nothing running.
function sortOut(tasks) {
  const runs = new Map();
  const shown = [];
  const dropped = new Map();
  for (const task of tasks) {
    const { item: id, type, run, settled } = task.caller || {};
    const item = id ? getItem(id) : null;
    const here = Boolean(item && item.type === type);
    const action = here ? ITEM_TYPES[item.type]?.actions?.[actionOf(task)] : null;
    if (run && action && action.resumable !== false) {
      if (settled) continue;
      if (!runs.has(run)) runs.set(run, []);
      runs.get(run).push(task);
      continue;
    }
    if (run && !settled) dropped.set(run, dropped.get(run) !== false && task.state !== "running");
    if (here && task.state === "running") shown.push(task);
  }
  return { runs, shown, over: [...dropped].filter(([, ended]) => ended).map(([run]) => run) };
}

// A run taken up, unless another page has it.
function takeUp(run, tasks) {
  const work = async () => {
    const { caller } = tasks[0];
    // Stopped by someone (the task list): the run is not gone through again.
    if (tasks.some((task) => task.state === "cancelled")) return settle(run);
    let payload;
    try {
      payload = caller.payload === undefined ? undefined : JSON.parse(caller.payload);
    } catch {
      return settle(run);
    }
    resumeRun(run, tasks);
    const going = resumeAction(caller.item, actionOf(tasks[0]), {
      id: run,
      at: Number(caller.at) || Date.now(),
      payload,
      cancel: () => tasks.forEach((task) => task.state === "running" && stop(task.id)),
    });
    if (going) await going;
    else {
      endRun(run);
      await settle(run);
    }
    return undefined;
  };
  const locks = globalThis.navigator?.locks;
  if (!locks) return work();
  return locks.request(lockName(run), { ifAvailable: true }, (lock) => (lock ? work() : undefined));
}

// Running tasks shown on their items: several may be one item's action's.
function show(tasks) {
  const groups = new Map();
  for (const task of tasks) {
    const id = task.caller.item;
    const name = actionOf(task);
    const key = `${id}\n${name}`;
    if (!groups.has(key)) groups.set(key, { id, name, program: task.program || "", ids: new Set(), runs: new Set() });
    groups.get(key).ids.add(task.id);
    if (task.caller.run) groups.get(key).runs.add(task.caller.run);
  }
  for (const one of groups.values()) one.handle = adoptAction(one.id, one.name, { service: one.program, cancel: () => one.ids.forEach(stop) });
  let waiting = [...groups.values()].filter((one) => one.handle);
  const look = async () => {
    let running;
    try {
      running = new Map((await listed("running")).map((task) => [task.id, task]));
    } catch {
      // The server is away for a moment (restarting): asked again.
      return setTimeout(look, POLL_MS);
    }
    const left = [];
    for (const one of waiting) {
      const still = [...one.ids].filter((id) => running.has(id));
      if (still.length) {
        one.handle.progress(progressOf(running.get(still[0])));
        left.push(one);
      } else {
        one.handle.end(await endedAs([...one.ids].pop()));
        one.runs.forEach(settleIfFree);
      }
    }
    waiting = left;
    if (waiting.length) setTimeout(look, POLL_MS);
  };
  if (waiting.length) look();
}

export async function restoreTasks() {
  if (backend() !== "server") return;
  let tasks;
  try {
    // The oldest first: what a run sent, in the order it sent it.
    tasks = (await listed()).reverse();
  } catch {
    return;
  }
  const { runs, shown, over } = sortOut(tasks);
  over.forEach(settleIfFree);
  for (const [run, sent] of runs) takeUp(run, sent);
  show(shown);
}
