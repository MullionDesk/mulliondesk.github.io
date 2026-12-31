// What a plugin is handed under the namespaces that reach the backend's services and the
// server itself (permissions hands them out; services:read gets its detail screen there).
import { fetch, fetchJSON, qs, settings } from "./server.js";

export const serverGrants = {
  // ---- capabilities ---------------------------------------------------
  // These wrap endpoints the server already had. The point of routing them
  // through permissions is not new power -- it is that a type's declaration
  // now says what it can reach, and the manifest of the plugin providing it
  // has to agree (see plugins.js).
  //
  // Paths are whatever the server accepts; containment and size limits stay
  // where they were, in backend/security.py and config.MAX_FILE_SIZE. An
  // error from the server arrives as a thrown Error with its message.
  // Nothing is handed out for it: with it a sandboxed plugin reads pictures, video and sound on this PC by their
  // address (plugins/sandboxguard.js diskMedia).
  "fs:media": () => ({}),
  // Nor for this: with it a sandboxed plugin has a folder of its own, `api.folder` (plugins/plugins.js ownFiles).
  "fs:own": () => ({}),
  "fs:read": () => ({
    list: (path = "") => fetchJSON(`/api/fs/list?${qs({ path })}`),
    read: (path) => fetchJSON(`/api/fs/read?${qs({ path })}`),
    // For handing a file to an <img>/<a>, rather than reading it as text.
    downloadUrl: (path) => `/api/fs/download?${qs({ path })}`,
    // A file that is not text (a 3D model), for a plugin that cannot fetch the address above (a sandboxed one).
    bytes: async (path) => {
      const res = await fetch(`/api/fs/download?${qs({ path })}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `${res.status} ${res.statusText}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    },
  }),
  "fs:write": () => ({
    write: (path, content) =>
      fetchJSON("/api/fs/write", { method: "POST", body: { path, content } }),
    mkdir: (parent, name) =>
      fetchJSON("/api/fs/mkdir", { method: "POST", body: { path: parent, name } }),
    remove: (path) => fetchJSON("/api/fs/delete", { method: "POST", body: { path } }),
    rename: (path, newName) =>
      fetchJSON("/api/fs/rename", { method: "POST", body: { path, new_name: newName } }),
  }),

  // One shell command per call, with the working directory passed in and
  // handed back: a shell item keeps its cwd in its own properties, which is
  // what lets several of them live in one tab and survive a reload.
  "shell:exec": () => ({
    run: (command, { cwd } = {}) =>
      fetchJSON("/api/shell/exec", { method: "POST", body: { command, cwd } }),
    program: () => settings.get("shell.program", "cmd"),
  }),

  // The programs Mullion works with (backend/services.py): whether each is
  // answering, and, with the second grant, starting and stopping them and
  // saying how they are started. Apart because it runs programs.
  "services:read": () => ({
    status: () => fetchJSON("/api/services/status", { cache: "no-store" }).then((body) => body.services),
    log: (id) => fetchJSON(`/api/services/log?${qs({ id })}`, { cache: "no-store" }).then((body) => body.log),
    // Whether the programs are switched for each action (one at a time on a PC that cannot hold them all).
    switching: () => fetchJSON("/api/services/switching", { cache: "no-store" }).then((body) => Boolean(body.on)),
  }),
  "services:write": () => ({
    start: (id) => fetchJSON("/api/services/start", { method: "POST", body: { id } }).then((body) => body.service),
    stop: (id) => fetchJSON("/api/services/stop", { method: "POST", body: { id } }).then((body) => body.service),
    configure: (id, config) =>
      fetchJSON("/api/services/config", { method: "POST", body: { id, ...config } }).then((body) => body.service),
    // Its models let go, the program left running (ComfyUI, Ollama).
    free: (id) => fetchJSON("/api/services/free", { method: "POST", body: { id } }).then((body) => body.service),
    setSwitching: (on) => fetchJSON("/api/services/switching", { method: "POST", body: { on: Boolean(on) } }).then((body) => {
      // What the page holds of the profile follows (the action runner reads it there).
      settings.cache.serviceSwitching = Boolean(body.on);
      return Boolean(body.on);
    }),
  }),
  // What this Mullion is: its version, and what it runs on (backend/about.py).
  "about:read": () => ({
    info: () => fetchJSON("/api/about", { cache: "no-store" }),
  }),
  // The processes on this PC with the ports each has open, and ending one
  // (backend/processes.py). Apart from services because it reaches every program.
  // The server's tasks (backend/tasks.py): every caller's, so not for a sandboxed plugin.
  "tasks:read": () => ({
    list: () => fetchJSON("/api/tasks", { cache: "no-store" }).then((body) => body.tasks),
  }),
  "tasks:write": () => ({
    cancel: (id) => fetchJSON("/api/tasks/cancel", { method: "POST", body: { id } }),
    // A finished one taken off the list; with no id, every finished one.
    forget: (id = "") => fetchJSON("/api/tasks/forget", { method: "POST", body: { id } }),
    // `work()` done by one page of this browser at a time; left undone while another is at it.
    alone: (work) => {
      const locks = globalThis.navigator?.locks;
      if (!locks) return Promise.resolve(work());
      return locks.request("mullion-tasks", { ifAvailable: true }, (lock) => (lock ? work() : undefined));
    },
  }),
  "processes:read": () => ({
    list: () => fetchJSON("/api/processes", { cache: "no-store" }).then((body) => body.processes),
  }),
  "processes:write": () => ({
    kill: (pid, { tree = false } = {}) => fetchJSON("/api/processes/kill", { method: "POST", body: { pid, tree } }),
  }),

  // Every profile (backend/profiles.py): where the data is kept, one directory each. Each that is open has a server
  // of its own. Only the manager's server answers these (shell/manager), each with the list as it is then.
  "profiles:manage": () => ({
    list: () => fetchJSON("/api/profiles", { cache: "no-store" }),
    // `dir`: a full path to keep it in; left out, it is made under profiles/ beside the server.
    create: (name, dir = "") => fetchJSON("/api/profiles/create", { method: "POST", body: { name, dir } }),
    rename: (id, name) => fetchJSON("/api/profiles/rename", { method: "POST", body: { id, name } }),
    remove: (id) => fetchJSON("/api/profiles/remove", { method: "POST", body: { id } }),
    // The one that is opened when no other is asked for: nothing restarts.
    setDefault: (id) => fetchJSON("/api/profiles/default", { method: "POST", body: { id } }),
    // How its page comes up: "browser", "window" (one of Mullion.exe's), "none".
    setShown: (id, shown) => fetchJSON("/api/profiles/shown", { method: "POST", body: { id, shown } }),
    // Its icon ("" for none) and that one's colour (#rrggbb); what is left out stays.
    setIcon: (id, { icon, color } = {}) => fetchJSON("/api/profiles/icon", { method: "POST", body: { id, icon, color } }),
    // Whether its server answers the other machines of the network: one that is open is started again.
    setLan: (id, on) => fetchJSON("/api/profiles/lan", { method: "POST", body: { id, on } }),
    // The port its server always answers on, as it is written ("": a free one, another each time): one that is open goes on where it is.
    setPort: (id, port) => fetchJSON("/api/profiles/port", { method: "POST", body: { id, port } }),
    // Its page comes up (`shown`: how, this once), its server started when it was not running.
    open: (id, shown = null) => fetchJSON("/api/profiles/open", { method: "POST", body: { id, shown } }),
    stop: (id) => fetchJSON("/api/profiles/stop", { method: "POST", body: { id } }),
    // Its data brought to the version of this program: {backup}, where it was copied to first.
    update: (id) => fetchJSON("/api/profiles/update", { method: "POST", body: { id } }),
    showFolder: (id) => fetchJSON("/api/profiles/folder", { method: "POST", body: { id } }),
    setAtStart: (on) => fetchJSON("/api/profiles/at-start", { method: "POST", body: { on } }),
  }),
  // The plugins got from repositories (backend/plugin_install.py), of all the profiles together. Only the launcher's server
  // answers these (shell/manager); each but `plan`, `job` and `cancel` with all of it as it is then. Nothing outside this PC is
  // asked but by addRepository, check and install.
  "plugins:install": () => ({
    offered: () => fetchJSON("/api/plugins/repositories", { cache: "no-store" }),
    addRepository: (url) => fetchJSON("/api/plugins/repositories/add", { method: "POST", body: { url } }),
    removeRepository: (url) => fetchJSON("/api/plugins/repositories/remove", { method: "POST", body: { url } }),
    // `unread`: {address: why} of those that could not be read.
    check: () => fetchJSON("/api/plugins/repositories/check", { method: "POST", body: {} }),
    // What getting one puts in place: {plan: [row]}, itself last.
    plan: (repository, id) => fetchJSON("/api/plugins/plan", { method: "POST", body: { repository, id } }),
    // [{repository, id, sha256, agreed}], one after another; `job` says how far it is. `agreed`: the permissions the person was
    // told of that the one in place does not have (a row's `added`), without which it is not replaced.
    install: (plugins) => fetchJSON("/api/plugins/install", { method: "POST", body: { plugins } }),
    job: () => fetchJSON("/api/plugins/job", { cache: "no-store" }),
    cancel: () => fetchJSON("/api/plugins/cancel", { method: "POST", body: {} }),
    installZip: (path) => fetchJSON("/api/plugins/install-zip", { method: "POST", body: { path } }),
    uninstall: (id, together = false) => fetchJSON("/api/plugins/uninstall", { method: "POST", body: { id, together } }),
  }),
  // A newer version of Mullion itself (backend/self_update.py). Only the launcher's server answers these (shell/about), each with
  // how it stands then. Nothing outside this PC is asked but by check and download.
  "update:install": () => ({
    info: () => fetchJSON("/api/update", { cache: "no-store" }),
    check: () => fetchJSON("/api/update/check", { method: "POST", body: {} }),
    // It comes while the rest goes on: `info` says how far it is.
    download: () => fetchJSON("/api/update/download", { method: "POST", body: {} }),
    cancel: () => fetchJSON("/api/update/cancel", { method: "POST", body: {} }),
    // Mullion quits, with every profile that is open, and starts again.
    restart: () => fetchJSON("/api/update/restart", { method: "POST", body: {} }),
    // The page of the release, in the browser.
    page: () => fetchJSON("/api/update/page", { method: "POST", body: {} }),
  }),
  // The way to the launcher, where profiles and plugins are: whether there is one to open from here, and opening it. All a
  // plugin needs that sends the person there to get something, without what app:control reaches.
  "launcher:open": () => ({
    there: () => fetchJSON("/api/profiles/current", { cache: "no-store" }).then((one) => Boolean(one.manager)),
    open: () => fetchJSON("/api/profiles/manager", { method: "POST", body: {} }).then(() => true),
  }),
  // The server process itself: stopping it, and starting it again (see
  // backend/handlers/control_api.py). Apart from app:write because it ends
  // the session for every tab, not just changes a setting.
  "app:control": () => ({
    quit: () => fetchJSON("/api/control/quit", { method: "POST", body: {} }),
    // The profile this page is of, and the manager, where the others are: {name, temporary, manager}.
    profile: () => fetchJSON("/api/profiles/current", { cache: "no-store" }),
    openManager: () => fetchJSON("/api/profiles/manager", { method: "POST", body: {} }),
    // Resolves with the id of the server that was asked; waitBack(id) then
    // resolves true once a server with another id answers, false when none
    // does within `timeout` ms.
    restart: () =>
      fetchJSON("/api/control/restart", { method: "POST", body: {} }).then((body) => body.boot),
    waitBack: async (was, { timeout = 90000, interval = 500 } = {}) => {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, interval));
        try {
          const body = await fetchJSON("/api/control/status", { cache: "no-store" });
          if (body && body.boot && body.boot !== was) return true;
        } catch {
          // Down between the old server and the new one: keep asking.
        }
      }
      return false;
    },
  }),
};
