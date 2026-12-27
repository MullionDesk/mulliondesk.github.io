/* Mullion Settings -- the shell-wide profile, edited in place (type id still
 * `settings`). Moved from shell/builtins/settings.js.
 *
 * Its editors are the shell's app settings, whatever registered them, read and
 * written through app:read / app:write: the item holds none of them (they are
 * the profile's), so they are rows the screen makes, not properties of its own.
 * The server, where there is one, is restarted or stopped through app:control. Profiles and plugins
 * are their own apps (profilelist, pluginstatus), on Home beside this one.
 */

let CORE = null;
let describe = null;
export function initialize({ core, describe: describeFn }) {
  CORE = core;
  describe = describeFn;
}

export const screens = {
  "core.settings": () => ({
    body(screen) {
      const { NODES, row, t } = CORE;
      const { api, item, ctx } = screen;
      const failed = (err) => ctx.status(err && err.status === 404 ? t("mu.status.serverOld") : t("mu.action.failed", { error: (err && err.message) || String(err) }));
      // Each app setting as an editor over the profile: those another app edits (`shownIn`, such as the
      // servers' addresses in Connected Software) are left to it.
      const own = api.app.settings().filter((one) => !one.params.shownIn);
      const editors = own.map((one) =>
        describe(
          { ...one.params, type: one.type, read: () => api.app.get(one.key), write: (_api, value) => api.app.set(one.key, value) },
          { key: `${item.id}-${one.key}`, label: one.label }
        )
      );
      // Without a server there is none to restart: the way back to the first layout is there in its place.
      const resetRow = () => ({
        key: "resetLayout",
        type: "",
        label: t("mu.action.resetLayout"),
        control: CORE.CONTROLS.rowbutton,
        params: {
          button: {
            key: "resetLayout",
            verb: "reset",
            title: t("mu.action.resetLayout"),
            confirm: { title: t("mu.action.resetLayout"), message: t("mu.confirm.resetLayoutBody"), okText: t("mu.verb.reset"), danger: true },
            run: () => api.layout.reset(),
          },
        },
      });
      return [
        ...(!CORE.hasService("control") ? [NODES.section("process", t("mu.section.process"), [NODES.props("reset", [resetRow()])])] : [NODES.section("process", t("mu.section.process"), [
          NODES.actions("process", [
            {
              verb: "restart",
              key: "restart",
              title: t("mu.action.restartTitle"),
              confirm: { title: t("mu.confirm.restartTitle"), message: t("mu.confirm.restartBody"), okText: t("mu.confirm.restartOk"), danger: true },
              run: async () => {
                ctx.status(t("mu.status.restarting"));
                let was;
                try {
                  was = await api.app.restart();
                } catch (err) {
                  return failed(err);
                }
                if (await api.app.waitBack(was)) CORE.reloadPage();
                else ctx.status(t("mu.status.restartFailed"));
              },
            },
            {
              verb: "quit",
              key: "quit",
              title: t("mu.action.quitTitle"),
              confirm: { title: t("mu.confirm.quitTitle"), message: t("mu.confirm.quitBody"), okText: t("mu.confirm.quitOk"), danger: true },
              run: async () => {
                try {
                  await api.app.quit();
                  ctx.status(t("mu.status.quit"));
                } catch (err) {
                  failed(err);
                }
              },
            },
          ]),
        ])]),
        NODES.section("own", t("mu.section.properties"), [NODES.props("editors", editors)]),
        // Where they are kept, by profile: a page without a server has none.
        ...(!CORE.hasService("profiles") ? [] : [NODES.section("scope", t("mu.section.scope"), [
          NODES.props("scope", [
            row("storedIn", t("mu.field.storedIn"), t("mu.value.storedIn")),
            row("sharedWith", t("mu.field.sharedWith"), t("mu.value.sharedWith")),
            ...own.map((one) => row(one.key, t("mu.field.raw", { key: one.key }), one.value)),
          ]),
        ])]),
      ];
    },
  }),
};
