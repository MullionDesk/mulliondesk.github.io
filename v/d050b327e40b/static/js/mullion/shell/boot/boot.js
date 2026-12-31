/* boot: what joins the modules and starts the page (core-modules-proposal,
 * stage 4): the hooks one module fills for another, what an action needs of
 * the screen (items.actionHost), the page's own add button and file input,
 * and the first load (init). */
import { takePage, closePage, halt, leaveField, showPageOver, whenPageReady, APPS, ICON_PICKER_TYPE, actionsBusy, saveNow, typingNow, onPageShown, onPageLeft, keepLaunchNow, location, ITEM_TYPES, PICKER_ITEM_TYPE, ROOT_ID, actionWindow, adopt, allItems, appDef, appItemOf, appOfWindow, appSettingValue, cancelLaunchKeep, clearBays, clearLinks, clearShares, coerceHotkeys, collapseOneWindowFrames, commit, currentFileName, currentItemId, derivesFrom, eachGroup, eachLeaf, findLeaf, forgetFile, forgetIds, freshRoot, getItem, grants, groupOf, hiddenToolsOf, isStandalone, itemApi, launchAppNode, launchNode, layoutRoot, linkSlotsOf, linkedIds, loadLayoutText, mountedItems, noteControl, notify, notifyProgress, operationsReady, pinOf, portInfo, portLink, portShare, registerHolder, registerLayoutHook, registerViewHook, render, reseedFrames, retireItem, saved, scheduleLaunchKeep, scheduleSave, screensOf, serviceBlocker, fetchJSON, setItems, setLayoutRoot, setRunText, stageEl, startOperations, wireFrames, wireRender, toast, writable, setLayoutReset, catchUp, registerPickersHook, settings, startRender, clearViewState, showProfile, allLinks, appSurface, surfaceReady, hooksPending, conversionsPending, syncLinks, underShare } from "./deps.js";
import { backend, managerApp, writeValue } from "./deps.js";
import { restoreTasks, runEnded, runSent } from "./tasks.js";

// What boot hears of others: their events, through the bridge (setup).
let on = () => () => {};
export function connectEvents(listen) {
  on = listen;
}

function onLayout(event, fn) {
  return on("layout", event, fn);
}

function onView(fn) {
  return on("render", "change", fn);
}

function onBays(fn) {
  return on("bays", "change", fn);
}

function onPorts(fn) {
  return on("ports", "change", fn);
}

// What an action on `item` runs with may still be on its way from a plugin's Worker: a derived value of its own, one of
// an item it follows (a link, a share), what a value type there works out, or a value read as another kind. The links are brought up to date (which asks),
// and answered is a promise while anything is pending, else null -- asked again after it, to carry on what came.
// What value types and conversions work out is not known by item, so all of it on the page is waited for -- but only by an action that
// runs with a property: one that runs with what was pressed alone (a sash's tile) would wait for windows it has nothing to do with.
function pendingFor(item, inputs = []) {
  syncLinks();
  const followed = new Set([item.id]);
  // The items an input links (a chain's `apps`) are what the action drives: what their plugins' workers still say of them
  // (what can be pressed and set) is waited for with their values.
  const driven = inputs.flatMap((key) => {
    const spec = ITEM_TYPES[item.type]?.properties?.[key];
    return spec?.link ? linkedIds(item, key, spec).filter((id) => getItem(id)) : [];
  });
  for (const id of driven) followed.add(id);
  for (const id of followed) {
    for (const link of allLinks()) if (link.to.item === id && link.from?.item) followed.add(link.from.item);
    for (const key of id === item.id ? inputs : []) followed.add(underShare({ item: id, key }).item);
  }
  const open = [...(inputs.length ? [hooksPending(), conversionsPending()] : []), ...[...followed].map((id) => {
    const one = getItem(id);
    return one ? ITEM_TYPES[one.type]?.settled?.(one) || null : null;
  }), ...driven.map((id) => (appSurface(id)?.pending ? surfaceReady(id) : null))].filter(Boolean);
  return open.length ? Promise.all(open) : null;
}

// Of the properties an action on `item` runs with, those whose value rests on one that could not be worked out in a plugin's
// Worker: itself, what it was made from, or what a link or a share brings into it (what is read there is an older answer).
// Each as it is called: its label, a message. Asked once what was on its way has come (pendingFor).
function failedFor(item, inputs = []) {
  const failed = (port, seen) => {
    const { item: id, key } = underShare(port);
    const name = `${id}\u0000${key}`;
    if (seen.has(name)) return false;
    seen.add(name);
    const one = getItem(id);
    const rests = one ? ITEM_TYPES[one.type]?.restsOn?.(one, key) : null;
    if (rests?.failed) return true;
    return (rests?.of || []).some((other) => failed({ item: id, key: other }, seen)) ||
      allLinks().some((link) => link.to.item === id && link.to.key === key && link.from?.item && failed(link.from, seen));
  };
  return inputs.filter((key) => failed({ item: item.id, key }, new Set())).map((key) => {
    const { label } = ITEM_TYPES[item.type].properties[key] || {};
    return label ? { key: label } : key;
  });
}

// What an action needs of the screen: the window showing its item, and how
// things are asked, reported and written there (shell/items/actions.js).
// Filled in install; boot fills the slot items.actionHost with it.
export const actionHost = {};

// The joins, once every module is handed in (index.js). The page's own
// listeners only on a page: the modules are also started by the Node tests.
export function install() {
  // Listening to the layout's events (the layout module's, through the bridge).

  // view's, which core.js exported itself before view was a module.

  registerHolder((hold) => {
    eachLeaf(layoutRoot(), (leaf) => leaf.path.forEach(hold));
    eachGroup(layoutRoot(), (group) => screensOf(group).forEach(hold));
    eachGroup(layoutRoot(), (group) => {
      if (group.appItem && getItem(group.appItem)) hold(group.appItem);
    });
  });

  registerLayoutHook("launch", (type, props) => launchNode(type, props));

  on("items", "remove", ({ ids }) => ids.forEach((id) => grants.delete(id)));

  registerLayoutHook("dropFromPath", (item) =>
    (item.type === PICKER_ITEM_TYPE && !grants.has(item.id) && !item.props.type) ||
    (item.type === ICON_PICKER_TYPE && !grants.has(item.id)));

  Object.assign(actionHost, {
    settled: (item, inputs) => pendingFor(item, inputs),
    failedInputs: (item, inputs) => failedFor(item, inputs),
    askerOf: (item) => mountedItems.get(actionWindow(item)),
    windowOf: (item) => actionWindow(item),
    serviceBlocker: (service, item) => serviceBlocker(service, item),
    // Room made for the programs an action needs, when Connected Software switches (backend/services.py).
    // Asked only while switching is on (the profile says), so an action is not held up otherwise.
    switchServices: (services) => settings.get("serviceSwitching", false)
      ? fetchJSON("/api/services/switch", { method: "POST", body: { to: services } }).then((body) => body.done || [])
      : null,
    itemApi: (item) => itemApi(item),
    runSent,
    runEnded,
    report: (item, message) => {
      const id = actionWindow(item);
      if (id) notify(id, message);
    },
    // How far a run is: on the line of the program it waits for, else in its window.
    progress: (item, service, message) => {
      if (service) return setRunText(item.id, service, message);
      const id = actionWindow(item);
      if (id) notifyProgress(id, message);
    },
    writable: (desc) => {
      const property = desc.property;
      if (!property || desc.readonly || (property.params.read && !property.params.write)) return false;
      const address = property.item && { item: property.item.id, key: property.key };
      const following = address && (portLink(address) || portShare(address));
      return !following || Boolean(following.share && portInfo(address)?.writable);
    },
  });
  // An action that changed something: redraw.

  registerLayoutHook("nodeFields", (saved, node) => {
    if (Array.isArray(saved.hiddenTools)) node.hiddenTools = hiddenToolsOf(saved);
    const pinned = pinOf(saved);
    if (pinned) node.pinned = pinned;
    if (saved.fixed === true) node.fixed = true;
  });

  registerLayoutHook("oldFiles", () => {
    // An app's frame saved before frames said which instance they were: the
    // instance is the first window inside it showing that type -- which is
    // what launched it, since a launch puts the app's own dashboard in it.
    eachGroup(layoutRoot(), (group) => {
      if (group.appItem || !group.defaultItem || group.id === ROOT_ID) return;
      let found = null;
      eachLeaf(group, (leaf) => {
        if (found) return;
        const hit = leaf.path.map(getItem).find((one) => one && one.type === group.defaultItem);
        if (hit) found = hit.id;
      });
      if (found) group.appItem = found;
    });
    // An app's frame from before frames named their app: its main item's
    // built-in app.
    eachGroup(layoutRoot(), (group) => {
      if (group.app || !appItemOf(group)) return;
      const main = getItem(group.appItem);
      if (main && appDef(main.type)) group.app = main.type;
    });
    // An app's frame that holds nothing but the app's own window, of an app
    // that is one window -- how it was saved when it opened as a group of
    // one -- is that window.
    if (layoutRoot()) layoutRoot().children = layoutRoot().children.map((child) => collapseOneWindowFrames(child));
    // And a one-window app's window from then: outside every app's frame,
    // showing a built-in app's type -- that app.
    eachLeaf(layoutRoot(), (leaf) => {
      if (leaf.app || appOfWindow(leaf.id)) return;
      for (let up = groupOf(leaf.id); up; up = groupOf(up.id)) if (appItemOf(up)) return;
      const main = getItem(leaf.path[0]);
      const def = main && ITEM_TYPES[main.type];
      if (isStandalone(def) && !def.partOf && appDef(main.type)) leaf.app = main.type;
    });
  });
  // A group made round a one-window app is a new group (user's choice, 2026-11-16): the
  // window keeps its app, and the group is named nothing but "new group" till it is made one.

  onLayout("restore", ({ phase }) => phase === "before" && cancelLaunchKeep());
  // apps: an item link to an item that is gone follows nothing.
  onLayout("pruned", () => {
    for (const item of allItems()) {
      for (const [key, spec] of linkSlotsOf(item)) {
        if (derivesFrom(spec.type, "list")) {
          const held = linkedIds(item, key, spec);
          const alive = held.filter((id) => getItem(id));
          if (alive.length !== held.length) writeValue(item, key, alive, { by: "boot" });
        } else if (item.props[key] && !getItem(item.props[key])) writeValue(item, key, null, { by: "boot" });
      }
    }
  });

  // apps: an app whose windows moved keeps its new launch layout.
  onLayout("change", () => scheduleLaunchKeep());

  // apps: a link is part of how an app is set out, kept with its layout.
  onPorts((change) => change.links && scheduleLaunchKeep());
  // A share made or let go of is how the app is set out too.
  on("shares", "change", (change) => change.links && scheduleLaunchKeep());

  // apps: the motion setting is the shell's app setting `motionMs`.
  registerViewHook("motionMs", () => appSettingValue("motionMs"));
  // apps: whether a grip also works by a click is the shell's app setting `gripClick`.
  registerViewHook("gripClick", () => appSettingValue("gripClick"));
  // apps: whether an output with a result runs again at once is the shell's app setting `rerunDirect`.
  registerViewHook("rerunDirect", () => appSettingValue("rerunDirect") === true);

  onLayout("loaded", () => reseedFrames());

  // operations: design problems are reported, and launch layouts kept, once a layout has been read.
  registerViewHook("ready", () => operationsReady());

  // operations asks what the screen is doing: a halted page saves nothing, a
  // seam being dragged or a typed write under way is not an operation of its own.

  // operations: every change of the layout is recorded and saved.
  onLayout("change", (change) => scheduleSave({ layout: true, placed: Boolean(change?.options?.inPlace) }));

  // operations + apps: what waits a moment to be saved is written when the page goes (read again,
  // closed). The launch layout first: keeping it may change what there is to save.
  onPageLeft(() => {
    keepLaunchNow();
    saveNow();
  });

  // operations: a folded card is saved with the layout.
  onView((change) => change.save && scheduleSave());

  // operations + apps: a changed app inside an app is saved with the layout and the app around it.
  on("apps", "change", (change) => {
    if (!change || !change.embedded) return;
    scheduleSave();
    scheduleLaunchKeep();
  });

  // operations: a changed bay is saved with the layout.
  onBays((change) => change.touched && scheduleSave());


  // pickers asks: what an app shows (mount), a window's element and showing an
  // item in it (frames), whether a window has a preset button (mount).

  // hotkeys asks frames for an app's frames, the one being worked in first;
  // mount draws the Hotkeys app again when a row with no target changed.

  // mount's, which core.js exported itself before mount was a module.

  // permissions: layout:write `reset` throws the layout away (resetLayout below).
  setLayoutReset(() => resetLayout());

  // mount: its listeners and what it puts into other modules.

  // frames', which core.js exported itself before frames was a module.

  // mount and frames: their listeners and what they put into other modules.
  wireRender();
}

// ---- boot -------------------------------------------------------------
// The file the layout was last saved to or opened from, if any.
export function layoutFileName() {
  return currentFileName();
}

// Throw the layout away and start from the first layout. Reachable through
// layout:write; the shell no longer has a button of its own for it.
export function resetLayout() {
  freshLayout();
  forgetFile();
  commit();
}

function freshLayout() {
  for (const item of allItems()) retireItem(item);
  setLayoutRoot(null);
  setItems([]);
  forgetIds();
  clearLinks();
  clearShares();
  clearBays();
  clearViewState();
  setLayoutRoot(firstLayout());
}

// What stands beside Home at the start, top to bottom. One whose plugin is off
// or not loaded is left out, and Home takes its room.
const FIRST_APPS = ["about.info", "tutorial.guide"];
// And beside the profiles, in the page of the manager (the Mullion launcher), which has them in Home's place.
const FIRST_MANAGER_APPS = ["manager.plugins", "about.info"];
// Under the profiles there: the lesson that gets the first plugins.
const LESSONS = "tutorial.guide";
// And last there, folded: the files, their window alone (not with the preview the app has beside it).
const LAST_MANAGER_ITEM = "files.browser";
// And at the foot of the profiles' column, folded too: the settings.
const FOOT_MANAGER_ITEM = "settings";
const isManager = () => Boolean(appDef(managerApp()));

// The first layout a page was given with its settings (`mullion.firstLayout`: tools/standalone.py --page), in the words of an
// app's layout: { app }, or { dir, ratio, children: [two of these] }. An app that is not here leaves its room to the other.
function givenLayout(spec) {
  if (!spec || typeof spec !== "object") return null;
  if (spec.app) return appDef(spec.app) && ITEM_TYPES[appDef(spec.app).type] ? launchAppNode(spec.app) : null;
  const children = (spec.children || []).map(givenLayout).filter(Boolean);
  return children.length < 2 ? children[0] || null : { type: "split", dir: spec.dir, ratio: spec.ratio, children };
}

function firstLayout() {
  const root = freshRoot();
  const given = isManager() ? null : givenLayout(settings.get("mullion.firstLayout", null));
  if (given) return { ...root, children: [given] };
  if (isManager()) {
    root.children = [ITEM_TYPES[LESSONS] ? withLessons(launchAppNode(managerApp())) : launchAppNode(managerApp())];
    if (ITEM_TYPES[FOOT_MANAGER_ITEM]) {
      const foot = { ...launchNode(FOOT_MANAGER_ITEM, {}, null, { alone: true }), collapsed: true };
      root.children = [{ type: "split", dir: "col", ratio: 0.7, children: [root.children[0], foot] }];
    }
  }
  const beside = (isManager() ? FIRST_MANAGER_APPS : FIRST_APPS).filter((id) => appDef(id) && ITEM_TYPES[appDef(id).type]).map((id) => launchAppNode(id));
  if (isManager() && ITEM_TYPES[LAST_MANAGER_ITEM]) beside.push({ ...launchNode(LAST_MANAGER_ITEM, {}, null, { alone: true }), collapsed: true });
  if (!beside.length) return root;
  const column = beside.reduceRight((below, above) => ({ type: "split", dir: "col", ratio: 0.5, children: [above, below] }));
  return { ...root, children: [{ type: "split", dir: "row", ratio: 0.5, children: [root.children[0], column] }] };
}

const withLessons = (above) => ({ type: "split", dir: "col", ratio: 0.6, children: [above, launchAppNode(LESSONS)] });

// Windows kept from before the launcher had one of its screens: put under the profiles, since it cannot have been closed. The
// lessons can: they are put there while there is no plugin yet. (Not in the layout of a lesson, which is put back at its end.)
async function putMissing() {
  const root = layoutRoot();
  if (allItems().some((item) => item.type === LESSONS && item.props.lesson)) return;
  const shown = new Set(allItems().map((item) => item.type));
  if (ITEM_TYPES[LESSONS] && !shown.has(LESSONS)) {
    const { noPlugins } = await fetchJSON("/api/profiles/current", { cache: "no-store" }).catch(() => ({}));
    if (noPlugins) root.children[0] = withLessons(root.children[0]);
  }
  for (const id of FIRST_MANAGER_APPS.filter((one) => appDef(one) && !shown.has(appDef(one).type))) {
    root.children[0] = { type: "split", dir: "col", ratio: 0.6, children: [root.children[0], launchAppNode(id)] };
  }
}

export async function init() {
  // theme-boot.js read the profile before the first paint, and every change
  // since has come through this page's own cache (an update here, or another
  // tab's over the channel), so it is read again only when that first read
  // failed. Asking again here put the first render behind every other request
  // the page had just sent, and a page start sends dozens.
  // In the page with no server (the in-page backend), that first read is the theme, skin and language
  // kept in localStorage, which is there from the first save on, so it says nothing of the layout (the
  // settings, kept in IndexedDB): they are read every time.
  if (!Object.keys(settings.cache).length || backend() === "standalone") {
    try {
      await settings.refresh();
    } catch {
      /* server unreachable -- fall through to a fresh layout */
    }
  }

  startRender();

  const saved = settings.get("mullion.layout", "");
  if (saved) {
    try {
      adopt(JSON.parse(saved));
    } catch {
      freshLayout();
    }
  } else {
    freshLayout();
  }
  if (isManager()) await putMissing();
  render();
  startOperations();
  watchCode();
  // What the server still does for this layout's items is shown on them again.
  restoreTasks();
}

/** The profile is open on one page: asks for it, and answers false when another page has it. From then on the server says
 * when it ends or starts again: what waits to be saved is saved, and the page closes, or is read again once the server
 * is back. */
export function openAlone() {
  const over = (kind, again) => {
    halt();
    whenPageReady().then(() => showPageOver(kind, again));
  };
  return takePage({
    taken: (take) => over("taken", () => take().then(() => location.reload())),
    // Read again, and not only covered: the runs this page has are let go of, and the other page takes them up.
    given: () => location.reload(),
    leaving: async () => {
      leaveField();
      keepLaunchNow();
      await saveNow();
    },
    gone: (restart) => {
      over(restart ? "restarting" : "ended");
      if (!restart) closePage();
    },
    back: () => location.reload(),
    // It may be another server by now, or other code: looked at now.
    found: () => checkNow(),
  });
}

// A write the server refused as made for other data (server.js): the server on this port is another profile's
// than the one this page was read from. Nothing here can be saved any more, so that is said, and the page is read again, waiting as
// for any other change until nothing is being typed and no action is under way.
let forOtherData = false;
let checkNow = () => {};
export function pageIsForOtherData() {
  if (forOtherData) return;
  forOtherData = true;
  toast({ key: "mu.profile.otherData" });
  checkNow();
}

// The page reads itself again when what it runs has changed under it: the server restarted, or a file
// of the shell or a plugin changed (`/api/control/status` says both, and what the profile is called). A page left open across an update
// otherwise goes on with the old code -- writes that the new code would make were lost (2026-12-04).
// Only when nothing is lost by it: the change has settled (the same twice in a row), nothing is being
// typed, no action is under way, and the waiting save is written first.
const CODE_CHECK_MS = 10000;
const RELOAD_RETRY_MS = 2000;
function watchCode() {
  if (!/^https?:$/.test(location?.protocol || "")) return;
  let first = null;
  let seen = null;
  let timer = 0;
  const read = async () => {
    try {
      const now = await fetchJSON("/api/control/status");
      if (now && now.profile !== undefined) showProfile(now.profile, { launcher: isManager() });
      return now && typeof now.code === "string" ? `${now.boot}|${now.code}` : null;
    } catch {
      return null;
    }
  };
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    clearTimeout(timer);
    const now = await read();
    checking = false;
    if (now && first === null) first = now;
    const settled = now && (forOtherData || (now !== first && now === seen));
    seen = now;
    if (settled && !typingNow() && !actionsBusy()) {
      await saveNow();
      location.reload();
      return;
    }
    timer = setTimeout(check, forOtherData || (now && now !== first) ? RELOAD_RETRY_MS : CODE_CHECK_MS);
  };
  checkNow = check;
  // Coming back to the page asks at once: an update is most often made while it is out of sight.
  onPageShown(check);
  check();
}
