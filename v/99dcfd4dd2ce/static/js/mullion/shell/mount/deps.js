/* What this module uses of other modules, handed in by setup (index.js). */
export let CONTROLS;
export let ITEM_TYPES;
export let ROOT_ID;
export let VALUE_TYPES;
export let appDef;
export let appOfWindow;
export let bindProperty;
export let propertyActive;
export let currentItemId;
export let derivesFrom;
export let eachLeaf;
export let getItem;
export let groupOf;
export let grantApi;
export let isSlotLeaf;
export let portAt;
export let isStandalone;
export let valueTypeFor;
export let verbOf;
export let signatureOf;

export function connect(apis) {
  ({ appDef, appOfWindow } = apis.apps);
  ({ isSlotLeaf } = apis.bays);
  ({ getItem } = apis.items);
  ({ signatureOf } = apis.values);
  ({ portAt } = apis.ports);
  ({ ROOT_ID, currentItemId, eachLeaf, groupOf } = apis.layout);
  ({ CONTROLS, ITEM_TYPES, VALUE_TYPES, bindProperty, propertyActive, derivesFrom, grantApi, isStandalone, valueTypeFor, verbOf } = apis.registry);
}
