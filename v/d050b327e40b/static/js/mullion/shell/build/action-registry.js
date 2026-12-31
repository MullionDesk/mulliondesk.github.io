import { slotProblem } from "./spec-type.js";
import { newName, sandboxReads } from "./reads.js";
import { isMadeAddress } from "./registry.js";

const object = (value) => value && typeof value === "object" && !Array.isArray(value);
export const ACTION_KEYS = new Set(["id", "permissions", "params", "results", "concurrency", "cancellable", "requires", "resumable"]);
// The programs an action may require (`requires.services`): those the modules declare, registered
// as they load (plugins.loadModules).
const KNOWN_SERVICES = new Set();
export const registerService = (id) => KNOWN_SERVICES.add(id);

export function prepareActions(manifest, env, problems) {
  const { actions: declared = [] } = manifest.declarations || {};
  const provides = new Set(manifest.provides?.actions || []);
  const registered = new Map();
  const actions = new Map();
  if (env.actions instanceof Map) {
    for (const [id, def] of env.actions) actions.set(id, def);
  } else if (object(env.actions)) {
    for (const [id, def] of Object.entries(env.actions)) actions.set(id, def);
  }
  // One declaration, checked and registered.
  const declare = (file, data) => {
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    const { id, permissions = [], params = {}, results = {}, concurrency = "ignore", cancellable = false, requires = {}, resumable = true } = data;
    if (typeof id !== "string" || !id.startsWith(`${manifest.id}.`) || !provides.has(id) || registered.has(id) || actions.has(id)) {
      at("id", "must be a unique action listed in provides.actions under this plugin's namespace");
      return;
    }
    for (const key of Object.keys(data)) if (!ACTION_KEYS.has(key)) at(key, "unknown action field");
    if (!Array.isArray(permissions) || !permissions.every((key) => manifest.permissions?.includes(key))) {
      at("permissions", "must be a list of permissions declared by this plugin");
    }
    for (const [key, table] of [["params", params], ["results", results]]) {
      if (!object(table)) at(key, "must be an object");
      else for (const [name, spec] of Object.entries(table)) {
        const wrong = slotProblem(spec, env.valueTypes);
        if (wrong) at(`${key}.${name}`, wrong);
      }
    }
    if (!["ignore", "queue", "restart"].includes(concurrency)) at("concurrency", 'must be "ignore", "queue" or "restart"');
    if (typeof cancellable !== "boolean") at("cancellable", "must be true or false");
    // Run again after the page is read, what it had sent answered again (boot/tasks.js): false for a run
    // that cannot be gone through a second time.
    if (typeof resumable !== "boolean") at("resumable", "must be true or false");
    if (concurrency === "restart" && !cancellable) at("concurrency", "restart requires a cancellable action");
    const nonEmpty = [];
    let services = [];
    // A service needed only sometimes, said as data ({ name, unless: { <param>: value } }): not while every one of
    // those inputs holds what it says. (A `needs` of the script says the same by code.)
    const unless = {};
    if (!object(requires)) {
      at("requires", 'must map input names to "nonEmpty" or "services" to a list of services');
    } else {
      for (const [key, check] of Object.entries(requires)) {
        if (key === "services" && !Object.hasOwn(params || {}, "services")) {
          const sometimes = (one) => object(one) && Object.keys(one).every((field) => ["name", "unless"].includes(field)) && object(one.unless) &&
            Object.keys(one.unless).length > 0 && Object.keys(one.unless).every((param) => Object.hasOwn(params || {}, param));
          const names = Array.isArray(check) ? check.map((one) => (sometimes(one) ? one.name : one)) : [];
          if (!names.length || new Set(names).size !== names.length || !names.every((one) => typeof one === "string" && KNOWN_SERVICES.has(one))) {
            at("requires.services", `must be a non-empty list of unique services (${[...KNOWN_SERVICES].join(", ")}), each a name or { name, unless: { <param>: value } }`);
          } else {
            services = names;
            for (const one of check) if (typeof one !== "string") unless[one.name] = { ...one.unless };
          }
        } else if (Object.hasOwn(params || {}, key) && check === "nonEmpty") {
          nonEmpty.push(key);
        } else {
          at("requires", 'must map input names to "nonEmpty" or "services" to a list of services');
        }
      }
    }
    const def = { source: manifest.id, permissions, params, results, concurrency, cancellable, resumable, nonEmpty, services, ...(Object.keys(unless).length ? { servicesUnless: unless } : {}) };
    registered.set(id, def);
    actions.set(id, def);
  };
  for (const { file, data } of declared) declare(file, data);
  for (const id of provides) if (!registered.has(id)) problems.push(`provides.actions: "${id}" has no declaration`);
  return {
    registered,
    actions,
    load(modules) {
      const loaded = new Set();
      for (const { file, module, sandbox } of modules) {
        // A sandboxed plugin's module (shell/sandbox, plugins/docsviewer/docs/archive/untrusted-plugins-proposal.md §5.3): only the
        // names of its actions cross, so it gives each a run, and a ready if it has one (sandboxedReady) -- no needs
        // or cancel (stopping is the signal). What they reach is what the action's permissions mark for the sandbox.
        if (sandbox) {
          for (const id of sandbox.actions || []) {
            const action = registered.get(id);
            if (!action || loaded.has(id)) {
              problems.push(`${file}: ${id}: implementation must match one declaration`);
              continue;
            }
            loaded.add(id);
            Object.assign(action, { sandboxed: true, run: sandboxedRun(sandbox, id, action, env.wholeRead) });
            if ((sandbox.checks || []).includes(id)) Object.assign(action, sandboxedReady(sandbox, id, action, env.refreshAll, sandboxReads(env, manifest.id)));
          }
          continue;
        }
        if (module.actions === undefined && (module.controls !== undefined || module.canvases !== undefined || module.nodes !== undefined || module.documents !== undefined || module.textmarks !== undefined || module.types !== undefined || module.items !== undefined || module.derived !== undefined || module.screens !== undefined)) continue;
        if (!object(module.actions)) {
          problems.push(`${file}: must export an actions object`);
          continue;
        }
        for (const [id, implementation] of Object.entries(module.actions)) {
          const action = registered.get(id);
          if (!action || loaded.has(id)) {
            problems.push(`${file}: ${id}: implementation must match one declaration`);
            continue;
          }
          loaded.add(id);
          if (!object(implementation) || typeof implementation.run !== "function" ||
              !Object.entries(implementation).every(([key, fn]) => ["run", "ready", "cancel", "needs"].includes(key) && typeof fn === "function") ||
              (implementation.cancel && !action.cancellable)) {
            problems.push(`${file}: ${id}: expected run, optional ready and needs, and cancel only for a cancellable action`);
            continue;
          }
          // `needs(inputs)`: which of the programs it may need (requires.services) this run needs -- a writer that
          // writes on KoboldCpp or on Ollama, as chosen.
          if (implementation.needs && !action.services.length) {
            problems.push(`${file}: ${id}: needs is said only by an action whose requires.services names the programs it may need`);
            continue;
          }
          Object.assign(action, implementation);
        }
      }
      for (const id of registered.keys()) if (!loaded.has(id)) problems.push(`${id}: action has no script implementation`);
    },
  };
}

// What runs a sandboxed action: the run's inputs and its write / status / progress / signal / read handed to
// the sandbox, its permissions said so the sandbox gives what they mark (registry sandboxGrant). A
// progress is shown on a program's row only for one the action declares (requires.services).
// `whole(read)`: what a run reads of the items is answered once it is whole -- the links brought up to date, what is converted
// or worked out in a sandbox on its way known (plugins.js) --, as a run's inputs are: its answers come later in any case.
function sandboxedRun(sandbox, id, action, whole = (read) => read()) {
  // `confirm` stays in the page: what the host wraps (plugins.js, a graph's new nodes) asks with it. `prompt` goes beside it.
  return (inputs, { signal, write, status, progress, read, itemId = null, windowId = null, confirm = null, prompt = null, resumed = false, startedAt = 0, runId = "", action: named = "" } = {}) => {
    // The pictures programs made that this run was handed (a person carried them to it): the guard lets `store.inline` keep these, for
    // this run only (sandboxguard.js `received`). Read here, in the page, from the inputs it gave -- never what the plugin says.
    const received = receivedAddresses(inputs);
    return Promise.resolve(sandbox.run(id, inputs, {
      permissions: action.permissions,
      // The run's signal and progress go with it to the services its calls reach (registry serviceFactory).
      // (`action`: the item's action this run is of, said to the server with what it sends -- plugins.js tasksFor.)
      ctx: { itemId, windowId, confirm, signal, received, reading: whole, action: named, progress: (key, args, { on } = {}) => progress(key, args, action.services.includes(on) ? { on } : {}) },
      signal,
      write,
      status,
      ...(typeof read === "function" ? { read: (key) => whole(() => read(key)) } : {}),
      // Which run this is, said to the plugin's own run (the item it is of, and a run taken up again).
      of: { itemId, resumed: Boolean(resumed), startedAt: Number(startedAt) || 0, runId: String(runId || "") },
      // Asked of the page when the plugin asks (its `confirm`, answered later).
      ...(typeof confirm === "function" ? { confirm } : {}),
      ...(typeof prompt === "function" ? { prompt } : {}),
      progress: (key, args, { on } = {}) => progress(key, args, action.services.includes(on) ? { on } : {}),
    })).finally(() => received.clear());
  };
}

// What stands in the way of a sandboxed action, asked of its worker: `readyNow(inputs, ctx)` asks and answers later (a run
// waits for it), `ready(inputs, ctx)` answers at once with what was last answered for the item -- nothing before the first
// answer -- and asks again, one ask at a time; a new answer draws the page again (as a derived value: compile-item laterValue).
function sandboxedReady(sandbox, id, action, refreshAll, reads) {
  const held = new Map(); // item id -> { lines, problem, pending, again }
  const askNow = (inputs, { itemId = null, windowId = null } = {}, read = {}) => Promise.resolve(sandbox.check(id, inputs, { permissions: action.permissions, ctx: { itemId, windowId, ...read } }));
  const ask = (state, inputs, ctx) => {
    state.pending = true;
    state.again = null;
    state.read.asking();
    const settle = (lines, problem) => {
      const changed = problem !== state.problem || JSON.stringify(lines) !== JSON.stringify(state.lines);
      Object.assign(state, { lines, problem, pending: false });
      const more = state.read.answered();
      // Asked for while it was being worked out, maybe with other values: asked once more.
      if (state.again) ask(state, ...state.again);
      if (changed || more) refreshAll?.({ reads: [state.name] });
    };
    askNow(inputs, ctx, state.read.ctx).then((lines) => settle(lines, ""), (error) => settle([], String((error && error.message) || error)));
  };
  return {
    readyNow: askNow,
    ready(inputs, ctx = {}) {
      // A sandbox started when it is used is not started by the start-up check (lazy.js).
      if (sandbox.mayStart && !sandbox.mayStart()) return [];
      let state = held.get(ctx.itemId);
      if (!state) held.set(ctx.itemId, (state = { name: newName("ready"), read: reads.tracked(), lines: [], problem: "", pending: false, again: null }));
      if (state.pending) state.again = [inputs, ctx];
      else ask(state, inputs, ctx);
      reads.note(state.name);
      state.read.note();
      if (state.problem) throw new Error(state.problem);
      return state.lines;
    },
  };
}

// The addresses of what programs made (media isMadeAddress) anywhere in a run's inputs: a Set, emptied when the run ends.
function receivedAddresses(inputs) {
  const found = new Set();
  const look = (value, depth) => {
    if (typeof value === "string") {
      if (isMadeAddress(value)) found.add(value);
    } else if (value && typeof value === "object" && depth < 8 && found.size < 256) for (const one of Object.values(value)) look(one, depth + 1);
  };
  look(inputs, 0);
  return found;
}
