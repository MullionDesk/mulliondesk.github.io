/* The run history -- what items/runs.json cannot say (the shell core's: the item `runs`, the app `runs`).
 *
 * One list of every run: those under way, those that ended and those that failed. A run is kept as a
 * `core.run` row of the library, not listed among the presets (the type is `listed: false`:
 * a run is made by running; a preset of one is saved by hand, from the run settings). A run item and the
 * prompt generator write their own as they finish (keepRun in runner.js, with what they were set to);
 * every other long call, and a run that failed or was stopped, is written from the server's task once it
 * is over (runs.js). A run still under way is a row read off its tasks, stopped from here.
 *
 * The rows are listed newest first, a page at a time, searched and narrowed by state and by the item when
 * asked -- the way the Tag Dictionary lists its tags -- and the one picked is shown in a Preview beside
 * the list, whole or only what it made. Nothing is stored in the item but the pick: the list is read off
 * the library and the tasks each time it is drawn (`derived`), the way the file manager's listing is read
 * off the disk.
 *
 * Whether runs are kept and how many is the shell's own setting (`historyEnabled`, `historyMax`
 * in Mullion's settings), which the runner reads back with core.appSettingValue(): it is not
 * this item's, so the item declares nothing of it.
 */

import { entryOf, forget, progressOf, runningTasks, runsOf, stale, watch } from "./runtasks.js";

let CORE = null;
let TYPES = null;
let describe = null;
export function initialize({ core, types, describe: describeFn, registerPermission, granted }) {
  CORE = core;
  TYPES = types;
  describe = describeFn;
  // What a run item (or a writer) calls to have a run written into the history: true when it was kept.
  const store = Object.assign({}, granted("store:read"), granted("store:write"));
  registerPermission("runs:history", () => ({
    keep: (entry) => keepRun({ store }, { ...(entry && typeof entry === "object" ? entry : {}) }),
  }));
  // A history entry carried where a picture or a text is taken gives what the run made.
  core.registerPortConversion("core.record", "image", (entry) => madeImages(record(entry?.value)).find((made) => !made.video)?.src || "");
  core.registerPortConversion("core.record", "list:picture", (entry) => madeImages(record(entry?.value)).filter((made) => !made.video).map((made, index) => ({ id: String(index), value: { src: made.src } })));
  core.registerPortConversion("core.record", "video", (entry) => madeImages(record(entry?.value)).find((made) => made.video)?.src || "");
  core.registerPortConversion("core.record", "audio", (entry) => madeAudio(record(entry?.value))[0] || "");
  core.registerPortConversion("core.record", "text", (entry) => textsOf(record(entry?.value)).join("\n\n"));
}

const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const record = (value) => (isRecord(value) ? value : {});
const appLabelOf = (type) => (type && TYPES?.[type] ? CORE.t(TYPES[type].label) : "");

// ---- the library's runs -------------------------------------------------------------------------
// One list for every item, newest first: each entry is a `core.run` row of the library (the only place one is
// written is keepRun). The history's own settings (whether runs are kept, and how many) are the shell's:
// `historyEnabled` and `historyMax`, read with core.appSettingValue.
const KIND = "comfyrun.run:";
// What a run is carried as: a run of one item, which only that item's run settings take.
const runKind = (appType) => `${KIND}${appType}`;

// Read with the store when there is an api, and from the library's cache when there is not: a read-through
// value is read with no API (items:read lists every property that way, and a port is read the same way).
const historyEntries = (api) => (api && api.store ? api.store.saved("core.run") : CORE.store.saved("core.run")) || [];

export const historyOf = (api, appType = "") =>
  historyEntries(api)
    .filter((one) => one.value && (!appType || one.value.app === appType))
    .sort((a, b) => String(b.value.at || "").localeCompare(String(a.value.at || "")));

// Past the limit, the oldest go -- of one item's runs when one is named, of all of them otherwise.
export async function pruneHistory(api, max, appType = "") {
  const keep = Math.max(0, Math.floor(Number(max) || 0));
  const gone = historyOf(api, appType).slice(keep).map((one) => one.id);
  if (gone.length) await api.store.removeMany(gone);
}

// What a run is called in the list: what made it, and when.
function runName(label, at) {
  const when = at instanceof Date ? at : new Date(at);
  const pad = (n) => String(n).padStart(2, "0");
  return `${label} ${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;
}

// Keeps one run in the history -- the only place an entry is written. A run of an item and a prompt a writer made
// are the same to the list: when, which item, what went in, what came out, and how long it took. `value.app` is
// the item type, which is also what names it in the list. Needs `store:write`.
export async function keepRun(api, { app, label, at = new Date(), template = "", summary = "", output = "", run = null, results = [], seconds = null, state = "done", error = "", runId = "", kind = "", model = "" }) {
  if (CORE.appSettingValue("historyEnabled") === false) return false;
  const max = Math.floor(Number(CORE.appSettingValue("historyMax")));
  if (!(max > 0)) return false;
  const when = at instanceof Date ? at : new Date(at);
  // One entry to a run: a run taken up again (or written from its tasks) is written over itself.
  const held = runId ? api.store.saved("core.run").find((one) => one.value?.runId === runId) : null;
  const taken = new Set(api.store.saved("core.run").filter((one) => one !== held).map((one) => one.name));
  const base = runName(label || app, when);
  let name = base;
  for (let n = 2; taken.has(name); n += 1) name = `${base} (${n})`;
  await api.store.save({
    ...(held ? { id: held.id } : {}),
    type: "core.run",
    name,
    value: { app, at: when.toISOString(), template, summary, output, run, results, seconds, state, error, runId, kind, model },
  });
  await pruneHistory(api, max);
  return true;
}

// A result's address: the copy Mullion keeps (`src`). One a run item wrote while ComfyUI still held the file carries
// the address it was shown from, until the file is copied (heal).
const resultAddress = (one) => (one && one.src) || "";

// ---- keeping the list tidy ---------------------------------------------------------------------
// History entries made before outputs were kept here (or while ComfyUI could not hand them over) still point at
// ComfyUI's files. Shown, a few at a time they are copied (the service comfyrun:results, which has ComfyUI's
// files), and the entry is saved again holding the copy; each is asked for at most once a minute, the ones tried
// longest ago first -- so one whose file is gone does not keep the others waiting.
const HEALED = new Map();
let HEAL_PASS = 0;
const unkept = (one) => one && (one.kind === "image" || one.kind === "mesh") && one.ref && CORE.locate(one.src || "")?.scheme !== "kept";
async function heal(api, entries) {
  if (typeof api.available !== "function" || !api.available("comfyrun:results")) return;
  const now = Date.now();
  // One pass in a while, however often the list is drawn.
  if (now - HEAL_PASS < 15 * 1000) return;
  HEAL_PASS = now;
  const stale = entries
    .filter((entry) => Array.isArray(entry.value.results) && entry.value.results.some(unkept))
    .filter((entry) => now - (HEALED.get(entry.id) || 0) > 60 * 1000)
    .sort((a, b) => (HEALED.get(a.id) || 0) - (HEALED.get(b.id) || 0))
    .slice(0, 6);
  for (const entry of stale) HEALED.set(entry.id, now);
  for (const entry of stale) {
    const results = [...entry.value.results];
    let kept = 0;
    for (let at = 0; at < results.length; at += 1) {
      if (!unkept(results[at])) continue;
      const src = await api.comfyrun.keep(results[at].ref).catch(() => null);
      if (!src) continue;
      results[at] = { ...results[at], src };
      kept += 1;
    }
    if (kept) await api.store.save({ id: entry.id, type: entry.type, name: entry.name, value: { ...entry.value, results } });
  }
}

// A lower limit applies now, not at the next run: the list should say what the setting says.
let pruning = false;
async function prune(api) {
  const max = Math.floor(Number(CORE.appSettingValue("historyMax")));
  if (pruning || !(max > 0) || historyOf(api).length <= max) return;
  pruning = true;
  try {
    await pruneHistory(api, max);
  } finally {
    pruning = false;
  }
}

// ---- the runs: what is kept, and what the server is still at -------------------------------------
const lower = (value) => String(value ?? "").toLowerCase();
const isVideo = (ref) => /\.(mp4|webm|mov|mkv)$/i.test(String((ref && ref.filename) || ""));
const resultsOf = (value) => (Array.isArray(value.results) ? value.results : []).filter(Boolean);
const madeImages = (value) =>
  resultsOf(value)
    .filter((one) => (one.kind === "image" || one.kind === "video") && (one.src || one.ref))
    .map((one) => ({ src: resultAddress(one), video: one.kind === "video" || isVideo(one.ref) }));
const madeAudio = (value) => resultsOf(value).filter((one) => one.kind === "audio" && one.src).map((one) => one.src);
const textsOf = (value) => resultsOf(value).filter((one) => one.kind === "text" && one.text).map((one) => one.text);

// An entry kept before runs had a state is one that finished.
const stateOf = (value) => value.state || "done";
// What the state filter offers: a run stopped by hand is one that ended.
const STATES = ["running", "done", "failed"];
const filterState = (value) => (stateOf(value) === "cancelled" ? "done" : stateOf(value));
const stateText = (value) => (value.progress ? CORE.t(...value.progress) : CORE.t(`mu.runs.state.${stateOf(value)}`));

// A row's id is its run's, so that a pick holds while the run goes from a task to an entry.
const rowId = (entry) => (entry.value.runId ? `run:${entry.value.runId}` : String(entry.id));

// One run in a line: when, how it stands where it did not simply finish, and how long it took.
function lineOf(row) {
  const value = row.value;
  const at = new Date(value.at);
  const when = Number.isNaN(at.getTime()) ? row.name : at.toLocaleString();
  const seconds = Number(value.seconds);
  const unit = (key) => CORE.t(`mu.runs.unit.${key}`);
  let took = "";
  if (value.seconds !== null && Number.isFinite(seconds) && seconds >= 0) {
    const time = seconds < 60 ? `${seconds.toFixed(seconds < 10 ? 1 : 0)} ${unit("s")}` : `${Math.floor(seconds / 60)} ${unit("min")} ${String(Math.round(seconds % 60)).padStart(2, "0")} ${unit("s")}`;
    took = CORE.t("mu.runs.value.took", { time });
  }
  const state = stateOf(value) === "done" ? "" : CORE.t(`mu.runs.state.${stateOf(value)}`);
  return [when, state, took].filter(Boolean).join(" \u00b7 ");
}

// Every run, newest first: the entries of the library, and the server's runs not yet among them.
function everyRun(api) {
  const kept = historyOf(api);
  const written = new Set(kept.map((entry) => entry.value.runId).filter(Boolean));
  const waiting = runsOf()
    .filter((run) => !written.has(run.key))
    .map((run) => {
      const value = entryOf(run);
      if (run.running) value.progress = progressOf(run.tasks.find((task) => task.state === "running"));
      return { id: null, name: runName(appLabelOf(value.app) || value.title || value.kind, value.at), value };
    });
  return [...waiting, ...kept].sort((a, b) => String(b.value.at || "").localeCompare(String(a.value.at || "")));
}

// A run that is over is written into the history and taken off the server. With history switched off
// nothing is written, and the server keeps the last of them.
async function writeOver(api, runs) {
  if (!runs.some((run) => run.over)) return;
  // One page writes at a time, from the tasks as they are then: what another has written is gone.
  await api.tasks.alone(async () => {
    const written = new Set(historyOf(api).map((entry) => entry.value.runId).filter(Boolean));
    for (const run of runsOf(await api.tasks.list()).filter((one) => one.over)) {
      if (!written.has(run.key)) {
        const value = entryOf(run);
        const kept = await keepRun(api, { ...value, label: appLabelOf(value.app) || value.title || value.kind });
        if (!kept) continue;
      }
      await forget(api, run);
    }
  });
}

// The apps there can be runs of, read off the declarations: every item that may call a program that runs
// things and has something to run -- an action named `run`, or one that needs a program. (A run of
// anything else is offered too once there is one: see the filter's choices.)
const CALLS = /:(run|manage)$/;
const runsSomething = (def) =>
  (def.permissions || []).some((one) => CALLS.test(one)) && Object.entries(def.actions || {}).some(([name, action]) => name === "run" || action.services?.length);
const runTypes = () => Object.entries(TYPES || {}).filter(([, def]) => runsSomething(def)).map(([type]) => type);

// The picked run, while it is still there.
function picked(api, item) {
  const id = String(item?.props?.picked ?? "");
  if (!id) return null;
  const found = everyRun(api).find((entry) => rowId(entry) === id);
  return found && isRecord(found.value) ? found : null;
}

// The list is looked after (the server's tasks read while nothing runs) for this long after it was last drawn.
const LISTED_FOR_MS = 10 * 60 * 1000;
let drawnAt = 0;

export const derived = {
  // The runs, newest first; narrowed by state and app when chosen; the words searched for and the page the
  // card asks for. Each is a row of the list (id, name, how it stands, the first picture it made), kept by
  // the list as { id, value }. Read with no api (a port reads it so) it only lists.
  "core.runs.results": (api, _item, { view }) => {
    drawnAt = Date.now();
    const every = everyRun(api);
    const offState = new Set((view.off?.state || []).map(String));
    const offApp = new Set((view.off?.app || []).map(String));
    const all = every.filter((one) => !offState.has(filterState(one.value)) && !offApp.has(String(one.value.app || "")));
    const words = lower(view.query).trim();
    const found = words
      ? all.filter((one) => [one.name, one.value.summary, one.value.output, one.value.error, one.value.model].some((text) => lower(text).includes(words)))
      : all;
    const pages = Math.max(1, Math.ceil(found.length / view.size));
    const page = Math.min(Math.max(1, Number(view.page) || 1), pages);
    const shown = found.slice((page - 1) * view.size, page * view.size);
    if (api?.store) {
      queueMicrotask(() => heal(api, shown.filter((one) => one.id !== null)).catch(() => {}));
      queueMicrotask(() => prune(api).catch(() => {}));
    }
    queueMicrotask(() => watch(api, { read: (runs) => writeOver(api, runs), redraw: () => CORE.refreshAll(), alive: () => Date.now() - drawnAt < LISTED_FOR_MS }));
    const apps = [...new Set([...runTypes(), ...every.map((one) => one.value.app).filter(Boolean)])]
      .map((type) => ({ value: type, label: appLabelOf(type) || type }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return {
      total: found.length,
      rows: shown.map((one) => {
        const about = String(one.value.summary || one.value.error || one.value.output || one.value.model || "");
        const state = stateOf(one.value) === "done" ? "" : stateText(one.value);
        return {
          id: rowId(one),
          value: {
            id: rowId(one),
            primary: one.name,
            secondary: [state, about].filter(Boolean).join(" · "),
            image: madeImages(one.value).find((made) => !made.video)?.src || "",
            icon: TYPES?.[one.value.app]?.icon || "clock-history",
          },
        };
      }),
      choices: { state: STATES.map((value) => ({ value, label: CORE.t(`mu.runs.filter.${value}`) })), app: apps },
    };
  },
  "core.runs.hasPicked": (api, item) => Boolean(picked(api, item)),
  "core.runs.pickedRunning": (api, item) => {
    const row = picked(api, item);
    return Boolean(row) && stateOf(row.value) === "running";
  },
  "core.runs.pickedEnded": (api, item) => {
    const row = picked(api, item);
    return Boolean(row) && stateOf(row.value) !== "running";
  },
  // What its card in the bar says.
  "core.runs.pickedLine": (api, item) => {
    const row = picked(api, item);
    return row ? lineOf(row) : "";
  },
  // What the grip carries: the run, as one of the item that made it, which only that item's run settings take.
  "core.runs.pickedValue": (api, item) => {
    const row = picked(api, item);
    return row ? { kind: runKind(row.value.app), value: JSON.parse(JSON.stringify(row.value)) } : { kind: "text", value: "" };
  },
  // What the Preview beside it shows: the entry, which the Preview draws whole or only what it made.
  "core.runs.pickedPreview": (api, item) => {
    const row = picked(api, item);
    if (!row) return { kind: "text", value: "" };
    return { kind: "core.record", value: JSON.parse(JSON.stringify({ id: rowId(row), name: row.name, value: row.value })) };
  },
};

// ---- the values: a run as the library keeps it, and one of them as a list of runs holds it ---------
const entries = (value) => (Array.isArray(value) ? value.filter((one) => one && one.id != null) : []);
const whenText = (iso) => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleString();
};
export const types = {
  "core.run": {
    defaultValue: (params) => record(params?.default),
    coerce: (value) => record(value),
    groups: { of: (value) => appLabelOf(record(value).app) },
    format: (value) => {
      const one = record(value);
      return [whenText(one.at), one.summary].filter(Boolean).join(" · ");
    },
  },
  // One of them is a run as the library keeps it ({id, name, value}), the value being the `core.run` it made: carried as
  // that value, in the kind of the item that made it.
  "core.execution": {
    portKindOf: (entry) => runKind(record(entry && entry.value).app),
    portRead: (entry) => entry.value,
    defaultValue: () => ({ id: "", name: "", value: {} }),
    coerce: (value) => (isRecord(value) ? value : { id: "", name: "", value: {} }),
    coerceList: entries,
    format: (value) => (value && value.name) || "\u2014",
  },
};

// ---- the entry as the Preview draws it ---------------------------------------------------------
// What the run made: its pictures, videos, sounds and words, each shown as its kind is shown anywhere.
function madeNodes(desc, value, { whole = false, inCard = true } = {}) {
  const { NODES, t, kindNodes } = CORE;
  // The parts are bodies in the card the Preview makes (it is the port of the whole entry, and says what it follows): no
  // card in the card, each saying the same.
  const show = (kind, what, name) => kindNodes({ kind, value: what, port: desc.params?.port || null, api: desc.api, prefix: desc.key, name, compact: true, inCard });
  const images = madeImages(value).filter((made) => !made.video).map((made) => made.src);
  const nodes = [];
  if (images.length === 1) nodes.push(...show("image", images[0], "image"));
  if (images.length > 1) nodes.push(...show("list:picture", images.map((src, index) => ({ id: String(index), value: { src } })), "images"));
  madeImages(value)
    .filter((made) => made.video)
    .forEach((made, index) => nodes.push(...show("video", made.src, `video-${index}-`)));
  madeAudio(value).forEach((src, index) => nodes.push(...show("audio", src, `audio-${index}-`)));
  const texts = textsOf(value);
  const text = texts.length ? texts.join("\n\n") : String(value.output || "");
  if (text) nodes.push(...show("text", text, "text"));
  // The whole view has said how the run stands already.
  if (nodes.length || whole) return nodes;
  const none = value.state && value.state !== "done" ? stateText(value) : t("mu.runs.value.noResults");
  return [NODES.control("made", { control: "readout", text: value.error ? `${none}: ${value.error}` : none, title: t("mu.runs.field.results") })];
}

// The whole entry: how it went, what it was set to, the pictures it was given, and what it made.
function wholeNodes(desc, value) {
  const { NODES, t } = CORE;
  const rows = [];
  const row = (key, label, text) => {
    if (text === "" || text === null || text === undefined) return;
    rows.push(describe({ type: "string", control: "readout", readonly: true, read: () => String(text) }, { api: desc.api, key: `${desc.key}-${key}`, label }));
  };
  const at = new Date(value.at);
  row("state", t("mu.runs.field.state"), stateText(value));
  row("at", t("mu.runs.field.at"), Number.isNaN(at.getTime()) ? "" : at.toLocaleString());
  const seconds = Number(value.seconds);
  if (value.seconds !== null && Number.isFinite(seconds)) row("seconds", t("mu.runs.field.took"), `${seconds} ${t("mu.runs.unit.s")}`);
  row("app", t("mu.runs.field.app"), appLabelOf(value.app) || value.title || value.app);
  row("model", t("mu.runs.field.model"), value.model);
  row("template", t("mu.runs.prop.template"), value.template);
  row("summary", t("mu.runs.field.summary"), value.summary);
  row("error", t("mu.runs.field.error"), value.error);
  // The settings it was run with, named as the item's own properties are. (Where a picture sits in a video
  // is told by the picture, not by a row.)
  const properties = TYPES?.[value.app]?.properties || {};
  const given = [];
  for (const [key, setting] of Object.entries(record(value.run))) {
    if (typeof setting === "string" && /^(data:image|\/api\/blob)/.test(setting)) given.push(setting);
    else if (!/^frame\d*$/.test(key) && properties[key]?.label && ["string", "number", "boolean"].includes(typeof setting)) {
      row(`run-${key}`, t(properties[key].label), typeof setting === "boolean" ? t(setting ? "mu.list.true" : "mu.list.false") : setting);
    }
  }
  const pictures = given.length ? [NODES.control("entry-given", { control: "imagestage", images: given, showSize: false })] : [];
  // What it made is a card of its own at the end: its pager and its buttons are its own, not the entry's.
  const made = madeNodes(desc, value, { whole: true, inCard: true });
  return [NODES.props("entry", rows), ...pictures, ...(made.length ? [NODES.card("results", t("mu.runs.field.results"), made, [], { icon: "images" })] : [])];
}

export const nodes = {
  "runresults": () => (desc) => madeNodes(desc, record(record(desc.property.get()).value)),
  "runrecord": () => (desc) => wholeNodes(desc, record(record(desc.property.get()).value)),
};

// Values from outside every item, carried into the item's properties by its app (shell/sources).
export const sources = {
  "core.runs.off": () => CORE.appSettingValue("historyEnabled") === false,
};

// ---- what it does ------------------------------------------------------------------------------
export const actions = {
  // The picked run, off the list: its entry, and what the server still keeps of it.
  "core.runs.remove": {
    async run({ id }, { api }) {
      const row = everyRun(api).find((entry) => rowId(entry) === id);
      if (!row) return {};
      const run = runsOf().find((one) => one.key === row.value.runId);
      if (run) await forget(api, run);
      if (row.id !== null) await api.store.remove(row.id);
      stale();
      return {};
    },
  },
  // The picked run, stopped: every call of it that is still running.
  "core.runs.cancel": {
    async run({ id }, { api }) {
      const row = everyRun(api).find((entry) => rowId(entry) === id);
      if (row) for (const task of runningTasks(row.value.runId)) await api.tasks.cancel(task.id);
      stale();
      return {};
    },
  },
  // Every run that has ended. What runs now stays.
  "core.runs.clear": {
    ready: (_inputs, { api, t }) => (everyRun(api).some((one) => stateOf(one.value) !== "running") ? [] : [t("mu.runs.value.nothingToClear")]),
    async run(_inputs, { api, confirm }) {
      const ended = everyRun(api).filter((one) => stateOf(one.value) !== "running");
      if (!ended.length) return {};
      const ok = await confirm("mu.runs.prompt.clearHistory", { n: ended.length }, { title: "mu.runs.action.clearHistory", danger: true });
      if (!ok) return {};
      await pruneHistory(api, 0);
      for (const run of runsOf()) if (!run.running) await forget(api, run);
      stale();
      return {};
    },
  },
  // The warning's way out: the setting that switched keeping off, switched on.
  "core.runs.enable": {
    async run(_inputs, { api }) {
      api.app.set("historyEnabled", true);
      return {};
    },
  },
};
