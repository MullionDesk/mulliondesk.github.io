/* Run the actions compiled into an item definition. Jobs belong to the
 * live item object, so reopening a saved layout cannot inherit a job. */
// How long an action runs before it is drawn as under way.
const BUSY_AFTER_MS = 120;
// A payload longer than this is not said with a run's calls: the run is then not taken up again.
const PAYLOAD_LONGEST = 2000;
let count = 0;
const newRunId = () => `${Date.now().toString(36)}-${(count += 1).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createActionRuntime({ definition, itemOf = () => null, live, property, defaultValue, apiFor, refresh, report, progress, t, block = () => "", serviceBlocker = () => "", switchServices = null, runSent = null, runEnded = null, context = () => ({}), pressed = () => null, requiredEmpty = () => [], settled = () => null, failedInputs = () => [], plainValues = (_spec, value) => value, plainEntries = (_spec, value) => value }) {
  const jobs = new WeakMap();
  // How many runs are under way, of any item (the page is not read again while one is: see watchCode).
  let running = 0;
  const idle = { state: "idle", message: "", progress: null };
  const copy = (value) => structuredClone(value);
  // What the person is told is a message ({ key, args }), said where it is shown; a plugin's
  // own words (its ready reason) are texts already. `t` is the plugin's.
  // An error says itself what to tell (`said`, a message); any other -- ComfyUI's, the browser's, a plugin's `t()` --
  // is the reason after what could not be done, in `key`.
  const errorMessage = (error, key = "mu.action.failed") => {
    if (error?.said) return error.said;
    const reason = error?.message || (error instanceof Error ? "" : String(error ?? ""));
    return reason ? message(key, { error: reason }) : message("mu.action.notRun");
  };
  // No key is no words (`progress("")` takes a line back): a message of an empty key is shown as "[object Object]".
  const message = (key, args) => (!key ? "" : args ? { key, args } : { key });

  // `resumed`: a run taken up again has passed what stood before it, so only what may never be run is asked.
  // `tools`: the run's signal and progress, handed to the services its api calls (registry serviceFactory).
  function prepare(item, action, payload, checking = false, name = "", resumed = false, tools = undefined) {
    const blocked = block(item, action);
    if (blocked) return { reason: blocked };
    // A plugin asks for a permission the person has not allowed it (plugins.js).
    if (action.ungranted?.length) return { reason: message("mu.action.ungranted", { names: action.ungranted.join(", ") }) };
    const read = (key) => {
      if (Object.hasOwn(action.constants, key)) return copy(action.constants[key]);
      const source = action.inputs[key];
      // A list of plain values is handed over as the values (the shell keeps them as entries).
      if (typeof source === "string") {
        const bound = property(item, source);
        return copy(action.params?.[key]?.entries ? bound.get() : plainValues(bound.params, bound.get()));
      }
      if (payload != null && typeof payload === "object" && Object.hasOwn(payload, source?.payload)) return copy(payload[source.payload]);
      if (payload != null && typeof payload !== "object" && source?.payload === "value") return copy(payload);
      return undefined;
    };
    // The programs this run needs: all it may need, but those its declaration says are not needed for these inputs
    // (`servicesUnless`), or those its `needs` says.
    const all = action.services || [];
    const unless = action.servicesUnless || {};
    const spared = (one) => Boolean(unless[one]) && Object.entries(unless[one]).every(([param, value]) => read(param) === value);
    let services = all.filter((one) => !spared(one));
    if (typeof action.needs === "function" && all.length) {
      const said = action.needs(Object.fromEntries(Object.keys(action.inputs).map((key) => [key, read(key)])));
      services = all.filter((one) => Array.isArray(said) && said.includes(one));
    }
    for (const service of resumed ? [] : services) {
      const serviceReason = serviceBlocker(service, item);
      if (serviceReason) return { reason: serviceReason, services };
    }
    // A property the action reads that the item says `required` (in its mode now) and holds nothing.
    const lacking = resumed ? [] : requiredEmpty(item, Object.values(action.inputs).filter((source) => typeof source === "string"));
    if (lacking.length) return { reason: message("mu.action.requiredInput", { name: lacking[0] }), services };
    const empty = resumed ? undefined : action.nonEmpty.find((key) => {
      if (checking && typeof action.inputs[key] === "object") return false;
      const value = read(key);
      return value == null || (typeof value === "string" && !value.trim()) || (Array.isArray(value) && !value.length);
    });
    if (empty !== undefined) return { reason: message("mu.action.requiredInput", { name: empty }), services };
    if (checking && !action.ready) return { services };
    // A sandboxed action is given only what its permissions mark for the sandbox, there (build/action-registry.js).
    const api = action.sandboxed ? null : apiFor(item, action.permissions, name, tools);
    const inputs = { ...copy(action.constants), ...Object.fromEntries(Object.keys(action.inputs).map((key) => [key, read(key)])) };
    // An action whose ready answers later (a sandboxed one: build/action-registry.js) is asked by the run itself, below.
    const asked = resumed || (action.readyNow && !checking);
    return { api, read, inputs, services, reason: asked ? undefined : action.ready?.(inputs, { ...context(item), api, t })?.[0] };
  }

  function status(item, name) {
    const current = jobs.get(item)?.get(name);
    if (current) return { ...current.status };
    const action = definition(item, name);
    if (!action) return { ...idle };
    try {
      const { reason } = prepare(item, action, undefined, true);
      return reason ? { ...idle, state: "blocked", message: reason } : { ...idle };
    } catch (error) {
      return { ...idle, state: "error", message: errorMessage(error) };
    }
  }

  // An action that says `concurrency: "queue"` is run once for every press, one after another, each reading what the one
  // before wrote: one that was over at once in the page takes a moment in a sandbox, and a press meanwhile is not lost.
  // One that waited asks where it was pressed, whatever was pressed since.
  const lines = new WeakMap(); // item -> action name -> the run asked last
  function run(item, name, payload, reporter, again = null) {
    const start = (from) => runNow(item, name, payload, reporter, again, from);
    if (again || definition(item, name)?.concurrency !== "queue") return start();
    if (!lines.has(item)) lines.set(item, new Map());
    const line = lines.get(item);
    const before = line.get(name);
    const from = before && { at: pressed(item) };
    const mine = before ? before.then(() => start(from), () => start(from)) : start();
    line.set(name, mine);
    const done = () => { if (line.get(name) === mine) line.delete(name); };
    mine.then(done, done);
    return mine;
  }

  // `again`: a run of before the page was read, taken up again ({ id, at, cancel }, see resume).
  async function runNow(item, name, payload, reporter, again = null, from = undefined) {
    const action = live(item) && definition(item, name);
    if (!action) return { state: "blocked", outputs: {} };
    if (!jobs.has(item)) jobs.set(item, new Map());
    const actions = jobs.get(item);
    const previous = actions.get(name);
    if (previous?.status.state === "busy" && action.concurrency !== "restart") return { state: "busy", outputs: {} };
    const job = {
      status: again ? { ...idle, state: "busy", message: message("mu.task.restored") } : { ...idle, state: "busy" },
      controller: new AbortController(),
      services: new Set(),
      resumed: Boolean(again),
      // What its calls say they belong to (runOf): the run, when it began, and what it was pressed with.
      run: { id: again?.id || newRunId(), at: again?.at || Date.now(), payload, sent: Boolean(again) },
    };
    const { signal } = job.controller;
    // What the page before this one had sent is stopped with it, whether or not the run has come to it again.
    if (again) signal.addEventListener("abort", () => again.cancel(), { once: true });
    actions.set(name, job);
    running += 1;
    const active = () => live(item) && actions.get(name) === job && !signal.aborted;
    const outputs = Object.create(null);
    // What a run that is over answers: one that was cancelled says so, for one who waits for it (permissions' apps.press).
    const over = () => ({ state: signal.aborted ? "cancelled" : "idle", outputs });
    const announce = (message) => typeof reporter === "function" ? reporter(message) : report(item, message);
    const write = (values) => {
      if (!active()) return false;
      if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("action results must be an object");
      const entries = Object.entries(values);
      for (const [key] of entries) if (!Object.hasOwn(action.outputs, key)) throw new Error(`undeclared action result "${key}"`);
      for (const [key, value] of copy(entries)) {
        if (!active()) return false;
        const target = property(item, action.outputs[key]);
        const entries = Boolean(action.results?.[key]?.entries);
        target.set(entries ? value : plainEntries(target.params, value, target.get()));
        outputs[key] = copy(entries ? target.get() : plainValues(target.params, target.get()));
      }
      if (entries.length) refresh({ item, written: true });
      return true;
    };
    try {
      if (previous?.status.state === "busy") {
        job.wait = stop(item, action, previous, name);
        await job.wait;
      }
      if (!active()) return over();
      const progressTool = (key, args, { on } = {}) => {
        if (!active()) return;
        job.status.progress = message(key, args);
        // (On no program's line: "", which is the window's own.)
        job.services.add(on || "");
        progress(item, on || "", job.status.progress);
        refresh({ item });
      };
      // A value it runs with worked out in a plugin's sandbox is asked as it is read, and one a link brings as the link
      // is followed: what is on its way is waited for, then what it changed is read once more.
      const sources = Object.values(action.inputs).filter((source) => typeof source === "string");
      // One that could not be worked out reads as the answer before it. It is worked out again, and where it fails again
      // the run is not made with what is no longer so. (A run taken up again was made already.)
      let lost = [];
      for (let again = false; ; again = true) {
        // (Nothing to wait for, nothing awaited: the action begins in the turn it was pressed.)
        for (let pass = 0; pass < 2; pass++) {
          const waiting = settled(item, sources);
          if (waiting) await waiting;
          for (const source of sources) property(item, source).get();
          const own = settled(item, sources);
          if (!own) break;
          await own;
        }
        lost = job.resumed || !active() ? [] : failedInputs(item, sources);
        if (!lost.length || again) break;
      }
      if (!active()) return over();
      let { api, inputs, read, reason, services } = lost.length
        ? { reason: message("mu.action.failedInput", { name: lost[0] }) }
        : prepare(item, action, payload, false, name, job.resumed, { signal, progress: progressTool });
      if (!reason && action.readyNow && !job.resumed) {
        reason = (await action.readyNow(inputs, context(item)))?.[0];
        if (!active()) return over();
      }
      if (reason) {
        actions.delete(name);
        announce(reason);
        refresh({ item });
        // With why, for one who pressed it from elsewhere (permissions' apps.press).
        return { state: "blocked", outputs, message: reason };
      }
      // Shown as under way only when it is still running a moment later: an action that is over at once (a
      // sash brought in, a value set) is drawn once, when it is done, not first as busy too.
      const busy = setTimeout(() => {
        if (active()) refresh({ item });
      }, BUSY_AFTER_MS);
      job.busy = busy;
      job.started = true;
      // The programs it needs made room for first, where the PC cannot hold them all (Connected Software's
      // switching): the others give way, these are started. Said on their rows while it goes on.
      // (Not for a run taken up again: what it asked for is under way already.)
      const switching = switchServices && services.length && !job.resumed ? switchServices(services) : null;
      if (switching && typeof switching.then === "function") {
        // Said on their rows only when it takes a while (switching off answers at once).
        const said = setTimeout(() => {
          if (!active()) return;
          for (const service of services) {
            job.services.add(service);
            progress(item, service, message("mu.service.switching"));
          }
          refresh({ item });
        }, BUSY_AFTER_MS);
        try {
          await switching;
        } catch {
          // Switching is a help, not a step: the action goes on and says what it meets.
        }
        clearTimeout(said);
        for (const service of services) if (job.services.has(service)) progress(item, service, "");
        if (!active()) return over();
      }
      const result = action.builtin === "open"
        ? (api.window.openScreen(action.screen, {}, { share: action.share }), {})
        : action.builtin
        ? Object.fromEntries(Object.entries(action.outputs).map(([key, target]) => [
            key, action.builtin === "set" ? inputs[key] : action.builtin === "toggle" ? !property(item, target).get() : defaultValue(item, target),
          ]))
        : await action.run(inputs, {
            ...context(item, from), api, signal, write, t,
            // Which action of the item this is: what its calls are said to be of (a sandboxed one's, too).
            action: name,
            // `resumed`: taken up again after the page was read, what it had sent answered again.
            resumed: job.resumed, startedAt: job.run.at, runId: job.run.id,
            read: (key) => Object.hasOwn(action.inputs, key) || Object.hasOwn(action.constants, key) ? read(key) : undefined,
            status: (key, args) => {
              if (!active()) return;
              job.status.message = message(key, args);
              announce(job.status.message);
              refresh({ item });
            },
            progress: progressTool,
          });
      if (!active()) return over();
      if (result !== undefined) write(result);
      if (active()) actions.delete(name);
      return over();
    } catch (error) {
      if (!active()) return over();
      job.status = { ...idle, state: "error", message: errorMessage(error) };
      announce(job.status.message);
      // One who pressed it from elsewhere is given the reason alone: what that one could not do is said around it.
      return { state: "error", outputs, message: error?.said || error?.message || job.status.message };
    } finally {
      running -= 1;
      clearTimeout(job.busy);
      if (job.run.sent) runEnded?.(job.run);
      if (live(item) && (actions.get(name) === job || !actions.has(name))) {
        for (const service of job.services) progress(item, service, "");
        refresh({ item });
      }
    }
  }

  async function stop(item, action, job, name) {
    if (job.stopping) return job.stopping;
    job.controller.abort();
    for (const service of job.services) progress(item, service, "");
    job.services.clear();
    // What was taken over after the page was read again is stopped by its signal alone (see adopt).
    job.stopping = job.adopted ? Promise.resolve() : job.started ? Promise.resolve().then(() => action.cancel?.({ api: apiFor(item, action.permissions, name) })) : job.wait;
    await job.stopping;
  }

  async function cancel(item, name) {
    const action = live(item) && definition(item, name);
    const actions = jobs.get(item);
    const job = actions?.get(name);
    if (!(action?.cancellable || job?.adopted || job?.resumed) || job?.status.state !== "busy" || job.controller.signal.aborted) return;
    try {
      await stop(item, action, job, name);
      if (actions.get(name) === job) actions.delete(name);
    } catch (error) {
      if (live(item) && actions.get(name) === job) job.status = { ...idle, state: "error", message: errorMessage(error, "mu.action.cancelFailed") };
    } finally {
      if (live(item)) refresh({ item });
    }
  }

  // A run the server still goes on with, asked for before the page was read (boot/tasks.js): the
  // action is shown under way and `cancel` stops what it waits for. The handle says how far it got
  // and that it ended; null where the item has no such action, or it is already running.
  function adopt(itemId, name, { service = "", cancel }) {
    const item = itemOf(itemId);
    if (!item || !definition(item, name)) return null;
    if (!jobs.has(item)) jobs.set(item, new Map());
    const actions = jobs.get(item);
    if (actions.get(name)?.status.state === "busy") return null;
    const job = { status: { ...idle, state: "busy", message: message("mu.task.restored") }, controller: new AbortController(), services: new Set(), adopted: true, started: true };
    job.controller.signal.addEventListener("abort", () => cancel(), { once: true });
    actions.set(name, job);
    refresh({ item });
    const current = () => live(item) && actions.get(name) === job;
    return {
      progress(text) {
        if (!current()) return;
        job.status.progress = text;
        if (service) {
          job.services.add(service);
          progress(item, service, text);
        }
        refresh({ item });
      },
      end(text) {
        if (!current()) return;
        actions.delete(name);
        for (const one of job.services) progress(item, one, "");
        if (text) report(item, text);
        refresh({ item });
      },
    };
  }

  // The run under way that an item's call belongs to, said to the server with the call (plugins.js):
  // after the page is read again the action is run once more, and what it had sent is not sent again.
  function runOf(itemId, name) {
    const item = itemOf(itemId);
    const job = item && jobs.get(item)?.get(name || "run");
    if (job?.status.state !== "busy" || job.adopted) return null;
    if (!job.run.sent) {
      job.run.sent = true;
      runSent?.(job.run);
    }
    let payload;
    try {
      payload = job.run.payload === undefined ? undefined : JSON.stringify(job.run.payload);
    } catch {
      return null;
    }
    if (payload && payload.length > PAYLOAD_LONGEST) return null;
    return { run: job.run.id, at: String(job.run.at), ...(payload ? { payload } : {}) };
  }

  // A run of before the page was read, run again (boot/tasks.js). Null where the item has no such
  // action, or it is running.
  function resume(itemId, name, { id, at, payload, cancel }) {
    const item = itemOf(itemId);
    if (!item || !definition(item, name) || jobs.get(item)?.get(name)?.status.state === "busy") return null;
    return run(item, name, payload, undefined, { id, at, cancel });
  }

  function retire(item) {
    const actions = jobs.get(item);
    jobs.delete(item);
    for (const job of actions?.values() || []) {
      job.controller.abort();
      for (const service of job.services) progress(item, service, "");
    }
    actions?.clear();
  }

  return { status, run, cancel, adopt, resume, runOf, retire, busy: () => running > 0 };
}
