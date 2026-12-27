/* Connected Software: the programs Mullion works with, and the state row other items place (services.state).
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `servicesCore`: what its scripts are handed as `core`. */

export default {
  setup(ctx) {
    const { NODES, row } = ctx.use("render").pluginParts;
    const { t } = ctx.use("i18n");
    const { refreshAll, runText, onRunText } = ctx.use("mount");
    const core = Object.freeze({ NODES, row, t, refreshAll, runText, onRunText });
    return { servicesCore: () => core };
  },
};
