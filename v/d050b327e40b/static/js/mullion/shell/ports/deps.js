/* What this module uses of other modules, handed in by setup (index.js). */
export let ITEM_TYPES;
export let propertyActive;
export let isEmptyValue;
export let modeOf;
export let VALUE_TYPES;
export let bindElement;
export let bindEntryValue;
export let keepsEntries;
export let bindProperty;
export let bindSpec;
export let describe;
export let derivesFrom;
export let grantApi;
export let listOfPortKind;
export let valueTypeFor;
export let MAX_NESTING;
export let registerPart;
export let getItem;
export let readsDuring;
export let itemLabel;
export let registerReceiver;
export let askedAnswers;

export function connect(apis) {
  ({ ITEM_TYPES, propertyActive, isEmptyValue, modeOf, VALUE_TYPES, bindElement, bindEntryValue, keepsEntries, bindProperty, bindSpec, describe, derivesFrom, grantApi, listOfPortKind, valueTypeFor } = apis.registry);
  ({ MAX_NESTING, registerPart } = apis.layout);
  ({ getItem, itemLabel, readsDuring } = apis.items);
  ({ registerReceiver } = apis.carry);
  ({ askedAnswers } = apis.values);
}
