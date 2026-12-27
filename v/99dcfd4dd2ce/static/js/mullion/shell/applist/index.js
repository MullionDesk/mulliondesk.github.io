/* The app list and the app editor (`apps.*`; the apps themselves are the module `apps`).
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `applistCore`: what its scripts are handed as `core`. */

export default {
  setup(ctx) {
    const { NODES, row } = ctx.use("render").pluginParts;
    const { t } = ctx.use("i18n");
    const core = Object.freeze({ NODES, row, t });
    return { applistCore: () => core };
  },
};
