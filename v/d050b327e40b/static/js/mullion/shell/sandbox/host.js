/* The page's side of a sandboxed plugin: what its messages may do (plugins/docsviewer/docs/archive/untrusted-plugins-proposal.md §5).
 *
 * Every message from the worker is the plugin's to write, so every one is checked here: its size,
 * that it is JSON, that it names a job that is running, and, for a call, that the path is one the
 * caller allowed and leads to a function of the `api` it was given. Nothing else of the page is
 * reachable: the host holds the api and the run's tools (write / status / progress), and the plugin
 * can only ask. Pure: `post(text)` is how it talks to the worker, `receive(text)` how it hears it,
 * so Node tests it without a browser (tests/sandbox-host.mjs).
 */

// What a call is answered with once the job that made it is over.
const OVER = "the call's job is over";
const REFUSED_STEPS = new Set(["__proto__", "prototype", "constructor"]);
const isText = (value, max) => typeof value === "string" && value.length <= max;
const isNumber = (value, low, high) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
const isOptions = (value, key) => isPlain(value) && Object.keys(value).every((one) => one === key) && typeof value[key] === "boolean";
// What a drawing may ask of what is over its canvas, with what its arguments must be (§5.8). A cursor
// is a keyword (never url(...)); texts are shown as text, never as markup.
const SURFACE_ASKS = {
  set: (args) => args.length === 1,
  // An action of the control's own parameters (the item's, the plugin's own): run as the drawing asks, with the value it
  // gives with it (plain data, as a `set` is).
  action: (args) => (args.length === 1 || args.length === 2) && isText(args[0], 64),
  tools: (args) => args.length === 2 && typeof args[1] === "boolean" && Array.isArray(args[0]) && args[0].length <= 24 && args[0].every((one) =>
    isPlain(one) && Object.keys(one).length === 5 && isText(one.key, 64) && typeof one.icon === "string" && /^[a-z0-9-]{0,40}$/.test(one.icon) &&
    isText(one.title, 200) && typeof one.hidden === "boolean" && typeof one.active === "boolean"),
  // (`click`: the note is a button; pressed, the drawing is told.)
  note: (args) => args.length === 2 && isText(args[0], 500) && isPlain(args[1]) && Object.keys(args[1]).every((one) => one === "loading" || one === "click") &&
    typeof args[1].loading === "boolean" && typeof args[1].click === "boolean",
  status: (args) => args.length === 2 && isText(args[0], 500) && isOptions(args[1], "error"),
  // A hook of the drawing threw: why.
  failed: (args) => args.length === 1 && typeof args[0] === "string",
  tip: (args) => args.length === 3 && isText(args[0], 200) && isNumber(args[1], -1e5, 1e5) && isNumber(args[2], -1e5, 1e5),
  // Which of the keys it named when it loaded it takes now.
  keys: (args) => args.length === 1 && Array.isArray(args[0]) && args[0].length <= 64 && args[0].every((one) => isText(one, 40)),
  cursor: (args) => args.length === 1 && isText(args[0], 20) && /^[a-z-]*$/.test(args[0]),
  aspect: (args) => args.length === 1 && isNumber(args[0], 0, 100),
  height: (args) => args.length === 1 && isNumber(args[0], 0, 10000),
  hidden: (args) => args.length === 1 && typeof args[0] === "boolean",
  // Whether the browser's own menu opens over the canvas.
  menu: (args) => args.length === 1 && typeof args[0] === "boolean",
  // Swatches and words over the corner (null: none); a swatch's colour is a colour and nothing that could load a file.
  legend: (args) => args.length === 2 && isText(args[1], 300) && (args[0] === null || (Array.isArray(args[0]) && args[0].length <= 64 && args[0].every((one) =>
    isPlain(one) && Object.keys(one).length === 2 && isText(one.text, 200) && isText(one.color, 40) && COLOR.test(one.color)))),
  fullscreen: (args) => args.length === 0,
  // A video the page plays for the drawing and hands its pictures to: [its number, what to do, its address].
  video: (args) => args.length === 3 && Number.isInteger(args[0]) && args[0] >= 0 && VIDEO_ASKS.has(args[1]) && isText(args[2], 24000000),
  // The frames of a moving picture, the page's to decode: [a number of the drawing's, the address].
  frames: (args) => args.length === 2 && Number.isInteger(args[0]) && isText(args[1], 24000000),
  // A sound the page plays for the drawing: [its number, what to do, the address / how loud / whether it loops].
  sound: (args) => args.length === 3 && Number.isInteger(args[0]) && args[0] >= 0 && SOUND_ASKS.has(args[1]) &&
    (args[1] === "load" ? isText(args[2], 24000000) : args[1] === "loop" ? typeof args[2] === "boolean" : args[1] === "volume" ? isNumber(args[2], 0, 1) : args[2] === null),
  // The eyedropper: the drawing says its own colours (it is asked there, and answers), and may start it.
  colorSource: (args) => args.length === 0,
  color: (args) => args.length === 2 && Number.isInteger(args[0]) && (args[1] === null || (isText(args[1], 9) && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(args[1]))),
  eyedrop: (args) => args.length === 2 && args.every((one) => one === null || isNumber(one, -1e5, 1e5)),
  // A picture of what it draws, for a drawing with no api (sandbox.js canvasHooks says which it may have): [its number, address].
  picture: (args) => args.length === 2 && Number.isInteger(args[0]) && isText(args[1], 24000000),
  // The canvas inside its box, in CSS pixels (0, 0: it fills the box).
  size: (args) => args.length === 2 && isNumber(args[0], 0, 8192) && isNumber(args[1], 0, 8192),
};
const COLOR = /^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]*\)|[a-z]{3,20})$/;
const VIDEO_ASKS = new Set(["load", "play", "pause", "drop"]);
const SOUND_ASKS = new Set(["load", "play", "pause", "loop", "volume", "close"]);
// The largest picture a drawing may send (a side, in pixels).
const FRAME_SIDE = 8192;

/** What a sandbox that was closed answers. */
export const closedError = () => Object.assign(new Error("the sandbox was closed"), { said: { key: "mu.plugin.closed" } });
// What the plugin's error says to the person (`said`, { key, args }: a message, as its `status` gives one); an error of no words is one too.
const saidWith = ({ message, said }) => (isPlain(said) && typeof said.key === "string" ? { said: { key: said.key, ...(isPlain(said.args) ? { args: said.args } : {}) } } : message ? {} : { said: { key: "mu.action.notRun" } });
// How long a worker may leave a ping unanswered after a cancel before it is held to be stuck. A worker that only waits (for
// ComfyUI, a file, a timer) answers in a moment, so this is only how long a plugin may work without a pause: what plugins do in one
// go takes a few seconds at the most, several times that on a PC busy with a model. As long as a plugin may take to load.
const ANSWER_WITHIN = 10000;
// It is counted in this many steps, so that a page that was itself held up (or a PC that slept) counts one step, not all of them.
const ANSWER_STEPS = 10;

// What a plugin offers beside what is kept (its exports of these names), by the value type it is for.
const OFFERS = ["suggestions", "presetSources", "explainers"];

const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
// How a conversion is named: the kind it reads and the kind it makes, "<from>><to>" (`list:prompt.tag>text`).
const CONVERSION_KEY = /^[^>\s][^>]*>[^>\s][^>]*$/;

// The function `path` names in `api`, by own properties only; null if it names none.
function resolve(api, path) {
  let at = api;
  for (const step of path) {
    if (typeof step !== "string" || REFUSED_STEPS.has(step) || at === null || (typeof at !== "object" && typeof at !== "function")) return null;
    if (!Object.hasOwn(at, step)) return null;
    at = at[step];
  }
  return typeof at === "function" ? { fn: at } : null;
}
// The object a path leads to (`this` of the call; the path was checked by resolve).
function objectAt(api, path) {
  let at = api;
  for (const step of path) at = at[step];
  return at;
}

/**
 * `allowed(path)`: whether the plugin may call api.<path...> (a function, or a list of "a.b" names).
 * `maxChars`: a longer message from the worker is dropped unread. `loadTimeout`: how long load() waits.
 * `isBitmap(value)`: whether a picture a drawing sent is an ImageBitmap (the one message that is not text;
 * none is taken unless this is given). `onRefresh()`: the plugin asked for the page to be drawn again (a screen's subscription).
 * `types()`: the value types' facts ({ stamp, ... }, registry.typeFacts): sent to the worker before a job whenever the stamp is not the one it
 * has (`api.types` there reads them at once). `declarations()`: the same for what the plugin declares itself (registry.declarationFacts,
 * its `api.declarations`).
 * `onStuck()`: after a cancel of a run (or of a service's call) the worker did not answer for `answerWithin`: its event loop is
 * blocked (askAnswer). Said once; what is done about it is the caller's (lazy.js closes it and starts another when it is used).
 */
// A text this long goes to the worker once, by a number after that; and how much of them it is kept having.
const LONG_FROM = 20000;
const LONGS_KEPT = 64000000;

/** `value` with every long text in it replaced by what `longOf(text)` answers; the value itself where there is none. */
function byNumber(value, longOf) {
  if (typeof value === "string") return value.length >= LONG_FROM ? longOf(value) : value;
  if (!value || typeof value !== "object" || typeof value.toJSON === "function") return value;
  let copy = null;
  if (Array.isArray(value)) {
    for (let at = 0; at < value.length; at += 1) {
      const one = byNumber(value[at], longOf);
      if (one !== value[at]) (copy ||= value.slice())[at] = one;
    }
    return copy || value;
  }
  for (const key of Object.keys(value)) {
    const held = value[key];
    const one = byNumber(held, longOf);
    if (one !== held) (copy ||= { ...value })[key] = one;
  }
  return copy || value;
}

/** The other way: every {"mu:long": id} in a message just read is the text of that number. */
function longsBack(value, texts) {
  if (!value || typeof value !== "object") return value;
  if (Object.hasOwn(value, "mu:long")) return texts.get(value["mu:long"]) ?? null;
  for (const key of Object.keys(value)) value[key] = longsBack(value[key], texts);
  return value;
}

export function createHost({ post, postBitmap = null, allowed, maxChars = 24000000, loadTimeout = 10000, afterAbort = 10000, setTimer = setTimeout, clearTimer = clearTimeout, answerWithin = ANSWER_WITHIN, isBitmap = () => false, onRefresh = null, onStuck = null, types = null, declarations = null }) {
  const toAllow = (given) => (typeof given === "function" ? given : ((names) => (path) => names.has(path.join(".")))(new Set(given || [])));
  const allow = toAllow(allowed);
  const jobs = new Map(); // job -> { tools, yes, no, api }
  // The surfaces its drawings are on: id -> { frame(bitmap), set(value), ask(what, args) }.
  const surfaces = new Map();
  let nextSurface = 1;
  let drawings = [];
  let drawingKeys = {}; // those that take keys: name -> ["ctrl+z", ...]
  // A stopped run may still call for a while: what it does on its signal's abort (stop its ComfyUI job,
  // say) reaches the page then; nothing else of it does -- no writes, status or result. job -> { job, timer }
  // So may a read that has answered with calls of its own under way (it started loading something): one call follows another,
  // and it is held until it has made none for as long.
  const stopping = new Map();
  const reaching = new Map(); // a surface with an api -> the job its calls are made in
  const forget = (jobId) => {
    const one = stopping.get(jobId);
    if (!one) return;
    stopping.delete(jobId);
    clearTimer(one.timer);
  };
  let nextJob = 1;
  let closed = false;
  let closedBy = null; // why it was closed, where its worker was stuck (close)
  // The pings the worker has not answered: [{ n, job }], `job` the first job begun after it (the worker, which takes its messages in
  // order, has not seen that one nor any later). The steps waited since the last answer, and the timer of the next.
  const pings = [];
  let nextPing = 1;
  let steps = 0;
  let step = null;
  let ready = null; // { yes, no } while load() waits
  let readySeen = false;
  let loadAsked = null; // the source, once load() was called before the worker said ready
  let libraries = []; // the library files it takes in, with the source
  let services = {}; // permission -> [function], the services the plugin's module gives
  let readers = []; // the sources the plugin's module gives (its `sources`), by name
  let checking = []; // the actions that say what stands in their way (their `ready`), by name
  let deriving = {}; // the values it works out (its `derived`): name -> whether it takes one back
  let drawn = {}; // the screens it draws (its `screens`): name -> the hooks it gives
  let noded = []; // the controls whose body of nodes it draws (its `nodes`), by id
  let lively = []; // the live providers it gives (its `liveProviders`)
  const said = { surfaces: [], probes: [] }; // the controls it says these of (its `surfaces`, `probes`), by id
  let written = {}; // the controls whose document it writes (its `documents`): id -> the hooks it gives
  let converting = []; // the conversions it gives (its `conversions`), by "<from>><to>"
  let offering = []; // what it offers (its `suggestions`, `presetSources`, `explainers`), [kind, type, label]
  let typed = []; // the hooks of value types it gives (its `types`), [type, hook]
  let typesSent = null; // the stamp of the value types' facts the worker has
  let declarationsSent = null; // the same of what it declares itself
  let wordsSent = null; // the words last sent with a job: the same object again is said by `true`
  // The long texts (a picture as a data URL) the worker has: each crosses once, as {t: "long", id, text}, and stands in a
  // message by its number from then on ({"mu:long": id}, the message saying `long: true`), both ways. An item with a picture
  // is read by every control drawn of it, again at every edit: written out each time, the picture was most of the work.
  // `dropped`: those let go here, kept until the worker has said so too ({t: "dropped"}): it may still have named them.
  const longs = new Map(); // text -> id, the one used longest ago first
  const longTexts = new Map(); // id -> text
  let longChars = 0;
  let nextLong = 1;
  const longOf = (text) => {
    let id = longs.get(text);
    if (id === undefined) {
      id = nextLong++;
      longChars += text.length;
      longTexts.set(id, text);
      post({ t: "long", id, text });
    } else longs.delete(text);
    longs.set(text, id);
    return { "mu:long": id };
  };
  const letLongsGo = () => {
    const gone = [];
    for (const [text, id] of longs) {
      if (longChars <= LONGS_KEPT || longs.size === 1) break;
      longs.delete(text);
      longChars -= text.length;
      gone.push(id);
    }
    if (gone.length) post(JSON.stringify({ t: "drop", ids: gone }));
  };
  // A message as it is sent, its long texts by their numbers.
  const textOf = (message) => {
    const packed = byNumber(message, longOf);
    return JSON.stringify(packed === message ? message : { ...packed, long: true });
  };
  const say = (message) => {
    if (closed) return;
    // (What a worker is made of -- its source, the tables of types and declarations -- is sent once or seldom, as it is.)
    post(["load", "types", "declarations"].includes(message.t) ? JSON.stringify(message) : textOf(message));
    letLongsGo();
  };
  const reply = (call, ok, payload) => {
    // Bytes (a chosen file's, userFiles; an asset's) cross as they are, not as text: only the page posts on this port.
    if (ok && payload instanceof Uint8Array) {
      if (!closed) post({ t: "reply", call, ok: true, value: payload });
      return;
    }
    if (ok && payload && payload.bytes instanceof Uint8Array) {
      if (!closed) post({ t: "reply", call, ok: true, value: { name: String(payload.name), bytes: payload.bytes } });
      return;
    }
    if (closed) return;
    let text;
    try {
      text = textOf(ok ? { t: "reply", call, ok: true, value: payload === undefined ? null : payload } : { t: "reply", call, ok: false, error: String(payload) });
    } catch (error) {
      text = JSON.stringify({ t: "reply", call, ok: false, error: `the answer cannot be sent: ${error.message}` });
    }
    post(text);
    letLongsGo();
  };

  async function call(job, message) {
    const { call: id, path, args } = message;
    if (!Number.isInteger(id)) return;
    if (!Array.isArray(path) || !path.length || !path.every((step) => typeof step === "string")) return reply(id, false, "bad call");
    if (!Array.isArray(args)) return reply(id, false, "bad call");
    // A call a read made is answered after it too, when the read ended by answering (not stopped, not failed): one that
    // started loading something hears of it, and asks for a redraw. So is one a screen made before it was closed. An
    // action's run is over when it is over: what it asked is not told, only that.
    const wanted = () => current(message.job) === job || job.answered || job.open;
    const answer = (ok, payload) => (wanted() ? reply(id, ok, payload) : reply(id, false, OVER));
    // The run's read (prelude's `read`): what one of its inputs holds now, as the page's run reads it.
    if (path.length === 1 && path[0] === "mu:read") {
      if (typeof job.tools.read !== "function" || typeof args[0] !== "string") return reply(id, false, "bad call");
      try {
        const value = await job.tools.read(args[0]);
        answer(true, value);
      } catch (error) {
        answer(false, (error && error.message) || error);
      }
      return;
    }
    // What a screen does to its item (prelude's screenOf): set a property, run an action, say a status; the page's own.
    if (path.length === 1 && path[0] === "mu:screen") {
      const tools = job.tools.screen;
      const what = args[0];
      // (Closed, it may still ask, but does nothing more to its item.)
      if (stopping.has(message.job)) return reply(id, false, OVER);
      if (!tools || typeof tools[what] !== "function" || !["set", "write", "run", "status", "refresh", "redraw", "emit", "checks", "recheck"].includes(what)) return reply(id, false, "bad call");
      try {
        const said = await tools[what](...args.slice(1));
        answer(true, isPlain(said) ? said : null);
      } catch (error) {
        answer(false, (error && error.message) || error);
      }
      return;
    }
    // The run's questions (prelude's `confirm` and `prompt`): the page's, answered true or false, or a text or nothing.
    if (path.length === 1 && (path[0] === "mu:confirm" || path[0] === "mu:prompt")) {
      const kind = path[0].slice(3);
      const question = job.tools[kind];
      if (typeof question !== "function" || typeof args[0] !== "string") return reply(id, false, "bad call");
      try {
        const said = await question(args[0], isPlain(args[1]) ? args[1] : undefined, isPlain(args[2]) ? args[2] : undefined);
        answer(true, kind === "confirm" ? said === true : typeof said === "string" ? said : null);
      } catch (error) {
        answer(false, (error && error.message) || error);
      }
      return;
    }
    if (!(job.allow || allow)(path)) return reply(id, false, `api.${path.join(".")} is not allowed`);
    const found = resolve(job.api, path);
    if (!found) return reply(id, false, `api.${path.join(".")} is not there`);
    // The run's signal it handed (prelude's SIGNAL, as an argument or a field of one): this job's, as in the page.
    const isSignal = (value) => isPlain(value) && Object.keys(value).length === 1 && value["mu:signal"] === true;
    const signalled = args.map((arg) => {
      if (isSignal(arg)) return job.signal;
      if (!isPlain(arg) || !Object.values(arg).some(isSignal)) return arg;
      return Object.fromEntries(Object.entries(arg).map(([key, value]) => [key, isSignal(value) ? job.signal : value]));
    });
    job.calls += 1;
    try {
      const value = await found.fn.apply(objectAt(job.api, path.slice(0, -1)), signalled);
      answer(true, value);
    } catch (error) {
      answer(false, (error && error.message) || error);
    } finally {
      job.calls -= 1;
      if (job.answered) hold(message.job, job);
    }
  }

  const current = (jobId) => jobs.get(jobId) || stopping.get(jobId)?.job;

  // Kept for what it may still call (`stopping`), from now on for `afterAbort`.
  function hold(jobId, job) {
    forget(jobId);
    if (!closed) stopping.set(jobId, { job, timer: setTimer(() => stopping.delete(jobId), afterAbort) });
  }

  function finish(jobId, settle) {
    const job = jobs.get(jobId);
    if (!job) return;
    jobs.delete(jobId);
    job.off();
    settle(job);
  }

  // A drawing's picture: an ImageBitmap of a live surface, no larger than FRAME_SIDE a side, nothing else.
  function receiveFrame(message) {
    const bitmap = isPlain(message) ? message.bitmap : null;
    const handlers = isPlain(message) && message.t === "frame" && Object.keys(message).length === 3 ? surfaces.get(message.id) : null;
    if (!handlers || !isBitmap(bitmap) || !(bitmap.width <= FRAME_SIDE && bitmap.height <= FRAME_SIDE)) {
      if (isBitmap(bitmap)) bitmap.close?.();
      return;
    }
    handlers.frame(bitmap);
  }

  function receive(text) {
    if (closed) return;
    if (text !== null && typeof text === "object") return receiveFrame(text);
    if (typeof text !== "string" || text.length > maxChars) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (!isPlain(message) || typeof message.t !== "string") return;
    if (message.long === true) {
      delete message.long;
      message = longsBack(message, longTexts);
    }
    if (message.t === "dropped") {
      for (const id of Array.isArray(message.ids) ? message.ids : []) if (!longs.has(longTexts.get(id)) || longs.get(longTexts.get(id)) !== id) longTexts.delete(id);
      return;
    }
    if (message.t === "refresh") {
      onRefresh?.();
      return;
    }
    if (message.t === "pong") {
      if (!pings.length || !Number.isInteger(message.n) || message.n < pings[0].n) return;
      while (pings.length && pings[0].n <= message.n) pings.shift();
      steps = 0;
      if (!pings.length) stopAsking();
      return;
    }
    if (message.t === "ready") {
      readySeen = true;
      if (loadAsked !== null) say({ t: "load", source: loadAsked, libraries });
      return;
    }
    if (message.t === "loaded" || message.t === "failed") {
      if (!ready) return;
      const waiting = ready;
      ready = null;
      if (message.t === "loaded" && Array.isArray(message.actions)) {
        drawings = Array.isArray(message.canvases) ? message.canvases.filter((name) => typeof name === "string") : [];
        drawingKeys = Object.fromEntries((Array.isArray(message.canvasKeys) ? message.canvasKeys : [])
          .filter((one) => Array.isArray(one) && drawings.includes(one[0]) && !REFUSED_STEPS.has(one[0]) && Array.isArray(one[1]))
          .map(([name, keys]) => [name, keys.filter((key) => typeof key === "string" && key.length <= 40).slice(0, 40)]));
        readers = Array.isArray(message.sources) ? message.sources.filter((name) => typeof name === "string" && !REFUSED_STEPS.has(name)) : [];
        deriving = {};
        for (const one of Array.isArray(message.derived) ? message.derived : []) {
          if (Array.isArray(one) && typeof one[0] === "string" && !REFUSED_STEPS.has(one[0])) deriving[one[0]] = one[1] === true;
        }
        checking = Array.isArray(message.checks) ? message.checks.filter((name) => typeof name === "string" && !REFUSED_STEPS.has(name)) : [];
        converting = Array.isArray(message.conversions) ? message.conversions.filter((name) => typeof name === "string" && name.length <= 300 && CONVERSION_KEY.test(name)) : [];
        offering = Array.isArray(message.offers) ? message.offers.filter((one) => Array.isArray(one) && one.length === 3 && one.every((name) => typeof name === "string" && name.length <= 300) && OFFERS.includes(one[0]) && one[1] && !REFUSED_STEPS.has(one[1])) : [];
        typed = Array.isArray(message.typed) ? message.typed.filter((one) => Array.isArray(one) && one.length === 2 && one.every((name) => typeof name === "string" && name.length <= 300 && !REFUSED_STEPS.has(name))) : [];
        drawn = {};
        for (const one of Array.isArray(message.screens) ? message.screens : []) {
          if (Array.isArray(one) && typeof one[0] === "string" && !REFUSED_STEPS.has(one[0]) && Array.isArray(one[1])) drawn[one[0]] = one[1].filter((hook) => typeof hook === "string");
        }
        written = {};
        for (const one of Array.isArray(message.documents) ? message.documents : []) {
          if (Array.isArray(one) && typeof one[0] === "string" && !REFUSED_STEPS.has(one[0]) && Array.isArray(one[1])) written[one[0]] = one[1].filter((hook) => typeof hook === "string");
        }
        noded = Array.isArray(message.nodes) ? message.nodes.filter((name) => typeof name === "string" && !REFUSED_STEPS.has(name)) : [];
        for (const kind of Object.keys(said)) said[kind] = Array.isArray(message[kind]) ? message[kind].filter((name) => typeof name === "string" && !REFUSED_STEPS.has(name)) : [];
        lively = Array.isArray(message.live) ? message.live.filter((name) => typeof name === "string" && !REFUSED_STEPS.has(name)) : [];
        services = {};
        if (isPlain(message.services)) {
          for (const [permission, names] of Object.entries(message.services)) {
            if (!REFUSED_STEPS.has(permission) && Array.isArray(names)) services[permission] = names.filter((name) => typeof name === "string" && !REFUSED_STEPS.has(name));
          }
        }
        waiting.yes(message.actions.filter((name) => typeof name === "string"));
      }
      else waiting.no(Object.assign(new Error(`the plugin did not load: ${String(message.message || "")}`), { said: { key: "mu.plugin.notLoaded", args: { error: String(message.message || "") } } }));
      return;
    }
    if (message.t === "surface") {
      const handlers = surfaces.get(message.id);
      const check = Object.hasOwn(SURFACE_ASKS, message.what) ? SURFACE_ASKS[message.what] : null;
      if (!handlers || !check || !Array.isArray(message.args) || !check(message.args)) return;
      if (message.what === "set") handlers.set(message.args[0]);
      else handlers.ask(message.what, message.args);
      return;
    }
    if (stopping.has(message.job)) {
      if (message.t === "call") call(stopping.get(message.job).job, message);
      // (A screen that is closed says so at once, while what was asked of it may still be at work: `openScreen`.)
      else if ((message.t === "done" || message.t === "error") && !stopping.get(message.job).job.open) forget(message.job);
      return;
    }
    const job = jobs.get(message.job);
    if (!job) {
      // Not running (never was, done, or stopped longer ago than afterAbort): dropped. But a call is told so: what waits for
      // it in the worker may be shared with others there (a server asked once for all of them), who would wait for ever.
      if (message.t === "call" && Number.isInteger(message.call)) reply(message.call, false, OVER);
      return;
    }
    switch (message.t) {
      case "call":
        call(job, message);
        return;
      case "write":
        // A write the run's owner refuses (a result it does not declare) ends the run with that,
        // and the worker is told to stop it.
        if (isPlain(message.values)) {
          try {
            job.tools.write?.(message.values);
          } catch (error) {
            say({ t: "abort", job: message.job });
            finish(message.job, (one) => one.no(error));
          }
        }
        return;
      case "status":
        if (typeof message.key === "string") job.tools.status?.(message.key, isPlain(message.args) ? message.args : undefined);
        return;
      case "progress":
        if (typeof message.key === "string") job.tools.progress?.(message.key, isPlain(message.args) ? message.args : undefined, typeof message.on === "string" ? { on: message.on } : {});
        return;
      case "done":
        // A service's answer is kept as it came (null is an answer); an action's null is none.
        finish(message.job, (one) => {
          one.answered = one.reading;
          if (one.answered && one.calls) hold(message.job, one);
          one.yes(message.result === null && !one.served ? undefined : message.result);
        });
        return;
      case "error":
        finish(message.job, (one) => one.no(Object.assign(new Error(String(message.message || "the action failed")), saidWith(message))));
        return;
      default:
    }
  }

  /** Imports the plugin's module in the worker: its action names. `files`: the library files it takes in,
   *  [[key, text], ...] in the order they are made (each before those that import it). */
  function load(source, files = []) {
    if (closed) return Promise.reject(new Error("closed"));
    if (ready || loadAsked !== null) return Promise.reject(new Error("already loading"));
    if (!Array.isArray(files) || !files.every((one) => Array.isArray(one) && one.length === 2 && typeof one[0] === "string" && typeof one[1] === "string")) {
      return Promise.reject(new Error("libraries must be [[key, text], ...]"));
    }
    libraries = files;
    loadAsked = String(source);
    return new Promise((yes, no) => {
      const timer = setTimer(() => {
        if (!ready) return;
        ready = null;
        no(Object.assign(new Error("the plugin did not load in time"), { said: { key: "mu.plugin.slow" } }));
      }, loadTimeout);
      ready = {
        yes: (names) => { clearTimer(timer); yes(names); },
        no: (error) => { clearTimer(timer); no(error); },
      };
      if (readySeen) say({ t: "load", source: loadAsked, libraries });
    });
  }

  /** Runs one action. `api` is what its calls reach (already narrowed to its permissions), `allowed`
   *  (if given) the paths this run may call instead of the host's; `tools` are the run's
   *  write / status / progress / signal, as action-runtime gives them. */
  function run(action, inputs, options = {}) {
    return start({ t: "run", action: String(action), inputs: inputs ?? {}, ...(options.of ? { of: options.of } : {}) }, options);
  }

  /** Asks one action's `ready` what stands in its way, as a job: `api` / `allowed` / `available` the action's, `of` the
   *  item it is of. The lines it answers (none: nothing stands in the way). */
  async function check(action, inputs, options = {}) {
    if (!checking.includes(action)) throw new Error(`the plugin gives no ready for ${action}`);
    const answer = await start({ t: "check", action: String(action), inputs: inputs ?? {}, ...(options.of ? { of: options.of } : {}) }, { ...options, write: undefined, status: undefined, progress: undefined, read: undefined, confirm: undefined, prompt: undefined }, true);
    return Array.isArray(answer) ? answer.filter((one) => typeof one === "string") : [];
  }

  /** Calls one function of a service the plugin gives (plugin-guide.md 10.1), as a job: `args` the declared
   *  arguments (checked by the registry before), `call` the call's number in the page; `api` / `allowed` /
   *  `available` are what the provider was allowed, `signal` stops it, `progress` hears it. Its answer. */
  function serve(permission, name, args, { call, ...options } = {}) {
    if (!(services[permission] || []).includes(name)) return Promise.reject(new Error(`the plugin gives no ${permission} ${name}`));
    const message = { t: "serve", permission: String(permission), name: String(name), args: Array.isArray(args) ? args : [], call: Number.isInteger(call) ? call : null };
    return start(message, { ...options, write: undefined, status: undefined }, true);
  }

  /** Reads one source the plugin gives (its `sources`), as a job: `api` / `allowed` / `available` what the source's
   *  permissions open, `words` its own words for its t. Its answer, kept as it came. */
  function read(name, options = {}) {
    if (!readers.includes(name)) return Promise.reject(new Error(`the plugin gives no source ${name}`));
    return start({ t: "source", name: String(name) }, { ...options, write: undefined, status: undefined, progress: undefined, read: undefined }, true);
  }

  /** Works out a value the plugin's module gives (its `derived`) as a job: `item` { id, type, props } with the props it
   *  is sent, `values` the item's values it is sent, by key, `view` what a list card asks of it; with `write`, its write of `value`. Answers what it
   *  answered ({ value, props, reads, missed } for a read), checked to be that shape. */
  async function derive(name, { item, values = {}, view, write = false, value } = {}, options = {}) {
    if (!Object.hasOwn(deriving, name)) throw new Error(`the plugin works out no ${name}`);
    if (write && !deriving[name]) throw new Error(`${name} takes nothing back`);
    const answer = await start({ t: "derive", name: String(name), item, values, ...(view ? { view } : {}), ...(write ? { write: true, value } : {}) }, { ...options, write: undefined, status: undefined, progress: undefined, read: undefined, confirm: undefined, prompt: undefined }, true);
    if (write) return undefined;
    const names = (list) => Array.isArray(list) && list.every((one) => typeof one === "string");
    if (!isPlain(answer) || !names(answer.props) || !names(answer.reads)) throw new Error(`${name}: not an answer of a derived value`);
    return { value: answer.value, props: answer.props, reads: answer.reads, missed: answer.missed === true };
  }

  /** Asks one of the plugin's conversions (its `conversions`, "<from>><to>") to read `value` as the other kind, as a job: `api` /
   *  `allowed` / `available` what it may call (what every api has: its types), `words` its own words for its t. Its answer, kept as it
   *  came (nothing is null). */
  function convert(key, value, options = {}) {
    if (!converting.includes(key)) return Promise.reject(new Error(`the plugin gives no conversion ${key}`));
    return start({ t: "convert", key: String(key), value: value === undefined ? null : value }, { ...options, write: undefined, status: undefined, progress: undefined, read: undefined, confirm: undefined, prompt: undefined }, true);
  }

  /** Asks what the plugin offers for a value type, as a job: `kind` one of OFFERS, `value` what is asked ({ query } of its
   *  suggestions, a list of values of its explainers), `api` / `allowed` / `available` what it may call, `words` its own words
   *  for its t. Its answer, kept as it came. */
  function offer(kind, type, value, options = {}) {
    if (!offering.some(([one, two]) => one === kind && two === type)) return Promise.reject(new Error(`the plugin gives no ${kind} for ${type}`));
    return start({ t: "offer", kind: String(kind), type: String(type), value: value === undefined ? null : value }, { ...options, write: undefined, status: undefined, progress: undefined, read: undefined, confirm: undefined, prompt: undefined }, true);
  }

  /** Asks one hook of a value type the plugin gives (its `types`), as a job: `payload` what it is told, `api` / `allowed` /
   *  `available` what it may call, `words` its own words for its t. Its answer, kept as it came. */
  function typeHook(type, hook, payload, options = {}) {
    if (!typed.some(([one, two]) => one === type && two === hook)) return Promise.reject(new Error(`the plugin gives no ${hook} of ${type}`));
    return start({ t: "type", type: String(type), hook: String(hook), payload }, { ...options, write: undefined, status: undefined, progress: undefined, read: undefined, confirm: undefined, prompt: undefined }, true);
  }

  /** Opens one screen of the plugin (its `screens`) for an item in a window, as a job that stays open until `signal` aborts:
   *  `api` / `allowed` / `available` what it may call, `screen` { set, run, status } what it may do to the item (the page's),
   *  `init` { item, windowId, values }. Answers { job, ask(op, payload, { words }) }: `ask` is "body" (answers { tree }),
   *  "handle" (a function of the tree called by its number, with args), "mount" or "unmount". With `init.control`, the
   *  body of one of its controls (its `nodes`) instead; with `init.document`, the document of one (its `documents`):
   *  "body" answers { view } (or { same: true }: what it answered last), "event" { value } of the hook it names. With
   *  `init.live`, one of its live providers: "mount" starts it, "update" tells it what is true now, "unmount" lets it go, and
   *  "event" (`more`) is the press of the row's button; `screen` { emit, checks, recheck } is what it asks of the page. */
  function openScreen(name, init, options = {}) {
    const control = init?.control === true;
    const own = init?.document === true;
    if (init?.said ? !said[init.said]?.includes(name) : init?.live === true ? !lively.includes(name) : own ? !Object.hasOwn(written, name) : control ? !noded.includes(name) : !Object.hasOwn(drawn, name)) return Promise.reject(new Error(`the plugin draws no ${name}`));
    let job = 0;
    const kept = start({ t: "screen", op: "open", name: String(name), ...init }, { ...options, write: undefined, progress: undefined, read: undefined, confirm: undefined, prompt: undefined }, true, (id) => { job = id; });
    kept.catch(() => {});
    const ask = (op, payload = {}, { words } = {}) => start({ t: "screen", op, screen: job, ...payload }, { words, signal: undefined }, true);
    return { job, hooks: own ? written[name] : control || init?.said || init?.live === true ? [] : drawn[name], ask };
  }

  // The value types' facts, before a job that may read them, whenever they are not the ones the worker has.
  function sendFacts(read, sent, t) {
    if (typeof read !== "function") return sent;
    let facts;
    try {
      facts = read();
    } catch {
      return sent;
    }
    if (!isPlain(facts) || typeof facts.stamp !== "string" || facts.stamp === sent) return sent;
    say({ t, table: facts });
    return facts.stamp;
  }
  function sendTypes() {
    typesSent = sendFacts(types, typesSent, "types");
    declarationsSent = sendFacts(declarations, declarationsSent, "declarations");
  }

  // Whether the worker still comes to its messages, asked after a cancel: a run that ignores its cancel but waits for something
  // answers, one in an endless loop does not. Each cancel asks anew (the worker may answer one and then stick at the next run).
  function askAnswer() {
    if (closed || typeof onStuck !== "function") return;
    pings.push({ n: nextPing, job: nextJob });
    say({ t: "ping", n: nextPing });
    nextPing += 1;
    if (step === null) {
      steps = 0;
      step = setTimer(waitedStep, answerWithin / ANSWER_STEPS);
    }
  }
  function waitedStep() {
    step = null;
    steps += 1;
    if (steps >= ANSWER_STEPS) onStuck();
    else step = setTimer(waitedStep, answerWithin / ANSWER_STEPS);
  }
  function stopAsking() {
    if (step !== null) clearTimer(step);
    step = null;
  }

  function start(message, { api = {}, allowed: runAllowed, available = [], signal, write, status, progress, read, confirm, prompt, words, screen } = {}, served = false, onJob = null) {
    if (closed) return Promise.reject(closedBy ? lost(closedBy, true) : closedError());
    const jobId = nextJob++;
    // The jobs a person's cancel stops (a screen's signal is its item going, which is none).
    const cancelled = message.t === "run" || message.t === "serve";
    if (onJob) onJob(jobId);
    return new Promise((yes, no) => {
      const onAbort = () => {
        const job = jobs.get(jobId);
        say({ t: "abort", job: jobId });
        finish(jobId, (one) => one.no(Object.assign(new Error("aborted"), { name: "AbortError" })));
        if (job) hold(jobId, job);
        if (cancelled && sent) askAnswer();
      };
      let sent = false;
      const off = () => signal?.removeEventListener?.("abort", onAbort);
      // A read (a source, a derived value, an offer): the only job whose calls are still answered once it has answered.
      const reading = message.t === "source" || message.t === "offer" || (message.t === "derive" && !message.write);
      jobs.set(jobId, { api, allow: runAllowed ? toAllow(runAllowed) : null, tools: { write, status, progress, read, confirm, prompt, screen }, yes, no, off, served, signal, reading, open: message.t === "screen" && message.op === "open", calls: 0 });
      if (signal?.aborted) return onAbort();
      signal?.addEventListener?.("abort", onAbort);
      sendTypes();
      sent = true;
      say({ ...message, job: jobId, available: (Array.isArray(available) ? available : []).map(String), ...(isPlain(words) ? { words: words === wordsSent ? true : words } : {}) });
      if (isPlain(words)) wordsSent = words;
    });
  }

  /** Puts one of the plugin's drawings (`control`, one of its `canvases`) on a surface of the page:
   *  `state` { size, room, params, value, theme } as the page has it; `handlers` { frame(bitmap),
   *  set(value), ask(what, args) } hear its pictures and what it asks (checked here first). `reach`, where its
   *  drawing is given an api: { api, available, allowed }, a job that stays open as long as the surface. The id. */
  function attachSurface(control, state, handlers, reach = null) {
    if (closed || !drawings.includes(control)) return null;
    const id = nextSurface++;
    surfaces.set(id, handlers);
    let job = null;
    if (reach) {
      job = nextJob++;
      jobs.set(job, { api: reach.api, allow: toAllow(reach.allowed), tools: {}, yes() {}, no() {}, off() {}, served: true, calls: 0 });
      reaching.set(id, job);
      sendTypes();
    }
    say({ t: "attach", id, control, state, ...(job !== null ? { job, available: (reach.available || []).map(String) } : {}) });
    return id;
  }
  const toSurface = (t, id, payload) => {
    if (surfaces.has(id)) say({ t, id, ...payload });
  };
  function detachSurface(id) {
    if (!surfaces.delete(id)) return;
    say({ t: "detach", id });
    // What its detach still calls is answered for a while, as a stopped run's is.
    const job = reaching.get(id);
    if (job === undefined) return;
    reaching.delete(id);
    const one = jobs.get(job);
    jobs.delete(job);
    if (one) hold(job, one);
  }

  // The error of a job its worker did not finish because it was stuck: `reason`'s words. `unheard`: the worker had not come to
  // it, so nothing of it was done and it may be asked of another worker as it was.
  const lost = (reason, unheard) => Object.assign(new Error(reason.message), { ...(reason.said ? { said: reason.said } : {}), lost: true, unheard });

  /** Stops hearing the worker: what is waiting fails, later messages are dropped. `reason` (an error): its worker was stuck,
   *  and what is waiting fails with that, `lost`. */
  function close(reason = null) {
    if (closed) return;
    closed = true;
    closedBy = reason;
    stopAsking();
    const unheardFrom = pings.length ? pings[0].job : Infinity;
    for (const id of [...jobs.keys()]) finish(id, (one) => one.no(reason ? lost(reason, id >= unheardFrom) : closedError()));
    for (const id of [...stopping.keys()]) forget(id);
    surfaces.clear();
    if (ready) {
      const waiting = ready;
      ready = null;
      waiting.no(closedError());
    }
  }

  return {
    receive, load, run, serve, read, close, running: () => jobs.size,
    sources: () => [...readers],
    check,
    checks: () => [...checking],
    derive,
    derived: () => ({ ...deriving }),
    convert,
    conversions: () => [...converting],
    offer,
    offers: () => offering.map((one) => [...one]),
    typeHook,
    typed: () => typed.map((one) => [...one]),
    openScreen,
    screens: () => Object.fromEntries(Object.entries(drawn).map(([name, hooks]) => [name, [...hooks]])),
    nodes: () => [...noded],
    surfaces: () => [...said.surfaces],
    probes: () => [...said.probes],
    documents: () => Object.fromEntries(Object.entries(written).map(([name, hooks]) => [name, [...hooks]])),
    live: () => [...lively],
    services: () => Object.fromEntries(Object.entries(services).map(([permission, names]) => [permission, [...names]])),
    drawings: () => [...drawings],
    canvasKeys: () => Object.fromEntries(Object.entries(drawingKeys).map(([name, keys]) => [name, [...keys]])),
    attachSurface,
    surfaceState: (id, state) => toSurface("state", id, { state }),
    surfacePointer: (id, event) => toSurface("pointer", id, { event }),
    surfaceKey: (id, event) => toSurface("key", id, { event }),
    surfaceTool: (id, key) => toSurface("tool", id, { key: String(key) }),
    surfaceNote: (id) => toSurface("note", id, {}),
    // The last picture of a drawing is on the page.
    surfaceShown: (id) => toSurface("shown", id, {}),
    // The eyedropper over a drawing's canvas asks its colour there; the colour it then picked for a drawing that started it.
    surfaceColorAt: (id, n, point) => toSurface("colorAt", id, { n, point }),
    surfacePicked: (id, hex) => toSurface("picked", id, { hex: String(hex) }),
    surfacePicture: (id, n, bitmap = null) => {
      if (!surfaces.has(id) || !postBitmap) return bitmap?.close();
      postBitmap({ t: "picture", id, n, ...(bitmap ? { bitmap } : {}) }, bitmap ? [bitmap] : []);
    },
    // The frames of a moving picture, handed over: `said` { n, times, plays }.
    surfaceFrames: (id, said, bitmaps = []) => {
      if (!surfaces.has(id) || (bitmaps.length && !postBitmap)) return bitmaps.forEach((one) => one.close());
      postBitmap({ t: "frames", id, ...said, bitmaps }, bitmaps);
    },
    // A picture of one of the page's videos, handed over (not as text): `said` { key, event, width, height }.
    surfaceVideo: (id, said, bitmap = null) => {
      if (!surfaces.has(id) || (bitmap && !postBitmap)) return bitmap?.close();
      postBitmap({ t: "video", id, ...said, ...(bitmap ? { bitmap } : {}) }, bitmap ? [bitmap] : []);
    },
    detachSurface,
  };
}
