/* A sandboxed plugin, put together (plugins/docsviewer/docs/archive/untrusted-plugins-proposal.md §3, §5).
 *
 *   page (host.js) --MessageChannel-- worker (prelude.js, then the plugin's module)
 *                         |
 *          a hidden <iframe sandbox="allow-scripts"> with a CSP that lets nothing out:
 *          its only script is RELAY below (the shell's), which makes the worker and hands
 *          it the port. The plugin's code never runs in the frame itself: a busy loop there
 *          stops the page (§3.1).
 *
 * The frame is the page's to make, so render makes it (the slot `frame`: given the frame's
 * document, it answers { post(message, transfer), remove(), isPicture(value) } once the frame has
 * loaded; isPicture says whether a value is an ImageBitmap, the pictures its drawings send).
 */
import { frame, permissionThere, sandboxGrant } from "./deps.js";
import { createHost } from "./host.js";
import { preludeSource } from "./prelude.js";

export const SANDBOX_CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:";

// The frame's one script: from the page, "start" (the worker's text and the port) and "stop".
// A message from anyone but the page that made it is not heard.
const RELAY = `
let worker = null;
onmessage = (event) => {
  if (event.source !== parent) return;
  const message = event.data;
  if (message && message.t === "start" && !worker && event.ports.length === 1) {
    worker = new Worker(URL.createObjectURL(new Blob([message.prelude], { type: "text/javascript" })));
    worker.postMessage(null, [event.ports[0]]);
  } else if (message && message.t === "stop" && worker) {
    worker.terminate();
    worker = null;
  }
};`;

/**
 * The canvas hooks (shell canvas control, `def.canvas`) of one of a sandboxed plugin's drawings (§5.8).
 * The drawing runs in the worker, on a canvas of the worker's own: these carry what changed (size,
 * value, the pointer) to it, and back its pictures (`offscreen`: the control shows them with
 * surface.showFrame) and what it asks of what is over the canvas. Its code runs elsewhere, so the page's `api`
 * cannot go there: `reachOf(surface)`, where given, answers what the drawing's own `api` reaches
 * ({ api, available, allowed }), or null -- then it reaches nothing but its canvas and its value.
 */
// A key press as a drawing names one in its `keys`: "ctrl+z", "ctrl+shift+y". Ctrl stands for the command key too.
export const keyName = (event) => [event.ctrlKey || event.metaKey ? "ctrl" : "", event.altKey ? "alt" : "", event.shiftKey ? "shift" : "", String(event.key || "").toLowerCase()].filter(Boolean).join("+");

export function canvasHooks(host, control, words, reachOf, keys = [], showable = null) {
  const ids = new WeakMap();
  // The item each was attached for: its api is that item's, so another item in the same place attaches anew.
  const items = new WeakMap();
  // The keys each takes now, where its drawing said (surface.setKeys): of those it named, not all.
  const taking = new WeakMap();
  const itemOf = (surface) => (surface.item ? `${surface.item.type}\u0000${surface.item.id}` : "");
  // Its own words (the `t` of a drawing) go with the state only when they are not what the drawing has: the page's language may change.
  const sent = new WeakMap();
  const wordsOf = (surface) => {
    if (typeof words !== "function") return {};
    const now = words();
    const text = JSON.stringify(now);
    if (sent.get(surface) === text) return {};
    sent.set(surface, text);
    return { words: now };
  };
  // A parameter that is an action (a function in the page) goes as a mark, and the drawing's call of it comes back as `ask("action", [name])`.
  const paramsOf = (surface) => Object.fromEntries(Object.entries(surface.params || {}).map(([key, one]) => [key, typeof one === "function" ? { "mu:action": true } : one]));
  const stateOf = (surface) => ({ size: surface.size, room: surface.room, params: paramsOf(surface), value: surface.value ?? null, theme: surface.theme(), gripClick: surface.gripClick !== false, ...wordsOf(surface) });
  const videos = videosOf(host);
  const sounds = soundsOf();
  // The surfaces whose drawing has written something: what they are shown may then be its own words.
  const wrote = new WeakSet();
  // The last press on each surface, a pointer's or a key's: the eyedropper a drawing starts is taken only just after one
  // (it reads colours anywhere on the page).
  const pressed = new WeakMap();
  // The colour asked of a drawing and not yet answered: number -> resolve.
  const asked = new Map();
  let asks = 0;
  const colourOf = (id, point) => new Promise((done) => {
    const n = ++asks;
    asked.set(n, done);
    host.surfaceColorAt(id, n, point);
    // (A drawing that does not answer leaves the colour to the page.)
    setTimeout(() => { if (asked.delete(n)) done(null); }, 500);
  });
  const hooks = {
    offscreen: true,
    attach(surface) {
      items.set(surface, itemOf(surface));
      const reach = reachOf ? reachOf(surface) : null;
      const id = host.attachSurface(control, stateOf(surface), {
        // Said back once the page has had a frame of its own to put it on the screen: an animation waits for it.
        frame: (bitmap) => {
          surface.showFrame(bitmap);
          const next = surface.onSeen || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
          next(() => host.surfaceShown(id));
        },
        set: (value) => {
          wrote.add(surface);
          surface.set(value);
        },
        ask: (what, args) => {
          if (what === "picture") {
            const [n, src] = args;
            const give = (bitmap) => host.surfacePicture(id, n, bitmap);
            if (!surface.loadImage) give(null);
            // (With an api: a picture the worker could not decode, of the item's own reach.)
            else if (reach) reach.api.pictures.check(src).then(() => surface.loadImage(src)).then(give, () => give(null));
            else if (showable?.(src, wrote.has(surface)) && shows(surface, src)) surface.loadImage(src).then(give, () => give(null));
            else give(null);
          } else if (what === "tools") surface.setTools(args[0].map((one) => ({ ...one, run: () => host.surfaceTool(id, one.key) })), { onPicture: args[1] });
          else if (what === "action") {
            const run = surface.params && typeof args[0] === "string" && Object.hasOwn(surface.params, args[0]) ? surface.params[args[0]] : null;
            if (typeof run === "function") {
              wrote.add(surface);
              run(args[1]);
            }
          } else if (what === "note") surface.setNote(args[0], { loading: args[1].loading, onClick: args[1].click ? () => host.surfaceNote(id) : null });
          else if (what === "legend") surface.setLegend(args[0], args[1]);
          else if (what === "fullscreen") surface.toggleFullscreen();
          else if (what === "frames") {
            const [n, src] = args;
            const fail = () => host.surfaceFrames(id, { n, times: [], plays: 0 });
            if (!reach || !surface.loadFrames) return fail();
            reach.api.pictures.check(src).then(() => surface.loadFrames(src)).then(
              ({ frames, plays }) => host.surfaceFrames(id, { n, times: frames.map((one) => one.time), plays }, frames.map((one) => one.picture)),
              fail
            );
          } else if (what === "video") videos.ask(surface, id, args, reach);
          else if (what === "sound") sounds.ask(surface, id, args, reach);
          else if (what === "status") surface.setStatus(args[0], args[1]);
          else if (what === "failed") surface.setStatus(args[0], { error: true, thrown: true });
          else if (what === "tip") surface.setTip(args[0], args[1], args[2]);
          else if (what === "keys") taking.set(surface, new Set(args[0]));
          else if (what === "cursor") surface.setCursor(args[0]);
          else if (what === "aspect") surface.setAspect(args[0]);
          else if (what === "height") surface.setHeight(args[0]);
          else if (what === "hidden") surface.setHidden(args[0]);
          else if (what === "menu") surface.setMenu?.(args[0]);
          else if (what === "size") surface.setCanvasSize?.(args[0], args[1]);
          else if (what === "colorSource") surface.colorSource?.((point) => colourOf(id, point));
          else if (what === "color") {
            const done = asked.get(args[0]);
            if (asked.delete(args[0])) done(args[1]);
          } else if (what === "eyedrop") {
            if (Date.now() - (pressed.get(surface) || 0) < 2000) surface.eyedrop?.((hex) => host.surfacePicked(id, hex), args[0] === null ? null : { x: args[0], y: args[1] });
          }
        },
      }, reach);
      if (id !== null) ids.set(surface, id);
    },
    draw(surface) {
      if (ids.has(surface) && items.get(surface) !== itemOf(surface)) {
        hooks.detach(surface);
        hooks.attach(surface);
        return;
      }
      const id = ids.get(surface);
      if (id !== undefined) host.surfaceState(id, stateOf(surface));
    },
    pointer(surface, event) {
      const id = ids.get(surface);
      if (event.kind === "down") pressed.set(surface, Date.now());
      if (id !== undefined) host.surfacePointer(id, event);
    },
    detach(surface) {
      const id = ids.get(surface);
      if (id === undefined) return;
      ids.delete(surface);
      taking.delete(surface);
      videos.drop(id);
      sounds.drop(id);
      surface.colorSource?.(null);
      host.detachSurface(id);
    },
    // Whether it may stay attached while its window is put aside: not one with a video, which goes on playing.
    rests: (surface) => ids.has(surface) && !videos.any(ids.get(surface)),
    // What a drawing of a worker that is gone had put over and around the canvas, taken away: another worker's drawing begins on
    // it as on a new one.
    clear(surface) {
      surface.setTools([]);
      surface.setNote("");
      surface.setStatus("");
      surface.setLegend(null);
      surface.setTip("");
      surface.setCursor("");
      surface.setHidden(false);
      surface.setAspect(0);
      surface.setHeight(0);
      surface.setMenu?.(true);
      surface.setCanvasSize?.(0, 0);
      surface.colorSource?.(null);
    },
  };
  // Its `key` hook runs in the Worker, too late to say whether it took the press: the keys it names are taken here.
  if (keys.length) {
    hooks.key = (surface, event) => {
      const id = ids.get(surface);
      const name = keyName(event);
      if (id === undefined || !keys.includes(name) || taking.get(surface)?.has(name) === false) return false;
      pressed.set(surface, Date.now());
      host.surfaceKey(id, event);
      return true;
    };
  }
  return hooks;
}

// Whether an address stands in what the page gave a drawing to draw (its value and parameters): a drawing with no api (it
// is over another plugin's item) is handed the pictures of those, and of those only the ones `showable(src, wrote)` allows.
function shows(surface, src) {
  const holds = (value, depth) => value === src || (depth < 8 && Boolean(value) && typeof value === "object" && Object.values(value).some((one) => holds(one, depth + 1)));
  return holds(surface.value, 0) || holds(surface.params, 0);
}

// The videos the page plays for a drawing (its surface.loadVideo), their pictures handed to the Worker as they change.
// An address is one the drawing's api says it may read (`pictures.check`): a drawing with no api plays none.
const PICTURE_GAP = 30; // ms: no more than about 30 pictures a second of each
function videosOf(host) {
  const playing = new Map(); // surface id -> Map(number -> { video, stopped })
  const of = (id) => playing.get(id) || playing.set(id, new Map()).get(id);
  const stop = (one) => {
    one.stopped = true;
    if (!one.video) return;
    one.video.pause();
    one.video.removeAttribute("src");
  };
  const load = async (surface, id, key, src, reach) => {
    const one = { video: null, stopped: false, paused: false, at: -1, last: 0 };
    of(id).set(key, one);
    const say = (event, bitmap) => host.surfaceVideo(id, { key, event, ...(one.video ? { width: one.video.videoWidth, height: one.video.videoHeight } : {}) }, bitmap);
    try {
      await reach.api.pictures.check(src);
    } catch {
      return one.stopped || say("error");
    }
    if (one.stopped) return;
    const pump = (now) => {
      if (one.stopped) return;
      const video = one.video;
      if (video.readyState >= 2 && video.currentTime !== one.at && !one.busy && now - one.last >= PICTURE_GAP) {
        one.at = video.currentTime;
        one.last = now;
        one.busy = true;
        createImageBitmap(video).then(
          (bitmap) => {
            one.busy = false;
            if (one.stopped) return bitmap.close();
            say("frame", bitmap);
          },
          () => { one.busy = false; }
        );
      }
      surface.nextFrame(pump);
    };
    one.video = surface.loadVideo(src, {
      onReady: () => {
        if (one.stopped) return;
        if (one.paused) one.video.pause();
        surface.nextFrame(pump);
      },
      onError: () => { if (!one.stopped) say("error"); },
    });
  };
  return {
    ask(surface, id, [key, what, src], reach) {
      const one = of(id).get(key);
      if (what === "load") {
        if (!one && reach && of(id).size < 32) load(surface, id, key, src, reach);
      } else if (one) {
        if (what === "drop") {
          stop(one);
          of(id).delete(key);
        } else {
          one.paused = what === "pause";
          if (one.video) what === "pause" ? one.video.pause() : one.video.play().catch(() => {});
        }
      }
    },
    any: (id) => Boolean(playing.get(id)?.size),
    drop(id) {
      for (const one of playing.get(id)?.values() || []) stop(one);
      playing.delete(id);
    },
  };
}

// The sounds the page plays for a drawing (its surface.loadSound). As a video's, an address is one the drawing's api says
// it may read: a drawing with no api plays none. What is asked of one before it is loaded is done once it is.
function soundsOf() {
  const playing = new Map(); // surface id -> Map(number -> { sound, asked })
  const of = (id) => playing.get(id) || playing.set(id, new Map()).get(id);
  const apply = (sound, what, value) => {
    if (what === "play") sound.play();
    else if (what === "pause") sound.pause();
    else sound[what] = value;
  };
  return {
    ask(surface, id, [key, what, value], reach) {
      const one = of(id).get(key);
      if (what === "load") {
        if (one || !reach || !surface.loadSound || of(id).size >= 32) return;
        const made = { sound: null, asked: [] };
        of(id).set(key, made);
        reach.api.pictures.check(value).then(() => {
          if (of(id).get(key) !== made) return;
          made.sound = surface.loadSound(value);
          for (const [next, given] of made.asked) apply(made.sound, next, given);
        }, () => {});
      } else if (one) {
        if (what === "close") {
          one.sound?.close();
          of(id).delete(key);
        } else if (one.sound) apply(one.sound, what, value);
        else one.asked.push([what, value]);
      }
    },
    drop(id) {
      for (const one of playing.get(id)?.values() || []) one.sound?.close();
      playing.delete(id);
    },
  };
}

/** The document of a sandbox frame. */
export function sandboxDocument() {
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}"></head><body><script>${RELAY}</script></body></html>`;
}

/**
 * A plugin's module (its source text) loaded in a sandbox of its own. Answers
 * { actions, run(name, inputs, tools), checks, check(name, inputs, { permissions, ctx }) (the actions with a `ready`, and one asked), serve(permission, fn, args, tools), services, read(name, { permissions }), sources,
 * running, close, canvases, canvasHooks(id) }: `services` the functions of each service its module gives, `serve` calls
 * one; `sources` the sources it gives, `read` reads one with the source's permissions; `derived` the values it works
 * out ({ name: whether it takes one back }), `derive(name, { item, values, write?, value? }, { permissions, ctx })` one. `words()`, if given, is the
 * plugin's own words ({key: text}) as the page has them, sent with each run and read for its `t`.
 *
 * What a run's calls reach: given `permissions` (the action's) and `ctx` (the item's, as grantApi
 * takes it), the functions those permissions mark for the sandbox and nothing else (registry
 * sandboxGrant); otherwise the run's own `api`, narrowed by `allowed` (the run's, or the one given
 * here: "comfy.run", or a function of the path). `extra` ({ api, allowed }) is added to what
 * permissions give (a plugin's own files). `wrap(path, fn, ctx)`, if given, is asked for each of those
 * functions ("comfy.run") and answers what is called instead (fn itself, or one that checks first).
 * `libraries`: the library files the script takes in, [[key, text], ...], those imported first
 * (backend/handlers/plugin_libraries.py bundle); the worker makes a module of each.
 * `types()`: the value types' facts (registry.typeFacts), which the worker is sent before a job whenever they have changed (its `api.types`).
 * `declarations()`: the same for what the plugin declares itself (registry.declarationFacts, its `api.declarations`).
 * `conversions` the conversions it gives ("<from>><to>"), `convert(key, value)` one: what it answers is the value read as the other kind.
 * `onStuck()` (host.js): its worker does not answer after a cancel. `close(reason)`: with a reason (an error) what is under way fails
 * with it, and what its runs and service calls had the page do under their signal is stopped, as a cancel stops it.
 * `offers` what it offers beside what is kept, [kind, type, label] (kind: suggestions, presetSources, explainers); `offer(kind, type,
 * value, { permissions })` asks one.
 * `typed` the hooks of value types it gives, [type, hook]; `typeHook(type, hook, payload, { permissions, ctx })` asks one.
 */
export async function createSandbox({ source, libraries = [], allowed, extra, wrap, words, limits, loadTimeout, refresh, types, declarations } = {}, { onStuck = null } = {}) {
  const box = await frame(sandboxDocument());
  const channel = new MessageChannel();
  const host = createHost({ post: (text) => channel.port1.postMessage(text), postBitmap: (message, transfer) => channel.port1.postMessage(message, transfer), allowed, loadTimeout, isBitmap: box.isPicture, onRefresh: refresh, onStuck, types, declarations });
  channel.port1.onmessage = (event) => host.receive(event.data);
  box.post({ t: "start", prelude: preludeSource(limits) }, [channel.port2]);
  let closed = false;
  // The runs and service calls under way: each has a signal of its own, stopped by the caller's and by a close (first told why:
  // host.close settles them before their signal does). Without it, a graph one of them had the page run would go on for nobody.
  const going = new Set();
  const signalled = (signal, work) => {
    const own = new AbortController();
    const stop = () => own.abort();
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
    const over = () => {
      going.delete(own);
      signal?.removeEventListener("abort", stop);
    };
    going.add(own);
    try {
      return work(own.signal).finally(over);
    } catch (error) {
      over();
      throw error;
    }
  };
  const close = (reason = null) => {
    if (closed) return;
    closed = true;
    const under = [...going];
    host.close(reason);
    for (const one of under) one.abort();
    channel.port1.onmessage = null;
    channel.port1.close();
    // Told to stop, then taken away: a worker that does not yield is forced to stop by the
    // browser after a grace period of about 2 s either way (§3.1).
    box.post({ t: "stop" });
    box.remove();
  };
  try {
    const actions = await host.load(source, libraries);
    // What a run's (or a service call's) calls reach, given its permissions and ctx.
    const grant = (permissions, ctx) => {
      // What api.available answers in the worker, at once (plugin-guide.md 10.1): the permissions it asks that are there.
      const available = permissions.filter((one) => permissionThere(one));
      const { api, allowed: granted, absent = [] } = sandboxGrant(permissions, ctx || { windowId: null, itemId: null });
      // The addresses the job is given on its way, one set for all it calls (plugins/sandboxguard.js).
      const received = ctx?.received instanceof Set ? ctx.received : new Set();
      if (wrap) {
        for (const path of granted) {
          const steps = path.split(".");
          const owner = steps.slice(0, -1).reduce((at, step) => at[step], api);
          const last = steps[steps.length - 1];
          const fn = owner[last];
          owner[last] = wrap(path, (...args) => fn.apply(owner, args), { ...ctx, received, permissions });
        }
      }
      for (const [namespace, members] of Object.entries(extra?.api || {})) {
        if (Object.hasOwn(api, namespace)) throw new Error(`sandbox: "${namespace}" is both a permission's and extra`);
        api[namespace] = members;
      }
      // A function of an absent permission is let through to its namespace's refusal (registry sandboxGrant).
      const names = new Set([...granted, ...(extra?.allowed || [])]);
      const allowedPath = (path) => names.has(path.join(".")) || (path.length === 2 && absent.includes(path[0]));
      return { api, available, allowed: allowedPath };
    };
    const run = (name, inputs, { permissions, ctx, signal: given, ...tools } = {}) => signalled(given, (signal) => {
      // `words`: the plugin's own words as the page has them now, for the run's t.
      const said = typeof words === "function" ? words() : undefined;
      if (!permissions) return host.run(name, inputs, { ...tools, signal, words: said });
      return host.run(name, inputs, { ...tools, signal, ...grant(permissions, ctx && { ...ctx, signal }), words: said });
    });
    // What stands in the way of one of its actions (its `ready`): `permissions` the action's, `ctx` the item's.
    const check = (name, inputs, { permissions = [], ctx } = {}) =>
      host.check(name, inputs, { ...grant(permissions, ctx || { windowId: null, itemId: null }), of: { itemId: ctx?.itemId ?? null }, words: typeof words === "function" ? words() : undefined });
    // One read of a source the plugin gives: `permissions` the source's (its declaration's), with no item.
    const read = (name, { permissions = [] } = {}) => host.read(name, { ...grant(permissions, { windowId: null, itemId: null }), words: typeof words === "function" ? words() : undefined });
    // One call of a service the plugin gives (plugin-guide.md 10.1): `permissions` what the plugin was allowed
    // (its calls reach those, as a run's do), `signal` / `progress` / `call` the page's call's.
    const serve = (permission, fn, args, { permissions = [], ctx, signal: given, progress, call } = {}) => signalled(given, (signal) =>
      host.serve(permission, fn, args, { ...grant(permissions, ctx && { ...ctx, signal }), signal, progress, call, words: typeof words === "function" ? words() : undefined }));
    // One working out of a value an item declares (its `derived`): `permissions` the item's, `ctx` the item's.
    const derive = (name, payload, { permissions = [], ctx } = {}) =>
      host.derive(name, payload, { ...grant(permissions, ctx || { windowId: null, itemId: null }), words: typeof words === "function" ? words() : undefined });
    // One screen of an item in a window (its `screens`): open until `signal` aborts. `permissions` / `ctx` the item's, `screen`
    // { set, run, status } what the screen does to the item, `init` { item, windowId, values }. { ask(op, payload) }.
    const screen = (name, init, { permissions = [], ctx, screen: tools, signal } = {}) =>
      host.openScreen(name, init, { ...grant(permissions, ctx || { windowId: null, itemId: null }), screen: tools, signal });
    const asked = (opened) => ({ ...opened, ask: (op, payload) => opened.ask(op, payload, { words: typeof words === "function" ? words() : undefined }) });
    // One reading of a value as another kind (its `conversions`): it may call only what every api has (its types).
    const convert = (key, value) =>
      host.convert(key, value, { ...grant([], { windowId: null, itemId: null }), words: typeof words === "function" ? words() : undefined });
    // What it offers for a value type (its `suggestions`, `presetSources`, `explainers`): `permissions` what the plugin was allowed.
    const offer = (kind, type, value, { permissions = [] } = {}) =>
      host.offer(kind, type, value, { ...grant(permissions, { windowId: null, itemId: null }), words: typeof words === "function" ? words() : undefined });
    // One hook of its value types: `permissions` / `ctx` the item's that holds the value (a node's value reads it), none for a text.
    const typeHook = (type, hook, payload, { permissions = [], ctx } = {}) =>
      host.typeHook(type, hook, payload, { ...grant(permissions, ctx || { windowId: null, itemId: null }), words: typeof words === "function" ? words() : undefined });
    // The hooks of one of its drawings. `permissionsOf(type)`: the permissions of one of the plugin's own item types, else
    // null; a drawing placed in such an item is given its `api`, as the body of a control that extends nodes is.
    const drawingOf = (id, { permissionsOf } = {}) => canvasHooks(host, id, words, permissionsOf && ((surface) => {
      const item = surface.item;
      const permissions = item ? permissionsOf(item.type) : null;
      return permissions ? grant(permissions, { windowId: item.windowId ?? null, itemId: item.id }) : null;
    }), host.canvasKeys()[id], wrap?.showable);
    return { actions, run, checks: host.checks(), check, serve, read, derive, convert, conversions: host.conversions(), offer, offers: host.offers(), typeHook, typed: host.typed(), derived: host.derived(), screen: (...args) => asked(screen(...args)), screens: host.screens(), nodes: host.nodes(), surfaces: host.surfaces(), probes: host.probes(), documents: host.documents(), live: host.live(), sources: host.sources(), services: host.services(), running: host.running, close, canvases: host.drawings(), canvasKeys: host.canvasKeys(), canvasHooks: drawingOf };
  } catch (error) {
    close();
    throw error;
  }
}
