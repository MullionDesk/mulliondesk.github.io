/* The profiles, for the manager's screen: what the server says of them (backend/profiles.py `describe`) as the list
 * shows it, and what its buttons do. */

const size = (bytes) => (bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

// Profiles are opened and closed elsewhere too (the tray, a profile's own page, a terminal): asked again this often.
const EVERY_MS = 2000;
let timer = 0;

// The last answer, the same one for the sources that are read together; every action's answer is the newest.
let asked = { at: 0, answer: null };
// Whether the launcher comes up as Mullion starts, as the server said last.
let atStart = true;
// The profiles, as it said last.
let last = [];
const keep = (answer) => {
  asked = { at: Date.now(), answer: Promise.resolve(answer).then((said) => (({ atStart, profiles: last } = said), said)) };
  return asked.answer;
};
const state = (api) => (Date.now() - asked.at < 300 ? asked.answer : keep(api.profiles.list()));
const doing = async (work) => {
  try {
    return await work;
  } finally {
    asked.at = 0;
  }
};
// The profile an action is for, as it is now.
const profileOf = async (api, id, t) => {
  const one = (await state(api)).profiles.find((each) => each.id === id);
  if (!one) throw new Error(t("manager.gone"));
  return { ...one, name: nameOf(one, t) };
};
const nameOf = (one, t) => one.name || t("manager.default");
// Where it is opened by: of one that answers the network, the address that is the same from every machine there.
const addressOf = (one) => one.lanUrl || one.url;
// Its address is there while it runs (another each time), and is of use where the person is to go there: not of a window,
// unless other machines go there too.
const hasAddress = (one) => one.shown !== "window" || one.lan || Boolean(one.lanUrl);

function shown(one, t) {
  const now = one.outdated ? "manager.state.outdated" : one.open ? "manager.state.open" : "manager.state.closed";
  return {
    state: t(now),
    shown: one.shown,
    lan: one.lan,
    fixedPort: one.port ? String(one.port) : "",
    isDefault: one.default,
    hasUrl: hasAddress(one),
    url: addressOf(one) || t("manager.noUrl"),
    canCopy: hasAddress(one) && Boolean(addressOf(one)),
    openTitle: t(one.shown === "window" ? "manager.openInWindow" : "manager.openInBrowser"),
    data: one.bytes ? size(one.bytes) : t("manager.noData"),
    dir: one.dir,
    verb: one.outdated ? "refresh" : one.open ? "stop" : "launch",
    verbTitle: t(one.outdated ? "manager.updateTitle" : one.open ? "manager.stopTitle" : one.shown === "none" ? "manager.startTitle" : "manager.launchTitle"),
    open: one.open,
    canRemove: !one.default && !one.open,
    hasFolder: one.there,
  };
}

export const sources = {
  "manager.profiles": async (api, { t, refresh }) => {
    clearTimeout(timer);
    timer = setTimeout(refresh, EVERY_MS);
    return (await state(api)).profiles.map((one) => ({ id: one.id, value: { name: nameOf(one, t), kind: "profiledata", value: shown(one, t) } }));
  },
};

// The launcher's own setting, kept by the server beside the profiles: read of the last answer (the list asks for it), and
// told to the server when it is changed.
const iconOf = (item) => last.find((one) => one.id === item.props.profile) || {};
// Seen at once, and told to the server; what it answered before the last change is of no use any more.
let changes = 0;
let redraw = () => {};
const setIcon = async (api, item, change) => {
  const mine = ++changes;
  Object.assign(iconOf(item), change);
  const answer = await doing(api.profiles.setIcon(item.props.profile, change));
  if (mine !== changes) return;
  await keep(answer);
  redraw();
};

export const derived = {
  "manager.icon": { read: (_api, item) => iconOf(item).icon || "", write: (api, icon, item) => setIcon(api, item, { icon }) },
  "manager.iconColor": { read: (_api, item) => iconOf(item).color || "", write: (api, color, item) => setIcon(api, item, { color }) },
  "manager.hasIcon": (_api, item, { refresh }) => ((redraw = refresh), Boolean(iconOf(item).icon)),
  "manager.iconOf": (_api, item, { t }) => nameOf(iconOf(item), t),
  "manager.atStart": {
    read: () => atStart,
    async write(api, value) {
      atStart = Boolean(value);
      keep(await doing(api.profiles.setAtStart(atStart)));
    },
  },
};

// Stopping a profile stops what it is running: asked about first, and only then.
const mayStop = (busy, name, { confirm, t }, title) =>
  !busy || confirm("manager.stopBody", { name }, { title, okText: t("mu.verb.stop"), danger: true });

// Its server is started where it was not running. Why one does not start is said where that was asked for, with the way to
// try again: the port it is fixed to may be in use for now.
async function launch(api, id, { confirm, t }, how) {
  for (;;) {
    try {
      return await doing(api.profiles.open(id, how));
    } catch (error) {
      if (!(await confirm("manager.openRefused", { error: error.message }, { title: "manager.openRefusedTitle", okText: t("manager.openAgain") }))) return null;
    }
  }
}

// The port that is being settled: of which profile, and whether it was, in the end. One is typed and the start pressed in one
// go, and it is not to start on another port meanwhile, nor when the one that was typed was given up. They are settled one
// after another (port.json: queue), so one typed while another is on its way begins only as that one ends: looked at again then.
let settling = null;
async function portSettled(id) {
  let kept = true;
  while (settling) {
    const { of, done } = settling;
    const was = await done;
    if (of === id) kept = was;
    await new Promise((next) => setTimeout(next));
  }
  return kept;
}

export const actions = {
  // The settings first: the screen that asked goes with the layout it stands in.
  "manager.reset": {
    async run({ atStart: value }, { api }) {
      atStart = Boolean(value);
      keep(await doing(api.profiles.setAtStart(atStart)));
      api.layout.reset();
    },
  },
  "manager.create": {
    async run({ name, dir }, { api }) {
      await doing(api.profiles.create(String(name || "").trim(), String(dir || "").trim()));
      api.window.back();
      return { name: "", dir: "" };
    },
  },
  // Mullion.exe opens it, in the browser or in a window of its own: this page may be in a window itself. Asked for by its
  // button, the page of one that comes up nowhere is opened all the same: in the browser.
  "manager.open": {
    async run({ id }, said) {
      const { api, t } = said;
      const { shown: how } = await profileOf(api, id, t);
      await launch(api, id, said, how === "window" ? "window" : "browser");
      return {};
    },
  },
  "manager.copy": {
    async run({ id }, { api, status, t }) {
      status((await api.clipboard.writeText(addressOf(await profileOf(api, id, t)) || "")) ? "manager.copied" : "manager.copyFailed");
      return {};
    },
  },
  "manager.shown": {
    async run({ id, value }, { api }) {
      await doing(api.profiles.setShown(id, value));
      return {};
    },
  },
  "manager.noicon": {
    async run({ id }, { api }) {
      keep(await doing(api.profiles.setIcon(id, { icon: "" })));
      return {};
    },
  },
  // As it was typed: one that cannot be had is asked for again, with why not, until there is one or it is given up. A server that
  // runs stays where its pages ask it.
  "manager.port": {
    async run({ id, value }, { api, prompt, status, t }) {
      let settled;
      settling = { of: id, done: new Promise((resolve) => (settled = resolve)) };
      let typed = String(value ?? "");
      let done = false;
      try {
        while (!done) {
          try {
            const { profiles } = await keep(await doing(api.profiles.setPort(id, typed)));
            const one = profiles.find((each) => each.id === id);
            if (one?.port && one.url && Number(new URL(one.url).port) !== one.port) status("manager.portLater", { name: nameOf(one, t), port: String(one.port) });
            done = true;
          } catch (error) {
            const again = await prompt("manager.portRefused", { error: error.message }, { title: "manager.port", value: typed });
            if (again === null) break;
            typed = again;
          }
        }
      } finally {
        settling = null;
        settled(done);
      }
      return {};
    },
  },
  // Who a server answers is settled as it starts: one that runs is started again, which is asked about first. (The switch is as
  // it was until that is done: pressed again meanwhile, it is the same once more, and by its turn nothing is left to do.)
  "manager.lan": {
    async run({ id, value }, { api, confirm, t }) {
      const { open, busy, name, lan } = await profileOf(api, id, t);
      if (Boolean(lan) === Boolean(value)) return {};
      if (open && !(await confirm(busy ? "manager.lanBusyBody" : "manager.lanBody", { name }, { title: "manager.lanTitle", okText: t("mu.verb.restart"), danger: Boolean(busy) }))) return {};
      await doing(api.profiles.setLan(id, Boolean(value)));
      return {};
    },
  },
  // Started (and opened, as the profile says) or stopped. Data of an older version is brought to this one instead: until then
  // no server opens it.
  "manager.toggle": {
    async run({ id }, said) {
      const { api, confirm, status, t } = said;
      const { name, outdated, open, busy } = await profileOf(api, id, t);
      if (open) {
        if (await mayStop(busy, name, said, "manager.stopTitle")) await doing(api.profiles.stop(id));
        return {};
      }
      if (!outdated) {
        if (await portSettled(id)) await launch(api, id, said);
        return {};
      }
      if (!(await confirm("manager.updateBody", { name }, { title: "manager.updateTitle", okText: t("mu.verb.refresh") }))) return {};
      const { backup } = await doing(api.profiles.update(id));
      if (backup) status("manager.updated", { name });
      return {};
    },
  },
  "manager.default": {
    async run({ id }, { api }) {
      await doing(api.profiles.setDefault(id));
      return {};
    },
  },
  "manager.rename": {
    async run({ id, value }, { api }) {
      const next = String(value || "").trim();
      if (next) await doing(api.profiles.rename(id, next));
      return {};
    },
  },
  // One made here keeps its folder, renamed; one kept elsewhere is not touched.
  "manager.remove": {
    async run({ id }, { api, confirm, t }) {
      const { name, managed } = await profileOf(api, id, t);
      if (await confirm(managed ? "manager.removeBody" : "manager.removeOutsideBody", { name }, { title: "manager.removeTitle", okText: t("mu.verb.release"), danger: true })) await doing(api.profiles.remove(id));
      return {};
    },
  },
  "manager.folder": {
    async run({ id }, { api }) {
      await api.profiles.showFolder(id);
      return {};
    },
  },
};
