/* Apps scripts: the values the screens read, what they do and the screen. */
import { createScreens } from "./screens.js";

// The apps as a list of values, so each card is a port: an entry is an app value with its id; carried, it
// is that app (the kind `app`), and nothing is put into one.
// An app as a card shows it: the name it goes by, its icon, whether it is built in or back to its default, whether
// history leaves it out, and its windows as a layout tree -- of a built-in app, or of one of your own that has more
// than its one main window (a card of one window alone says so, and draws none).
const hasWindows = (app) => Boolean(app.builtin || !app.oneWindow);
const entryOf = (app, tree, t) => {
  return {
    id: app.id,
    name: app.name,
    title: app.builtin && app.overridden ? `${app.name} · ${t("apps.value.overridden")}` : app.name,
    icon: app.icon || "window",
    builtin: Boolean(app.builtin),
    pristine: !app.overridden,
    excludeHistory: Boolean(app.excludeHistory),
    hasTree: hasWindows(app),
    tree,
  };
};

export const derived = {
  editorApp: {
    // The app as a value, through the card: carried out, it is the app; an app carried in (with its id,
    // from the list) puts the editor on it; a value with no id -- a preset loaded, a value pasted --
    // becomes what the editor's app is (or a new app of your own, when the editor has none).
    read: (api, item) => (item.props.target && api.apps.get(item.props.target)) || {},
    write: async (api, value, item) => {
      if (!value) return;
      if (value.id && api.apps.get(value.id)) {
        api.items.set(item.id, "target", value.id);
        return;
      }
      if (!value.type) return;
      const { id: _id, ...rest } = value;
      const now = item.props.target ? api.apps.get(item.props.target) : null;
      if (now) {
        // A built-in app keeps its own main window.
        const { type, ...fields } = rest;
        await api.apps.set(now.id, now.builtin || type === now.type ? fields : rest);
        return;
      }
      api.items.set(item.id, "target", await api.apps.add(rest));
    },
  },
};

// Values from outside every item, carried into the item's properties by its app (shell/sources).
const keptApp = (one) => ({ id: String(one.id), value: one });
const entries = (api, t, builtin) => {
  const apps = api.apps.list().filter((one) => Boolean(one.builtin) === builtin);
  return apps.map((one) => keptApp(entryOf(one, hasWindows(one) ? api.apps.tree(one.id) : null, t)));
};
export const sources = {
  // Kept by the list as { id, value }: each named by the app's id.
  "apps.list": (api) => api.apps.list().map(keptApp),
  // Your own apps, and the built-in ones.
  "apps.own": (api, { t }) => entries(api, t, false),
  "apps.builtin": (api, { t }) => entries(api, t, true),
};

// ---- what it does ------------------------------------------------------------------------------
export const actions = {
  // Something the screens have to say to the person.
  "apps.say": {
    async run({ text }, { status }) {
      status(String(text ?? ""));
      return {};
    },
  },
  // An app of your own is taken away, once asked.
  "apps.remove": {
    async run({ id, name }, { api, confirm, status }) {
      const ok = await confirm("apps.confirm.remove", { name }, { title: name, danger: true });
      if (!ok) return {};
      try {
        await api.apps.remove(id);
      } catch (error) {
        status("mu.status.changeFailed", { error: String((error && error.message) || error) });
      }
      return {};
    },
  },
  // An app opened, where a guide is clicked.
  "apps.place": {
    async run({ id }, { api, status }) {
      try {
        await api.apps.place(id);
      } catch (error) {
        status("mu.status.openFailed", { error: String((error && error.message) || error) });
      }
      return {};
    },
  },
  // The editor, on an app -- or, with none, an empty one to drop a window into.
  "apps.edit": {
    async run({ id }, { api }) {
      await api.layout.start({ launch: "apps.editor", props: { target: id || "" } });
      return {};
    },
  },
  // A built-in app back to its default.
  "apps.reset": {
    async run({ id }, { api, status }) {
      try {
        await api.apps.reset(id);
      } catch (error) {
        status("mu.status.changeFailed", { error: String((error && error.message) || error) });
      }
      return {};
    },
  },
  // History leaves an app out, or takes it back.
  "apps.excludehistory": {
    async run({ id, value }, { api, status }) {
      try {
        await api.apps.set(id, { excludeHistory: Boolean(value) });
      } catch (error) {
        status("mu.status.changeFailed", { error: String((error && error.message) || error) });
      }
      return {};
    },
  },
  // An app carried to the button for a new one is copied as one of your own.
  "apps.adddropped": {
    async run({ value }, { api, status }) {
      const { id: _id, ...rest } = value || {};
      try {
        await api.apps.add(rest);
      } catch (error) {
        status("mu.status.changeFailed", { error: String((error && error.message) || error) });
      }
      return {};
    },
  },
  // This app again, as a new one of your own under a name.
  "apps.keep": {
    async run({ target }, { api, prompt, status }) {
      const app = target ? api.apps.get(target) : null;
      if (!app) return {};
      const name = String((await prompt("mu.prompt.presetName", {}, { title: "apps.action.copyApp", value: app.name })) || "").trim();
      if (!name) return {};
      const { id: _id, builtin: _b, overridden: _o, layoutChanged: _l, oneWindow: _w, ...value } = api.apps.get(app.id) || app;
      try {
        await api.apps.add({ ...value, name });
        status("mu.status.kept", { name });
      } catch (error) {
        status("mu.status.saveFailed", { error: String((error && error.message) || error) });
      }
      return {};
    },
  },
};

// ---- the screens ---------------------------------------------------------------------------------
const built = new WeakMap();
const screenOf = (id) => (fw) => {
  if (!built.has(fw)) built.set(fw, createScreens(fw));
  return built.get(fw)[id];
};
export const screens = {
  "apps.editor": screenOf("apps.editor"),
};
