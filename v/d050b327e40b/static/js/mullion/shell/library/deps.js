/* What this module uses of other modules, handed in by setup (index.js). */
export let fetchJSON;
export let fetch;
export let locate;
export let isPassingPicture;

export let packValue;
export let unpackValue;

export function connect(apis) {
  ({ packValue, unpackValue } = apis.values);
  ({ fetchJSON, fetch } = apis.server);
  ({ locate, isPassingPicture } = apis.media);
}
