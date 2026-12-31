/* Running the actions compiled into item definitions and control
 * declarations (action-runtime.js, control-actions.js).
 *
 * What an action needs of the screen -- which window shows the item, how to
 * ask the person there, where a report or a service's progress goes, whether
 * a property may be written through its port -- comes from the
 * `items.actionHost` slot (filled by mount). When an action has changed
 * something, items says so with its `change` event instead of redrawing. */
import { createActionRuntime } from "./action-runtime.js";
import { createControlActions } from "./control-actions.js";

export function createActions({ registry, values, t, getItem, host, emit }) {
  const { ITEM_TYPES, bindProperty, grantApi, plainValues, plainEntries, requiredMissing } = registry;
  const { defaultFor } = values;
  // `written`: what the action wrote went through properties, each of which said so (a values change), so the
  // windows that read none of them need not be drawn again. Any other refresh (a state, a message) is of unknown reach.
  const refresh = (detail) => emit("change", { cause: "action", ...(detail?.written ? { written: true } : {}), ...(detail?.item ? { itemId: detail.item.id } : {}) });
  // The title is a key too, filled from the same arguments as the question ("Switch off {name}").
  const message = (key, args) => (args ? { key, args } : { key });
  // The question and its title are messages, said by the window that asks.
  const titled = (options, args) => ({ ...options, title: options?.title ? message(options.title, args) : "" });

  const itemActions = createActionRuntime({
    plainValues,
    plainEntries,
    definition: (item, name) => ITEM_TYPES[item.type]?.actions?.[name],
    // What the run reads may be on its way from a plugin's Worker (boot pendingFor; without a screen, the item's own
    // derived values alone): a promise, else null.
    settled: (item, inputs) => (host().settled ? host().settled(item, inputs) : ITEM_TYPES[item.type]?.settled?.(item) || null),
    // Of those, the ones that could not be worked out there (boot failedFor), as they are called.
    failedInputs: (item, inputs) => host().failedInputs?.(item, inputs) || [],
    itemOf: getItem,
    pressed: (item) => host().askerOf(item)?.pressed?.() || null,
    // An action asks the person the way its item's window does: a question (`confirm`) or a text
    // (`prompt`), by translation key, beside the window showing the item (none: no, and nothing). `from`: where a run
    // that waited its turn was pressed ({ at }, see run).
    context: (item, from) => ({
      itemId: item.id,
      // The window showing it, for what a sandboxed action asks of its window (api.window.*).
      windowId: host().windowOf(item),
      confirm: (key, args, options = {}) => host().askerOf(item)?.confirm(message(key, args), { ...titled(options, args), ...(from && { from }) }) ?? Promise.resolve(false),
      prompt: (key, args, options = {}) => host().askerOf(item)?.prompt(message(key, args), { ...titled(options, args), ...(from && { from }) }) ?? Promise.resolve(null),
    }),
    live: (item) => Boolean(item && getItem(item.id) === item),
    serviceBlocker: (service, item) => host().serviceBlocker(service, item),
    switchServices: (services) => host().switchServices?.(services),
    runSent: (run) => host().runSent?.(run),
    runEnded: (run) => host().runEnded?.(run),
    property: (item, key) => bindProperty(item, key, host().itemApi(item)),
    // Of the properties named, those `required` that are in the item's mode and empty (registry requiredMissing).
    requiredEmpty: (item, keys) => requiredMissing(item).filter((key) => keys.includes(key)),
    defaultValue: (item, key) => defaultFor(ITEM_TYPES[item.type].properties[key]),
    // `tools` (a run's): its signal and progress, for the services it calls (they stop with it and say how far on its line).
    apiFor: (item, permissions, action, tools) => grantApi({ permissions }, { itemId: item.id, windowId: host().windowOf(item), action, ...(tools ? { signal: tools.signal, progress: tools.progress } : {}) }),
    refresh,
    report: (item, message) => host().report(item, message),
    progress: (item, service, message) => host().progress(item, service, message),
    t,
  });

  const controlActions = createControlActions({
    live: (item) => getItem(item.id) === item,
    serviceBlocker: (service, item) => host().serviceBlocker(service, item),
    permits: (ctx, permissions) => permissions.every((one) => ITEM_TYPES[ctx.item.type]?.permissions.includes(one)),
    writable: (desc) => host().writable(desc),
    defaultFor,
    apiFor: (ctx, permissions) => grantApi({ permissions }, { itemId: ctx.item.id, windowId: ctx.windowId }),
    refresh,
    report: (ctx, message) => ctx.status?.(message),
    progress: (item, service, message) => host().progress(item, service, message),
    t,
  });

  return {
    runAction: itemActions.run,
    actionStatus: itemActions.status,
    cancelAction: itemActions.cancel,
    adoptAction: itemActions.adopt,
    resumeAction: itemActions.resume,
    runOf: itemActions.runOf,
    actionsBusy: itemActions.busy,
    retireItem: itemActions.retire,
    controlActions,
  };
}
