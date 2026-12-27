/* sources: the values that come from outside every item -- the server's
 * profiles, say -- kept here, asked for when they are wanted and told about
 * when they come (plugins/docsviewer/docs/architecture.md, "ソース").
 *
 * An item never reads a source. A link carries its value into a property, the
 * way a link carries another item's port (ports' syncLinks reads sourceValue).
 * So what is here is only: the last value, when it was asked for, whether an
 * answer is on its way, and what went wrong.
 *
 * A source is asked again when it is read and its value is older than its
 * `refreshMs` (500 ms unless it says), and after any action (an action is what
 * changes the world a source reads; items says so with its `change` event).
 * An action that comes while it is being asked leaves it stale: the answer is
 * told even when it is the same as before, so that what shows it reads again.
 * What shows a source is known by the name noted as it is read (nameOf, items'
 * noteRead): another answer draws those windows and no other (render refreshAll
 * `{ reads }`).
 * Nothing is asked before startSources: the start-up check builds every body
 * and must not send a request for each. */

let SOURCES = {};
let grantApi = () => ({});
let defaultFor = () => undefined;
// The t a plugin's source reader is handed (its own words), said through presentation's slot.
let t = (key) => key;
let emit = () => {};
let noteRead = () => {};
let readsDuring = (fn) => [fn(), []];

export function connect({ registry, values, items, say, emit: emitter, on }) {
  ({ SOURCES, grantApi } = registry);
  ({ defaultFor } = values);
  ({ noteRead = noteRead, readsDuring = readsDuring } = items || {});
  t = (key, args) => say(args ? { key, args } : { key });
  emit = emitter;
  on("items", "change", (change) => {
    if (change && change.cause === "action") staleSources();
  });
}

// The name a source is noted under where it is read.
const nameOf = (name) => `source|${name}`;

// This source is another now: what read it is to be drawn again. With it, what shows a source an action made stale and
// nothing has read since: the action may have changed that one too, and only a read asks it (sourceValue).
function tell(name) {
  const stale = [...states].filter(([, state]) => state.stale).map(([other]) => other);
  emit("change", { sources: [name], reads: [...new Set([name, ...stale])].map(nameOf) });
}

const DEFAULT_REFRESH_MS = 500;
// name -> { value, has, at, pending, stale, problem }
const states = new Map();
let started = false;

const stateOf = (name) => {
  if (!states.has(name)) states.set(name, { value: undefined, has: false, at: 0, pending: null, stale: true, problem: "", reads: [] });
  return states.get(name);
};

// What a source gives as a property spec: its type, and for a list what it holds.
export function sourceInfo(name) {
  const def = SOURCES[name];
  if (!def) return null;
  return { name, label: def.label || "", spec: { type: def.type, ...(def.each ? { each: def.each } : {}) }, source: def.source };
}

// What went wrong the last time it was asked: a message ({ key }) or the error's own text ("" when nothing did).
export function sourceProblem(name) {
  noteRead(nameOf(name), { shown: started });
  return states.get(name)?.problem || "";
}

// Every source asked again the next time it is read.
export function staleSources() {
  for (const state of states.values()) state.stale = true;
}

// Whether the page has started: what asks the plugins' sandboxes for a value or a screen (a worker started because a body
// was built) waits for it, as the sources do.
export function sourcesStarted() {
  return started;
}

// From now on a source read is a source asked (boot, once the page has started).
export function startSources() {
  started = true;
  // Everything drawn before now showed defaults: a redraw of every window (no `reads`) reads, and so asks, what is shown. Always,
  // not only for the sources read so far -- a property that names a source reads it only when drawn.
  emit("change", { sources: [...states.keys()] });
}

function ask(name, def, state) {
  state.stale = false;
  state.at = Date.now();
  const api = grantApi({ permissions: def.permissions || [] }, { windowId: null, itemId: null });
  // Whether it reads something it had not read for the answer before: what shows it holds none of those names yet.
  let more = false;
  const pending = Promise.resolve()
    .then(() => {
      // What it reads (an item, the whole list of them, whether a plugin is started): what shows the source reads it too, so a
      // change of one draws that, and it is asked again by that.
      const [answer, seen] = readsDuring(() => def.read(api, { t, refresh: () => tell(name) }));
      const before = state.reads;
      state.reads = [...seen];
      more = state.reads.some((one) => !before.includes(one));
      return answer;
    })
    .then(
      (value) => {
        const changed = !state.has || JSON.stringify(value) !== JSON.stringify(state.value);
        state.value = value;
        state.has = true;
        state.problem = "";
        return changed;
      },
      (error) => {
        // The value it had stays: a server that did not answer once has not taken the profiles away.
        // What went wrong, as a message (said where it is shown).
        const problem = (error && error.status === 404 ? { key: "mu.status.serverOld" } : error?.said || { key: "mu.status.loadFailed", args: { error: (error && error.message) || String(error) } });
        const changed = JSON.stringify(problem) !== JSON.stringify(state.problem);
        state.problem = problem;
        return changed;
      }
    )
    .then((changed) => {
      if (state.pending === pending) state.pending = null;
      // Stale again already: this answer may be from before the action, and only a read asks again.
      if (changed || more || state.stale) tell(name);
    });
  state.pending = pending;
}

// The value a source has now: its last answer, or its type's default before
// there is one. Reading it asks again when it is old.
export function sourceValue(name) {
  const def = SOURCES[name];
  if (!def) return undefined;
  // What is drawn with it is drawn again when its plugin asks for that (build/reads.js): it is then asked for anew.
  if (def.source) noteRead(`plugin|${def.source}`);
  // (Read where nothing notes it, before the start: then every window is drawn anyway.)
  noteRead(nameOf(name), { shown: started });
  const state = stateOf(name);
  for (const one of state.reads) noteRead(one);
  const refreshMs = typeof def.refreshMs === "number" ? def.refreshMs : DEFAULT_REFRESH_MS;
  if (started && !state.pending && (state.stale || Date.now() - state.at > refreshMs)) ask(name, def, state);
  return state.has ? state.value : defaultFor(sourceInfo(name).spec);
}
