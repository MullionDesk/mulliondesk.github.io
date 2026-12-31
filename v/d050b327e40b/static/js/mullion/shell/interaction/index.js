import { createScreenActions } from "./screen-actions.js";
import { createMeasuredSeam } from "./measured-seam.js";
import { createSeamRewrite } from "./seam-rewrite.js";
import { createResizeSession, createBalanceSession } from "./resize.js";
import { createDirectionalExpand } from "./directional-expand.js";
import { createPlacement } from "./placement.js";
import { createBayActions } from "./bay-actions.js";
import { createPortActions } from "./port-actions.js";
import { createModelActions } from "./model-actions.js";
import { createSeamLine } from "./seam-line.js";
import { createPictureFetch } from "./picture-fetch.js";
import { createShellHotkeys } from "./shell-hotkeys.js";
import { createLinkOffers } from "./link-offers.js";
import { createPortDrag } from "./port-drag.js";
import { registerReceivers } from "./receivers.js";
import { createWindowActions, hiddenToolsOf, TITLE_TOOLS } from "./window-actions.js";

export default {
  setup(ctx) {
    const { scheduleLaunchKeep, closeWindow, windowClosable, defaultItemFor, defaultItemIn, fitLaunched, launchAppNode, launchNode, appDef, carryItemsOver } = ctx.use("apps");
    const { findLeaf, layoutRoot, commit, setWindowExpanded, setWindowPinned, setWindowHiddenTools, setWindowCollapsed, groupOf, groupContent, moveWindow, groupWindow, swapWindows, DIRECTIONS, checkContent, currentItemId, placedNode, newWindowId, groupWindows, splitWindow, findParent, findNodeParent, setSplitRatio } = ctx.use("layout");
    const { bayRecord, bayFrame, bayList, removeBay, addSash, removeSash, registerInBay, bayOf, isSlotLeaf, putInSlot, stepSash } = ctx.use("bays");
    const { presentFrameMessage } = ctx.use("presentation");
    const { pictureMime } = ctx.use("presentation").valueFacts;
    const { presentBay } = ctx.use("presentation").frameFacts;
    const { swapNode, splitAt, isolateSegment, ratioAt, snapRatio, ancestorsOf, fullCuts, CUT_EPS } = ctx.use("seams");
    const { scheduleSave } = ctx.use("operations");
    const { ITEM_TYPES, isStandalone, bindProperty } = ctx.use("registry");
    const { DEFAULT_ITEM_TYPE, createItem } = ctx.use("items");
    const preparePlacement = createPlacement({ checkContent, defaultItemType: DEFAULT_ITEM_TYPE, itemTypes: ITEM_TYPES, isStandalone, appDef, findLeaf, DIRECTIONS, isSlotLeaf, bayOf, defaultItemFor, defaultItemIn, fitLaunched, placedNode, launchAppNode, launchNode, putInSlot, groupWindows, splitWindow, commit });
    const directionalExpand = createDirectionalExpand({ findLeaf, findParent, findNodeParent, groupContent, DIRECTIONS, setWindowCollapsed, setSplitRatio, commit });
    const beginSplitResize = createResizeSession({ layoutRoot, setSplitRatio, commit, ratioOf: ctx.use("layout").ratioOf, ratioAt, snapRatio });
    const beginBarBalance = createBalanceSession({ layoutRoot, groupContent, setSplitRatio, scheduleSave, scheduleLaunchKeep });
    const rewriteSeam = createSeamRewrite({ layoutRoot, splitAt, isolateSegment, swapNode });
    const prepareMeasuredSeam = createMeasuredSeam({ layoutRoot, groupContent, swapNode });
    const { grants } = ctx.use("grants");
    const { sharePort, portShare, unsharePort, withSharers } = ctx.use("shares");
    const { portLink, unlinkPort, presetOrigin, setPresetOrigin, ROOT_PRESET } = ctx.use("ports");
    const { writeText } = ctx.use("clipboard");
    const layout = ctx.use("layout");
    const items = ctx.use("items");
    const registry = ctx.use("registry");
    const { putLink, droppedOf, linkOptionsFor } = ctx.use("apps");
    const { syncLinks, linkPort } = ctx.use("ports");
    const { undoOperation, redoOperation, loadLayoutText, captureOperation, operationsReady } = ctx.use("operations");
    const { outerAppFrame, resolveHotkeyAddress, outerAppFrames, appFramesAround, appFramesIn, hotkeyCombo } = ctx.use("hotkeys");
    const modelActions = createModelActions({
      ...layout, syncLinks, linkPort, unlinkPort, portLink, putLink, scheduleLaunchKeep, scheduleSave,
      undoOperation, redoOperation, loadLayoutText, captureOperation, operationsReady,
      runAction: items.runAction, getItem: items.getItem, createItem: items.createItem, allItems: items.allItems,
      itemsMark: items.itemsMark, dropItemsSince: items.dropItemsSince, writeProps: items.writeProps,
      ITEM_TYPES: registry.ITEM_TYPES, VALUE_TYPES: registry.VALUE_TYPES, APPS: registry.APPS, derivesFrom: registry.derivesFrom,
      outerAppFrame, appFramesAround, resolveHotkeyAddress, appDef: ctx.use("apps").appDef,
    });
    const screenActions = createScreenActions({ findLeaf, currentItemId, itemTypes: ITEM_TYPES, createItem, bindProperty, sharePort, grants });
    const all = { ...screenActions, ...modelActions, ...createPortDrag({ ...ctx.use("ports"), ...ctx.use("carry"), portLabel: ctx.use("presentation").presentPortLabel }), ...createLinkOffers({ droppedOf, linkOptionsFor, eachLeaf: layout.eachLeaf, layoutRoot, getItem: items.getItem, currentItemId: layout.currentItemId, isSlotLeaf }), ...createShellHotkeys({ hotkeyCombo, outerAppFrames, outerAppFrame, appFramesAround, appFramesIn, resolveHotkeyAddress, appDef }), ...createPictureFetch({ server: ctx.use("server"), pictureMime }), ...createSeamLine({ ancestorsOf, fullCuts, CUT_EPS, findNode: ctx.use("layout").findNode }), ...createPortActions({ portLink, unlinkPort, portShare, sharePort, unsharePort, writeText, presetOrigin, setPresetOrigin, ROOT_PRESET, savedValue: ctx.use("library").savedValue }), prepareMeasuredSeam, rewriteSeam, beginBarBalance, beginSplitResize, directionalExpand, preparePlacement, bayActions: createBayActions({ bayRecord, bayList, removeBay, addSash, removeSash, presentFrameMessage, presentBay, stepSash, bayFrame, windowClosable }), windowActions: createWindowActions({ findLeaf, layoutRoot, closeWindow, commit, setWindowExpanded, setWindowPinned, setWindowHiddenTools, setWindowCollapsed, groupOf, groupContent, moveWindow, groupWindow, swapWindows, registerInBay, bayOf, isSlotLeaf, DIRECTIONS, appDef, launchAppNode, carryItemsOver, swapNode, setSplitRatio }), hiddenTools: hiddenToolsOf, titleTools: TITLE_TOOLS,
      // Whether a window's title bar keeps one of its own buttons (not hidden in its settings).
      toolShown: (frameId, tool) => { const node = layout.findNode(frameId); return !node || !hiddenToolsOf(node).includes(tool); } };
    const { canPutKind, putValue, convertibleKinds } = ctx.use("ports");
    registerReceivers({
      ...ctx.use("carry"), canPutKind, putValue, convertibleKinds,
      carriedFacts: all.carriedFacts, portLabel: ctx.use("presentation").presentPortLabel,
      linkCarried: all.linkCarried, chooseLink: all.chooseLink, windowActions: all.windowActions,
      keepFile: (dataUrl) => ctx.use("server").fetchJSON("/api/blob/put", { method: "POST", body: { data_url: dataUrl } }).then((body) => body.address),
    });
    // What render is handed: an operation per target (a window, a bay), and the rest by what it
    // works on (plugins/docsviewer/docs/archive/render-surface-proposal.md). module.json `members` says what each holds.
    const pick = (names) => Object.fromEntries(names.map((name) => [name, all[name]]));
    return {
      windowActions: all.windowActions,
      bayActions: all.bayActions,
      screenActions: pick(["prepareGrantScreen", "prepareScreen", "pushScreen", "popScreen", "backTo", "detachTop", "openFolded", "prepareOwnScreen", "openOnTop", "unfoldWindowOf"]),
      seamActions: pick(["prepareMeasuredSeam", "rewriteSeam", "beginBarBalance", "beginSplitResize", "directionalExpand", "lineThrough", "wholeBand", "closedAround"]),
      layoutActions: pick(["settle", "settleLinks", "redrawLayout", "keepLayout", "recordStep", "saveSoon", "newLayout", "addToRoom", "openLayoutText", "undo", "redo", "preparePlacement"]),
      portActions: { ...pick(["ROOT_PRESET", "followActions", "badgeActions", "sharePicked", "unlinkIfLinked", "carriedValue", "portOffers", "fileOffers", "windowLinkOffers", "copyText"]), showPage: ctx.use("ports").showPage, whileOffering: ctx.use("ports").whileOffering, withSharers },
      appActions: pick(["orderAppFrames", "appHotkey", "hotkeyAction", "bodyProbes", "fetchPicture"]),
      windowTools: pick(["hiddenTools", "titleTools", "toolShown"]),
    };
  },
};
