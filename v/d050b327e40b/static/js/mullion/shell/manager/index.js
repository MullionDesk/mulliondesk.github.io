/* The manager's screen (the Mullion launcher, as the person knows it): every profile, opened, stopped, made, renamed, updated and taken out of the list.
 * Declared as the shell's builtins are (manifest.json, items/, actions/, scripts/), but the server lists it only where
 * it is the manager's own (backend/handlers/plugins_api.py declaration_dirs): a profile's page has none of it, and
 * its server none of what the actions here ask for (backend/handlers/profiles_api.py). */

import { connect, fetchJSON } from "./deps.js";

export default {
  setup(ctx) {
    const { ITEM_TYPES } = ctx.use("registry");
    const { permissionWords, language } = ctx.use("i18n");
    connect({ server: ctx.use("server") });
    const core = Object.freeze({ permissionWords, language });
    // What the launcher opens with stays open: a profile's page has no type of the manager's, and keeps nothing.
    ctx.fill("apps.kept", () => (ITEM_TYPES["manager.profiles"] ? ["manager.profiles", "manager.plugins", "about.info", "files.browser", "settings"] : []));
    // The app the manager's page is for: boot has it stand first where there is one.
    // `isLauncher`: whether this page is the manager's. `openProfiles` (there alone): the ids of those that are open now.
    const isLauncher = () => Boolean(ITEM_TYPES["manager.profiles"]);
    const openProfiles = async () => (await fetchJSON("/api/profiles", { cache: "no-store" })).profiles.filter((one) => one.open).map((one) => one.id);
    return { managerApp: () => "manager.profiles", managerCore: () => core, isLauncher, openProfiles };
  },
};
