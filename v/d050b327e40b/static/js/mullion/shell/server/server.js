/* server: the way to the backend. fetchJSON and qs for /api/ calls, fetch
 * for a file, and settings: the server-side profile (theme, language, the
 * saved layout), kept on disk so it survives restarts and is shared by every
 * tab on this server. A module that talks to the server lists server in its
 * deps and takes these from its deps.js; a module that does not, has no way
 * out (tests/boundaries.mjs checks both).
 *
 * Nothing here touches the page. What a change of the profile does to it
 * (the theme on the root element, the icons, the language of the labels) is
 * the screen layer's: it listens to `change`. A server that was started
 * again and cannot open its data (backend/problems.py) answers 503 with
 * problem: true; what the page then does is the `problem` slot (view fills
 * it with a reload, so the server's own page says why).
 *
 * The server says which data it read the profile from, and every request that
 * writes says it back: one started on other data since (a profile switch)
 * refuses it with 409 otherData: true, and the `otherData` slot is told (boot
 * reads the page again). */

import { CONTRACT, createStandalone } from "./standalone.js";

export { CONTRACT };

let emit = () => {};
// The backend in the page, when there is no server (preload's backend).
let standalone = null;
let problem = () => {};
let otherData = () => {};
// Which data this page was read for (backend/handlers/control_api.py).
const DATA_HEADER = "X-Mullion-Data";
let readFor = "";
// Which page writes: one whose lock another page was given meanwhile is refused (backend/open_page.py).
const PAGE_HEADER = "X-Mullion-Page";
let pageName = "";
export const callPage = (name) => { pageName = name; };
const signed = (headers) => ({ ...headers, [DATA_HEADER]: readFor, ...(pageName && { [PAGE_HEADER]: pageName }) });
export function connect(emitter, problemSlot, preload, otherDataSlot) {
  emit = emitter;
  problem = problemSlot;
  otherData = otherDataSlot;
  readFor = preload.preloadedData();
  settings.cache = preload.preloadedSettings();
  standalone = preload.preloadedBackend() === "standalone" ? createStandalone({ language: settings.cache.language }) : null;
}

/** "standalone" when /api/ is answered in the page (server/standalone.js), else "server". */
export const backend = () => (standalone ? "standalone" : "server");

/** Whether the backend service `name` is here (a permission's `needs`). The
 * server has every one; the page alone has none of them yet. */
export const hasService = (name) => typeof name === "string" && !standalone;

// ---- requests --------------------------------------------------------
// A page that is left (read again, closed) drops what it is still sending, but for a request marked
// keepalive; the browser holds those to 64 KiB together. The profile's and the library's writes are
// marked while they fit. A larger one is sent as it is: it arrives where the page stays long enough.
const SAVES = /^\/api\/(settings|store\/saved\/save)\b/;
const KEEP_BYTES = 60000;
let keeping = 0;
function send(input, init) {
  const body = init.body;
  if (!SAVES.test(String(input)) || typeof body !== "string" || body.length > KEEP_BYTES) return globalThis.fetch(input, init);
  const size = new globalThis.TextEncoder().encode(body).length;
  if (keeping + size > KEEP_BYTES) return globalThis.fetch(input, init);
  keeping += size;
  const done = () => { keeping -= size; };
  const answer = globalThis.fetch(input, { ...init, keepalive: true });
  Promise.resolve(answer).then(done, done);
  return answer;
}

// Read when called, so a test may put its fake in after the shell started.
// Without a server, /api/ is answered in the page; files still come over the network.
const isApi = (input) => /^\/api\//.test(typeof input === "string" ? input : String((input && input.url) || ""));
// A page that has let go of its server (page.js) asks nothing more: what it still asks for is never answered.
let left = false;
export const leaveServer = () => { left = true; };
export const reach = (input, init) => globalThis.fetch(input, readFor && init?.method ? { ...init, headers: signed(init.headers) } : init);
// What is being written, so that it can be waited for: not long, a call of an action may take minutes.
const WRITES_MS = 3000;
const writes = new Set();
export const writesSent = () => Promise.race([
  Promise.allSettled([...writes]),
  new Promise((resolve) => setTimeout(resolve, WRITES_MS)),
]);

export const fetch = (input, init) => {
  if (!isApi(input)) return globalThis.fetch(input, init);
  if (standalone) return standalone.handle(input, init);
  if (left) return new Promise(() => {});
  if (readFor && init?.method && !/^(get|head)$/i.test(init.method)) {
    const answer = send(input, { ...init, headers: signed(init.headers) });
    writes.add(answer);
    const done = () => writes.delete(answer);
    Promise.resolve(answer).then(done, done);
    return answer;
  }
  const answer = globalThis.fetch(input, init);
  // The read before the first paint failed, so this one is the page's first of the profile.
  if (readFor || !String(input).startsWith("/api/settings")) return answer;
  return answer.then((res) => {
    readFor = res.headers?.get(DATA_HEADER) || "";
    return res;
  });
};

export async function fetchJSON(url, options = {}) {
  const opts = { ...options };
  if (opts.body && typeof opts.body !== "string") {
    opts.body = JSON.stringify(opts.body);
    opts.headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  }
  const res = await fetch(url, opts);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 503 && data && data.problem === true) problem();
    if (res.status === 409 && data && data.otherData === true) otherData();
    const err = new Error((data && data.error) || `${res.status} ${res.statusText}`);
    err.status = res.status;
    err.body = data;
    throw err;
  }
  return data;
}

export const qs = (params) => new URLSearchParams(params).toString();

// A route of the relay an outside module declares (module.json `relay`): {url, answer}, what the
// program at the profile's address answered. A program that is not there is thrown, as one that
// refuses is.
export const relay = (module, route, body, { signal } = {}) =>
  fetchJSON(`/api/${module}/relay/${route}`, { method: "POST", body: body ?? {}, signal }).then((said) => {
    if (said.unreachable) throw new Error(said.unreachable);
    return said;
  });

// ---- calls kept as tasks ----------------------------------------------
// A call that takes time, asked as a task (backend/tasks.py): the server goes on with it when the
// page is read again, keeps who asked (`caller`: {item, type, action, title}), and stops it by its id.
const TASK_HEADER = "X-Mullion-Task";

// The runs taken up again after the page was read (boot/tasks.js): what each had already sent, kept
// until the run ends, and handed back to it in place of sending it once more.
const sentBefore = new Map();
export function resumeRun(run, records) {
  sentBefore.set(run, records.map((task) => ({ url: task.caller.url, hash: task.caller.hash, answer: { ...task.data, task: task.id } })));
}
export const endRun = (run) => void sentBefore.delete(run);
// The same request when the run sent it just so, else the next one it sent there: a run may draw a
// new number (a seed, a key) into what it asks for the second time.
function sentAlready(run, url, hash) {
  const held = sentBefore.get(run);
  if (!held) return null;
  let at = held.findIndex((one) => one.url === url && one.hash === hash);
  if (at < 0) at = held.findIndex((one) => one.url === url);
  return at < 0 ? null : held.splice(at, 1)[0].answer;
}
// FNV-1a, of the body as it is sent: only to tell one request from another.
function hashOf(body) {
  const text = JSON.stringify(body ?? {});
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

/** POST `url` as a task. Answers what the route said: {task: id} where it keeps the whole call as one. */
export function startTask(url, body, { caller, signal } = {}) {
  const said = { ...caller };
  if (said.run) {
    said.url = url;
    said.hash = hashOf(body);
    const answer = sentAlready(said.run, said.url, said.hash);
    if (answer) return Promise.resolve(answer);
  }
  return fetchJSON(url, { method: "POST", body: body ?? {}, signal, headers: { [TASK_HEADER]: encodeURIComponent(JSON.stringify(said)) } });
}

/** POST `url` as a task and answer what it came to. `signal` stops it; `stopped` is what is thrown
 * then, or when it was stopped from elsewhere. */
export async function runTask(url, body, { caller, signal, stopped = "stopped" } = {}) {
  if (signal?.aborted) throw new globalThis.DOMException(stopped, "AbortError");
  // Not under the signal: without the id there would be nothing to stop.
  const started = await startTask(url, body, { caller });
  const id = started && started.task;
  if (typeof id !== "string") return started;
  const stop = () => fetchJSON("/api/tasks/cancel", { method: "POST", body: { id } }).catch(() => {});
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  try {
    for (;;) {
      const { task } = await fetchJSON(`/api/tasks/get?${qs({ id, wait: 20 })}`, { cache: "no-store" });
      if (task.state === "done") return task.result;
      if (task.state === "cancelled") throw new globalThis.DOMException(stopped, "AbortError");
      if (task.state === "failed") throw Object.assign(new Error(task.error), { status: task.status });
    }
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

// ---- the server-side profile ------------------------------------------
// theme-boot.js read it before the first paint; preload hands it in (connect).
// A change is told to the other tabs over a
// BroadcastChannel, so the theme or the language changes everywhere at once.
const channel = typeof globalThis.BroadcastChannel === "function" ? new globalThis.BroadcastChannel("mullion-settings") : null;
// It does not keep a process alive by itself (the Node tests have one too).
if (channel && typeof channel.unref === "function") channel.unref();

const plain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const settings = {
  cache: {},

  get(path, fallback) {
    let obj = this.cache;
    for (const part of path.split(".")) {
      if (obj == null) return fallback;
      obj = obj[part];
    }
    return obj === undefined ? fallback : obj;
  },

  async refresh() {
    this.cache = await fetchJSON("/api/settings");
    return this.cache;
  },

  // `quiet`: the answer is not the whole profile -- for a patch that is large
  // and sent often (the layout) -- so what is held follows the patch the way
  // the server merges it, and nothing is read back or told to other tabs.
  async update(patch, { quiet = false } = {}) {
    if (quiet) {
      await fetchJSON("/api/settings?quiet=1", { method: "POST", body: patch });
      for (const [key, value] of Object.entries(patch)) {
        this.cache[key] = plain(value) && plain(this.cache[key]) ? { ...this.cache[key], ...value } : value;
      }
      return this.cache;
    }
    this.cache = await fetchJSON("/api/settings", { method: "POST", body: patch });
    if (channel) channel.postMessage(this.cache);
    emit("change", { incoming: false, patch });
    return this.cache;
  },
};

if (channel) {
  channel.onmessage = (event) => {
    settings.cache = event.data;
    emit("change", { incoming: true, patch: null });
  };
}
