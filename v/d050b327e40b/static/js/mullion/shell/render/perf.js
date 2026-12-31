/* The performance recorder: what the Performance Monitor (plugins/perf) shows. It measures how heavy the page
 * feels, from inside the page, so it works in any browser:
 *
 *   frames       requestAnimationFrame gaps: how many, the slowest, how many were slow.
 *   operations   a click, key press, input, change or drag: from the moment the browser had it to the frame that
 *                shows its result -- the wait before it ran, the scripts up to the next frame, layout + paint after.
 *   changes      a MutationObserver on the stage, tallied per kind of item: which windows were redrawn, and in which
 *                second. Those of the ignored kind (the Monitor's own) are told apart, not left out: they cost frames too.
 *   work         what the time went on, of each slow frame and in all: the shell's own work by name (timings.js: a kind of
 *                item drawn, bars and heads fitted ...), other scripts, layout + paint, and how long the page's thread was
 *                free (the frame waited for something outside it: the graphics, another process).
 *   long tasks   the browser's own reports (longtask, long-animation-frame) where it has them; the latter names the
 *                scripts that held a frame.
 *   page now     the element count of the page and of each window, the script memory where reported.
 *
 * It follows the browser, not a window: it goes on while the Monitor's window is out of sight (another sash), so
 * switching sashes can be measured, and it stops itself after MAX_SECONDS so it is never left running. Nothing is
 * kept past a reload. What it records is plain data (`read()`); how it is said is the plugin's. */
import { MutationObserver, cancelAnimationFrame, document, requestAnimationFrame, window } from "./deps.js";
import { listenTimings } from "./timings.js";
import { ofSashAway } from "./view.js";

const MAX_SECONDS = 300;
const MAX_STALLS = 30;
const MAX_OPS = 30;
const MAX_SAMPLES = 500;
const SHOW_HEAVY = 8;
const LATE_FRAME = 20; // ms after it was due
const BEAT_MS = 10; // how often the page's thread is asked whether it is free
const BEAT_LATE = 8; // ms: a beat no later than this found it free
const WATCHED = ["pointerdown", "click", "keydown", "input", "change", "pointermove"];
const TYPE_NAMES = { pointermove: "drag" };

const fresh = () => ({
  frames: { n: 0, sum: 0, max: 0, slow: 0, long: 0 },
  stalls: [],
  ops: [],
  types: new Map(),
  places: new Map(),
  own: { n: 0, nodes: 0 },
  work: new Map(), // name -> { n, sum, max }: the shell's own work; LAYOUT, OTHER and FREE beside it
  timeline: new Map(), // second -> place -> changes
  longTasks: { n: 0, sum: 0, max: 0, seen: false },
  frameReports: [],
  mutLog: [],
  lastOp: null,
});

const state = {
  on: false,
  since: 0,
  endedAt: 0,
  slow: 50,
  // The kind of item whose own window is not measured (the Monitor's: drawing itself is not what is measured).
  ignore: "",
  data: fresh(),
  stopAll: null,
  watchers: new Set(),
  snapshot: null,
  snapshotAt: 0,
};

const now = () => window.performance.now();
const wake = () => state.watchers.forEach((fn) => fn());
const round = (value) => (value >= 100 ? Math.round(value) : Math.round(value * 10) / 10);

// What an element is, for a line in a list.
function describeTarget(el) {
  if (!el || el.nodeType !== 1) return "";
  const parts = [];
  const item = el.closest(".mu-item");
  if (item?.dataset.itemType) parts.push(item.dataset.itemType);
  else if (el.closest(".mu-titlebar")) parts.push("titlebar");
  else if (el.closest(".mu-split")) parts.push("seam");
  const control = el.closest("[data-control-name]");
  if (control?.dataset.controlName) parts.push(control.dataset.controlName);
  else parts.push(`${el.tagName.toLowerCase()}${el.classList.length ? `.${el.classList[0]}` : ""}`);
  return parts.join(" › ").slice(0, 80);
}

// The kind of item (window body) a node is in; "" for the shell's own parts.
function placeOf(node) {
  const el = node && node.nodeType === 1 ? node : node?.parentElement;
  const item = el && el.closest ? el.closest(".mu-item") : null;
  return item ? item.dataset.itemType || "?" : "";
}

function finishOp(data, { type, label, stamp, began, frame, end }) {
  const total = end - stamp;
  const stats = data.types.get(type) || { n: 0, sum: 0, max: 0, samples: [] };
  stats.n += 1;
  stats.sum += total;
  stats.max = Math.max(stats.max, total);
  stats.samples.push(total);
  if (stats.samples.length > MAX_SAMPLES) stats.samples.shift();
  data.types.set(type, stats);
  if (total < state.slow) return;
  const touched = new Map();
  for (const one of data.mutLog) if (one.at >= began && one.at <= end) touched.set(one.key, (touched.get(one.key) || 0) + one.n);
  const changed = [...touched]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([key, n]) => ({ place: key, n }));
  data.ops.push({
    type,
    label,
    at: (began - state.since) / 1000,
    total,
    wait: Math.max(0, began - stamp),
    script: Math.max(0, frame - began),
    paint: Math.max(0, end - frame),
    changed,
  });
  if (data.ops.length > MAX_OPS * 2) data.ops = data.ops.sort((a, b) => b.total - a.total).slice(0, MAX_OPS);
}

function start({ slow = 50, ignore = "" } = {}) {
  if (state.on) return;
  state.data = fresh();
  state.on = true;
  state.slow = slow;
  state.ignore = ignore;
  state.since = now();
  state.endedAt = 0;
  const data = state.data;
  const cleanups = [];
  const pending = new Set();

  // Frames.
  let raf = 0;
  let last = 0;
  // Since the last frame: the shell's work by name, the browser's layout + paint, and how long the thread was held in all.
  let spent = new Map();
  let named = 0;
  let painted = 0;
  let held = 0;
  let from = now();
  listenTimings((name, ms) => {
    spent.set(name, (spent.get(name) || 0) + ms);
    named += ms;
  });
  cleanups.push(() => listenTimings(null));
  // The thread is asked at short intervals whether it is free: what an answer is late by, it was held.
  let beatAt = now();
  const beat = () => {
    const late = now() - beatAt - BEAT_MS;
    if (late > BEAT_LATE) held += late;
    beatAt = now();
  };
  const beats = window.setInterval(beat, BEAT_MS);
  cleanups.push(() => window.clearInterval(beats));
  // Told once the frame begun now is laid out and painted. (All its scripts that are not timed count here too.)
  const channel = new window.MessageChannel();
  let drawnFrom = 0;
  let namedThen = 0;
  channel.port1.onmessage = () => {
    painted += Math.max(0, now() - drawnFrom - (named - namedThen));
  };
  cleanups.push(() => channel.port1.close());
  // What the time since the last frame went on, as { name: ms }; counted in all too.
  const takeWork = () => {
    beat();
    const at = now();
    const work = Object.fromEntries(spent);
    work.LAYOUT = painted;
    work.OTHER = Math.max(0, held - named - painted);
    work.FREE = Math.max(0, at - from - Math.max(held, named + painted));
    for (const [name, ms] of Object.entries(work)) {
      if (!ms) continue;
      const one = data.work.get(name) || { n: 0, sum: 0, max: 0 };
      data.work.set(name, { n: one.n + 1, sum: one.sum + ms, max: Math.max(one.max, ms) });
    }
    spent = new Map();
    painted = held = named = 0;
    from = at;
    return work;
  };
  let lateWork = {};
  const addFrame = (ts, dt, work) => {
    const frames = data.frames;
    frames.n += 1;
    frames.sum += dt;
    frames.max = Math.max(frames.max, dt);
    if (dt >= state.slow) frames.slow += 1;
    if (dt >= 100) frames.long += 1;
    if (dt >= state.slow) {
      const op = data.lastOp;
      const after = op && op.start >= ts - dt - 250 && op.start <= ts ? op.label : "";
      data.stalls.push({ end: ts, at: (ts - state.since) / 1000, ms: dt, after, work });
      if (data.stalls.length > MAX_STALLS * 2) data.stalls = data.stalls.sort((a, b) => b.ms - a.ms).slice(0, MAX_STALLS);
    }
  };
  const tick = (ts) => {
    raf = requestAnimationFrame(tick);
    // A frame is stamped with the time it was due. One that ran late for what held the thread: what went on after it was due
    // is of the gap to the next frame, and so is that share of the work.
    const began = from;
    const taken = takeWork();
    const late = now() - ts;
    const share = late > LATE_FRAME ? Math.min(1, late / Math.max(1, from - began)) : 0;
    const work = { ...lateWork };
    for (const [name, ms] of Object.entries(taken)) work[name] = (work[name] || 0) + ms * (1 - share);
    lateWork = Object.fromEntries(Object.entries(taken).map(([name, ms]) => [name, ms * share]));
    drawnFrom = now();
    namedThen = 0;
    channel.port2.postMessage(0);
    if (document.hidden) {
      last = 0;
      return;
    }
    if (last && ts - last < 5000) addFrame(ts, ts - last, work);
    last = ts;
  };
  raf = requestAnimationFrame(tick);
  cleanups.push(() => cancelAnimationFrame(raf));

  // Changes to the page, per kind of window.
  const observer = new MutationObserver((records) => {
    const at = now();
    const tally = new Map();
    const second = Math.floor((at - state.since) / 1000);
    if (!data.timeline.has(second)) data.timeline.set(second, new Map());
    const then = data.timeline.get(second);
    for (const record of records) {
      const place = placeOf(record.target);
      then.set(place, (then.get(place) || 0) + 1);
      if (state.ignore && place === state.ignore) {
        data.own.n += 1;
        data.own.nodes += record.addedNodes.length + record.removedNodes.length;
        continue;
      }
      const one = tally.get(place) || { n: 0, nodes: 0 };
      one.n += 1;
      one.nodes += record.addedNodes.length + record.removedNodes.length;
      tally.set(place, one);
    }
    for (const [key, one] of tally) {
      const total = data.places.get(key) || { n: 0, nodes: 0 };
      total.n += one.n;
      total.nodes += one.nodes;
      data.places.set(key, total);
      data.mutLog.push({ at, key, n: one.n });
    }
    while (data.mutLog.length && data.mutLog[0].at < at - 10000) data.mutLog.shift();
  });
  observer.observe(document.getElementById("stage") || document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  cleanups.push(() => observer.disconnect());

  // Operations: the event, the frame after it, the task after that frame.
  let lastMove = 0;
  const onEvent = (event) => {
    const target = event.target && event.target.nodeType === 1 ? event.target : null;
    if (state.ignore && target && target.closest(`[data-item-type="${state.ignore}"]`)) return;
    const began = now();
    if (event.type === "pointermove") {
      if (!event.buttons || began - lastMove < 100) return;
      lastMove = began;
    }
    const type = TYPE_NAMES[event.type] || event.type;
    if (pending.has(type)) return;
    pending.add(type);
    // The browser's own stamp is when the event arrived: the wait before this script saw it is the difference.
    const stamp = event.timeStamp > 0 && event.timeStamp <= began && event.timeStamp < 1e11 ? event.timeStamp : began;
    const label = describeTarget(target);
    data.lastOp = { label: `${type} · ${label}`, start: began };
    requestAnimationFrame(() => {
      const frame = now();
      setTimeout(() => {
        pending.delete(type);
        if (state.on && state.data === data) finishOp(data, { type, label, stamp, began, frame, end: now() });
      }, 0);
    });
  };
  for (const name of WATCHED) window.addEventListener(name, onEvent, { capture: true, passive: true });
  cleanups.push(() => WATCHED.forEach((name) => window.removeEventListener(name, onEvent, { capture: true })));

  // The browser's own reports, where it has them.
  const watch = (type, fn) => {
    try {
      if (!window.PerformanceObserver.supportedEntryTypes?.includes(type)) return false;
      const one = new window.PerformanceObserver((list) => list.getEntries().forEach(fn));
      one.observe({ type });
      cleanups.push(() => one.disconnect());
      return true;
    } catch {
      return false;
    }
  };
  data.longTasks.seen = watch("longtask", (entry) => {
    data.longTasks.n += 1;
    data.longTasks.sum += entry.duration;
    data.longTasks.max = Math.max(data.longTasks.max, entry.duration);
  });
  watch("long-animation-frame", (entry) => {
    if (entry.duration < state.slow) return;
    const scripts = [...(entry.scripts || [])]
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 3)
      .map((script) => ({
        name: script.sourceFunctionName || script.invoker || script.invokerType || "?",
        file: String(script.sourceURL || "").split("/").pop().split("?")[0],
        ms: script.duration,
      }));
    const layout = entry.styleAndLayoutStart ? Math.max(0, entry.startTime + entry.duration - entry.styleAndLayoutStart) : 0;
    data.frameReports.push({ end: entry.startTime + entry.duration, ms: entry.duration, blocking: entry.blockingDuration || 0, layout, scripts });
    if (data.frameReports.length > MAX_STALLS * 2) data.frameReports = data.frameReports.slice(-MAX_STALLS);
  });

  // Never left running.
  const limit = setTimeout(stop, MAX_SECONDS * 1000);
  cleanups.push(() => clearTimeout(limit));
  state.stopAll = () => cleanups.forEach((fn) => fn());
  wake();
}

function stop() {
  if (!state.on) return;
  state.on = false;
  state.endedAt = now();
  state.stopAll?.();
  state.stopAll = null;
  state.data.stalls = state.data.stalls.sort((a, b) => b.ms - a.ms).slice(0, MAX_STALLS);
  wake();
}

function clear() {
  const was = state.on;
  const { slow, ignore } = state;
  if (was) stop();
  state.data = fresh();
  state.since = now();
  state.endedAt = state.since;
  if (was) start({ slow, ignore });
  else wake();
}

// The page as it is now: its size and its heaviest windows. Asked often, answered at most every 800 ms.
function page() {
  if (state.snapshot && now() - state.snapshotAt < 800) return state.snapshot;
  const items = [...document.querySelectorAll(".mu-item")]
    .filter((el) => !ofSashAway(el))
    .filter((el) => !state.ignore || el.dataset.itemType !== state.ignore)
    .map((el) => ({ type: el.dataset.itemType || "?", id: el.dataset.itemId || "", nodes: el.getElementsByTagName("*").length }))
    .sort((a, b) => b.nodes - a.nodes);
  const memory = window.performance.memory;
  state.snapshot = {
    elements: document.getElementsByTagName("*").length,
    windows: [...document.querySelectorAll(".mu-window:not(.is-root):not(.is-bay):not(.is-bay-slot)")].filter((el) => !ofSashAway(el)).length,
    items: items.length,
    heavy: items.slice(0, SHOW_HEAVY),
    heap: memory ? memory.usedJSHeapSize : null,
    cores: window.navigator.hardwareConcurrency || 0,
    viewport: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
    agent: window.navigator.userAgent,
  };
  state.snapshotAt = now();
  return state.snapshot;
}

// Each stall with the browser's report of that frame, if it gave one: a report goes to the nearest stall only.
function pairReports(stalls, reports) {
  const taken = new Set();
  return stalls.map((one) => {
    let best = null;
    for (const entry of reports) {
      const gap = Math.abs(entry.end - one.end);
      if (gap < 120 && !taken.has(entry) && (!best || gap < Math.abs(best.end - one.end))) best = entry;
    }
    if (best) taken.add(best);
    return { ...one, report: best };
  });
}

// What was recorded, as plain data (times in ms, `at` in seconds from the start).
function read() {
  const data = state.data;
  return {
    on: state.on,
    slow: state.slow,
    seconds: ((state.on ? now() : state.endedAt || state.since) - state.since) / 1000,
    frames: { ...data.frames },
    stalls: pairReports(data.stalls, data.frameReports),
    ops: data.ops.map((one) => ({ ...one })),
    types: [...data.types].map(([type, stats]) => ({ type, n: stats.n, sum: stats.sum, max: stats.max, samples: [...stats.samples] })),
    places: [...data.places].map(([place, one]) => ({ place, ...one })),
    own: { place: state.ignore, ...data.own },
    work: [...data.work].map(([name, one]) => ({ name, ...one })).sort((a, b) => b.sum - a.sum),
    timeline: [...data.timeline].map(([at, then]) => ({ at, places: [...then].map(([place, n]) => ({ place, n })).sort((a, b) => b.n - a.n) })),
    longTasks: { ...data.longTasks },
    page: page(),
  };
}

export const perfRecorder = Object.freeze({
  start,
  stop,
  clear,
  read,
  // The slow limit may be changed while it records; the ignored kind of item is not measured nor counted.
  configure: ({ slow, ignore }) => {
    if (slow) state.slow = slow;
    if (ignore !== undefined) state.ignore = ignore;
  },
  isOn: () => state.on,
  subscribe(fn) {
    state.watchers.add(fn);
    return () => state.watchers.delete(fn);
  },
});
