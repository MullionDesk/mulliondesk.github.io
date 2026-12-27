/* The profile this page is of. The others, and all that is done to them, are the manager's (shell/manager). */

export const sources = {
  "core.profile.name": async (api, { t }) => {
    const now = await api.app.profile();
    return now.temporary ? t("mu.profile.temporary") : now.name || t("mu.profile.default");
  },
  // None beside a throwaway profile (--temp), nor on another device: it comes up on the PC Mullion runs on.
  "core.profile.hasManager": (api) => api.launcher.there(),
  // Whether there is no plugin to work with yet, and a launcher to get some from.
  "core.profile.noPlugins": async (api) => {
    const { manager, noPlugins } = await api.app.profile();
    return Boolean(manager && noPlugins);
  },
};

export const actions = {
  "core.profile.manager": {
    async run(_, { api }) {
      await api.launcher.open();
      return {};
    },
  },
};
