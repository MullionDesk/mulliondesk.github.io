/* The shell's own controls and items, declared as a plugin's are (manifest.json, types/, items/,
 * controls/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). The server reads and lists them
 * (the listing's `shell`) and plugins.loadPlugins builds them before any plugin. What their scripts
 * are handed as `core` is the surface of the modules this one depends on, and nothing else. */

export default {
  setup(ctx) {
    const core = Object.assign({}, ...["i18n", "registry", "values", "items", "library", "media", "ports", "shares", "apps", "properties", "render", "mount", "build"].map((name) => ctx.use(name)));
    // render's parts for a declaration's scripts are one of its api names (module.json members).
    Object.assign(core, core.pluginParts);
    // Of the server, only whether what a part is about is there (the page may be without one).
    core.hasService = ctx.use("server").hasService;
    Object.freeze(core);
    return { builtinsCore: () => core };
  },
};
