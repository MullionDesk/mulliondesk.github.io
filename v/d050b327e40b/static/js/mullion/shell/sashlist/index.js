/* The Sash List (`bays.*`; the bays themselves are the module `bays`).
 * Declared as the shell's builtins are (manifest.json, items/, scripts/: plugins/docsviewer/docs/wiki/builtins.md). `sashlistCore`: what its scripts are handed as `core`. */

export default {
  setup: () => ({ sashlistCore: () => Object.freeze({}) }),
};
