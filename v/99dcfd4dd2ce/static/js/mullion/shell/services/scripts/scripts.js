/* Connected Software (services) scripts
 *
 * What the declarations (items/*.json) cannot say: the values read from what the server last said of the
 * programs (`derived`), start and stop (`actions`), the two screens (`screens`), and the state row other items
 * place (services.state, `liveProviders`).
 */
import { act, canRead, entryOf, load, replace, stateOf, store, subscribe, wake, fail } from "./store.js";

const LAUNCH_KEYS = ["command", "args", "cwd"];
const SAVE_DELAY_MS = 600;
const DRAFTS = new Map();

let core;
export function initialize(api) {
  core = api.core;
}

// The models a running program holds now, as the server last said ([] for one that cannot say).
const modelsOf = (entry) => (entry && entry.running && Array.isArray(entry.models) ? entry.models : []);

const isServer = (check) => check.key === "server" || check.key.startsWith("server:");
const keyOf = (host, id) => `${host}:${id}`;

// `onLoad`: called when a check that was still being asked has its answer.
function viewOf(id, hostKey, onLoad, t) {
  const entry = entryOf(id);
  if (!entry) return null;
  const state = stateOf(entry);
  const error = store.errors.get(id);
  const found = store.probes.get(hostKey)?.(onLoad);
  const theirs = found?.checks || [];

  const rows = [];
  const owner = entry.managed ? t("services.value.managed", { pid: entry.pid || "?" }) : entry.pid ? t("services.value.external", { pid: entry.pid }) : "";
  rows.push({
    key: "software",
    label: t("services.check.software"),
    state: error ? "error" : state === "running" ? "ok" : state === "starting" || state === "stopping" ? "checking" : "error",
    summary: error || t(`services.value.${state}`) + (state === "running" && entry.version ? `  ${entry.version}` : ""),
    detail: [owner, entry.url].filter(Boolean).join("\n"),
  });
  if (!error && state === "running") {
    const own = theirs.find(isServer);
    rows.push(
      own
        ? { ...own, key: "connection", label: t("services.check.connection") }
        : { key: "connection", label: t("services.check.connection"), state: "ok", summary: t("services.value.connected"), detail: entry.url }
    );
    rows.push(...theirs.filter((check) => !isServer(check)));
  }

  const problems = rows.filter((row) => row.state === "error" || row.state === "warn").length;
  const checking = rows.some((row) => row.state === "checking");
  const lamp = rows.some((row) => row.state === "error")
    ? "failed"
    : rows.some((row) => row.state === "warn")
      ? "warn"
      : checking
        ? "starting"
        : "running";
  return {
    entry,
    rows,
    problems,
    lamp,
    summary: problems ? t("services.summary.problems", { n: problems }) : checking ? t("services.summary.checking") : t("services.summary.ready"),
    recheck: found?.refresh || null,
  };
}

const LAMPS = { running: "ok", warn: "warn", starting: "checking", stopping: "checking", failed: "failed", unknown: "idle" };

// The state row (services.state), placed by other apps: `row` is { desc, emit, repaint, running }.
function paint(row) {
  const { desc, emit, repaint } = row;
  const { t } = core;
  const id = String(desc.params?.service || "");
  const itemId = desc.item?.id || "";
  const key = keyOf(itemId, id);
  const may = canRead(desc.api);
  // Kept after the row is gone: the details opened from it go on asking.
  if (may && desc.params?.probe) store.probes.set(key, desc.params.probe);
  else store.probes.delete(key);
  if (!may) return emit({ name: id, text: t("services.value.unavailable"), lamp: "idle" });
  const view = viewOf(id, key, repaint, t);
  if (!view) return emit({ name: id, text: t(store.list ? "services.value.unknownService" : "services.value.unknown"), lamp: "idle" });
  // The program started or stopped since the last time: what the item checks is asked again.
  if (row.running !== undefined && row.running !== view.entry.running && view.recheck) setTimeout(view.recheck, 0);
  row.running = view.entry.running;
  const saying = core.runText(itemId, id);
  const models = modelsOf(view.entry);
  emit({
    note: models.length ? t("services.value.modelCount", { n: models.length }) : "",
    noteTitle: models.length ? t("services.field.models") : "",
    noteList: models,
    name: view.entry.label,
    text: saying || view.summary,
    lamp: saying ? "checking" : LAMPS[view.lamp] || "idle",
    error: !saying && view.lamp === "failed",
    moreTitle: t("services.action.details"),
    onMore: () => row.desc.api.services.openDetail(id, itemId),
  });
}

// ---- the values the screens read -----------------------------------------------
// One program as its card needs it: its name, and the button that starts or stops it (its verb, start or stop,
// and what it is doing now as its title).
function recordOf(entry, t, { detail = false } = {}) {
  const state = stateOf(entry);
  const working = store.working.get(entry.id);
  const record = { id: entry.id, label: entry.label, icon: entry.icon || "plug", known: true };
  if (working) {
    return { ...record, runVerb: working === "stop" ? "stop" : "start", runTitle: t(`services.action.${working === "stop" ? "stopping" : "starting"}`), runDisabled: true };
  }
  if (entry.running) {
    return { ...record, runVerb: "stop", runTitle: t("services.action.stopTitle", { name: entry.label }), runDisabled: false };
  }
  return {
    ...record,
    runVerb: "start",
    runTitle: !entry.canStart ? t("services.warning.noProgram") : !detail && state === "starting" ? t("services.action.starting") : t("services.action.startTitle", { name: entry.label }),
    runDisabled: !entry.canStart || state === "starting",
  };
}

export const derived = {
  // The program a detail screen is about.
  "services.program": (api, _item, { t, read }) => {
    const id = String(read("service") || "");
    const entry = canRead(api) ? entryOf(id) : null;
    return entry
      ? recordOf(entry, t, { detail: true })
      : { id, label: id, icon: "plug", known: false, runVerb: "start", runTitle: "", runDisabled: true };
  },
};

// Values from outside every item, carried into the item's properties by its app (shell/sources).
export const sources = {
  // Every program the server knows, as cards.
  // (Kept by the list as { id, value }: each named by the program's id.)
  "services.entries": async (api, { t }) => {
    if (!store.list) await load(api);
    return canRead(api) ? (store.list || []).map((entry) => ({ id: String(entry.id), value: recordOf(entry, t) })) : [];
  },
};

// ---- what it does ----------------------------------------------------------------
export const actions = {
  // Stop it if it runs (asking first about what was not started from here), start it if it does not.
  "services.toggle": {
    async run({ id }, { api, status, confirm, t }) {
      if (!store.list) await load(api);
      const entry = entryOf(id);
      if (!entry) return {};
      const kind = entry.running ? "stop" : "start";
      try {
        const fresh = await act(api, entry, kind, (one) =>
          confirm("services.confirm.stopBody", { name: one.label, pid: one.pid || "?" }, { title: "services.action.stop", okText: t("services.confirm.stopOk"), danger: true })
        );
        if (!fresh) return {};
        status(kind === "start" ? "services.status.started" : fresh.running ? "services.status.stillRunning" : "services.status.stopped", { name: entry.label });
      } catch (error) {
        // `act` has put the failure on the program's row; this is the window's line.
        status("services.status.failed", { error: error.message || String(error) });
      }
      return {};
    },
  },
  // Ask again: the server, and the questions the asking item registered for the program.
  "services.check": {
    async run({ id, host }, { api }) {
      if (id) store.probes.get(keyOf(host, id))?.(() => {})?.refresh?.();
      await load(api);
      return {};
    },
  },
};

// ---- what is typed ----------------------------------------------------------------
// A field typed into: shown at once, sent when the typing stops (or the window goes: sendDrafts).
function draft(api, entry, key, value) {
  const id = `${entry.id}.${key}`;
  const held = DRAFTS.get(id);
  if (held) clearTimeout(held.timer);
  entry[key] = value;
  const send = () => {
    DRAFTS.delete(id);
    api.services
      .configure(entry.id, { [key]: value })
      .then((fresh) => {
        // What is still being typed in another field is not overwritten.
        for (const other of LAUNCH_KEYS) if (DRAFTS.has(`${entry.id}.${other}`)) fresh[other] = entry[other];
        replace(fresh);
        wake();
      })
      .catch((error) => fail(entry.id, error));
  };
  DRAFTS.set(id, { send, timer: setTimeout(send, SAVE_DELAY_MS) });
}

function sendDrafts() {
  for (const { send, timer } of [...DRAFTS.values()]) {
    clearTimeout(timer);
    send();
  }
}

function toggleLog(api, entry) {
  if (store.logs.has(entry.id)) {
    store.logs.delete(entry.id);
    wake();
    return;
  }
  store.logs.set(entry.id, "");
  wake();
  api.services
    .log(entry.id)
    .then((text) => {
      if (store.logs.has(entry.id)) store.logs.set(entry.id, text);
    })
    .catch(() => {})
    .finally(wake);
}

// What changes what the screens show, as one line: when it is the same as last time nothing is drawn.
const signature = () => JSON.stringify([store.list, [...store.working], [...store.errors], [...store.logs]]);

export const liveProviders = {
  "services.state": (_api, desc, emit) => {
    // (A check answered after the row is gone has nobody to tell.)
    const row = { desc, emit, running: undefined, closed: false, repaint: () => row.closed || paint(row) };
    let stop = subscribe(desc.api, row.repaint);
    const stopSaying = core.onRunText((itemId, service) => {
      if (row.desc.item?.id === itemId && row.desc.params?.service === service) row.repaint();
    });
    row.repaint();
    return {
      update(now) {
        const before = row.desc;
        row.desc = now;
        if (before.api !== now.api) {
          stop();
          stop = subscribe(now.api, row.repaint);
          row.running = undefined;
        }
        row.repaint();
      },
      dispose() {
        row.closed = true;
        stop();
        stopSaying?.();
      },
    };
  },
};

// ---- the screens -------------------------------------------------------------------------------
// What is in them is what the server says of each program right now, so they are drawn here.
const RUNNING = new Map(); // detail item id -> whether its program ran when it was last drawn

// The rows of one program's card: how it is found and started (typed, sent after a pause), and its output.
function rowNodes(fw, hostApi, id) {
  const { NODES, row, t } = fw.core;
  const { describe } = fw;
  const entry = entryOf(String(id || ""));
  if (!entry || !canRead(hostApi)) return [];
  const state = stateOf(entry);
  // `type`: "filepath" for what is a place (the program, the folder to start in), so a path from the
  // File Manager can be pasted or linked in. `hint` is what an empty field shows.
  const text = (key, labelKey, type = "string", hint = "") =>
    describe(
      { type, ...(hint ? { placeholder: hint } : {}), read: () => entry[key] || "", write: (_api, value) => draft(hostApi, entry, key, String(value)) },
      { api: hostApi, key: `${entry.id}-${key}`, label: t(labelKey) }
    );
  // Where it answers is the profile's, not this window's: the relays and the items that use the program
  // read the same key.
  const address = describe(
    {
      type: "string",
      read: () => hostApi.app.get(entry.urlKey) || entry.url || "",
      write: (_api, value) => {
        hostApi.app.set(entry.urlKey, String(value).trim());
        wake();
      },
    },
    { api: hostApi, key: `${entry.id}-url`, label: t("services.field.url") }
  );
  // What would be started when nothing is typed is the program found on this PC, so it is what an empty
  // field shows.
  const command = text("command", "services.field.command", "filepath", (entry.detected && entry.detected.command) || t("services.hint.command"));
  const args = text("args", "services.field.args", "string", (entry.detected && !entry.command && entry.detected.args) || "");
  const cwd = text("cwd", "services.field.cwd", "filepath", t("services.hint.cwd"));
  // How it gives way when another is switched to: its models let go (where it can), ended, or left alone.
  const way = describe(
    {
      type: "enum",
      options: [
        ...(entry.canFree ? [{ value: "free", label: t("services.switch.free") }] : []),
        { value: "stop", label: t("services.switch.stop") },
        { value: "keep", label: t("services.switch.keep") },
      ],
      read: () => entry.switch || (entry.canFree ? "free" : "stop"),
      write: (_api, value) => {
        entry.switch = value;
        hostApi.services
          .configure(entry.id, { switch: value })
          .then((fresh) => {
            replace(fresh);
            wake();
          })
          .catch((error) => fail(entry.id, error));
      },
    },
    { api: hostApi, key: `${entry.id}-switch`, label: t("services.field.switch") }
  );

  const failure = store.errors.get(entry.id);
  const statusText =
    failure ||
    t(`services.value.${state}`) +
      (entry.running && entry.version ? `  ${entry.version}` : "") +
      (entry.pid && entry.running ? `  (${t(entry.managed ? "services.value.managed" : "services.value.external", { pid: entry.pid })})` : "");

  // What it holds now: only for a program that can say, while it runs.
  const models = entry.hasModels && entry.running
    ? [row("models", t("services.field.models"), modelsOf(entry).join(", ") || t("services.value.noModels"))]
    : [];
  const nodes = [NODES.props(`rows-${entry.id}`, [row("status", t("services.field.status"), statusText), ...models, address, command, args, cwd, way])];
  if (entry.hasLog || store.logs.has(entry.id)) {
    nodes.push(
      NODES.actions(`log-tools-${entry.id}`, [
        { key: `log-${entry.id}`, verb: "log", title: t("services.action.logTitle"), run: () => toggleLog(hostApi, entry) },
      ])
    );
    if (store.logs.has(entry.id)) {
      nodes.push(
        NODES.control(`log-${entry.id}`, {
          control: "texteditor",
          desc: describe(
            { type: "string", readonly: true, read: () => store.logs.get(entry.id) || "", write: () => {} },
            { api: hostApi, key: `${entry.id}-log`, label: t("services.action.log") }
          ),
          placeholder: t("services.log.empty"),
        })
      );
    }
  }
  return nodes;
}

// A program's card: its start/stop button leads the header, `tools` after it, `children` in it.
function programCard(fw, record, run, tools, children) {
  const { NODES } = fw.core;
  const lead = record.known === false
    ? []
    : [{ key: "run", verb: record.runVerb, primary: true, title: record.runTitle, disabled: record.runDisabled, run }];
  return NODES.card(`svc-${record.id}`, record.label, children, [...lead, ...tools], { icon: record.icon });
}

// The programs an item asks about: the one its details were opened for, then the others it has a row for.
function programsOf(host, id) {
  const asked = host ? [...store.probes.keys()].filter((key) => key.startsWith(`${host}:`)).map((key) => key.slice(host.length + 1)) : [];
  return [...new Set([id, ...asked])];
}

// Subscribe for the lifetime of each visible screen, without a hidden control.
function screenWatch(fw) {
  const mounted = new Map();
  return {
    mount(screen) {
      const key = screen.ctx.windowId;
      mounted.get(key)?.();
      let drawn = signature();
      mounted.set(key, subscribe(screen.api, () => {
        const now = signature();
        if (now === drawn) return;
        drawn = now;
        fw.core.refreshAll();
      }));
    },
    unmount(screen) {
      const key = screen.ctx.windowId;
      sendDrafts();
      mounted.get(key)?.();
      mounted.delete(key);
    },
  };
}

export const screens = {
  // Every program: one card each, with the rows it is found and started by.
  "services.manager": (fw) => {
    const { NODES, t } = fw.core;
    const watch = screenWatch(fw);
    return {
      ...watch,
      // Whether switching is on is asked as a window opens: the body is also drawn with none, for the check at start-up.
      mount(screen) {
        watch.mount(screen);
        if (store.switching !== undefined || !canRead(screen.api)) return;
        store.switching = null;
        screen.api.services.switching().then((on) => {
          store.switching = on;
          fw.core.refreshAll();
        }).catch(() => {});
      },
      body(screen) {
        const api = screen.api;
        const records = canRead(api) ? (store.list || []).map((entry) => recordOf(entry, t)) : [];
        // Letting go of its models, for a program that can and is running.
        const freeTool = (record) => {
          const entry = entryOf(record.id);
          return entry && entry.canFree && entry.running && api.available("services:write")
            ? [{ key: "free", verb: "unload", title: t("services.action.free"), run: () => api.services.free(record.id).then((fresh) => (replace(fresh), wake())).catch((error) => fail(record.id, error)) }]
            : [];
        };
        const cards = records.map((record) => programCard(fw, record, () => screen.run("run", { id: record.id }), freeTool(record), rowNodes(fw, api, record.id)));
        // Switching: on a PC that cannot hold them all, each action makes room for the programs it needs.
        const switching = fw.describe(
          {
            type: "boolean",
            read: () => Boolean(store.switching),
            write: (_api, on) => {
              store.switching = Boolean(on);
              api.services.setSwitching(Boolean(on)).then((now) => {
                store.switching = now;
                fw.core.refreshAll();
              }).catch(() => {});
            },
          },
          { api, key: "services-switching", label: t("services.field.switching") }
        );
        return [
          NODES.section("switching", t("services.section.switching"), [NODES.props("switching-rows", [switching])], { hint: t("services.hint.switching") }),
          NODES.section("all", t("services.section.all"), [
            NODES.listCard("programs", cards, {
              tools: [{ key: "check", verb: "refresh", title: t("services.action.check"), run: () => screen.run("check") }],
            }),
          ]),
        ];
      },
    };
  },

  // One program, as an asking item pins it: the programs that item asks about, an element each with its checklist.
  "services.detail": (fw) => {
    const { NODES, t } = fw.core;
    return {
      ...screenWatch(fw),
      body(screen) {
        const api = screen.api;
        const host = String(screen.read("host") || "");
        const ids = programsOf(host, String(screen.read("service") || ""));
        const rechecks = [];
        const cards = ids.map((id) => {
          const entry = canRead(api) ? entryOf(id) : null;
          const record = entry ? recordOf(entry, t, { detail: true }) : { id, label: id, icon: "plug", known: false };
          const view = canRead(api) ? viewOf(id, keyOf(host, id), () => fw.core.refreshAll(), t) : null;
          if (!view) return NODES.card(`svc-${id}`, record.label, [], [], { empty: t(store.list ? "services.value.unknownService" : "services.value.unknown") });
          // The program started or stopped since the last draw: what the asking item checks is asked again.
          const key = `${screen.item.id}:${id}`;
          const was = RUNNING.get(key);
          if (was !== undefined && was !== view.entry.running && view.recheck) setTimeout(view.recheck, 0);
          RUNNING.set(key, view.entry.running);
          if (view.recheck) rechecks.push(view.recheck);
          return programCard(fw, record, () => screen.run("run", { id }), [], [NODES.control("checks", { control: "checklist", checks: view.rows })]);
        });
        const check = () => {
          rechecks.forEach((recheck) => recheck());
          return screen.run("check");
        };
        return [
          NODES.listCard("programs", cards, {
            icon: "plug",
            tools: [{ key: "refresh", verb: "refresh", title: t("services.action.check"), run: check }],
          }),
        ];
      },
    };
  },
};

