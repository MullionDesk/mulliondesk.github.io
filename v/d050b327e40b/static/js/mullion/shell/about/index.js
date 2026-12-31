/* About Mullion (Mullion情報): what this Mullion is, its version, what it runs on and the software it carries.
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `aboutCore`: what its scripts are handed as `core`. */

export default {
  setup(ctx) {
    const { t } = ctx.use("i18n");
    const core = Object.freeze({ t });
    return { aboutCore: () => core };
  },
};
