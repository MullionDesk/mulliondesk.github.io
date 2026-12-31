/* The worker's side of a sandboxed plugin (plugins/docsviewer/docs/archive/untrusted-plugins-proposal.md §3.2, §5).
 *
 * `prelude` is never called here: its source is the first thing a sandboxed worker runs
 * (preludeSource), before any of the plugin's code exists. It has two jobs and only two:
 *
 *   - keep the port to the page out of the plugin's reach (a closure, and every function it
 *     calls on the port or on an event taken before the plugin can replace it), and
 *   - send through that port only within limits.
 *
 * Everything else -- what a message means, whether a call is allowed, whether a job is live --
 * is the host's to check (host.js). The plugin runs in the same realm as this code and can
 * replace anything it reaches, so nothing the plugin can see is trusted: a plugin that breaks
 * its own runtime only breaks itself.
 *
 * Messages are JSON text both ways, but for the pictures of its drawings ({t: "frame"}, an
 * ImageBitmap, transferred). The plugin's module is imported from its source text once the port
 * has come ({t: "load"}); it exports `actions` like any plugin (plugin-guide §7.2):
 * `run(inputs, { api, signal, write, status, progress })`, and `cancel()` is not offered (the
 * host aborts the signal; what the plugin does on abort is its own). An action may also give `ready(inputs, { itemId, api, t })`,
 * what stands in the way of it (lines of its own words): asked as {t: "check"}, answered like a run, later (the page keeps the answer). It may export `canvases`
 * (§5.8): the hooks of its controls that extend the shell's canvas. They draw here, on a canvas of
 * the worker's own the size of the page's; what is drawn goes to the page as a picture once a draw
 * (or a nextFrame callback) returns or when `surface.show()` asks, and what is over the canvas is asked by message.
 *
 * The libraries it takes in (plugin-guide.md 10.1) come with its source, file by file, each before those that
 * import it, their imports written as "mu-lib:<plugin>/<file>" by the server: each is made a module of its own
 * here and every name of it, in the files after it and in the source, is replaced by that module's address.
 * `api.available(permission)` answers at once from what the page sent with the run.
 *
 * It may export `services` (plugin-guide.md 10.1): { "<permission>": { <function>(...args, { api, signal,
 * progress, call, t }) } }, the services its services/<name>.json declare. Their names go to the page with
 * "loaded"; a call comes as {t: "serve"} and is answered like a run (done / error, progress, its own calls).
 *
 * It may export `sources` (wiki/untrusted-plugins.md 書けるもの): { "<script>": (api, { t }) => value }, what its
 * sources/*.json name as `script`. Their names go with "loaded"; a read comes as {t: "source"} and is answered like a
 * run. It may export `derived` too (アイテム工場の決めたことの4): read as {t: "derive"} with the props and values the
 * page sent, answered { value, props, reads, missed } (see derive). It may export `screens` too (決めたことの5): a screen is a job that stays open, its body and handlers asked of it ({t: "screen"}, see openScreen); and `nodes`, the bodies of its controls that extend nodes, asked the same way with `control: true` (see descOf); and `documents`, the markup of its controls that extend document, with `document: true` (see addDocuments). The `t` of a run or a read says the plugin's own words as the page sent them with it ({t: "run" | "source", words}).
 *
 * `api.types` is the one member of every api that is not a call: the value types' facts, sent as a table before the first job and
 * again when a type is registered or the language is changed ({t: "types"}), read at once (typesFacade, below); its coerce, format,
 * defaultValue and convert are calls to the page like any other. `api.declarations` is what the plugin declares itself, sent the same way
 * ({t: "declarations"}) and read at once: item(type) -> one of its item types' { label, properties } (null for any other),
 * contributed(point) -> what it added to an extension point. It may export `conversions` (wiki/untrusted-plugins.md 書けるもの):
 * { "<from kind>><to kind>": (value, { api, t }) => value }, how one kind of port is read as another. Their names go with "loaded"; the
 * page asks as {t: "convert"} and keeps the answers by value. And `types`: { "<value type>": { layerText?, format?, layerLabel?, layerValue? } },
 * the hooks its types' json leaves to the Worker (build/declared-hooks.js) -- (value, { api, t }) => text for the two that write a
 * value, (node, { nodes, item, api, t }) => value for a node's. Asked as {t: "type"}, only of values its own items hold.
 *
 * It may export what it offers beside what is kept, by the value type it is for (build/build.js registerSandboxedOffers):
 * `suggestions` { "<preset type>": { label, find({ query }, tools) } }, `presetSources` { "<preset type>": { label, list(tools) } } and
 * `explainers` { "<value type>": (values, tools) => a text (or none) for each }, tools { api, t, refresh }. Their names and labels go with
 * "loaded"; each is asked as {t: "offer"} and the page remembers the answers until the plugin asks for a redraw.
 */
/**
 * `api.types` in a worker, apart from its three functions: the value types' facts, read at once from the table the page sent
 * ({t: "types"}, registry.typeFacts: types, kinds, labels, items, words). It is a function of its own, written without anything
 * of this file's, because the worker is given its text (preludeSource) -- and a test calls it here. `ask(name)` makes the
 * function of that name that asks the page (coerce, format, defaultValue, convert: functions stay on the page and answer as data).
 *
 *   names()  has(name)  get(name) -> facts | null  all() -> { <id>: facts }  ancestors(name)  isA(name, ancestor)
 *   ofKind(kind) -> the facts of the type a port kind is of (a `stash` first, then a `port`, then the type of that name) | null
 *   label(kind) -> what a kind is called, as the page's kindLabel says it (a list of it, a property ID, a family's)
 *   defaultOf(name) -> the facts' `default` (a copy) | undefined          coerce / format / defaultValue / convert -> a promise
 *
 * What it gives is the table's own objects: read, not written.
 */
export function typesFacade(table, ask) {
  "use strict";
  const given = (name) => (table && typeof table === "object" && table[name] && typeof table[name] === "object" ? table[name] : {});
  const types = given("types");
  const kinds = given("kinds");
  const labels = given("labels");
  const items = given("items");
  const words = given("words");
  const has = (name) => typeof name === "string" && Object.hasOwn(types, name);
  const get = (name) => (has(name) ? types[name] : null);
  const ancestors = (name) => (has(name) && Array.isArray(types[name].ancestors) ? [...types[name].ancestors] : []);
  const ofKind = (kind) => (typeof kind === "string" && Object.hasOwn(kinds, kind) && has(kinds[kind]) ? types[kinds[kind]] : null);
  const said = (template, name) => (typeof template === "string" ? template.split("{name}").join(name) : name);
  const label = (kind) => {
    if (typeof kind !== "string" || !kind) return "";
    if (kind.startsWith("propertyid:")) return said(words.propertyidOf, label(kind.slice("propertyid:".length)));
    if (kind.startsWith("list:")) {
      const element = kind.slice("list:".length);
      // A list of pictures is named by the image; any other by its element type's own label, else by the element's kind.
      const own = element !== "picture" && Object.hasOwn(labels, element) ? labels[element] : null;
      return said(words.listOf, own || label(element === "picture" ? "image" : element));
    }
    const id = Object.hasOwn(kinds, kind) ? kinds[kind] : null;
    if (id !== null && Object.hasOwn(labels, id)) return labels[id];
    const of = kind.includes(":") ? kind.slice(kind.indexOf(":") + 1) : null;
    return of !== null && Object.hasOwn(items, of) ? items[of] : kind;
  };
  return {
    names: () => Object.keys(types),
    has,
    get,
    all: () => types,
    ancestors,
    isA: (name, ancestor) => has(name) && (name === ancestor || ancestors(name).includes(ancestor)),
    ofKind,
    label,
    defaultOf: (name) => (has(name) && Object.hasOwn(types[name], "default") ? JSON.parse(JSON.stringify(types[name].default)) : undefined),
    coerce: ask("coerce"),
    format: ask("format"),
    defaultValue: ask("defaultValue"),
    convert: ask("convert"),
  };
}

export function prelude(limits, makeTypes) {
  "use strict";
  const { maxChars, perSecond, charsPerSecond, framesPerSecond } = limits;
  const callOf = (fn) => Function.prototype.call.bind(fn);
  const getterOf = (proto, name) => callOf(Object.getOwnPropertyDescriptor(proto, name).get);
  const setterOf = (proto, name) => callOf(Object.getOwnPropertyDescriptor(proto, name).set);
  const now = callOf(Performance.prototype.now).bind(null, performance);
  const portPost = callOf(MessagePort.prototype.postMessage);
  const setPortHandler = setterOf(MessagePort.prototype, "onmessage");
  const stop = callOf(Event.prototype.stopImmediatePropagation);
  const cancel = callOf(Event.prototype.preventDefault);
  const portsOf = getterOf(MessageEvent.prototype, "ports");
  const dataOf = getterOf(MessageEvent.prototype, "data");
  const listen = callOf(EventTarget.prototype.addEventListener).bind(null, self);
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  const makeBlob = (text) => new Blob([text], { type: "text/javascript" });
  const Offscreen = OffscreenCanvas;
  const bitmapOf = createImageBitmap;
  const decodeBase64 = atob;
  const Bytes = Uint8Array;
  const Picture = Blob;
  const later = setTimeout;
  const unlater = clearTimeout;
  const blobUrl = URL.createObjectURL;
  const hasOwn = Object.prototype.hasOwnProperty;
  // How the server writes a library file's name in what imports it (backend/handlers/plugin_libraries.py KEPT).
  const KEPT = "mu-lib:";

  let port = null;
  let windowStart = -Infinity;
  let count = 0;
  let chars = 0;
  const send = (text, counted = true) => {
    if (port === null || typeof text !== "string" || text.length > maxChars) return false;
    const t = now();
    if (t - windowStart >= 1000) {
      windowStart = t;
      count = 0;
      chars = 0;
    }
    if ((counted && count >= perSecond) || chars + text.length > charsPerSecond) return false;
    if (counted) count += 1;
    chars += text.length;
    portPost(port, text);
    return true;
  };
  // What the page asked is always answered: an answer dropped would leave what waits for it (an action, a value) waiting
  // for good. There is one for each question, so they are as many as the page asks and are not counted among the
  // messages; where the characters are used up, it is sent once there is room.
  const held = [];
  const sendHeld = () => {
    while (held.length && send(held[0], false)) held.shift();
    if (held.length) later(sendHeld, 100);
  };
  // A call (of the api, a read) that finds no room waits its turn, in the order it was made: a run of many short steps is
  // slowed, not broken. One too long to ever be sent is refused at once, and so is one behind MOST_WAITING others.
  const MOST_WAITING = 1000;
  const waiting = [];
  const sendWaiting = () => {
    while (waiting.length && send(waiting[0])) waiting.shift();
    if (waiting.length) later(sendWaiting, 50);
  };
  const callOut = (text) => {
    if (port === null || text.length > maxChars || waiting.length >= MOST_WAITING) return false;
    waiting.push(text);
    if (waiting.length === 1) sendWaiting();
    return true;
  };
  const answer = (text, job) => {
    if (text.length > maxChars) text = stringify({ t: "error", job, message: "the answer is too long to send" });
    held.push(text);
    if (held.length === 1) sendHeld();
    return true;
  };
  // A drawing's picture, transferred: its own limit, so a busy animation cannot crowd out the rest.
  let frameStart = -Infinity;
  let frames = 0;
  const sendFrame = (id, bitmap) => {
    const t = now();
    if (t - frameStart >= 1000) {
      frameStart = t;
      frames = 0;
    }
    if (port === null || frames >= framesPerSecond) return bitmap.close();
    frames += 1;
    portPost(port, { t: "frame", id, bitmap }, [bitmap]);
    return true;
  };
  // The long texts the page has sent ({t: "long"}, host.js), by their numbers and the other way: one of them in an answer goes
  // back as its number.
  const longTexts = new Map();
  const longs = new Map();
  const mostLong = { least: Infinity };
  const byNumber = (value) => {
    if (typeof value === "string") {
      const id = value.length >= mostLong.least ? longs.get(value) : undefined;
      return id === undefined ? value : { "mu:long": id };
    }
    if (!value || typeof value !== "object" || typeof value.toJSON === "function") return value;
    let copy = null;
    for (const key of Object.keys(value)) {
      const one = byNumber(value[key]);
      if (one !== value[key]) (copy ||= Array.isArray(value) ? value.slice() : { ...value })[key] = one;
    }
    return copy || value;
  };
  const longsBack = (value) => {
    if (!value || typeof value !== "object") return value;
    if (hasOwn.call(value, "mu:long")) return longTexts.get(value["mu:long"]) ?? null;
    for (const key of Object.keys(value)) value[key] = longsBack(value[key]);
    return value;
  };
  // Said to the host; a message the limits refuse is dropped, an answer (`answer`) is not.
  const say = (message) => {
    let text;
    try {
      const packed = longs.size ? byNumber(message) : message;
      text = stringify(packed === message ? message : { ...packed, long: true });
    } catch (error) {
      message = { t: "error", job: message.job, message: `not sendable: ${error && error.message}` };
      text = stringify(message);
    }
    if (message.t === "call") return callOut(text);
    return message.t === "done" || message.t === "error" ? answer(text, message.job) : send(text);
  };

  // The plugin's side of a run.
  let actions = null;
  const jobs = new Map(); // job -> AbortController
  const calls = new Map(); // call -> { yes, no }
  let nextCall = 1;
  // The run's own signal, handed to a call (`api.voicevox.synthesize(request, { signal })`, as in the page), cannot
  // cross: it goes as SIGNAL, as an argument or a field of one, and the host puts the run's signal in its place.
  const SIGNAL = { "mu:signal": true };
  const withSignal = (job, args) => {
    const own = jobs.get(job)?.signal;
    if (!own) return args;
    return args.map((arg) => {
      if (arg === own) return SIGNAL;
      if (!arg || typeof arg !== "object" || Array.isArray(arg) || !Object.values(arg).includes(own)) return arg;
      return Object.fromEntries(Object.entries(arg).map(([key, value]) => [key, value === own ? SIGNAL : value]));
    });
  };
  // The value types' facts the page sent last (typesFacade reads them), and the api.types made of them for each api made.
  let typesTable = {};
  // What the plugin declares itself, as the page sent it last (api.declarations).
  let declaredTable = {};
  const entryOf = (name, key, none) => {
    const table = declaredTable && declaredTable[name];
    return table && typeof key === "string" && hasOwn.call(table, key) ? table[key] : none;
  };
  const declarations = Object.freeze({
    item: (type) => entryOf("items", type, null),
    contributed: (point) => entryOf("contributed", point, []),
  });
  // A source or derived read that started loading something asks for the page to be drawn again when it has it.
  const askRedraw = () => say({ t: "refresh" });
  const apiFor = (job, path, available) => {
    let types = null;
    let typesOf = null;
    return new Proxy(function () {}, {
      get: (_target, name) => {
        if (typeof name !== "string" || name === "then") return undefined;
        if (!path.length && name === "available") return (permission) => available.has(permission);
        // Its facts at once, the table as it is when it is read; coerce, format, defaultValue and convert are the page's calls.
        if (!path.length && name === "types") {
          if (typesOf !== typesTable) {
            typesOf = typesTable;
            types = makeTypes(typesTable, (fn) => apiFor(job, ["types", fn], available));
          }
          return types;
        }
        if (!path.length && name === "declarations") return declarations;
        return apiFor(job, [...path, name], available);
      },
      apply: (_target, _this, args) =>
        new Promise((yes, no) => {
          const call = nextCall++;
          calls.set(call, { yes, no });
          if (!say({ t: "call", job, call, path, args: withSignal(job, args) })) {
            calls.delete(call);
            no(new Error("the call was not sent (limits)"));
          }
        }),
    });
  };
  const availableOf = (available) => new Set(Array.isArray(available) ? available.map(String) : []);
  // Its own words, as the page has them now ({key: text}, sent with each run): t(key, vars) as the page's t.
  const textOf = (words) => (key, vars) => {
    const template = words && typeof words === "object" && typeof words[key] === "string" ? words[key] : String(key);
    return vars && typeof vars === "object" ? template.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name]))) : template;
  };
  const run = async (job, name, inputs, available, words, of) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const action = actions && hasOwn.call(actions, name) ? actions[name] : null;
      if (!action || typeof action.run !== "function") throw new Error(`no action "${name}"`);
      const result = await action.run(inputs, {
        // The item the run is of, and whether it is one taken up again (when it began, and its number).
        ...(of && typeof of === "object" ? { itemId: of.itemId ?? null, resumed: of.resumed === true, startedAt: Number(of.startedAt) || 0, runId: String(of.runId || "") } : {}),
        api: apiFor(job, [], availableOf(available)),
        signal: controller.signal,
        t: textOf(words),
        // What a property holds now (another run, or Clear, may have changed it while this one waited): asked of the
        // page, so it answers later -- `await read(key)`, where the page's read answers at once.
        read: (key) => apiFor(job, ["mu:read"], new Set())(String(key)),
        // A question put to the person under the pressed button (the page's confirm): answered later, true or false.
        confirm: (...args) => apiFor(job, ["mu:confirm"], new Set())(...args),
        // A text asked for the same way (the page's prompt): the text typed, or null.
        prompt: (...args) => apiFor(job, ["mu:prompt"], new Set())(...args),
        write: (values) => say({ t: "write", job, values }),
        status: (key, args) => say({ t: "status", job, key, args }),
        progress: (key, args, options) => say({ t: "progress", job, key, args, on: options && options.on }),
      });
      say({ t: "done", job, result: result === undefined ? null : result });
    } catch (error) {
      // An error may say itself what the person is told (`said`, { key, args }): the page then puts nothing before it.
      say({ t: "error", job, message: String((error && error.message) || error), ...(error && error.said ? { said: error.said } : {}) });
    } finally {
      jobs.delete(job);
    }
  };
  // What stands in the way of an action (its `ready`): the lines it answers, awaited.
  const check = async (job, name, inputs, available, words, of) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const action = actions && hasOwn.call(actions, name) ? actions[name] : null;
      if (!action || typeof action.ready !== "function") throw new Error(`no ready for "${name}"`);
      const result = await action.ready(inputs, { itemId: (of && of.itemId) ?? null, api: apiFor(job, [], availableOf(available)), t: textOf(words) });
      say({ t: "done", job, result: Array.isArray(result) ? result.filter(Boolean).map(String) : [] });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  // One call of a service it gives (plugin-guide.md 10.1): its function, with the declared arguments the page
  // checked, then { api, signal, progress, call } -- the api of what it was allowed, the signal stopping when the
  // action that called stops, progress said on that action's status line, the call's number in the page.
  let services = {};
  const serve = async (job, permission, name, args, call, available, words) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const given = hasOwn.call(services, permission) ? services[permission] : null;
      const fn = given && hasOwn.call(given, name) ? given[name] : null;
      if (typeof fn !== "function") throw new Error(`no service ${permission} ${name}`);
      const result = await fn.apply(given, [...(Array.isArray(args) ? args : []), {
        api: apiFor(job, [], availableOf(available)),
        t: textOf(words),
        signal: controller.signal,
        progress: (key, values) => say({ t: "progress", job, key, args: values }),
        call,
      }]);
      say({ t: "done", job, result: result === undefined ? null : result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  // One read of a source it gives (its `sources`, wiki/untrusted-plugins.md 書けるもの): the function with
  // { api, t } as in the page -- the api of the source's permissions, t its own words the page sent with the read.
  // One working out of a value an item declares (its `derived`, wiki/untrusted-plugins.md 書けるもの): the
  // function with the item and { t, read } as in the page, but only the props and values the page sent (those it read
  // the last time). What it reads is said back with its answer, and whether it read one it was not sent (`missed`):
  // then the page asks again with it. `write` (a value it takes back): its write, with the props sent.
  let derived = {};
  const derive = async (job, message) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const fn = hasOwn.call(derived, message.name) ? derived[message.name] : null;
      const reader = typeof fn === "function" ? fn : fn && typeof fn.read === "function" ? fn.read : null;
      if (!reader) throw new Error(`no derived "${message.name}"`);
      const given = message.item && message.item.props && typeof message.item.props === "object" ? message.item.props : {};
      const values = message.values && typeof message.values === "object" ? message.values : {};
      const usedProps = new Set();
      const usedReads = new Set();
      let missed = false;
      const props = new Proxy({}, {
        get: (_target, key) => {
          if (typeof key !== "string") return undefined;
          usedProps.add(key);
          if (!hasOwn.call(given, key)) missed = true;
          return hasOwn.call(given, key) ? given[key] : undefined;
        },
      });
      const item = { id: String(message.item && message.item.id), type: String(message.item && message.item.type), props };
      const api = apiFor(job, [], availableOf(message.available));
      let result;
      if (message.write) {
        if (!fn || typeof fn.write !== "function") throw new Error(`derived "${message.name}" takes nothing back`);
        await fn.write(api, message.value, { ...item, props: given });
        result = null;
      } else {
        const read = (key) => {
          key = String(key);
          usedReads.add(key);
          if (!hasOwn.call(values, key)) missed = true;
          return hasOwn.call(values, key) ? values[key] : undefined;
        };
        const view = message.view && typeof message.view === "object" ? message.view : undefined;
        const value = await reader(api, item, { t: textOf(message.words), read, view, refresh: askRedraw });
        result = { value: value === undefined ? null : value, props: [...usedProps], reads: [...usedReads], missed };
      }
      say({ t: "done", job, result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  // The screens it gives (its `screens`, wiki/untrusted-plugins.md 書けるもの): each factory is called once, with
  // a `fw` whose NODES, describe and row only note what they were called with (a marker the page makes the real node
  // from), so what a body returns is data. A function in it becomes a name (`{"mu:fn": n}`; a `read` is called now and
  // its value sent), and the page calls it by name when it is pressed. One screen of an item in a window is one job that
  // stays open (its api is that job's); its body, mount and the handlers are asked of it as jobs of their own.
  let screens = {};
  const screenDrawings = new Map(); // screen name -> what its factory made
  // The bodies of its controls that extend nodes (its `nodes`): control -> (desc) => nodes, asked as a screen's body is.
  const controlDrawings = new Map();
  // Each factory of `table` is called once, with the fw whose nodes are markers.
  const addScreens = (table) => {
    for (const name of Object.keys(table)) {
      if (typeof table[name] !== "function") continue;
      const drawing = table[name](fw);
      if (!drawing || typeof drawing.body !== "function") throw new Error(`screens.${name}: expected { body, ... }`);
      screenDrawings.set(name, drawing);
    }
  };
  const addControls = (table) => {
    for (const name of Object.keys(table)) {
      if (typeof table[name] !== "function") continue;
      const answer = table[name](fw);
      if (typeof answer !== "function") throw new Error(`nodes.${name}: a nodes factory answers (desc) => nodes`);
      controlDrawings.set(name, { body: answer });
    }
  };
  // What it says of an item for a control drawn by whoever places it (its `surfaces` and `probes`): kind -> control ->
  // (desc) => data, asked as a control's body is (`{t: "screen", said}`).
  const saidDrawings = { surfaces: new Map(), probes: new Map() };
  const addSaid = (kind, table) => {
    saidDrawings[kind].clear();
    for (const name of Object.keys(table)) {
      if (typeof table[name] !== "function") continue;
      const answer = table[name](fw);
      if (typeof answer !== "function") throw new Error(`${kind}.${name}: a factory answers (desc) => what it says`);
      saidDrawings[kind].set(name, { body: answer });
    }
  };
  // The documents of its controls that extend document (its `documents`): control -> { view, open?, peek?, pick? }. `view`
  // is the body asked of it, its markup a string the page cleans before it shows it; the others are what happened on it.
  const DOCUMENT_HOOKS = ["view", "open", "peek", "pick", "resize", "watch"];
  const documentDrawings = new Map();
  const addDocuments = (table) => {
    for (const name of Object.keys(table)) {
      if (typeof table[name] !== "function") continue;
      const hooks = table[name](fw);
      if (!hooks || typeof hooks.view !== "function" || !Object.keys(hooks).every((key) => DOCUMENT_HOOKS.includes(key) && typeof hooks[key] === "function")) {
        throw new Error(`documents.${name}: expected { view } and, of a sandboxed plugin, no more than open, peek, pick, resize and watch`);
      }
      documentDrawings.set(name, hooks);
    }
  };
  // What says the state of a row of the shell's (its `liveProviders`, one to each control of its that extends livestatus):
  // (fw, desc, emit) => { update?, dispose? }. `emit(row)` is what the row shows now (render/view.js paintStatusRow).
  const liveBuilds = new Map();
  const addLive = (table) => {
    for (const name of Object.keys(table)) if (typeof table[name] === "function") liveBuilds.set(name, table[name]);
  };
  const opened = new Map(); // the open job -> the state of that screen
  let wordsNow = {};
  let wordsHeld = {}; // the last sent with a job (fromHost)
  const NODE = "mu:node";
  const marker = (path) => (...args) => ({ [NODE]: path, args });
  const fw = {
    core: {
      NODES: new Proxy({}, { get: (_target, name) => (typeof name === "string" ? marker(["NODES", name]) : undefined) }),
      row: marker(["row"]),
      buttonRow: marker(["buttonRow"]),
      // One of the item's own property rows: made in the page.
      ownRow: marker(["ownRow"]),
      // The address of a part of a port, as the page makes it (ports/links.js portAt): for a tree, and for a call that takes one.
      portAt: (port, ...steps) => {
        if (!port || !port.item) return null;
        const path = (Array.isArray(port.path) ? port.path : []).filter((one) => typeof one === "string" && one);
        return { item: port.item, key: port.key, path: [...path, ...steps.map(String)] };
      },
      // The nodes of a value's kind card: put in a list of nodes, where the page draws them (several) there.
      kindNodes: marker(["kindNodes"]),
      // The row of a setting its item type declares: made in the page, which reads and writes it.
      settingRow: marker(["settingRow"]),
      // How the drawn item's presets are opened (title bar, chain): put among a body's nodes.
      itemPresets: marker(["itemPresets"]),
      t: (key, vars) => textOf(wordsNow)(key, vars),
      refreshAll: () => say({ t: "refresh" }),
    },
    describe: marker(["describe"]),
    // The shell's keeper over a result, opened at the press (build/screen-sandbox.js keeperOf): for a card's `onPresets`.
    keeper: marker(["keeper"]),
  };
  const encode = (value, key, table) => {
    if (typeof value === "function") {
      if (key === "api") return { "mu:api": true };
      if (key === "read") {
        const read = value();
        if (read && typeof read.then === "function") throw new Error("a read of a screen answers at once");
        return { "mu:value": read === undefined ? null : encode(read, "", table) };
      }
      const id = table.size + 1;
      table.set(id, value);
      if (key === "write") return { "mu:fn": id, skip: 1 };
      // The page reads what these answer (a preset kept from the item, what stops a button), so it is sent back.
      return key === "presetValue" || key === "problems" ? { "mu:fn": id, gives: 1 } : { "mu:fn": id };
    }
    if (Array.isArray(value)) return value.map((one) => encode(one, "", table));
    if (value && typeof value === "object") {
      if (hasOwn.call(value, NODE)) return { [NODE]: value[NODE], args: value.args.map((one) => encode(one, "", table)) };
      return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, encode(one, name, table)]));
    }
    return value;
  };
  const screenOf = (state) => {
    const ask = (what, ...args) => apiFor(state.job, ["mu:screen"], new Set())(what, ...args);
    return {
      item: state.item,
      get props() { return state.values; },
      api: apiFor(state.job, [], state.available),
      permissions: state.permissions,
      ctx: { windowId: state.windowId, refresh: () => ask("refresh"), status: (text) => ask("status", String(text)) },
      read: (key) => state.values[key],
      set: (key, value) => ask("set", String(key), value),
      run: (action, payload) => ask("run", String(action), payload),
    };
  };
  // What a control's body is handed (its `desc`): the values the page sent last, and what it writes and says.
  const descOf = (state) => {
    const ask = (what, ...args) => apiFor(state.job, ["mu:screen"], new Set())(what, ...args);
    return {
      item: state.item,
      api: apiFor(state.job, [], state.available),
      // The item its calls are of: its own, or the one that holds the value it is drawn over in another's (a Preview's).
      get of() { return String(state.values.of || state.item.id); },
      get params() { return state.values.params || {}; },
      get key() { return state.values.key; },
      get label() { return state.values.label; },
      get readonly() { return state.values.readonly === true; },
      // The program a row of connected software is about (a `probes` hook).
      get service() { return state.values.service; },
      // The value it draws (where the control is placed on one): read, and written back.
      property: { get: () => state.values.value, set: (value) => ask("write", value === undefined ? null : value) },
      set: (arg, value) => ask("set", String(arg), value),
      // Said late (the job closed meanwhile), it is said to nobody.
      status: (text) => ask("status", String(text)).catch(() => {}),
    };
  };
  // What a live provider is handed (its `desc`): the row's parameters, the item it stands in (its values only where it is one of
  // the plugin's own), what the running action says of the program (`saying`), and what the item's controls check of it.
  const liveDescOf = (state) => {
    const ask = (what, ...args) => apiFor(state.job, ["mu:screen"], new Set())(what, ...args);
    return {
      item: state.item,
      windowId: state.windowId,
      api: apiFor(state.job, [], state.available),
      get params() { return state.values.params || {}; },
      get saying() { return String(state.values.saying || ""); },
      // Whether the item's controls check anything, and what they found (null for nothing): asked for as long as the item is
      // there, the row shown or not.
      get asks() { return opened.has(state.job) && state.values.asks === true; },
      async checks() {
        const found = this.asks ? await ask("checks") : null;
        return found && Array.isArray(found.checks) ? found.checks : null;
      },
      async recheck() {
        if (this.asks) await ask("recheck");
      },
    };
  };
  const endLive = (state) => {
    const made = state.made;
    state.made = null;
    if (made && typeof made.dispose === "function") made.dispose();
  };
  // Told what is true now: started the first time, and after it was let go.
  const tellLive = (state) => {
    if (state.item.props && state.values.values) state.item.props = state.values.values;
    if (state.made) {
      if (typeof state.made.update === "function") state.made.update(state.screen);
      return;
    }
    const emit = (row) => {
      if (!state.made && !state.starting) return;
      const { onMore, ...rest } = row && typeof row === "object" ? row : {};
      state.more = typeof onMore === "function" ? onMore : null;
      apiFor(state.job, ["mu:screen"], new Set())("emit", { ...rest, more: state.more !== null }).catch(() => {});
    };
    state.starting = true;
    try {
      state.made = state.drawing(fw, state.screen, emit) || {};
    } finally {
      state.starting = false;
    }
  };
  const openScreen = (job, message) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const own = message.document === true;
      const live = message.live === true;
      const said = Object.hasOwn(saidDrawings, message.said) ? message.said : "";
      const control = own || message.control === true || Boolean(said);
      const drawing = (live ? liveBuilds : own ? documentDrawings : said ? saidDrawings[said] : control ? controlDrawings : screenDrawings).get(String(message.name));
      if (!drawing) throw new Error(`no ${live ? "live provider" : control ? "control" : "screen"} "${message.name}"`);
      const state = { job, drawing, control, own, live, said, made: null, starting: false, more: null, item: { id: String(message.item && message.item.id), type: String(message.item && message.item.type), props: {} }, values: {}, windowId: message.windowId, available: availableOf(message.available), permissions: [], tables: new Map() };
      if (message.values && typeof message.values === "object") state.values = message.values;
      state.screen = live ? liveDescOf(state) : control ? descOf(state) : screenOf(state);
      opened.set(job, state);
      controller.signal.addEventListener("abort", () => {
        opened.delete(job);
        if (live) {
          try {
            endLive(state);
          } catch {
            // it is let go all the same
          }
        }
        say({ t: "done", job, result: null });
        jobs.delete(job);
      });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
      jobs.delete(job);
    }
  };
  const askScreen = async (job, message) => {
    jobs.set(job, new AbortController());
    try {
      const state = opened.get(message.screen);
      if (!state) throw new Error("the screen is not open");
      wordsNow = message.words && typeof message.words === "object" ? message.words : wordsNow;
      if (message.values && typeof message.values === "object") {
        state.values = message.values;
        // A control is told its parameters, not the item's values.
        if (!state.control && !state.live) state.item.props = message.values;
      }
      let result = null;
      if (state.live) {
        if (message.op === "mount" || message.op === "update") tellLive(state);
        else if (message.op === "unmount") endLive(state);
        else if (message.op === "event" && message.hook === "more") await state.more?.();
        else throw new Error(`no live provider op "${message.op}"`);
      } else if (state.own) {
        if (message.op === "body") {
          // What it said last is not said again: a document may be long, and it is asked for at every draw.
          const view = (await state.drawing.view(state.screen)) || {};
          const { html = "", ...rest } = view;
          const text = stringify(rest);
          const kept = state.html === html;
          result = kept && text === state.sent ? { same: true } : kept ? { view: rest, kept: true } : { view };
          state.sent = text;
          state.html = html;
          // It says by itself when it is to be drawn again (`watch(desc, redraw)`, asked once it has been drawn, and what it
          // answers called when its place is gone): this document alone is, where refreshAll draws the page.
          if (typeof state.drawing.watch === "function" && !state.watching) {
            state.watching = true;
            const redraw = () => {
              if (opened.has(state.job)) apiFor(state.job, ["mu:screen"], new Set())("redraw").catch(() => {});
            };
            const unwatch = state.drawing.watch(state.screen, redraw);
            if (typeof unwatch === "function") jobs.get(state.job)?.signal.addEventListener("abort", () => unwatch());
          }
        } else if (message.op === "event" && ["open", "peek", "pick", "resize"].includes(message.hook) && typeof state.drawing[message.hook] === "function") {
          const value = await state.drawing[message.hook](...(Array.isArray(message.args) ? message.args : []), state.screen);
          result = { value: value === undefined ? null : value };
        } else throw new Error(`no document op "${message.op}"`);
      } else if (message.op === "body") {
        const answer = await state.drawing.body(state.screen);
        const table = new Map();
        const tree = encode(state.said ? answer ?? null : Array.isArray(answer) ? answer : [], "", table);
        // The functions of each drawing under the number the page gave it: the page may still show one before this, and says
        // which it can still be pressed from (`keep`). The others are let go, with the values they hold.
        const keep = Array.isArray(message.keep) ? message.keep : [];
        for (const draw of [...state.tables.keys()]) if (!keep.includes(draw)) state.tables.delete(draw);
        state.tables.set(message.draw, table);
        result = { tree };
      } else if (message.op === "handle") {
        // (Of the drawing it was pressed in: the same number is another row's function in another.)
        const fn = state.tables.get(message.draw)?.get(Number(message.id));
        if (typeof fn !== "function") throw new Error("that button is not there any more");
        const value = await fn(...(Array.isArray(message.args) ? message.args : []));
        // (Only where the page reads what is answered: a press may return what cannot be sent.)
        if (message.give === true) result = { value: value === undefined ? null : JSON.parse(JSON.stringify(value)) };
      } else if (message.op === "mount" || message.op === "unmount") {
        if (typeof state.drawing[message.op] === "function") await state.drawing[message.op](state.screen);
      } else throw new Error(`no screen op "${message.op}"`);
      say({ t: "done", job, result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  let sources = {};
  // One reading of a value of one kind as another (its `conversions`, wiki/untrusted-plugins.md 書けるもの): the function of
  // "<from>><to>" with the value and { api, t } -- the api with nothing but what every api has (its types), t its own words.
  // What it answers is the value (nothing is null).
  let conversions = {};
  // The hooks of its value types: type -> hook -> function.
  let typeHooks = {};
  const TYPE_HOOKS = ["layerText", "format", "layerLabel", "layerValue", "presetPreview"];
  // (A method a type's json leaves to the Worker is "method:<name>" to the page: `types.<type>.methods.<name>`.)
  const methodsOf = (one) => (one.methods && typeof one.methods === "object" ? one.methods : {});
  const hookOf = (type, name) => {
    const one = hasOwn.call(typeHooks, type) ? typeHooks[type] : null;
    if (!one) return null;
    if (name.startsWith("method:")) {
      const methods = methodsOf(one);
      return hasOwn.call(methods, name.slice(7)) && typeof methods[name.slice(7)] === "function" ? methods[name.slice(7)] : null;
    }
    return TYPE_HOOKS.includes(name) && hasOwn.call(one, name) && typeof one[name] === "function" ? one[name] : null;
  };
  const hooksOf = (type) => [...TYPE_HOOKS, ...Object.keys(methodsOf(typeHooks[type] || {})).map((name) => `method:${name}`)].filter((name) => hookOf(type, name));
  const typeHook = async (job, message) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const fn = hookOf(message.type, message.hook);
      if (!fn) throw new Error(`no ${message.hook} of ${message.type}`);
      const given = message.payload && typeof message.payload === "object" ? message.payload : {};
      const tools = { api: apiFor(job, [], availableOf(message.available)), t: textOf(message.words) };
      const result = message.hook === "layerValue"
        ? await fn(given.node, { ...tools, nodes: () => given.nodes, item: given.item })
        : await fn(given.value, tools);
      say({ t: "done", job, result: result === undefined ? null : result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  const convert = async (job, key, value, available, words) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const fn = hasOwn.call(conversions, key) ? conversions[key] : null;
      if (typeof fn !== "function") throw new Error(`no conversion "${key}"`);
      const result = await fn(value, { api: apiFor(job, [], availableOf(available)), t: textOf(words) });
      say({ t: "done", job, result: result === undefined ? null : result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  // What it offers beside what is kept (its `suggestions`, `presetSources`, `explainers`): asked with what the page's own are.
  let offers = {};
  const offerOf = (kind, type) => {
    const table = hasOwn.call(offers, kind) ? offers[kind] : null;
    const given = table && hasOwn.call(table, type) ? table[type] : null;
    const fn = kind === "suggestions" ? given && given.find : kind === "presetSources" ? given && given.list : given;
    return typeof fn === "function" ? { fn, given } : null;
  };
  const offer = async (job, message) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const one = offerOf(message.kind, message.type);
      if (!one) throw new Error(`no ${message.kind} for "${message.type}"`);
      const tools = { api: apiFor(job, [], availableOf(message.available)), t: textOf(message.words), refresh: askRedraw };
      const result = await (message.kind === "presetSources" ? one.fn.call(one.given, tools) : one.fn.call(one.given, message.value, tools));
      say({ t: "done", job, result: result === undefined ? null : result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  const readSource = async (job, name, available, words) => {
    const controller = new AbortController();
    jobs.set(job, controller);
    try {
      const fn = hasOwn.call(sources, name) ? sources[name] : null;
      if (typeof fn !== "function") throw new Error(`no source "${name}"`);
      const result = await fn(apiFor(job, [], availableOf(available)), { t: textOf(words), refresh: askRedraw });
      say({ t: "done", job, result: result === undefined ? null : result });
    } catch (error) {
      say({ t: "error", job, message: String((error && error.message) || error) });
    } finally {
      jobs.delete(job);
    }
  };
  // The plugin's drawings (its `canvases`) and the surfaces they are on: id -> { hooks, surface, tools, ... }.
  let canvases = {};
  const surfaces = new Map();
  const tell = (id, what, args) => say({ t: "surface", id, what, args });
  // What is drawn is sent once the hook that drew returns (a copy: the canvas keeps what is on it).
  const show = (entry) => {
    if (entry.showing || !surfaces.has(entry.id)) return;
    entry.showing = true;
    // On its way until the page says it has shown it (`shown`), or it turns out not to be sent.
    entry.unshown += 1;
    const lost = () => shown(entry);
    later(() => {
      entry.showing = false;
      if (!surfaces.has(entry.id)) return;
      bitmapOf(entry.surface.canvas).then((bitmap) => {
        if (!surfaces.has(entry.id)) return bitmap.close();
        if (sendFrame(entry.id, bitmap) !== true) lost();
      }, lost);
    }, 0);
  };
  // One picture less on its way: with none left, the animation frames held for that run.
  const shown = (entry) => {
    entry.unshown = Math.max(0, entry.unshown - 1);
    if (entry.unshown) return;
    for (const [n, run] of entry.waiting) {
      unlater(entry.frames.get(n));
      entry.frames.set(n, later(run, 0));
    }
    entry.waiting.clear();
  };
  const hook = (entry, name, ...args) => {
    const fn = entry.hooks[name];
    if (typeof fn !== "function") return;
    try {
      fn(entry.surface, ...args);
    } catch (error) {
      tell(entry.id, "failed", [String((error && error.message) || error)]);
    }
  };
  const draw = (entry) => {
    hook(entry, "draw");
    show(entry);
  };
  const fitTo = (entry, state) => {
    const surface = entry.surface;
    if (state.size) {
      const { width, height, ratio } = state.size;
      const w = Math.max(1, Math.min(8192, Math.round(width * ratio)));
      const h = Math.max(1, Math.min(8192, Math.round(height * ratio)));
      if (surface.canvas.width !== w) surface.canvas.width = w;
      if (surface.canvas.height !== h) surface.canvas.height = h;
      surface.size = state.size;
    }
    if (state.room) surface.room = state.room;
    // An action of the page (a mark) is a function that asks the page to run it.
    if ("params" in state) surface.params = Object.fromEntries(Object.entries(state.params || {}).map(([key, one]) => [key, one && typeof one === "object" && one["mu:action"] === true ? (payload) => tell(entry.id, "action", payload === undefined ? [key] : [key, payload]) : one]));
    if ("value" in state) surface.value = state.value;
    if (state.theme) entry.theme = state.theme;
    if ("gripClick" in state) surface.gripClick = state.gripClick;
    if (state.words && typeof state.words === "object") entry.words = state.words;
  };
  // The WebGL context of its canvas lost: its `lost` hook (renewCanvas gives a fresh canvas to start again on).
  const hearLoss = (entry) => {
    const canvas = entry.surface.canvas;
    canvas.addEventListener?.("webglcontextlost", (event) => {
      event.preventDefault();
      if (surfaces.get(entry.id) !== entry || entry.surface.canvas !== canvas) return;
      hook(entry, "lost");
      show(entry);
    });
  };
  // A picture of one of its videos (the page's `video` message).
  const onVideo = (entry, message) => {
    const one = entry.videos.get(message.key);
    if (!one) return message.bitmap?.close?.();
    if (message.event === "error") return one.onError?.(one.video);
    if (message.event !== "frame" || !message.bitmap) return;
    const video = one.video;
    const first = !video.readyState;
    video.frame?.close();
    video.frame = message.bitmap;
    video.videoWidth = message.width;
    video.videoHeight = message.height;
    video.readyState = 4;
    if (first) one.onReady?.(video);
  };
  const attach = (message) => {
    const id = message.id;
    const hooks = typeof message.control === "string" && hasOwn.call(canvases, message.control) ? canvases[message.control] : null;
    if (!hooks || typeof id !== "number" || surfaces.has(id)) return;
    const entry = { id, hooks, drawing: 0, showing: false, tools: new Map(), theme: {}, frames: new Map(), nextFrame: 1, noteClick: null, videos: new Map(), nextVideo: 0, nextSound: 0, unshown: 0, waiting: new Map() };
    entry.surface = {
      canvas: new Offscreen(1, 1),
      size: { width: 0, height: 0, ratio: 1 },
      room: { width: 0, height: 0 },
      params: {},
      value: undefined,
      theme: () => ({ ...entry.theme }),
      // The plugin's own words, as the page has them (sent with the state; its language as it is then).
      t: (key, vars) => textOf(entry.words)(key, vars),
      set: (value) => tell(id, "set", [value === undefined ? null : value]),
      requestDraw: () => {
        if (entry.drawing || !surfaces.has(id)) return;
        entry.drawing = later(() => {
          entry.drawing = 0;
          if (surfaces.has(id)) draw(entry);
        }, 16);
      },
      // What is on the canvas now is sent to the page: for a drawing that answers the pointer at once, without waiting
      // for a frame (several calls before it is sent are one picture).
      show: () => show(entry),
      // An animation of its own: fn(time) about a frame later, and not before the page has shown the last picture, so a
      // drawing slower than its animation piles none up; what it drew is shown when it returns.
      nextFrame: (fn) => {
        const n = entry.nextFrame++;
        const run = () => {
          entry.frames.delete(n);
          entry.waiting.delete(n);
          if (!surfaces.has(id)) return;
          try {
            fn(now());
          } catch (error) {
            tell(id, "failed", [String((error && error.message) || error)]);
          }
          show(entry);
        };
        entry.frames.set(n, later(() => {
          if (!entry.unshown) return run();
          // (A page that shows nothing, out of sight, holds it a second.)
          entry.waiting.set(n, run);
          entry.frames.set(n, later(run, 1000));
        }, 16));
        return n;
      },
      cancelFrame: (n) => {
        unlater(entry.frames.get(n));
        entry.frames.delete(n);
        entry.waiting.delete(n);
      },
      // Buttons over the canvas: their run stays here; the page is told what to draw and says which was pressed.
      setTools: (list, { onPicture = false } = {}) => {
        const shown = [];
        entry.tools = new Map();
        for (const one of Array.isArray(list) ? list : []) {
          if (!one || typeof one.key !== "string") continue;
          if (typeof one.run === "function") entry.tools.set(one.key, one.run);
          shown.push({ key: one.key, icon: String(one.icon || ""), title: String(one.title || ""), hidden: Boolean(one.hidden), active: Boolean(one.active) });
        }
        tell(id, "tools", [shown, Boolean(onPicture)]);
      },
      setNote: (text, options) => {
        entry.noteClick = options && typeof options.onClick === "function" ? options.onClick : null;
        tell(id, "note", [String(text || ""), { loading: Boolean(options && options.loading), click: Boolean(entry.noteClick) }]);
      },
      setLegend: (rows, words = "") => tell(id, "legend", [Array.isArray(rows) ? rows.map((one) => ({ color: String(one.color || ""), text: String(one.text || "") })) : null, String(words || "")]),
      toggleFullscreen: () => tell(id, "fullscreen", []),
      // A fresh canvas in place of this one (a lost WebGL context).
      renewCanvas: () => {
        const old = entry.surface.canvas;
        entry.surface.canvas = new Offscreen(old.width, old.height);
        hearLoss(entry);
        return entry.surface.canvas;
      },
      // A picture by its address, as an ImageBitmap: the bytes are the page's to read (`pictures.bytes`; a data URL's are here).
      loadImage: async (src) => {
        const data = /^data:([^,]*?)(;base64)?,/.exec(String(src));
        let bytes;
        if (data) {
          const body = String(src).slice(data[0].length);
          const text = data[2] ? decodeBase64(body) : decodeURIComponent(body);
          bytes = new Bytes(text.length);
          for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
        } else if (entry.surface.api) {
          bytes = await entry.surface.api.pictures.bytes(src);
        } else {
          // Over another plugin's item: the page hands it the pictures of what it was given to draw, and no others.
          const n = (entry.asked = (entry.asked || 0) + 1);
          return new Promise((yes, no) => {
            (entry.pictures || (entry.pictures = new Map())).set(n, (bitmap) => (bitmap ? yes(bitmap) : no(new Error("a drawing with no api reads only the pictures of what it draws"))));
            tell(id, "picture", [n, String(src)]);
          });
        }
        try {
          return await bitmapOf(new Picture([bytes], data ? { type: data[1] } : {}));
        } catch (error) {
          // A picture only a page's <img> reads (an SVG): the page decodes it, of the item's own reach.
          if (!entry.surface.api) throw error;
          const n = (entry.asked = (entry.asked || 0) + 1);
          return new Promise((yes, no) => {
            (entry.pictures || (entry.pictures = new Map())).set(n, (bitmap) => (bitmap ? yes(bitmap) : no(error)));
            tell(id, "picture", [n, String(src)]);
          });
        }
      },
      // Every picture of a moving one (GIF, WebP, PNG), decoded by the page (a sandbox has no decoder of its own):
      // { frames: [{ picture, time }], plays }. Where the drawing has no api, none.
      loadFrames: (src) => new Promise((yes, no) => {
        const n = (entry.asked = (entry.asked || 0) + 1);
        (entry.frameSets || (entry.frameSets = new Map())).set(n, ({ bitmaps, times, plays }) => {
          if (!bitmaps || !bitmaps.length) no(new Error("the picture could not be read"));
          else yes({ frames: bitmaps.map((picture, i) => ({ picture, time: times[i] })), plays });
        });
        tell(id, "frames", [n, String(src)]);
      }),
      // A sound the page plays: a stand-in that says what to do (play, pause, close) and how (`loop`, `volume`). Refused by
      // the browser until the person has pressed something, it starts with the next press on the drawing.
      loadSound: (src, { loop = false, volume = 1 } = {}) => {
        const key = entry.nextSound++;
        const ask = (what, value = null) => tell(id, "sound", [key, what, value]);
        const now = { loop: false, volume: 1 };
        const sound = {
          get loop() {
            return now.loop;
          },
          set loop(on) {
            if (Boolean(on) !== now.loop) ask("loop", (now.loop = Boolean(on)));
          },
          get volume() {
            return now.volume;
          },
          set volume(value) {
            const next = Math.max(0, Math.min(1, Number(value) || 0));
            if (next !== now.volume) ask("volume", (now.volume = next));
          },
          play() {
            ask("play");
            return Promise.resolve();
          },
          pause: () => ask("pause"),
          close: () => ask("close"),
        };
        ask("load", String(src));
        sound.loop = loop;
        sound.volume = volume;
        return sound;
      },
      // A muted, looping video the page plays, its pictures handed here: a stand-in that keeps the latest one (`frame`, an
      // ImageBitmap) and answers what a <video> drawn from is asked (its size, readyState, paused, play, pause). `onReady` when
      // the first one is here; `removeAttribute` puts it away.
      loadVideo: (src, { onReady = null, onError = null } = {}) => {
        const key = entry.nextVideo++;
        const ask = (what, address = "") => tell(id, "video", [key, what, address]);
        const video = {
          videoWidth: 0,
          videoHeight: 0,
          readyState: 0,
          paused: false,
          frame: null,
          play() {
            if (video.paused) {
              video.paused = false;
              ask("play");
            }
            return Promise.resolve();
          },
          pause() {
            if (!video.paused) {
              video.paused = true;
              ask("pause");
            }
          },
          removeAttribute() {
            entry.videos.delete(key);
            video.frame?.close();
            video.frame = null;
            video.readyState = 0;
            ask("drop");
          },
        };
        entry.videos.set(key, { video, onReady, onError });
        ask("load", String(src));
        return video;
      },
      setStatus: (text, options) => tell(id, "status", [String(text || ""), { error: Boolean(options && options.error) }]),
      setTip: (text, x = 0, y = 0) => tell(id, "tip", [String(text || ""), Number(x) || 0, Number(y) || 0]),
      // Of the keys it named (`keys`), those it takes now; the others are left to the page. All of them until it says.
      setKeys: (names) => {
        const said = (Array.isArray(names) ? names : []).map(String);
        if (stringify(said) === entry.taken) return;
        entry.taken = stringify(said);
        tell(id, "keys", [said]);
      },
      setCursor: (name) => tell(id, "cursor", [String(name || "")]),
      setAspect: (ratio) => tell(id, "aspect", [Number(ratio) || 0]),
      setHeight: (pixels) => tell(id, "height", [Number(pixels) || 0]),
      setHidden: (on) => tell(id, "hidden", [Boolean(on)]),
      setMenu: (on) => tell(id, "menu", [Boolean(on)]),
      // The page's eyedropper, started (the page takes it only just after a press on the drawing): the colour picked is
      // `put(hex)`. `at`: the point on the canvas its popup begins at.
      eyedrop: (put, at = null) => {
        entry.picked = typeof put === "function" ? put : null;
        tell(id, "eyedrop", [at ? Number(at.x) || 0 : null, at ? Number(at.y) || 0 : null]);
      },
      setCanvasSize: (width, height) => tell(id, "size", [Number(width) || 0, Number(height) || 0]),
    };
    // The api of the item it is drawn in, where the page gives it one (the plugin's own items): its calls are that job's.
    if (Number.isInteger(message.job)) entry.surface.api = apiFor(message.job, [], availableOf(message.available));
    surfaces.set(id, entry);
    hearLoss(entry);
    fitTo(entry, message.state || {});
    hook(entry, "attach");
    // It says its own colours (`colorAt(surface, {x, y})`): the page's eyedropper is to ask it.
    if (typeof entry.hooks.colorAt === "function") tell(id, "colorSource", []);
    draw(entry);
  };
  const onSurface = (message) => {
    if (message.t === "attach") return attach(message);
    const entry = surfaces.get(message.id);
    if (!entry) return;
    if (message.t === "state") {
      fitTo(entry, message.state || {});
      draw(entry);
    } else if (message.t === "pointer") hook(entry, "pointer", message.event || {});
    else if (message.t === "key") hook(entry, "key", message.event || {});
    else if (message.t === "shown") shown(entry);
    else if (message.t === "colorAt") {
      const answer = (hex) => tell(entry.id, "color", [message.n, typeof hex === "string" ? hex : null]);
      Promise.resolve().then(() => entry.hooks.colorAt?.(entry.surface, message.point || {})).then(answer, () => answer(null));
    } else if (message.t === "picked") {
      try {
        entry.picked?.(String(message.hex));
      } catch (error) {
        tell(entry.id, "failed", [String((error && error.message) || error)]);
      }
    } else if (message.t === "frames") {
      const done = entry.frameSets?.get(message.n);
      if (done) {
        entry.frameSets.delete(message.n);
        done(message);
      }
    } else if (message.t === "picture") {
      const done = entry.pictures?.get(message.n);
      if (done) {
        entry.pictures.delete(message.n);
        done(message.bitmap || null);
      }
    } else if (message.t === "video") {
      try {
        onVideo(entry, message);
      } catch (error) {
        tell(entry.id, "failed", [String((error && error.message) || error)]);
      }
    } else if (message.t === "note") {
      try {
        entry.noteClick?.();
      } catch (error) {
        tell(entry.id, "failed", [String((error && error.message) || error)]);
      }
    }
    else if (message.t === "tool") {
      const run = entry.tools.get(message.key);
      if (!run) return;
      try {
        run();
      } catch (error) {
        tell(entry.id, "failed", [String((error && error.message) || error)]);
      }
    } else if (message.t === "detach") {
      unlater(entry.drawing);
      for (const one of entry.frames.values()) unlater(one);
      surfaces.delete(message.id);
      hook(entry, "detach");
    }
  };
  // A text with each library already made named by its module's address instead of its kept name.
  const named = (text, made) => {
    let out = text;
    for (const [key, url] of made) out = out.split(stringify(KEPT + key)).join(stringify(url));
    return out;
  };
  const load = async (source, libraries) => {
    try {
      const made = [];
      for (const one of Array.isArray(libraries) ? libraries : []) {
        if (!Array.isArray(one) || typeof one[0] !== "string" || typeof one[1] !== "string") throw new Error("a library file is [key, text]");
        made.push([one[0], blobUrl(makeBlob(named(one[1], made)))]);
      }
      const module = await import(blobUrl(makeBlob(named(source, made))));
      // What the page reads of it here is these; anything else it exports (an `initialize`, `derived`, `screens`)
      // would be dropped without a word, the plugin then short of what it declares (wiki/untrusted-plugins.md 書けるもの).
      const others = Object.keys(module || {}).filter((name) => !["actions", "canvases", "services", "sources", "derived", "screens", "nodes", "surfaces", "probes", "documents", "conversions", "types", "liveProviders", "suggestions", "presetSources", "explainers"].includes(name));
      if (others.length) throw new Error(`it exports ${others.join(", ")}: in the sandbox only actions, canvases, services, sources, derived, screens, nodes, surfaces, probes, documents, conversions, types, liveProviders, suggestions, presetSources and explainers are read (what an initialize did is api.types and conversions, and those last three)`);
      actions = module && module.actions && typeof module.actions === "object" ? module.actions : {};
      canvases = module && module.canvases && typeof module.canvases === "object" ? module.canvases : {};
      const drawings = Object.keys(canvases).filter((name) => canvases[name] && typeof canvases[name].draw === "function");
      services = module && module.services && typeof module.services === "object" ? module.services : {};
      sources = module && module.sources && typeof module.sources === "object" ? module.sources : {};
      derived = module && module.derived && typeof module.derived === "object" ? module.derived : {};
      screens = module && module.screens && typeof module.screens === "object" ? module.screens : {};
      conversions = module && module.conversions && typeof module.conversions === "object" ? module.conversions : {};
      offers = {};
      for (const kind of ["suggestions", "presetSources", "explainers"]) if (module && module[kind] && typeof module[kind] === "object") offers[kind] = module[kind];
      typeHooks = module && module.types && typeof module.types === "object" ? module.types : {};
      screenDrawings.clear();
      addScreens(screens);
      controlDrawings.clear();
      addControls(module && module.nodes && typeof module.nodes === "object" ? module.nodes : {});
      for (const kind of ["surfaces", "probes"]) addSaid(kind, module && module[kind] && typeof module[kind] === "object" ? module[kind] : {});
      documentDrawings.clear();
      addDocuments(module && module.documents && typeof module.documents === "object" ? module.documents : {});
      liveBuilds.clear();
      addLive(module && module.liveProviders && typeof module.liveProviders === "object" ? module.liveProviders : {});
      const shaped = (fn) => typeof fn === "function" || Boolean(fn && typeof fn.read === "function");
      // The functions of each service it gives, for the page to hold to its declarations.
      const given = {};
      for (const permission of Object.keys(services)) {
        const one = services[permission];
        given[permission] = one && typeof one === "object" ? Object.keys(one).filter((name) => typeof one[name] === "function") : [];
      }
      const checks = Object.keys(actions).filter((name) => actions[name] && typeof actions[name].ready === "function");
      // The keys each drawing takes (`keys`, beside its `key`): the page must say at once whether a press is taken.
      const canvasKeys = drawings.filter((name) => typeof canvases[name].key === "function" && Array.isArray(canvases[name].keys)).map((name) => [name, canvases[name].keys.map(String)]);
      say({ t: "loaded", actions: Object.keys(actions), checks, canvases: drawings, canvasKeys, services: given, sources: Object.keys(sources).filter((name) => typeof sources[name] === "function"),
        derived: Object.keys(derived).filter((name) => shaped(derived[name])).map((name) => [name, Boolean(derived[name] && typeof derived[name].write === "function")]),
        screens: [...screenDrawings].map(([name, drawing]) => [name, Object.keys(drawing).filter((hook) => typeof drawing[hook] === "function")]),
        nodes: [...controlDrawings.keys()],
        surfaces: [...saidDrawings.surfaces.keys()],
        probes: [...saidDrawings.probes.keys()],
        documents: [...documentDrawings].map(([name, hooks]) => [name, Object.keys(hooks)]),
        live: [...liveBuilds.keys()],
        offers: Object.keys(offers).flatMap((kind) => Object.keys(offers[kind]).filter((type) => offerOf(kind, type)).map((type) => [kind, type, String(offers[kind][type].label || "")])),
        conversions: Object.keys(conversions).filter((name) => typeof conversions[name] === "function"),
        typed: Object.keys(typeHooks).flatMap((type) => hooksOf(type).map((name) => [type, name])) });
    } catch (error) {
      say({ t: "failed", message: String((error && error.message) || error) });
    }
  };
  const fromHost = (event) => {
    let message;
    try {
      const data = dataOf(event);
      message = typeof data === "string" ? parse(data) : data;
    } catch {
      return;
    }
    if (!message || typeof message !== "object") return;
    if (message.t === "long") {
      longTexts.set(message.id, message.text);
      longs.set(message.text, message.id);
      mostLong.least = Math.min(mostLong.least, message.text.length);
      return;
    }
    if (message.t === "drop") {
      for (const id of message.ids) {
        longs.delete(longTexts.get(id));
        longTexts.delete(id);
      }
      return void answer(stringify({ t: "dropped", ids: message.ids }));
    }
    if (message.long === true) {
      delete message.long;
      message = longsBack(message);
    }
    // (`true`: the words sent with the job before.)
    if (message.words === true) message.words = wordsHeld;
    else if (message.words && typeof message.words === "object") wordsHeld = message.words;
    if (["attach", "state", "pointer", "key", "tool", "detach", "video", "note", "shown", "colorAt", "picked", "picture", "frames"].includes(message.t)) return onSurface(message);
    if (message.t === "load" && actions === null) load(String(message.source), message.libraries);
    else if (message.t === "run") run(message.job, message.action, message.inputs, message.available, message.words, message.of);
    else if (message.t === "check") check(message.job, String(message.action), message.inputs, message.available, message.words, message.of);
    else if (message.t === "source") readSource(message.job, String(message.name), message.available, message.words);
    else if (message.t === "screen") (message.op === "open" ? openScreen(message.job, message) : askScreen(message.job, message));
    else if (message.t === "derive") derive(message.job, { ...message, name: String(message.name) });
    else if (message.t === "type") typeHook(message.job, { ...message, type: String(message.type), hook: String(message.hook) });
    else if (message.t === "convert") convert(message.job, String(message.key), message.value, message.available, message.words);
    else if (message.t === "offer") offer(message.job, { ...message, kind: String(message.kind), type: String(message.type) });
    else if (message.t === "types") typesTable = message.table && typeof message.table === "object" ? message.table : typesTable;
    else if (message.t === "declarations") declaredTable = message.table && typeof message.table === "object" ? message.table : declaredTable;
    else if (message.t === "serve") serve(message.job, String(message.permission), String(message.name), message.args, message.call, message.available, message.words);
    else if (message.t === "abort") jobs.get(message.job)?.abort();
    // Whether this worker still comes to its messages (host.js askAnswer): answered past the limits of `send`, which a plugin that
    // says too much has used up and which must not make an answering worker look like one that does not.
    else if (message.t === "ping") portPost(port, stringify({ t: "pong", n: message.n }));
    else if (message.t === "reply") {
      const waiting = calls.get(message.call);
      if (!waiting) return;
      calls.delete(message.call);
      if (message.ok) waiting.yes(message.value);
      else waiting.no(new Error(String(message.error)));
    }
  };

  // Heard first (capturing, registered before anything of the plugin's) and stopped: the plugin
  // never sees the message that brings the port, nor an error event to send on.
  listen("message", (event) => {
    stop(event);
    if (port !== null) return;
    const ports = portsOf(event);
    if (!ports.length) return;
    port = ports[0];
    setPortHandler(port, fromHost);
    say({ t: "ready" });
  }, true);
  listen("messageerror", (event) => stop(event), true);
  listen("error", (event) => { stop(event); cancel(event); }, true);
  listen("unhandledrejection", (event) => { stop(event); cancel(event); }, true);

  // Every other way out, off the whole chain (a global's postMessage is the global's own property,
  // not only its prototype's). What cannot be taken off stops here: the plugin never loads.
  const strip = (start, name) => {
    for (let o = start; o; o = Object.getPrototypeOf(o)) {
      if (hasOwn.call(o, name)) delete o[name];
      if (hasOwn.call(o, name)) throw new Error(`cannot take away ${name}`);
    }
  };
  strip(self, "postMessage");
  strip(MessagePort.prototype, "postMessage");
  strip(self, "BroadcastChannel");
}

export const DEFAULT_LIMITS = Object.freeze({ maxChars: 24000000, perSecond: 200, charsPerSecond: 32000000, framesPerSecond: 120 });

/** The text a sandboxed worker runs: the prelude, called with its limits. */
export function preludeSource(limits = DEFAULT_LIMITS) {
  const { maxChars, perSecond, charsPerSecond, framesPerSecond } = { ...DEFAULT_LIMITS, ...limits };
  return `(${prelude.toString()})(${JSON.stringify({ maxChars, perSecond, charsPerSecond, framesPerSecond })}, ${typesFacade.toString()});`;
}
