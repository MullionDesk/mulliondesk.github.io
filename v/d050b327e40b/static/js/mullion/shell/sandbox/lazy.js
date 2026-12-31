/* A sandboxed plugin that is started when it is used (plugins/docsviewer/docs/wiki/sandbox.md).
 *
 * createSandbox (sandbox.js) makes the iframe and the Worker and waits for the plugin's script to load; what the
 * script answered when it loaded (its names: actions, sources, derived values, screens, services ...) is what the
 * page needs of the plugin to register it. lazySandbox answers the same object at once from what was remembered of
 * the last load of this version of the plugin, and makes the real sandbox the first time a call needs it. A sandbox
 * that was started is not stopped for being idle, only when its worker is stuck (below).
 *
 *   - no memory (the first load of a version): the sandbox is made and loaded as before, what it answered is kept,
 *     and `settle()` (the plugin loaded, every check passed) writes the memory and closes it. The next use starts it.
 *   - memory: nothing is made. The names are the memory's.
 *   - the first run / serve / read / derive / convert / screen / drawing that is called starts it, once (calls made
 *     meanwhile wait for that start): the sandbox is made, what it answers is held to the memory (the names),
 *     and a difference is a failure -- the memory is dropped, the plugin is `failed` (onFailed), and every later call
 *     is refused with that error until the plugin is read again.
 *
 * A worker that does not answer after a cancel (host.js askAnswer: an endless loop) is closed, it alone, and the next use makes
 * another with the same arguments (so the same guard, grants and CSP). Of what was under way in it:
 *   - what it had not come to yet (it was sent after the ping it did not answer) is asked of the next one, as it was;
 *   - what only reads (ready, a source, a derived value, a conversion, a type's hook, a screen's body) is asked once more;
 *   - what acts (a run, a service's call, a derived value's write, a pressed button) fails with the reason: it may be half done;
 *   - a drawing on the page is attached again, a live row on it started again, and an open screen is opened again (its mount too) when it is next asked.
 * Only a cancel leads here, so what the page asks again by itself closes nothing, however often it sticks.
 *
 * `mayStart()`: whether a read of a derived value or a screen may start it. Before the page has started (the start-up
 * check builds every body) they are not asked: the consumers answer their type's default and remember nothing. A run, a
 * service call or a drawing is somebody's call and starts it whenever it is made.
 */
import { closedError } from "./host.js";

const NAMES = ["actions", "checks", "canvases", "canvasKeys", "sources", "derived", "conversions", "offers", "screens", "nodes", "surfaces", "probes", "documents", "live", "services", "typed"];

const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNames = (value) => Array.isArray(value) && value.every((one) => typeof one === "string");

// Keys in order, so that one answer and another of the same worker compare the same.
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (isPlain(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  return JSON.stringify(value === undefined ? null : value);
}

// What a loaded sandbox answers of the plugin, as data.
export function answersOf(box) {
  const taken = {};
  for (const name of NAMES) taken[name] = JSON.parse(JSON.stringify(box[name]));
  return taken;
}

export function validAnswers(value) {
  return isPlain(value)
    && isNames(value.actions) && isNames(value.checks) && isNames(value.canvases) && isNames(value.sources) && isNames(value.conversions)
    && isNames(value.nodes) && isNames(value.surfaces) && isNames(value.probes) && isNames(value.live) && Array.isArray(value.typed) && value.typed.every(isNames)
    && Array.isArray(value.offers) && value.offers.every((one) => isNames(one) && one.length === 3)
    && isPlain(value.derived) && Object.values(value.derived).every((one) => typeof one === "boolean")
    && isPlain(value.screens) && Object.values(value.screens).every(isNames)
    && isPlain(value.documents) && Object.values(value.documents).every(isNames)
    && isPlain(value.services) && Object.values(value.services).every(isNames)
    && isPlain(value.canvasKeys) && Object.values(value.canvasKeys).every(isNames);
}

// A short hash of a text (cyrb53): a version's name, not a secret.
export function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// The sandbox's own files: what the shell sends the worker and how it reads the worker's answers. A memory is for one of
// these as well as for one version of the plugin.
export const SANDBOX_FILES = ["host.js", "prelude.js", "sandbox.js", "lazy.js"];

/** The version of the sandbox: a hash of its files' texts, `read(name)` giving each. */
export async function sandboxVersion(read, names = SANDBOX_FILES) {
  return hashText((await Promise.all(names.map((name) => read(name)))).join("\u0000"));
}

/**
 * What was remembered of a plugin's last load (the storage plugins.js names, one entry per plugin): { answers } of
 * the version `key` stands for (the plugin's hash and the sandbox's version), or none; `save({ answers })`
 * says whether it could be kept, `drop()` forgets it. Null when there is nowhere to keep it.
 *
 * `shown` is the last answers of the derived values that ask for it (`remember`), for the next page to show until its own
 * sandbox has answered: `get(name)`, `set(name, answer or null, still)` -- `still(name)` says whether one kept is of an item there
 * is yet. Written a while after the last change, not at each; one too big is not kept, and the oldest go where there are too many.
 */
const SHOWN_WAIT = 1000;
const SHOWN_ONE = 32 * 1024;
const SHOWN_ALL = 256 * 1024;
export function sandboxMemory(storage, id, key) {
  if (!storage || typeof key !== "string" || !key) return null;
  const name = `mullion.sandboxMemory:${id}`;
  let found = null;
  try {
    const one = JSON.parse(storage.getItem(name) || "null");
    if (isPlain(one) && one.key === key && validAnswers(one.answers)) found = one;
  } catch {
    found = null;
  }
  let answers = found ? found.answers : null;
  const texts = new Map(isPlain(found?.shown) ? Object.entries(found.shown).map(([one, value]) => [one, JSON.stringify(value)]) : []);
  let timer = null;
  const write = () => {
    clearTimeout(timer);
    timer = null;
    const shown = Object.fromEntries([...texts].map(([one, text]) => [one, JSON.parse(text)]));
    try {
      storage.setItem(name, JSON.stringify({ key, answers, ...(texts.size ? { shown } : {}) }));
      return true;
    } catch {
      return false;
    }
  };
  return {
    answers,
    save(data) {
      answers = data.answers;
      return write();
    },
    shown: {
      get: (one) => (texts.has(one) ? JSON.parse(texts.get(one)) : null),
      set(one, answer, still = () => true) {
        const text = answer ? JSON.stringify(answer) : "";
        const kept = text && text.length <= SHOWN_ONE ? text : "";
        if ((texts.get(one) || "") === kept) return;
        texts.delete(one);
        if (kept) texts.set(one, kept);
        for (const other of [...texts.keys()]) if (other !== one && !still(other)) texts.delete(other);
        let size = 0;
        for (const text of texts.values()) size += text.length;
        for (const [other, text] of [...texts]) {
          if (size <= SHOWN_ALL) break;
          texts.delete(other);
          size -= text.length;
        }
        // (Nothing is kept of a plugin that has not loaded: `save` writes it with the rest.)
        if (answers && timer === null) timer = setTimeout(write, SHOWN_WAIT);
        timer?.unref?.();
      },
    },
    drop() {
      clearTimeout(timer);
      timer = null;
      answers = null;
      texts.clear();
      try {
        storage.removeItem(name);
      } catch {
        // nothing kept, or nowhere to drop it from
      }
    },
  };
}

/**
 * The object createSandbox answers, made at once. `args` are createSandbox's; `create(args)` makes one;
 * `memory` (sandboxMemory's); `onChange(started)` is told when it started (true) or was closed (false); `onFailed(error)`
 * when a start failed; `onStuck()` when its worker was stuck and is being closed: the error what was under way in it fails with
 * (its message, and `said`, a message to be said in the page's language). Besides createSandbox's own: `settle()`, `started()`, `mayStart()`.
 */
export async function lazySandbox(args, { create, memory = null, mayStart = () => true, onChange = () => {}, onFailed = () => {}, onStuck = () => new Error("the plugin's worker did not answer and was closed") } = {}) {
  let real = null;
  let loading = false; // `real` is the one made to load it, to be closed once the plugin has loaded (settle)
  let starting = null;
  let failure = null;
  let closed = false;
  let answers = memory && memory.answers;
  const drawings = new Set(); // what each drawing does when the sandbox it is on is gone
  let whyLost = null;
  // One made, and closed when its worker is stuck: from then on the next use makes another.
  const make = async () => {
    const box = await create(args, {
      onStuck() {
        if (closed || real !== box) return;
        real = null;
        starting = null;
        whyLost = onStuck();
        box.close(whyLost);
        for (const gone of drawings) gone(box);
        onChange(false);
      },
    });
    return box;
  };
  if (!answers) {
    real = await make();
    loading = true;
    answers = answersOf(real);
  }
  const own = JSON.parse(JSON.stringify(answers));

  const differs = (what) => Object.assign(new Error(`the plugin's worker answered differently from what was remembered of its load (${what})`), { said: { key: "mu.plugin.differed" } });
  async function start() {
    let made = null;
    try {
      made = await make();
      if (closed) throw closedError();
      const now = answersOf(made);
      for (const name of NAMES) if (stable(now[name]) !== stable(answers[name])) throw differs(name);
      real = made;
      onChange(true);
      return made;
    } catch (error) {
      if (made) made.close();
      failure = error;
      if (!closed && error && String(error.message).startsWith("the plugin's worker answered differently")) memory?.drop();
      if (!closed) onFailed(error);
      throw error;
    }
  }
  const use = () => {
    if (closed) return Promise.reject(closedError());
    if (failure) return Promise.reject(failure);
    if (real) return Promise.resolve(real);
    if (!starting) starting = start();
    return starting;
  };
  // Whether what failed is to be asked of the next sandbox: its worker was stuck, and it had not come to it, or it `reads` and is
  // asked again for the first time.
  const askAgain = (error, reads) => !closed && Boolean(error && error.lost) && (error.unheard === true || reads);
  const through = (name, reads = () => false) => async (...given) => {
    for (let once = reads(...given); ; ) {
      const box = await use();
      try {
        return await box[name](...given);
      } catch (error) {
        if (!askAgain(error, once)) throw error;
        if (!error.unheard) once = false;
      }
    }
  };
  const always = () => true;

  // A drawing: the page's surface is attached once the sandbox is there, with its state as it is then.
  const canvasHooks = (control, options) => {
    const surfaces = new Map(); // surface -> { gone, on, before }: `on` the hooks of the sandbox it is attached to
    let inner = null; // { box, hooks } of the sandbox there is
    // A drawing that takes keys says so before the sandbox has started (the page makes its canvas one that can have the focus).
    const key = (surface, event) => Boolean(surfaces.get(surface)?.on?.key?.(surface, event));
    const put = (surface, one) => use().then((box) => {
      if (one.gone || one.on) return;
      if (inner?.box !== box) inner = { box, hooks: box.canvasHooks(control, options) };
      if (one.before) inner.hooks.clear?.(surface);
      inner.hooks.attach(surface);
      one.on = inner.hooks;
    }, () => {});
    // Its sandbox is gone: what the page held for it is let go, and the drawing goes on, on the next.
    drawings.add((box) => {
      if (inner?.box !== box) return;
      const was = inner.hooks;
      inner = null;
      for (const [surface, one] of surfaces) {
        if (one.on !== was) continue;
        was.detach(surface);
        one.on = null;
        one.before = true;
        put(surface, one);
      }
    });
    return {
      offscreen: true,
      ...(own.canvasKeys[control]?.length ? { key } : {}),
      attach(surface) {
        const one = { gone: false, on: null, before: false };
        surfaces.set(surface, one);
        put(surface, one);
      },
      draw(surface) {
        surfaces.get(surface)?.on?.draw(surface);
      },
      pointer(surface, event) {
        surfaces.get(surface)?.on?.pointer(surface, event);
      },
      rests: (surface) => Boolean(surfaces.get(surface)?.on?.rests?.(surface)),
      detach(surface) {
        const one = surfaces.get(surface);
        if (!one) return;
        surfaces.delete(surface);
        one.gone = true;
        one.on?.detach(surface);
      },
    };
  };

  // One screen of an item, opened at once and again in each sandbox that takes the place of one that was stuck.
  const screen = (name, init, options) => {
    let at = null; // { box, one, again, mounted, drawn }: the sandbox it is open in
    let mounted = false; // a mount was asked, and no unmount since
    let told; // what a live provider was told last
    const open = (payload) => use().then((box) => {
      if (at?.box === box) return at;
      at = { box, one: box.screen(name, init, options), again: at !== null, mounted: false, drawn: false };
      if (at.again && mounted) {
        at.mounted = true;
        at.one.ask("mount", { values: payload?.values }).catch((error) => {
          if (!error?.lost) console.warn(`${name}: ${(error && error.message) || error}`);
        });
      }
      return at;
    });
    open().catch(() => {});
    if (init?.live) {
      // A row on the page is not asked for at each draw: started again as soon as its sandbox is gone.
      const again = (box) => {
        if (at?.box === box && mounted) open(told).catch(() => {});
      };
      drawings.add(again);
      options?.signal?.addEventListener("abort", () => drawings.delete(again));
    }
    const ask = async (op, payload) => {
      if (op === "mount") mounted = true;
      if (op === "unmount") mounted = false;
      if (op === "mount" || op === "update") told = payload;
      for (let once = op === "body" || op === "mount" || op === "update"; ; ) {
        const before = at;
        // What it would undo went with the sandbox it was done in.
        if (op === "unmount" && before && before.box !== real) return null;
        const now = await open(payload);
        if (op === "mount" && now !== before && now.mounted) return null;
        // A function of a tree is a number of the worker that made the tree: another's may be another function.
        if (op === "handle" && now.again && !now.drawn) throw whyLost;
        try {
          const answer = await now.one.ask(op, payload);
          if (op === "body") now.drawn = true;
          return answer;
        } catch (error) {
          if (op === "handle" || op === "unmount" || !askAgain(error, once)) throw error;
          if (!error.unheard) once = false;
        }
      }
    };
    return { job: 0, hooks: init?.live ? [] : [...((init?.document ? own.documents : own.screens)[name] || [])], ask };
  };

  return {
    actions: own.actions,
    checks: own.checks,
    check: through("check", always),
    canvases: own.canvases,
    canvasKeys: own.canvasKeys,
    sources: own.sources,
    derived: own.derived,
    conversions: own.conversions,
    offers: own.offers,
    offer: through("offer", always),
    typed: own.typed,
    typeHook: through("typeHook", always),
    screens: own.screens,
    nodes: own.nodes,
    surfaces: own.surfaces,
    probes: own.probes,
    documents: own.documents,
    live: own.live,
    services: own.services,
    run: through("run"),
    serve: through("serve"),
    read: through("read", always),
    derive: through("derive", (_name, payload) => !payload?.write),
    convert: through("convert", always),
    screen,
    canvasHooks,
    running: () => (real ? real.running() : 0),
    close() {
      if (closed) return;
      closed = true;
      if (real) real.close();
      real = null;
    },
    // The plugin has loaded and its checks passed: what it answered is remembered, and the sandbox made to load it is
    // closed. Where nothing can be remembered it stays, as it did before sandboxes were started when used.
    settle() {
      if (!loading) return;
      loading = false;
      if (!memory || !memory.save({ answers })) return;
      const made = real;
      real = null;
      made?.close();
      onChange(false);
    },
    // The last answers of its derived values that ask for it (sandboxMemory).
    shown: memory?.shown || null,
    // A plugin that did not load from its memory: forgotten, so the next load takes the answers again.
    forget: () => memory?.drop(),
    started: () => real !== null && !loading,
    failed: () => failure,
    mayStart: () => mayStart() === true,
  };
}
