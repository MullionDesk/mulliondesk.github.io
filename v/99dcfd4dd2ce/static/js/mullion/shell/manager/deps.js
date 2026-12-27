/* What this module uses of other modules, handed in by setup (index.js). */
export let fetchJSON;

export function connect(apis) {
  ({ fetchJSON } = apis.server);
}
