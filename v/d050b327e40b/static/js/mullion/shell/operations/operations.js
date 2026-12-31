/* operations: moved out of core.js (plugins/docsviewer/docs/wiki/migration.md). The operation
 * history (undo, redo, restore), saving the layout to the profile, and layout
 * files. */
import { signatureOf, CONTROLS, ITEM_TYPES, OperationHistory, adopt, announceRestore, appDef, appList, applyHistorySnapshot, embeddedApps, historySnapshot, claimItemIds, claimWindowIds, commit, controlFor, isStandalone, layoutRoot, layoutText, nodeIds, partitionHistory, pruneItems, reservedItemIds, reservedWindowIds, serialize, settings, notice } from "./deps.js";

// What operations asks of others (their slots, filled by render and boot):
//   halted()     -- the page has stopped: nothing is saved (mount)
//   resizing()   -- a seam is being dragged: no operation of its own (frames)
//   deferring()  -- a typed write is under way: merged into the last one (mount)
//   settle()     -- the links and shares carry what they carry now; whether that wrote anything (mount)
// and what it says: "change" with { history } after the history changed.
const operationsHooks = {
  halted: () => false,
  resizing: () => false,
  deferring: () => false,
  settle: () => false,
};


let operationsChanged = () => {};
export function connectEvents(emit) {
  operationsChanged = (change) => emit("change", change);
}

// Whether a layout has been read (init): before that, nothing is recorded or saved.
let adopted = false;
let currentFile = null; // last file saved to / opened from
const SAVE_MS = 400;
const SASH_SAVE_MS = 2000;
let saveTimer = null;
let savingSash = false; // the save that waits is for a sash alone
let writing = null; // the layout's write under way: { text, done }

function operationsReady() {
  return adopted;
}

// The layout has been read: from here on changes are operations.
function startOperations() {
  adopted = true;
  syncHistoryExclusions();
  operationHistory.reset(operationSnapshot());
  refreshHistorySoon();
}

// The control a coming change is made through, named in its history entry.
function noteControl(control) {
  operationControl = control;
}

function currentFileName() {
  return currentFile;
}

function forgetFile() {
  currentFile = null;
}

// `layout: true` when the layout changed: the items nothing holds any more go
// first, so closing a window is one operation, not a layout change followed by
// the item's removal (the frames prune only after this listener has run). Not
// on a value's change: an item made and not placed yet is not let go of then.
// `carried: true` when nothing but what the links carried is another (captureOperation).
// `recorded: true` when the step is made already (captureOperation reads the whole workspace). `sash: true` when a bay
// shows another sash and nothing else changed: saved once the person stays on one, as writing the whole workspace holds
// the page for a moment. (What is left unsaved is written as the page is left: saveNow.)
// `placed: true` when windows were only folded, opened or sized: no item is another for it, so they are not read either.
function scheduleSave({ layout = false, recorded = false, sash = false, placed = false, carried = false } = {}) {
  if (operationsHooks.halted()) return;
  if (!adopted) return;
  if (layout) pruneItems();
  if (!recorded) captureOperation(false, { sash, placed, carried });
  if (sash && saveTimer && !savingSash) return;
  clearTimeout(saveTimer);
  savingSash = sash;
  saveTimer = setTimeout(writeLayout, sash ? SASH_SAVE_MS : SAVE_MS);
}
// Stored as a JSON string: the settings store deep-merges objects, which
// would leave stale keys behind when a leaf turns into a split.
function writeLayout() {
  saveTimer = 0;
  const text = JSON.stringify(serialize());
  if (writing?.text === text) return writing.done;
  const write = { text };
  writing = write;
  write.done = settings.update({ mullion: { layout: text } }, { quiet: true }).catch(() => {})
    .finally(() => { if (writing === write) writing = null; });
  return write.done;
}
// What waits to be saved written now (the page is about to be read again, or left): a save put off a
// moment, or one that waits for a pause in the typing. Answers once what is being written has been.
function saveNow() {
  const typed = adopted && !operationsHooks.halted() && operationsHooks.deferring();
  if (!saveTimer && !typed) return writing?.done || Promise.resolve();
  clearTimeout(saveTimer);
  return writeLayout();
}

// History covers the serializable workspace. Disk writes, jobs, the library
// and profile settings belong to their services and are not replayed here.
// Made in setup, once history's OperationHistory has been handed in.
let operationHistory = null;
export function createHistory() {
  operationHistory = new OperationHistory();
}
let restoringOperation = false;
let historyRefreshPending = false;
let operationControl = null;
let historyExclusionKey = null;

function historyExclusions() {
  return new Set([...appList(), ...embeddedApps()].filter((app) => app.excludeHistory).map((app) => app.id));
}

function operationSnapshot() {
  return historySnapshot(serialize(), historyExclusions());
}

// Changing the scope starts a fresh baseline: old snapshots must not remove
// an app whose values were intentionally absent while it was excluded.
function syncHistoryExclusions() {
  const key = JSON.stringify([...historyExclusions()].sort());
  if (key === historyExclusionKey) return false;
  historyExclusionKey = key;
  if (operationHistory.current) {
    operationHistory.reset(operationSnapshot());
    refreshHistorySoon();
    return true;
  }
  return false;
}

// What a change touched, named for the history: a name a person gave (a window's tag) is kept as
// it is, a type's or a property's is a message ({ key }), said when the history is shown.
function operationTargets(before, next, changes, control) {
  const targets = [];
  const walk = (node, fn, owner = "") => {
    if (!node) return;
    const app = node.app || owner;
    fn(node, app);
    for (const child of node.children || []) walk(child, fn, app);
  };
  const windows = (snapshot) => {
    const out = [];
    const add = (node, app) => { if (node.id && node.id !== "root" && node.type !== "history-excluded") out.push({ node, app }); };
    walk(snapshot.root, add);
    for (const bay of snapshot.bays || []) for (const sash of bay.sashes) walk(sash.content, add);
    return out;
  };
  const current = windows(next);
  const prior = windows(before);
  const describe = (item, key = "", place = null) => {
    const def = item && ITEM_TYPES[item.type];
    const spec = def?.properties?.[key];
    const editor = spec && controlFor(spec);
    const owner = item;
    const owned = new Set(item ? [item.id] : []);
    place ||= [...current, ...prior].find(({ node }) => [...(node.path || []), ...(node.screens || []), node.appItem].some((id) => owned.has(id)));
    const appId = place?.app || (owner && isStandalone(ITEM_TYPES[owner.type]) ? owner.type : "");
    const app = appDef(appId);
    const sameControl = control && item?.id === control.itemId && (!key || key === control.propertyKey);
    return {
      windowId: place?.node.id || "",
      windowName: place ? place.node.tag || place.node.name || (def ? { key: def.label } : place.node.id) : "",
      appId, appName: app?.name || "",
      itemId: item?.id || "", itemType: item?.type || "", itemName: def ? { key: def.label } : item?.type || "",
      propertyKey: key, propertyName: sameControl && control.propertyName || (spec && spec.label ? { key: spec.label } : key),
      controlType: sameControl ? control.controlType : spec?.control || (editor && Object.keys(CONTROLS).find((name) => CONTROLS[name] === editor)) || "",
      controlName: sameControl ? control.controlName : editor?.label ? { key: editor.label } : "",
    };
  };
  for (const item of changes) {
    const old = before.items.find((one) => one.id === item.id);
    const newer = next.items.find((one) => one.id === item.id);
    const keys = old && newer ? [...new Set([...Object.keys(old.props), ...Object.keys(newer.props)])]
      .filter((key) => signatureOf(old.props[key]) !== signatureOf(newer.props[key])) : [];
    for (const key of keys.length ? keys : [""]) targets.push(describe(item, key));
  }
  if (!targets.length) {
    for (const place of [...current, ...prior]) {
      const other = (current.includes(place) ? prior : current).find((one) => one.node.id === place.node.id);
      if (JSON.stringify(place.node) === JSON.stringify(other?.node)) continue;
      const id = place.node.path?.at(-1) || place.node.appItem;
      const item = [...next.items, ...before.items].find((one) => one.id === id);
      targets.push(describe(item, "", place));
    }
    // A ratio change can leave the leaves identical; record its windows.
    if (!targets.length && JSON.stringify(before.root) !== JSON.stringify(next.root)) {
      for (const place of current.filter(({ node }) => node.type === "leaf")) {
        targets.push(describe(next.items.find((one) => one.id === place.node.path?.at(-1)), "", place));
      }
    }
  }
  return targets.filter((target, index) => targets.findIndex((other) => JSON.stringify(other) === JSON.stringify(target)) === index);
}

function refreshHistorySoon() {
  if (historyRefreshPending) return;
  historyRefreshPending = true;
  queueMicrotask(() => {
    historyRefreshPending = false;
    operationsChanged({ history: true });
  });
}

// `sash: true`: all that was done is that a bay shows another sash. The items are then not read, the dearest part by far,
// unless some came or went, or a write waits for its pause (that one is part of this step, as it always was).
//
// A step is made with what the links carry carried already: what a change brings about elsewhere is part of it, or undoing
// the change would take one press for the change and one before it for what followed. What they carry with nothing else
// changed (an answer that came later, to a link put down before) belongs to the step there is: that one holds it from then on.
let settling = false;
function captureOperation(merge = false, { sash = false, placed = false, carried = false } = {}) {
  if (settling || restoringOperation || operationsHooks.resizing() || !operationHistory.current) return;
  const control = operationControl;
  operationControl = null;
  if (syncHistoryExclusions()) return;
  let next = operationSnapshot();
  const last = operationHistory.current;
  let ids = next.items.map((one) => one.id).join(" ");
  let parts = operationHistory.partsNow(next, (sash || placed) && ids === last.itemIds && !operationsHooks.deferring() ? ["items"] : []);
  if (!sash && !placed && settleNow()) {
    carried ||= !operationHistory.differs(parts);
    next = operationSnapshot();
    ids = next.items.map((one) => one.id).join(" ");
    parts = operationHistory.partsNow(next);
  }
  if (!operationHistory.differs(parts)) {
    last.itemIds = ids;
    return;
  }
  if (carried) {
    last.parts = parts;
    last.itemIds = ids;
    return;
  }
  // The items read back only where one of them is another now.
  const before = Object.fromEntries([...last.parts.keys()].map((key) =>
    [key, key === "items" && parts.get(key) === last.parts.get(key) ? next.items : last.part(key)]));
  // Opening/closing an excluded app alone is not an operation. Keep its
  // anchor in the current baseline so later shared seam edits are recorded.
  // (Only a layout with an anchor in it, before or after, can differ by one: the layout is not cut up and
  // compared for every keystroke.)
  const anchored = (held) => ["root", "bays"].some((key) => held.get(key)?.includes('"history-excluded"'));
  if (!sash && (anchored(last.parts) || anchored(parts))) {
    const priorParts = partitionHistory(before, new Set(), true);
    const nextParts = partitionHistory(next, new Set(), true);
    if (JSON.stringify([...priorParts.anchorIds].sort()) !== JSON.stringify([...nextParts.anchorIds].sort()) &&
        JSON.stringify(priorParts.snapshot) === JSON.stringify(nextParts.snapshot)) {
      last.parts = parts;
      last.itemIds = ids;
      return;
    }
  }
  const changed = before.items === next.items ? [] : next.items.filter((one) => {
    const old = before.items.find((other) => other.id === one.id);
    return old && signatureOf(old) !== signatureOf(one);
  });
  const added = next.items.filter((one) => !before.items.some((old) => old.id === one.id));
  const removed = before.items.filter((one) => !next.items.some((other) => other.id === one.id));
  let change = { kind: "layout" };
  if (added.length) change = { kind: "add", type: added[0].type };
  else if (removed.length) change = { kind: "remove", type: removed[0].type };
  else if (changed.length) {
    const keysOf = (one) => {
      const old = before.items.find((other) => other.id === one.id);
      return [...new Set([...Object.keys(old.props), ...Object.keys(one.props)])]
        .filter((key) => signatureOf(old.props[key]) !== signatureOf(one.props[key]));
    };
    // Named for what the person changed, where a link carried it to others.
    const one = changed.find((each) => each.id === control?.itemId) || changed[0];
    change = { kind: "edit", type: one.type, key: keysOf(one).join(", ") };
    const all = changed.map((each) => [each.id, keysOf(each)]);
    if (all.every(([, keys]) => keys.length === 1) && JSON.stringify(before.root) === JSON.stringify(next.root)) {
      change.mergeKey = all.map(([id, keys]) => `${id}:${keys[0]}`).join(" ");
    }
  }
  change.targets = operationTargets(before, next, [...added, ...removed, ...changed], control);
  if (operationHistory.record(next, change, merge || operationsHooks.deferring(), parts)) refreshHistorySoon();
  operationHistory.current.itemIds = ids;
}

function settleNow() {
  settling = true;
  try {
    return operationsHooks.settle();
  } finally {
    settling = false;
  }
}

function historyState() {
  return { entries: operationHistory.list(), canUndo: operationHistory.canUndo, canRedo: operationHistory.canRedo };
}

function restoreOperation(index) {
  // Flush an edit whose redraw was deferred before choosing the destination.
  captureOperation();
  const target = operationHistory.entries.findIndex((entry) => entry.id === index);
  if (target < 0 || target === operationHistory.position) return false;
  announceRestore("before");
  const previous = operationHistory.position;
  const reservedItems = reservedItemIds();
  const reservedWindows = reservedWindowIds();
  const data = applyHistorySnapshot(operationHistory.move(target), serialize(), historyExclusions());
  restoringOperation = true;
  try {
    announceRestore("swap");
    adopt(data);
    claimItemIds(reservedItems);
    claimWindowIds(reservedWindows);
    // An undone id must not be handed to a different item in this session.
    for (const entry of operationHistory.entries) {
      const saved = JSON.parse(entry.json);
      claimItemIds(saved.items.map((item) => item.id));
      claimWindowIds(nodeIds(saved.root));
      for (const bay of saved.bays || []) for (const sash of bay.sashes) claimWindowIds(nodeIds(sash.content));
    }
    commit({ keep: false });
    // A live excluded window may have opened/closed since this entry was
    // captured. Its accommodation must not become a new edit and erase redo.
    operationHistory.current.hold(operationSnapshot());
  } catch (error) {
    operationHistory.position = previous;
    throw error;
  } finally {
    restoringOperation = false;
    refreshHistorySoon();
  }
  return true;
}

function undoOperation() {
  captureOperation();
  const entry = operationHistory.entries[operationHistory.position - 1];
  return entry ? restoreOperation(entry.id) : false;
}

function redoOperation() {
  captureOperation();
  const entry = operationHistory.entries[operationHistory.position + 1];
  return entry ? restoreOperation(entry.id) : false;
}

// ---- layout files ------------------------------------------------------
// Reading one is here (the layout and the file's name are operations'); the
// browser's file picker and download are the pickers module's.

// The file a layout came from or went to: remembered, for the next save.
function rememberFile(name) {
  currentFile = name;
}

// Whether the page has stopped (nothing is saved then).
function operationsHalted() {
  return operationsHooks.halted();
}

async function loadLayoutText(text, name) {
  try {
    adopt(JSON.parse(text));
    currentFile = name;
    commit();
  } catch (error) {
    // What is wrong with it is for the console: a person can only choose another file.
    console.error("[mullion] the layout was not loaded:", error);
    notice({ key: "mu.status.notLayout" });
  }
}


export { operationsHooks, operationsReady, startOperations, noteControl, currentFileName, forgetFile, scheduleSave, saveNow, historyExclusions, operationSnapshot, syncHistoryExclusions, operationTargets, refreshHistorySoon, captureOperation, historyState, restoreOperation, undoOperation, redoOperation, loadLayoutText, rememberFile, operationsHalted };
