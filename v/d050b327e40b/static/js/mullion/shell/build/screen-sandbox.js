/* What a sandboxed plugin draws of the shell's nodes: a screen (wiki/untrusted-plugins.md 書けるもの) and the
 * body of its control that extends nodes; the document of its control that extends document (画面の決めたこと); and the row
 * its live provider says the state of (workerLive, シェルに仕組みを足すもの).
 *
 * The page keeps, for each one where it stands, the last tree the worker made and gives it at once; every draw asks
 * again, and a tree that differs is drawn (a redraw), one that is the same is not. The tree is data: the worker's
 * NODES, describe and row only note their arguments (a marker), made here into the real node by calling the shell's
 * own. A function of the tree is a number of the drawing it is in: pressing it asks the worker to call that drawing's, with the
 * values as they are then -- what is pressed while the next one is on its way is what the person saw, never another row's.
 * Each is one job in the worker that stays open (its api is that job's) until the item goes.
 */

import { newName, sandboxReads } from "./reads.js";

const MARK = "mu:node";

const plain = (value) => {
  try {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
};

// The shell's keeper (core's screen that keeps a picture, a video or a whole value under a name), as a sandboxed control
// asks for it (`fw.keeper({ src, shown, kept, note })`): the page opens it at the press. Where the item may save to the
// library (`store:write`), and only over an address a result has (media's isResultAddress: a data URL, a kept file, a
// file a program made). The keeper reads it with the page's reach, so no other address is taken.
function keeperOf(given, permissions, api, isResult) {
  const open = api?.window?.openScreen;
  if (!(permissions || []).includes("store:write") || !open || !given || typeof given !== "object") return null;
  const said = (value) => (typeof value === "string" ? value : "");
  const held = given.kept && typeof given.kept === "object" ? given.kept : null;
  const picture = held?.value && typeof held.value === "object" ? held.value.image : "";
  const rest = {
    name: "", as: "", shown: isResult(given.shown) ? given.shown : "",
    ...(held && (!picture || isResult(picture)) ? { kept: held, note: said(given.note) } : {}),
  };
  // (A card that shows several says which one it shows at the press; else the one given.)
  return (_anchor, shown) => {
    const src = isResult(shown) ? shown : given.src;
    if (isResult(src)) api.window.openScreen("keeper", { src, ...rest });
  };
}

// The trees kept of what one name of the worker draws. `current` is what stands in the page now (the screen, or the
// control's descriptor): the latest of each draw. `valuesOf(current)`: what the worker is told of it. `take(state,
// answer)`, where what is asked for is no tree: keeps what the worker answered and says whether it is another than the
// one shown; `redraw(state)` then shows it (the window's draw, where it is not given). `apiOf(current)`: the api its rows and
// controls are given; `pointsTo(current, itemId)`: whether what it draws may stand for a place of that item (its grip carries it).
// `shown`: whether it is drawn, and not only read (what is said of an item). `presses()`: how often something was pressed so far.
// `reads` (reads.js): what is read here is noted for the window being drawn, and an answer draws only the windows that read it.
function keptTrees({ sandbox, name, reads = sandboxReads({}, name), core, describe, itemNow, valuesOf, settingsOf = () => null, apiOf = (current) => current.api, pointsTo = (current, itemId) => itemId === current.item?.id, take = null, redraw = null, shown = true, isResultAddress = () => false, presses = () => 0 }) {
  const states = new Map(); // `${item}\0…` -> { current, tree, raw, made, pending, again, opened }
  const warned = new Set();
  const warn = (error) => {
    const text = String((error && error.message) || error);
    if (warned.has(text)) return;
    warned.add(text);
    console.warn(`${name}: ${text}`);
  };
  let redrawOf = null;
  const redrawSoon = (names) => {
    if (redrawOf) {
      for (const one of names) redrawOf.add(one);
      return;
    }
    redrawOf = new Set(names);
    queueMicrotask(() => {
      const found = [...redrawOf];
      redrawOf = null;
      core.refreshAll?.({ reads: found });
    });
  };
  // Its code did something at the page's word (a button, a value written): what it wrote to items says so itself, what it keeps
  // is shown by the plugin's own answers, and what is said of the item it stands in (or that holds its value) may be another now.
  const redrawPlugin = (state) => redrawSoon([...reads.plugin(), state.current.item?.id, state.current.holder?.item].filter(Boolean));

  // The row of a setting an item type of the plugin's declares (compile-item.js `settings`), read and written here: its value is
  // not the worker's to see (a `secret` one) nor to set. `options`, where what there is to choose is known only then;
  // `changed()`, once the person set it.
  const settingRow = (current, type, key, { options, changed } = {}) => {
    const specs = settingsOf(type) || {};
    if (!Object.hasOwn(specs, key)) throw new Error(`no setting "${key}" of an item type of its own`);
    const spec = { ...specs[key], ...(Array.isArray(options) ? { options } : {}) };
    return describe(
      { ...spec, read: () => core.typeSettingValue(type, key, spec.default), write: (_api, value) => {
        core.setTypeSetting(type, key, value);
        changed?.();
      } },
      { api: apiOf(current), key: `${current.item.id}-${key}`, label: spec.label ? core.t(spec.label) : key }
    );
  };

  // Which drawings the worker is to keep the functions of (`made`: { draw }, of the tree the page was made from): the one shown and
  // the one before it (on the page until it is drawn anew), and those shown when something was pressed -- a popup, a chooser or a
  // carried value opened then goes on being pressed, however often the screen under it is drawn. What is said of an item is held
  // by a program (a chain) for some steps, with no press. One nothing on the page holds any more is let go before its turn.
  const HELD = 20;
  const showing = (state, made) => {
    const pressed = presses();
    if (state.made && (!shown || pressed !== state.pressed)) {
      const kept = new Set([...state.kept.map((one) => one.deref()), state.before, state.made].filter(Boolean));
      state.kept = [...kept].slice(-HELD).map((one) => new WeakRef(one));
    }
    state.pressed = pressed;
    state.before = state.made;
    state.made = made;
  };
  const keptDraws = (state) => [...new Set([...state.kept.map((one) => one.deref()), state.before, state.made].filter(Boolean).map((one) => one.draw))];

  // A row stands in the tree with the value it had when the tree was made. Until another tree comes it may read otherwise: an
  // item's own property follows another, or was written (`holding`). So the rows are read again wherever the tree is drawn.
  const ownRowsNow = (state) => core.itemProperties(state.current.item, state.current.api);
  const readRows = (state) => {
    for (const row of state.made?.rows || []) row.value = row.property.get();
    if (!state.made?.own.length) return;
    const now = new Map(ownRowsNow(state).map((row) => [row.key, row]));
    for (const row of state.made.own) if (now.has(row.key)) Object.assign(row, now.get(row.key));
  };

  const make = (state, value, from) => {
    const revive = (one, field) => {
      // (The nodes of a value's kind are several: they stand in the list they are put in, not a list in it.)
      if (Array.isArray(one)) return one.flatMap((each) => {
        if (each?.[MARK]?.[0] === "kindNodes") return revive(each, "");
        const made = revive(each, "");
        return each?.[MARK]?.[0] === "itemPresets" ? [] : [made];
      });
      if (!one || typeof one !== "object") return one;
      if (Object.hasOwn(one, MARK)) {
        const path = Array.isArray(one[MARK]) ? one[MARK] : [];
        const args = one.args.map((each) => revive(each, ""));
        if (path[0] === "NODES" && typeof path[1] === "string" && Object.hasOwn(core.NODES || {}, path[1]) && typeof core.NODES[path[1]] === "function") {
          const node = core.NODES[path[1]](...args);
          // Drawn over a value held elsewhere (a Preview's), a control in it is over that value too: whose it is goes with it.
          return node?.kind === "control" && state.current.holder ? { ...node, holder: state.current.holder } : node;
        }
        // (Marked as the plugin's own: a method of one of its types may be asked of what its worker gave it.)
        if (path[0] === "describe") {
          const row = describe({ ...args[0], sandboxValue: name }, ...args.slice(1));
          if (row?.property) from.rows.push(row);
          const cell = cellOf.get(args[0]);
          if (cell && args[1]?.key) from.cells.set(args[1].key, cell);
          return row;
        }
        if (path[0] === "row" && typeof core.row === "function") return core.row(...args);
        if (path[0] === "buttonRow" && args[1] && typeof args[1] === "object") return core.buttonRow(...args);
        // Of the item it is drawn for, and no other.
        if (path[0] === "ownRow" && typeof core.itemProperties === "function") {
          const row = ownRowsNow(state).find((one) => one.key === args[0]);
          if (row) from.own.push(row);
          return row;
        }
        if (path[0] === "settingRow") return settingRow(state.current, ...args);
        if (path[0] === "keeper") return keeperOf(args[0], state.permissions, apiOf(state.current), isResultAddress);
        // How the presets of the item it is drawn for are opened (its title bar's button, a chain's): the shell's chooser
        // over a value it describes. Nothing is drawn of it.
        if (path[0] === "itemPresets") {
          const [held, { groups } = {}] = args;
          if (held?.property && typeof core.setPresetOpener === "function" && state.current.item) {
            const id = state.current.item.id;
            core.setPresetOpener(id, (anchor) => core.openValuePicker(held, anchor, { groups: (Array.isArray(groups) ? groups : []).filter((one) => typeof one === "string") }));
            // It asks this place of the worker: taken back with it (a layout read again holds another item of the id).
            state.ending = () => core.setPresetOpener(id, null);
          }
          return undefined;
        }
        // A value drawn in its kind's own card, as a Preview draws it: a port only of an item it reaches (its own, or one
        // connected to it, whose value it shows).
        if (path[0] === "kindNodes" && typeof core.kindNodes === "function") {
          const { port, at, ...given } = args[0] || {};
          const place = (address) => (address && typeof address.item === "string" && pointsTo(state.current, address.item) ? address : null);
          return core.kindNodes({ ...given, ...(place(port) ? { port } : {}), ...(place(at) ? { at } : {}) }) || [];
        }
        throw new Error(`a node the shell does not have: ${path.join(".")}`);
      }
      if (Object.hasOwn(one, "mu:api")) return apiOf(state.current);
      if (Object.hasOwn(one, "mu:value")) {
        const given = revive(one["mu:value"], "");
        return field === "read" ? () => given : given;
      }
      if (Object.hasOwn(one, "mu:fn")) {
        const id = one["mu:fn"];
        const skip = one.skip === 1 ? 1 : 0;
        return (...args) => {
          const gives = one.gives === 1;
          const asked = state.opened.ask("handle", { draw: from.draw, id, args: args.map((one, at) => (at < skip ? null : plain(one))), values: valuesOf(state.current), ...(gives ? { give: true } : {}) });
          // (`problems` only asks: nothing is drawn again for it, or whoever draws with the answer would ask for ever.)
          asked.then(() => field !== "problems" && redrawPlugin(state), (error) => {
            warn(error);
            // (It may be that the drawing is gone: what there is now is asked for.)
            if (field !== "problems" && states.get(state.key) === state) ask(state);
          });
          return gives ? asked.then((answer) => answer?.value ?? null) : asked;
        };
      }
      const made = Object.fromEntries(Object.entries(one).map(([each, inner]) => [each, revive(inner, each)]));
      return isBoundRow(one) ? holding(state, made) : isTickList(one) ? ticking(state, made) : made;
    };
    return revive(value, "");
  };

  // A row over a value ({ read, write }) reads what was written to it from that moment on, until the worker has said what it
  // makes of it: keys typed, or two changes of one list, faster than its answers come are each made on the one before.
  const isBoundRow = (one) => Object.hasOwn(one.read || {}, "mu:value") && Object.hasOwn(one.write || {}, "mu:fn");
  // `value` held by `cell` while `call()` writes it, and until a tree asked for after that has come (takeTree).
  // (Written on a tree another has taken the place of, not drawn yet: that one's row of the same key, `next`, holds it too.)
  const sent = (state, cell, value, call) => {
    for (let one = cell; one; one = one.next) {
      one.held = { value };
      state.held.add(one);
    }
    state.writes += 1;
    state.writing += 1;
    const asked = call();
    const over = () => {
      state.writing -= 1;
      state.writes += 1;
    };
    asked.then(over, over);
    return asked;
  };
  const cellOf = new WeakMap();
  const holding = (state, made) => {
    const cell = { given: made.read(), held: null, next: null };
    const row = {
      ...made,
      read: () => (cell.held ? cell.held.value : cell.given),
      write: (...args) => sent(state, cell, plain(args[1]), () => made.write(...args)),
    };
    cellOf.set(row, cell);
    return row;
  };
  // A list of ticks ({ items: [{ value, checked }], onChange(values) }: popupchecklist) likewise shows what was ticked from
  // that moment on: drawn again from the tree made before it, a box just ticked would go back, and the next tick be
  // counted from there.
  const isTickList = (one) => Object.hasOwn(one.onChange || {}, "mu:fn") && Array.isArray(one.items) && one.items.every((item) => typeof item?.checked === "boolean");
  const ticking = (state, made) => {
    const cell = { held: null };
    return {
      ...made,
      items: made.items.map((item) => {
        const given = item.checked;
        return { ...item, get checked() { return cell.held ? cell.held.value.includes(item.value) : given; } };
      }),
      onChange: (values) => sent(state, cell, plain(values), () => made.onChange(values)),
    };
  };

  const takeTree = (state, answer) => {
    // (With the language: what is made of the tree here says words of the page's too.)
    const raw = JSON.stringify([core.language?.(), answer.tree]);
    // The same tree, asked for once every write was over: what was written is not what the worker holds (it refused it, or
    // keeps it otherwise), so its value is shown again.
    const settled = state.held.size > 0;
    if (settled) {
      // One made before a write of its rows was over is older than what they show: the draw after that write asks again.
      if (state.writes !== state.askedAfter || state.writing) return false;
    }
    // (Where another tree takes the place of this one, what is on the page is of this one until it is drawn anew: it goes on reading
    // what was written to it. Let go of at once, it would read as it was before that, and a press come then be counted from there.)
    if (raw === state.raw) for (const cell of state.held) cell.held = null;
    state.held.clear();
    if (raw === state.raw) {
      // Nothing is drawn: what is on the page is this drawing from now on.
      state.made.draw = state.asked;
      return settled;
    }
    const made = { draw: state.asked, own: [], rows: [], cells: new Map() };
    state.tree = make(state, answer.tree, made);
    for (const [key, cell] of state.made?.cells || []) cell.next = made.cells.get(key) || null;
    showing(state, made);
    state.raw = raw;
    return true;
  };

  // A tree that changes by itself (a counter the worker reads) would be asked again the moment it is drawn:
  // asked no oftener than this, the draw that follows an answer waits for the gap.
  // `gap`: one its code asks for (a document that follows what plays) comes sooner.
  const GAP_MS = 120;
  const ask = (state, gap = GAP_MS) => {
    if (state.pending) {
      state.again = state.again === false ? gap : Math.min(state.again, gap);
      return;
    }
    const wait = state.answeredAt + gap - Date.now();
    if (wait > 0) {
      const due = Date.now() + wait;
      if (state.timer && state.due <= due) return;
      clearTimeout(state.timer);
      state.due = due;
      state.timer = setTimeout(() => {
        state.timer = null;
        if (states.get(state.key) === state) ask(state, gap);
      }, wait);
      return;
    }
    state.pending = true;
    state.again = false;
    state.sentSig = state.current?.sig;
    // A place gone meanwhile has nothing to say and nothing to be said of it: dropped, or its id is an item of another
    // type now (a layout read again under the same ids, with nothing drawn there since).
    const gone = () => {
      if (state.abort.signal.aborted) return true;
      const now = state.item && typeof itemNow === "function" ? itemNow(state.item.id) : null;
      if (!now || now.type === state.item.type) return false;
      drop(state);
      return true;
    };
    state.askedAfter = state.writes;
    state.read.asking();
    state.asked += 1;
    state.opened.ask("body", { draw: state.asked, keep: keptDraws(state), values: valuesOf(state.current) }).then(
      (answer) => {
        state.pending = false;
        state.answeredAt = Date.now();
        const more = state.read.answered();
        if (gone()) return;
        try {
          const taken = (take || takeTree)(state, answer, takeTree);
          if (taken) (redraw || (() => redrawSoon([state.name])))(state);
          if (more && (redraw || !taken)) redrawSoon([state.name]);
        } catch (error) {
          warn(error);
        }
        if (state.again !== false) ask(state, state.again);
      },
      (error) => {
        state.pending = false;
        state.answeredAt = Date.now();
        if (gone()) return;
        state.failed?.();
        warn(error);
        if (state.again !== false) ask(state, state.again);
      }
    );
  };

  const drop = (state) => {
    state.abort.abort();
    state.failed?.();
    state.ending?.();
    clearTimeout(state.timer);
    states.delete(state.key);
  };

  return {
    warn,
    ask,
    redrawPlugin,
    // The one kept at `key` (`${item.id}\0…`); the first time, `open(state)` starts its job in the worker.
    // `item`, when given: the one `current` is of. Another item now under the id (a layout read again, an undo)
    // then starts anew: what the job of the one before still does is not for it.
    at(key, item, current, open) {
      let state = states.get(key);
      if (state && item && state.item !== item && itemNow?.(item.id) === item) {
        drop(state);
        state = null;
      }
      if (!state) {
        state = { key, name: newName("tree"), read: reads.tracked(), item, current, abort: new AbortController(), tree: [], raw: "", pending: false, again: false, answeredAt: 0, timer: null, opened: null, held: new Set(), writes: 0, writing: 0, askedAfter: 0, asked: 0, made: null, before: null, kept: [], pressed: 0 };
        state.opened = open(state);
        states.set(key, state);
      }
      state.current = current;
      reads.note(state.name, { shown });
      state.read.note();
      readRows(state);
      return state;
    },
    destroy(itemId) {
      for (const [key, state] of states) {
        if (key.startsWith(`${itemId}\u0000`)) drop(state);
      }
    },
  };
}

// Not opened while its worker is not to be started (the start-up check builds every body): nothing is drawn yet.
const waiting = (sandbox) => typeof sandbox.mayStart === "function" && !sandbox.mayStart();

export function workerScreen({ sandbox, name, reads, hooks, core, describe, settingsOf, presses }) {
  // What the worker is told of the item: every property as it reads now.
  const valuesOf = (screen) => plain(screen.props) || {};
  const trees = keptTrees({ sandbox, name, reads, core, describe, valuesOf, settingsOf, presses });
  // A screen's job stays with the id: its own handler may put another layout up and go on writing to the item there
  // (the tutorial ending a lesson).
  const open = (screen) => trees.at(`${screen.item.id}\u0000${screen.ctx?.windowId ?? ""}`, null, screen, (state) => {
    const item = { id: screen.item.id, type: screen.item.type };
    const tools = {
      set: (field, value) => state.current.set(field, value),
      run: async (action, payload) => plain(await state.current.run(action, payload)),
      status: (text) => state.current.ctx?.status?.(text),
      refresh: () => state.current.ctx?.refresh?.(),
    };
    return sandbox.screen(name, { item, windowId: screen.ctx?.windowId ?? null, values: valuesOf(screen) }, { permissions: screen.permissions || [], ctx: { windowId: screen.ctx?.windowId ?? null, itemId: screen.item.id, ...state.read.ctx }, screen: tools, signal: state.abort.signal });
  });

  const drawing = {
    body(screen) {
      if (waiting(sandbox)) return [];
      const state = open(screen);
      trees.ask(state);
      return state.tree;
    },
    destroy(item) {
      trees.destroy(item.id);
    },
  };
  if (hooks.includes("mount")) {
    drawing.mount = (screen) => {
      const state = open(screen);
      state.opened.ask("mount", { values: valuesOf(screen) }).catch(trees.warn);
    };
  }
  if (hooks.includes("unmount")) {
    drawing.unmount = (screen) => {
      const state = open(screen);
      state.opened.ask("unmount", { values: valuesOf(screen) }).catch(trees.warn);
    };
  }
  return drawing;
}

// Whose api a control is given where it is drawn: the permissions of that item's type (null where it is none of the plugin's)
// and its id. The item it is placed in; or, over a value one of the plugin's items holds (a Preview's), that item: its calls
// are that one's. `holderOf(address)`: { type, item } of the item that holds the value there.
const reaching = ({ permissionsOf, holderOf }) => (desc) => {
  const item = desc.item;
  const permissions = item ? permissionsOf(item.type) : null;
  if (permissions || !item || !desc.holder) return { permissions, reach: item?.id };
  const held = holderOf(desc.holder);
  return { permissions: permissionsOf(held.type), reach: held.item };
};
// What of the page a control's tree is made with, for the item its api is of (keptTrees `apiOf`, `pointsTo`).
const reachTools = ({ reachOf, itemApi, linked }) => ({
  apiOf: (desc) => {
    const { reach } = reachOf(desc);
    return reach === desc.item?.id ? desc.api : itemApi?.(reach) || desc.api;
  },
  pointsTo: (desc, itemId) => {
    const { reach } = reachOf(desc);
    return itemId === reach || Boolean(reach && linked?.(reach, itemId));
  },
});

// What is kept of a sandboxed plugin's control in each place it stands (`trees` as above): `at(desc)` answers it, its job
// in the worker opened the first time, or null where nothing of the plugin's is run -- in an item that is not one of its
// own (nor a Preview's over a value one of its own holds), or before its worker may be started. `kind`: "control" or
// "document", which of them it is.
function placedControl({ sandbox, name, core, reachOf, trees, valuesOf, kind, said = "", redrawn = null }) {
  const keyOf = (desc, reach) => `${desc.item.id}\u0000${desc.windowId ?? ""}\u0000${desc.place ?? desc.key}\u0000${reach}`;
  return {
    reachOf,
    keyOf: (desc) => (desc.item ? keyOf(desc, reachOf(desc).reach) : ""),
    at(desc) {
      const { permissions, reach } = reachOf(desc);
      const item = desc.item;
      if (!permissions) {
        trees.warn(new Error(`drawn only in its own plugin's items (not in ${item?.type || "none"})`));
        return null;
      }
      if (waiting(sandbox)) return null;
      const windowId = desc.windowId ?? null;
      return trees.at(keyOf(desc, reach), item, desc, (state) => {
        state.permissions = permissions;
        const tools = {
          set: (arg, value) => state.current.set(arg, value),
          write: (value) => state.current.property.set(value),
          status: (text) => state.current.status?.(text),
          refresh: () => trees.redrawPlugin(state),
          ...(redrawn ? { redraw: () => redrawn(state) } : {}),
        };
        return sandbox.screen(name, { [kind]: true, ...(said ? { said } : {}), item: { id: item.id, type: item.type }, windowId, values: valuesOf(desc) }, { permissions, ctx: { windowId, itemId: reach, ...state.read.ctx }, screen: tools, signal: state.abort.signal });
      });
    },
  };
}

// A node of a surface the worker said as a pattern ("x-*-y": keys that start and end so, with the middle in them), as the
// page asks it: a function of a key.
const nodePattern = (text) => {
  const parts = text.split("*");
  return (key) => {
    let at = 0;
    return parts.every((part, index) => {
      const found = index === 0 ? (key.startsWith(part) ? 0 : -1) : index === parts.length - 1 ? (key.endsWith(part) && key.length - part.length >= at ? key.length - part.length : -1) : key.indexOf(part, at);
      at = found + part.length;
      return found >= 0;
    });
  };
};
const withNodes = (surface) => {
  if (!surface || typeof surface !== "object") return null;
  const node = (one) => (typeof one.node === "string" && one.node.includes("*") ? { ...one, node: nodePattern(one.node) } : one);
  return { ...surface, ...Object.fromEntries(["buttons", "inputs", "outputs"].map((name) => [name, (Array.isArray(surface[name]) ? surface[name] : []).map(node)])) };
};

/**
 * What a sandboxed plugin says of an item for a control it draws there by another's declaration (`drawnBy`): its
 * `surfaces` (what a chain presses, sets and reads) and `probes` (what the rows of connected software check). The page asks
 * at once, so what the worker said last is answered, and asked again when the item or the parameters have changed --
 * with `pending`, a promise of that answer, while it is not there.
 */
export function workerSaid({ sandbox, name, reads, kind, core, describe, itemNow, permissionsOf, holderOf, isResultAddress, changedAt }) {
  const valuesOf = (desc) => ({ params: plain(desc.params) || {}, key: desc.key, ...(desc.service ? { service: desc.service } : {}) });
  const settle = (state) => {
    state.waiters.splice(0).forEach((resolve) => resolve());
  };
  const trees = keptTrees({ sandbox, name, reads, core, describe, itemNow, valuesOf, isResultAddress, shown: false, take: (state, answer, takeTree) => {
    const changed = takeTree(state, answer);
    state.answeredSig = state.sentSig;
    if (state.answeredSig === state.current.sig) settle(state);
    return changed;
  } });
  const placed = placedControl({ sandbox, name, core, reachOf: reaching({ permissionsOf, holderOf }), trees, valuesOf, kind: "control", said: kind });
  const read = (desc) => {
    const state = placed.at({ ...desc, place: `${kind}:${desc.key}${desc.service ? `:${desc.service}` : ""}` });
    if (!state) return null;
    if (!state.waiters) {
      state.waiters = [];
      state.failed = () => settle(state);
      state.tree = null;
    }
    // (Every value of the item, the parameters and the language: what is said is of them. A value worked out in a plugin's sandbox is
    // not in the props, and is its type's default until it has come: `changedAt` moves when it does.)
    const sig = JSON.stringify([desc.item.props || {}, valuesOf(desc), changedAt(desc.item.id), core.language?.()]);
    state.current = { ...desc, sig };
    if (state.askedSig !== sig) {
      state.askedSig = sig;
      trees.ask(state);
    }
    return { said: state.tree, pending: state.answeredSig === sig ? null : new Promise((resolve) => state.waiters.push(resolve)), renew: () => (state.askedSig = null) };
  };
  return {
    surface(desc) {
      const found = read(desc);
      if (!found) return null;
      const surface = withNodes(found.said);
      return found.pending ? { ...(surface || { exclusive: true }), pending: found.pending } : surface;
    },
    probe(desc, onLoad) {
      const found = read(desc);
      found?.pending?.then(onLoad);
      // "Check again": what the worker said to do first (its caches are its own), then asked anew.
      const again = () => {
        found?.said?.refresh?.();
        found?.renew();
      };
      return { checks: found?.said?.checks || [], refresh: again };
    },
    destroy(item) {
      trees.destroy(item.id);
    },
  };
}

// What the worker is told of a control: its parameters and the value it is placed on, as data, and which item its calls are of
// (`of`: where it is drawn in another plugin's item, over a value one of its own holds, that one).
const controlValues = (reachOf) => (desc) => ({ of: reachOf(desc).reach ?? "", params: plain(desc.params) || {}, key: desc.key, label: desc.label || "", readonly: Boolean(desc.readonly), ...(desc.property ? { value: plain(desc.property.get()) } : {}) });

/**
 * The body of a sandboxed plugin's control that extends nodes: { nodes(desc), destroy(item) }. Its code is given the
 * api of an item of the plugin's, so it is drawn only in the plugin's own items, or over a value one of them holds (a
 * Preview's: `desc.holder`, its address): `permissionsOf(type)` answers the permissions of one of them, else null
 * (nothing is drawn), `holderOf(address)` the item holding it and its type, `itemApi(id)` an item's api, `linked(id, other)`
 * whether the other is connected to it. The worker is told the control's parameters
 * and the value it is placed on as data (an action cannot go there), not the item's other values; `desc.set` writes what
 * the control's parameters write, `desc.property.set` the value.
 */
export function workerControl({ sandbox, name, reads, core, describe, itemNow, permissionsOf, holderOf, itemApi, linked, settingsOf, isResultAddress, presses }) {
  const reachOf = reaching({ permissionsOf, holderOf });
  const valuesOf = controlValues(reachOf);
  const trees = keptTrees({ sandbox, name, reads, core, describe, itemNow, valuesOf, settingsOf, isResultAddress, presses, ...reachTools({ reachOf, itemApi, linked }) });
  const placed = placedControl({ sandbox, name, core, reachOf, trees, valuesOf, kind: "control" });
  return {
    nodes(desc) {
      const state = placed.at(desc);
      if (!state) return [];
      trees.ask(state);
      return state.tree;
    },
    destroy(item) {
      trees.destroy(item.id);
    },
  };
}

// How soon a document's code may have it drawn again (its `watch`): what is lit as a tune plays keeps up with it.
const SOON_MS = 25;

// What a view may say of a document written in the worker, each with what it must be. `frame`: in a frame of its own, `html`
// what is in its <body>, shown with `styles` (names of .css files among the plugin's assets) and then its documentStyles.
// Not one that runs scripts (`run`): what a script says of it no rule holds back.
const isWord = (value) => typeof value === "string" || typeof value === "number";
export const VIEW_FIELDS = {
  html: (value) => typeof value === "string",
  key: isWord,
  anchor: isWord,
  current: (value) => isWord(value) || (Array.isArray(value) && value.every(isWord)),
  picked: isWord,
  pick: (value) => typeof value === "boolean",
  frame: (value) => typeof value === "boolean",
  styles: (value) => Array.isArray(value) && value.every((name) => typeof name === "string"),
  flush: (value) => typeof value === "boolean",
  diagrams: (value) => typeof value === "boolean",
  framed: (value) => typeof value === "boolean",
  // Custom properties its CSS reads (a page's size of text): numbers only, so nothing in them can load anything.
  vars: (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length <= 20 &&
    Object.entries(value).every(([name, one]) => /^--[a-z][a-z0-9-]{0,30}$/.test(name) && Number.isFinite(one)),
};
function checkedView(view) {
  if (!view || typeof view !== "object" || Array.isArray(view)) throw new Error("a document's view must be an object");
  const out = {};
  for (const [key, value] of Object.entries(view)) {
    if (value === null || value === undefined) continue;
    if (!Object.hasOwn(VIEW_FIELDS, key)) throw new Error(`view.${key}: not for the document of a sandboxed plugin`);
    if (!VIEW_FIELDS[key](value)) throw new Error(`view.${key}: not what it must be`);
    out[key] = value;
  }
  if (out.styles && !out.frame) throw new Error("view.styles: for a document in a frame (frame: true); any other is shown with the plugin's documentStyles");
  return out;
}

/**
 * The document of a sandboxed plugin's control that extends document: the hooks the shell's control asks (view, watch, and
 * open / peek / pick where the plugin gives them: `hooks`), and destroy(item). Drawn where a control of its nodes would be. The view
 * is the last one its worker made, asked for again at each draw; its markup is the plugin's to write, so the view says it is
 * to be cleaned (`apart`): `styles` the plugin's CSS for its documents, put in the document's own box alone, `page` all the CSS
 * of one in a frame (its `styles` read by `styleText(name)`, a promise; null until they are), `opens(address)`
 * the page a link opens at once (`pageToOpen` of the item's permissions, null for any other) and `shows(address)` the picture
 * or video it may show (`mediaToShow` of them). A link followed is told to the worker, which says whether it took it; one it
 * did not take is opened: at once where the permissions name its host, any other http or https page once the person, shown
 * where it goes, says so (`asks`, the document's question at the link pressed: render/controls.js).
 */
export function workerDocument({ sandbox, name, reads, hooks, core, itemNow, permissionsOf, holderOf, styles = [], styleText, pageToOpen, mediaToShow }) {
  const reachOf = reaching({ permissionsOf, holderOf });
  const valuesOf = controlValues(reachOf);
  const redraws = new Map(); // where it stands -> the redraws of the documents shown there
  // The stylesheets of its frames, read once: name -> its text, null while it is on its way ("" for one that could not be had).
  const sheets = new Map();
  const pageOf = (names) => {
    for (const file of names.filter((one) => !sheets.has(one))) {
      sheets.set(file, null);
      Promise.resolve().then(() => styleText(file)).catch((error) => (trees.warn(error), "")).then((text) => {
        sheets.set(file, text);
        for (const of of redraws.values()) for (const redraw of [...of]) redraw();
      });
    }
    return names.some((one) => sheets.get(one) === null) ? null : [...names.map((one) => sheets.get(one)), ...styles];
  };
  const trees = keptTrees({
    sandbox, name, reads, core, itemNow, valuesOf,
    take(state, answer) {
      if (answer.same === true) return false;
      const view = checkedView(answer.view);
      // (`kept`: its markup is the one it said last.)
      state.view = answer.kept === true ? { ...view, html: state.view?.html || "" } : view;
      return true;
    },
    redraw: (state) => {
      for (const redraw of [...(redraws.get(state.key) || [])]) redraw();
    },
  });
  const placed = placedControl({
    sandbox, name, core, reachOf, trees, valuesOf, kind: "document",
    // Asked by its code (`watch`): this document alone, and not while it is shown nowhere.
    redrawn: (state) => {
      if (redraws.has(state.key)) trees.ask(state, SOON_MS);
    },
  });
  const tell = async (hook, args, desc) => {
    const state = placed.at(desc);
    if (!state) return null;
    const answer = await state.opened.ask("event", { hook, args, values: valuesOf(desc) });
    // What it did may change what is shown (a mode of its own): asked for again. Not after a peek, which only shows.
    if (hook !== "peek") trees.ask(state);
    return answer ? answer.value : null;
  };
  const drawing = {
    view(desc) {
      const { permissions } = placed.reachOf(desc);
      const apart = { styles, opens: (address) => pageToOpen(permissions, address), shows: (address) => mediaToShow(permissions, address) };
      const state = placed.at(desc);
      if (!state) return { html: "", apart };
      trees.ask(state);
      const { styles: sheetNames = [], ...view } = state.view || {};
      if (view.frame) apart.page = pageOf(sheetNames);
      return { html: "", ...view, apart };
    },
    watch(desc, redraw) {
      const key = placed.keyOf(desc);
      if (!redraws.has(key)) redraws.set(key, new Set());
      redraws.get(key).add(redraw);
      return () => {
        redraws.get(key)?.delete(redraw);
        if (!redraws.get(key)?.size) redraws.delete(key);
      };
    },
    // Always taken here: whether the plugin's own code takes it is known only later.
    open(href, mods, desc, asks) {
      const { permissions } = placed.reachOf(desc);
      const page = () => {
        const address = pageToOpen(permissions, href);
        if (address !== null) return core.markup.open(address);
        asks?.(href).then((other) => other !== null && core.markup.open(other));
      };
      if (!hooks.includes("open")) page();
      else tell("open", [href, mods], desc).then((taken) => taken === true || page(), trees.warn);
      return true;
    },
  };
  if (hooks.includes("resize")) drawing.resize = (size, desc) => void tell("resize", [size], desc).catch(trees.warn);
  if (hooks.includes("pick")) drawing.pick = (id, desc) => void tell("pick", [id], desc).catch(trees.warn);
  if (hooks.includes("peek")) drawing.peek = (value, desc) => tell("peek", [value], desc).then((html) => (typeof html === "string" ? html : ""), (error) => (trees.warn(error), ""));
  return {
    hooks: drawing,
    destroy(item) {
      trees.destroy(item.id);
    },
  };
}

// What a row may say (render/view.js paintStatusRow), each with what it must be.
const isText = (value) => typeof value === "string";
export const ROW_FIELDS = {
  name: isText,
  text: isText,
  lamp: (value) => isText(value) && /^[a-z]{1,20}$/.test(value),
  error: (value) => typeof value === "boolean",
  note: isText,
  noteTitle: isText,
  noteList: (value) => Array.isArray(value) && value.every(isText),
  noteIcon: (value) => isText(value) && /^[a-z0-9-]{1,60}$/.test(value),
  moreTitle: isText,
  more: (value) => typeof value === "boolean",
};
function checkedRow(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("the state of a row must be an object");
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === null || value === undefined) continue;
    if (!Object.hasOwn(ROW_FIELDS, key)) throw new Error(`row.${key}: a row does not show it`);
    if (!ROW_FIELDS[key](value)) throw new Error(`row.${key}: not what it must be`);
    out[key] = value;
  }
  return out;
}

/**
 * A live provider of a sandboxed plugin, as the page's registry holds one: (api, desc, emit) => { update(desc), dispose() }.
 * The worker is told what the row is about as data: its parameters, the item it stands in (its values only where it is one of
 * the plugin's own: `owns(type)`) and what the running action says of the program; it is told again when one of them changes.
 * It answers with the row, checked here. Its calls reach what both the plugin and that item may do (`allowedIn(type)`), and no
 * item but its own: the row stands in other plugins' items.
 *
 * What the item's controls check (`params.probe`, a function of the page) the worker asks for: `checks` and `recheck`. A screen
 * of the plugin that opens over the row (its details) asks on after the row is gone, so a row with a probe is let go only when
 * its item is, or another row takes its place.
 */
export function workerLive({ sandbox, name, reads = sandboxReads({}, name), itemNow, allowedIn, owns }) {
  const left = new Map(); // `${item}\0${params}` -> the state of a row no longer shown, whose item is still asked about
  const warned = new Set();
  const warn = (error) => {
    const text = String((error && error.message) || error);
    if (warned.has(text)) return;
    warned.add(text);
    console.warn(`${name}: ${text}`);
  };
  const isThere = (item) => Boolean(item) && (typeof itemNow !== "function" || itemNow(item.id) === item);
  const letGo = (state) => {
    if (left.get(state.key) === state) left.delete(state.key);
    state.abort.abort();
  };
  const sweep = () => {
    for (const state of [...left.values()]) if (!isThere(state.item)) letGo(state);
  };

  return (api, initial, emit) => {
    const core = api.core;
    const item = initial.item || null;
    const own = Boolean(item) && owns(item.type);
    const state = { item, key: "", current: initial, abort: new AbortController(), opened: null, raw: "", shown: true, found: null };
    const paramsOf = () => plain(Object.fromEntries(Object.entries(state.current.params || {}).filter(([key]) => key !== "probe"))) || {};
    const probeOf = () => (typeof state.current.params?.probe === "function" ? state.current.params.probe : null);
    // (A row let go meanwhile has nothing to say it of.)
    const failed = (error) => {
      if (!state.abort.signal.aborted) warn(error);
    };
    const valuesOf = () => ({
      params: paramsOf(),
      saying: item && core.runText ? core.runText(item.id, state.current.params?.service) : "",
      asks: probeOf() !== null,
      ...(own ? { values: plain(item.props) || {} } : {}),
    });
    const tools = {
      emit: (row) => {
        if (!state.shown) return;
        try {
          const { more, ...shown } = checkedRow(row);
          emit({ ...shown, onMore: more ? () => state.opened.ask("event", { hook: "more" }).catch(failed) : null });
        } catch (error) {
          warn(error);
        }
      },
      checks: () => {
        const probe = probeOf();
        if (!probe || !isThere(item)) return null;
        state.found = probe(() => {
          // The row is told; the item's window shows no more of it than the row, so it is not drawn. The plugin's screens
          // may (the details, opened from the row).
          tell(true);
          core.refreshAll?.({ reads: [reads.own] });
        });
        return { checks: plain(state.found?.checks) || [] };
      },
      recheck: () => {
        if (isThere(item)) state.found?.refresh?.();
      },
    };
    // `again`: something the values do not say has changed (what the item's controls found).
    function tell(again = false) {
      if (!state.shown || waiting(sandbox)) return;
      const values = valuesOf();
      const raw = JSON.stringify([core.language?.(), values]);
      if (raw === state.raw && !again) return;
      state.raw = raw;
      const first = !state.opened;
      if (first) {
        const windowId = initial.windowId ?? null;
        state.opened = sandbox.screen(name, { live: true, item: { id: item?.id ?? "", type: item?.type ?? "" }, windowId, values }, { permissions: item ? allowedIn(item.type) : [], ctx: { windowId, itemId: own ? item.id : null }, screen: tools, signal: state.abort.signal });
      }
      state.opened.ask(first ? "mount" : "update", { values }).catch(failed);
    }

    const stopSaying = core.onRunText?.((itemId, service) => {
      if (item && itemId === item.id && service === state.current.params?.service) tell();
    });
    sweep();
    tell();
    return {
      update(desc) {
        state.current = desc;
        tell();
      },
      dispose() {
        if (!state.shown) return;
        state.shown = false;
        stopSaying?.();
        sweep();
        if (!state.opened) return;
        state.opened.ask("unmount", {}).catch(failed);
        if (!probeOf() || !isThere(item)) return letGo(state);
        state.key = `${item.id}\u0000${JSON.stringify(paramsOf())}`;
        const before = left.get(state.key);
        if (before) letGo(before);
        left.set(state.key, state);
      },
    };
  };
}
