/* The lessons: in the launcher how plugins are got, in a profile how the screen is worked.
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `tutorialCore`: what its scripts are handed as `core`. */

export default {
  setup(ctx) {
    const { NODES, row } = ctx.use("render").pluginParts;
    const { t } = ctx.use("i18n");
    const { ITEM_TYPES, CONTROLS } = ctx.use("registry");
    const { isLauncher, openProfiles } = ctx.use("manager");
    // `isThere`: whether there is an item of that type (its plugin is here, and on).
    const core = Object.freeze({ NODES, row, t, isLauncher, openProfiles, isThere: (type) => Boolean(ITEM_TYPES[type]), rowbutton: () => CONTROLS.rowbutton });
    return { tutorialCore: () => core };
  },
};
