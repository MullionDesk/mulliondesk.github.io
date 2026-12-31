/* The File Manager (`files.*`; the module `files` is what the shell itself does with files).
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `filemanagerCore`: what its scripts are handed as `core`. */

export default {
  setup(ctx) {
    const { NODES } = ctx.use("render").pluginParts;
    const { t } = ctx.use("i18n");
    const { refreshAll } = ctx.use("mount");
    const core = Object.freeze({ NODES, t, refreshAll });
    return { filemanagerCore: () => core };
  },
};
