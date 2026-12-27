/* Tutorial: lessons on Mullion's basics. Starting one keeps the layout there was
 * (in the guide item of the lesson's layout) and loads the lesson's; each step
 * circles what to use (guide:show) and moves on when the layout shows the person
 * did it; ending puts the kept layout back.
 *
 * The layout is looked at after each redraw and on a timer. */
import { LESSONS } from "./lessons.js";

let core;
export function initialize(api) {
  core = api.core;
}

// The plugins a lesson's `needs` come from, by the name the lesson says them with.
const PLUGINS = { "notepad.editor": "notepad", "clock.face": "clock" };

const lessonOf = (id) => LESSONS.find((one) => one.id === id) || null;

// ---- reading the layout ----------------------------------------------------

function leavesOf(node, out = []) {
  if (!node) return out;
  if (node.type === "leaf") out.push(node);
  else (node.children || []).forEach((child) => leavesOf(child, out));
  return out;
}

function factsOf(text) {
  const layout = JSON.parse(text);
  const byId = new Map((layout.items || []).map((item) => [item.id, item]));
  const leaves = leavesOf(layout.root);
  const shown = leaves.map((leaf) => byId.get(leaf.path[leaf.path.length - 1])?.type).filter(Boolean);
  const typeOf = (address) => byId.get(address && address.item)?.type;
  const propOf = (id, key) => byId.get(id)?.props?.[key];
  // What the person changed: everything but the guide's own values.
  const rest = JSON.stringify({
    root: layout.root,
    items: (layout.items || []).filter((item) => item.type !== "tutorial.guide"),
    links: layout.links,
    shares: layout.shares,
    bays: layout.bays,
  });
  return { layout, shown, windows: leaves.length, typeOf, propOf, rest };
}

const filled = (value) => (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && String(value).trim() !== "");

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// What is kept outside the layout that the step counts: how many of each kind of value are kept,
// how many keys are bound to each action, and which profiles are open.
async function countsOf(api, until) {
  const saved = {};
  const hotkeys = {};
  for (const type of countedIn(until, "savedMore")) saved[type] = await savedCount(api, type);
  for (const action of countedIn(until, "hotkeyMore")) hotkeys[action] = await hotkeyCount(api, action);
  const open = countedIn(until, "profileOpened").length ? await openProfiles() : [];
  return { saved, hotkeys, open };
}

function countedIn(until, kind) {
  if (!until) return [];
  if (until.all || until.any) return (until.all || until.any).flatMap((one) => countedIn(one, kind));
  return until[kind] ? [until[kind]] : [];
}

// Asked of the server, so not at every look.
const PROFILES_MS = 1500;
let opened = { at: 0, ids: null };
async function openProfiles() {
  if (Date.now() - opened.at > PROFILES_MS) opened = { at: Date.now(), ids: await core.openProfiles() };
  return opened.ids;
}

// Keys bound (a key chosen) to the action.
async function hotkeyCount(api, action) {
  try {
    return ((await api.hotkeys.list()) || []).filter((one) => one.action === action && one.key).length;
  } catch {
    return 0;
  }
}

async function savedCount(api, type) {
  try {
    return Number(await api.store.count(type)) || 0;
  } catch {
    return 0;
  }
}

// `counts`: what countsOf found now.
function met(until, now, base, counts) {
  if (!until || until.manual) return false;
  if (until.all) return until.all.every((one) => met(one, now, base, counts));
  if (until.any) return until.any.some((one) => met(one, now, base, counts));
  if (until.prop) {
    const value = now.propOf(until.prop.item, until.prop.key);
    if (until.prop.nonEmpty) return filled(value);
    if (until.prop.empty) return !filled(value);
    return value === until.prop.equals;
  }
  if (until.savedMore) return (counts.saved[until.savedMore] || 0) > (base.saved[until.savedMore] || 0);
  if (until.hotkeyMore) return (counts.hotkeys[until.hotkeyMore] || 0) > (base.hotkeys[until.hotkeyMore] || 0);
  if (until.profileOpened) return counts.open.some((id) => !base.open.includes(id));
  if (until.bay) return (now.layout.bays || []).some((bay) => bay.id === until.bay.id && bay.active === until.bay.active);
  if (until.collapsed) return Boolean(findNode(now.layout.root, until.collapsed)?.collapsed);
  if (until.detailed) return Boolean(findNode(now.layout.root, until.detailed)?.detailed);
  if (until.noLink) return !(now.layout.links || []).length;
  if (until.shown) return now.shown.includes(until.shown);
  if (until.notShown) return !now.shown.includes(until.notShown);
  if (until.windows !== undefined) return now.windows === until.windows;
  if (until.windowsAtLeast !== undefined) return now.windows >= until.windowsAtLeast;
  if (until.changed) return now.rest !== base.rest;
  if (until.link) return (now.layout.links || []).some((link) => now.typeOf(link.to) === until.link.to);
  return false;
}

// ---- running a lesson --------------------------------------------------------

async function start(screen, lesson) {
  opened = { at: 0, ids: null };
  const api = screen.api;
  const running = Boolean(screen.read("lesson"));
  const saved = running ? screen.read("saved") : await api.layout.text();
  const savedFile = running ? screen.read("savedFile") : (await api.layout.summary()).file || "";
  const layout = JSON.parse(JSON.stringify(lesson.layout));
  const guide = layout.items.find((item) => item.type === "tutorial.guide");
  guide.props = { lesson: lesson.id, step: 0, saved, savedFile };
  await api.layout.load(JSON.stringify(layout), savedFile || undefined);
}

async function finish(screen) {
  const saved = screen.read("saved");
  const file = screen.read("savedFile") || undefined;
  if (saved) await screen.api.layout.load(saved, file);
  else {
    await screen.set("lesson", "");
    await screen.set("step", 0);
  }
}

// One guide is on screen at a time; what it circles, and the layout each step began with.
let owner = null;
const bases = new Map(); // `${itemId}:${lesson}:${step}` -> the layout's `rest` then
let timer = 0;
let poll = 0;
let looking = false;
let circled = "";
const POLL_MS = 400;

function stepOf(screen) {
  const lesson = lessonOf(screen.read("lesson"));
  if (!lesson) return { lesson: null, step: null, index: 0 };
  const index = Math.max(0, Math.min(lesson.steps.length - 1, Number(screen.read("step")) || 0));
  return { lesson, step: lesson.steps[index], index };
}

async function look(screen) {
  if (owner !== screen || looking) return;
  const { lesson, step, index } = stepOf(screen);
  if (!lesson) return;
  looking = true;
  try {
    const now = factsOf(await screen.api.layout.text());
    const counts = await countsOf(screen.api, step.until);
    // The step may have moved (or the screen closed) while the layout was being read.
    if (owner !== screen || stepOf(screen).index !== index) return;
    const key = `${screen.item.id}:${lesson.id}:${index}`;
    if (!bases.has(key)) bases.set(key, { rest: now.rest, ...counts });
    if (met(step.until, now, bases.get(key), counts)) await (index < lesson.steps.length - 1 ? go(screen, index + 1) : finish(screen));
  } catch {
    // The layout or the shell was not there to be read: looked at again at the next beat.
  } finally {
    looking = false;
  }
}

function go(screen, index) {
  const { lesson } = stepOf(screen);
  if (lesson) bases.delete(`${screen.item.id}:${lesson.id}:${index}`);
  return screen.set("step", index);
}

function lookSoon(screen) {
  clearTimeout(timer);
  timer = setTimeout(() => owner && look(owner), 150);
}

// What the step circles: told again at every redraw, drawn again only when it changes.
function circle(screen) {
  if (owner !== screen) return;
  const { lesson, step, index } = stepOf(screen);
  const now = lesson ? `${lesson.id}:${index}` : "";
  if (now === circled) return;
  circled = now;
  clearInterval(poll);
  if (!step) {
    Promise.resolve(screen.api.guide.hide()).catch(() => {});
    return;
  }
  const targets = Array.isArray(step.target) ? step.target : step.target ? [step.target] : [];
  Promise.resolve(screen.api.guide.show(targets)).catch(() => {});
  poll = setInterval(() => owner && look(owner), POLL_MS);
  lookSoon(screen);
}

// ---- the list ------------------------------------------------------------------

// The plugins a lesson needs that are not in use.
const missingOf = (one) => (one.needs || []).filter((type) => !core.isThere(type)).map((type) => PLUGINS[type]);

// A lesson as an element card, its title in the header. One that needs a plugin that is not in use says which, and has no Start.
function lessonCard(screen, one) {
  const { NODES, row, t } = core;
  const missing = missingOf(one);
  const body = [NODES.control(`summary-${one.id}`, { control: "prose", text: t(one.summary) })];
  if (missing.length) body.push(NODES.props(`needs-${one.id}`, [row("needs", t("tutorial.prop.needs"), missing.map((id) => t(`tutorial.plugin.${id}`)).join(t("tutorial.value.and")))]));
  const tools = missing.length ? [] : [{ key: "start", verb: "start", primary: true, title: t("tutorial.action.start"), run: () => start(screen, one) }];
  return NODES.card(`lesson-${one.id}`, t(one.title), body, tools, { icon: one.icon });
}

// The way to the plugins the lessons lack: the list of plugins here where they are only switched off, else the launcher.
function wayTo(screen, lessons) {
  const { NODES, t } = core;
  const missing = lessons.flatMap(missingOf);
  if (!missing.length) return [];
  const here = new Set(screen.api.plugins.list().map((plugin) => plugin.id));
  const off = missing.every((id) => here.has(id));
  if (!off && !screen.read("hasManager")) return [];
  const button = off
    ? { key: "plugins", verb: "open", title: t("tutorial.action.plugins"), run: () => screen.api.window.openScreen("pluginstatus") }
    : { key: "get", verb: "openManager", title: t("tutorial.action.get"), run: () => screen.api.app.openManager() };
  return [NODES.props("way", [{ key: "way", type: "", label: t(off ? "tutorial.prop.turnOn" : "tutorial.prop.get"), control: core.rowbutton(), params: { button } }])];
}

export const screens = {
  "tutorial.guide": (fw) => {
    const { NODES, row, t } = fw.core;
    return {
      mount(screen) {
        owner = screen;
        circled = null;
        circle(screen);
      },
      unmount(screen) {
        if (owner !== screen) return;
        owner = null;
        circled = "";
        clearTimeout(timer);
        clearInterval(poll);
        return screen.api.guide.hide();
      },
      body(screen) {
        if (owner && owner.item.id === screen.item.id) owner = screen;
        circle(screen);
        lookSoon(screen);
        const { lesson, step, index } = stepOf(screen);
        if (!lesson) {
          const lessons = LESSONS.filter((one) => Boolean(one.launcher) === core.isLauncher());
          return [
            ...wayTo(screen, lessons),
            NODES.section("lessons", t("tutorial.section.lessons"), [
              NODES.listCard("lessons", lessons.map((one) => lessonCard(screen, one)), { icon: "mortarboard" }),
            ]),
          ];
        }
        const last = index === lesson.steps.length - 1;
        const tools = [];
        if ((step.until?.manual || step.next) && !last) {
          tools.push({ key: "next", verb: "next", primary: !step.next, title: t("tutorial.action.next"), run: () => go(screen, index + 1) });
        }
        if (last) tools.push({ key: "done", verb: "done", primary: true, title: t("tutorial.action.done"), run: () => finish(screen) });
        if (index > 0) tools.push({ key: "back", verb: "back", title: t("tutorial.action.back"), run: () => go(screen, index - 1) });
        if (!last) tools.push({ key: "quit", verb: "quit", title: t("tutorial.action.quit"), run: () => finish(screen) });
        // The step is one card: its words in the body, Next/Done in the header, Back/Quit in its bar.
        return [
          NODES.section("lesson", t(lesson.title), [
            NODES.props("where", [row("step", t("tutorial.prop.step"), t("tutorial.value.step", { n: index + 1, total: lesson.steps.length }))]),
            // Titled, so it is drawn as a card even on a step with no Next (nothing else in its header).
            NODES.card("step", t("tutorial.prop.text"), [NODES.control("text", { control: "prose", text: t(step.text) })], tools, { icon: lesson.icon }),
          ]),
        ];
      },
    };
  },
};
