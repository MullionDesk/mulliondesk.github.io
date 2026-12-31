/* The Hotkeys app (`hotkeys.*`; the keys themselves are the module `hotkeys`).
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `hotkeylistCore`: what its scripts are handed as `core`. */

export default {
  setup: () => ({ hotkeylistCore: () => Object.freeze({}) }),
};
