/* What this module uses of other modules, handed in by setup (index.js). */
export let derivesFrom;
export let VALUE_TYPES;
export let setShareResolver;
export let registerPart;
export let getItem;
export let linkLoops;
export let portAddress;
export let portInfo;
export let portLabel;
export let portSpec;
export let releaseLinkAt;
export let samePort;
export let anchorPort;
export let routeBetween;
export let setShareLookup;
export let stepsOf;
export let writable;
export let portIdle;
export let registerReceiver;
export let clipSource;

export function connect(apis) {
  ({ derivesFrom, setShareResolver, VALUE_TYPES } = apis.registry);
  ({ registerPart } = apis.layout);
  ({ getItem } = apis.items);
  ({ registerReceiver } = apis.carry);
  ({ linkLoops, portAddress, portInfo, portLabel, portSpec, releaseLinkAt, samePort, anchorPort, routeBetween, setShareLookup, stepsOf, writable, portIdle, clipSource } = apis.ports);
}
