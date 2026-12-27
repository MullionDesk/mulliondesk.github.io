/* The update of Mullion itself, in the launcher's About Mullion: how it stands (backend/self_update.py `describe`), and what
 * its buttons do. In the launcher of a copy that was given out alone: elsewhere there is nothing to update from here, and
 * nothing of it is shown. Nobody outside this PC is asked but at a press. */

// How it stood when it was last asked; `drawers`: every window that shows it, to be drawn again when it is another.
let said = null;
let asking = null;
let following = false; // a download this page asked for says how far it is itself
const drawers = new Set();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const percent = ({ job }) => (job?.size ? Math.floor((job.bytes / job.size) * 100) : 0);

function take(api, answer) {
  said = answer;
  for (const draw of drawers) draw();
  // (One that was begun before this page was opened.)
  if (said.state === "coming" && !following) setTimeout(() => !following && reload(api), 1000);
  return said;
}
const ask = async (api) => ((await api.about.info())?.launcher ? api.update.info() : { state: "none" });
const reload = (api) => (asking ||= ask(api).then((answer) => take(api, answer))
  .catch((error) => console.error("[mullion] how the update stands could not be read:", error.message || error))
  .finally(() => (asking = null)));

function shown(now, t) {
  const { state, version } = now;
  return {
    state: version === "?" ? t("about.update.someNewer") : t(`about.update.${state === "byHand" ? "offered" : state}`, { version, percent: percent(now) }),
    canCheck: state !== "coming",
    canSee: state === "offered" || state === "ready",
    canGet: state === "offered" || state === "coming",
    canRestart: state === "ready",
    last: now.failed ? t("about.update.failed", { version: now.failed }) : now.notUpdated ? t("about.update.inUse") : "",
    hasLast: Boolean(now.failed || now.notUpdated),
    how: t("about.update.byHand"),
    hasHow: state === "byHand",
  };
}

export const derived = {
  "about.update": (api, _item, { t, refresh }) => {
    if (refresh) drawers.add(refresh);
    if (!said) reload(api);
    return said && said.state !== "none" ? [{ id: "update", value: shown(said, t) }] : [];
  },
};

export const actions = {
  "about.updateCheck": {
    async run(_inputs, { api }) {
      take(api, await api.update.check());
      return {};
    },
  },
  "about.updateChanges": {
    async run(_inputs, { api }) {
      take(api, await api.update.page());
      return {};
    },
  },
  "about.updateDownload": {
    async run(_inputs, { api, signal, progress, status }) {
      const stop = () => api.update.cancel().catch(() => {});
      following = true;
      try {
        take(api, await api.update.download());
        signal.addEventListener("abort", stop);
        if (signal.aborted) stop();
        while (said.state === "coming") {
          progress("about.update.progress", { version: said.version, percent: percent(said) });
          await wait(300);
          take(api, await api.update.info());
        }
      } finally {
        following = false;
      }
      if (said.job?.error) throw new Error(said.job.error);
      if (said.state === "ready") status("about.update.done", { version: said.version });
      return {};
    },
  },
  // Mullion quits with every profile that is open: said before, with those where something is running.
  "about.updateRestart": {
    async run(_inputs, { api, confirm, t }) {
      const { state, open = [] } = take(api, await api.update.info());
      if (state !== "ready") throw new Error(t("about.update.gone"));
      const names = (all) => all.map((one) => one.name).join(", ");
      const busy = open.filter((one) => one.busy);
      const lines = [t("about.update.openLine", { names: names(open) }), busy.length ? t("about.update.busyLine", { names: names(busy) }) : ""];
      if (!open.length || (await confirm(lines.filter(Boolean).join("\n"), {}, { title: "about.update.restart", okText: t("mu.verb.restart"), danger: busy.length > 0 }))) await api.update.restart();
      return {};
    },
  },
};
