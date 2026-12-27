/* A variable (`propgroup.item`: a named value of any kind) and a group of variables (`propgroup`: a layer of groups and
 * variables, with a name), and the controls that draw a variable. They are the shell's because its group links are made of
 * them and several plugins hold them (Variable Group, Chain Run, the novel, Text Compose): what a type does with a value
 * must run wherever the value is held. Their names are those they have always had, which is what saved layouts say. */
import { specOfKind } from "./named.js";

const TYPE = "propgroup";
let core;
let describe;
let valueTypes;
export function initialize(api) {
  core = api.core;
  describe = api.describe;
  valueTypes = api.valueTypes;
  core.registerPortConversion(TYPE, "text", (value) => coerceEntries(value).map(lineOf).join("\n"));
}

let seq = 0;
const newId = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;
const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

// A group's entries are a layer: 区分 (sections: a name, nodes under it) and entries (a named value of a kind).
// What older groups held -- a flat list of entries {id, kind, name, value} -- is read as entries at the top, and so
// is such an entry put into the tree (appended, say).
const ITEM = `${TYPE}.item`;
// A group (区分) in a group is a group: a node of the layer of the group type, its variables the nodes under it.
const SECTION = TYPE;
// A group's own description (内容説明): what it is for, said where it is picked -- and given to a model that writes
// into it (the novel's settings). Kept only when there is one.
const withAbout = (value, from) => {
  const about = from && typeof from.description === "string" ? from.description.trim() : "";
  return about ? { ...value, description: about } : value;
};
export const coerceTree = (value) => {
  const list = Array.isArray(value) ? value : value && Array.isArray(value.entries) ? value.entries : [];
  const seen = new Set();
  const idOf = (one, index) => {
    let id = typeof one.id === "string" && one.id ? one.id : `g${index}`;
    while (seen.has(id)) id = newId();
    seen.add(id);
    return id;
  };
  const walk = (nodes) =>
    nodes
      .filter((one) => one && typeof one === "object")
      .map((one, index) => {
        if (one.type === SECTION) {
          const node = { id: idOf(one, index), type: SECTION, value: withAbout({ name: String((one.value && one.value.name) ?? "") }, one.value), children: walk(Array.isArray(one.children) ? one.children : []) };
          if (one.collapsed) node.collapsed = true;
          return node;
        }
        const held = one.type === ITEM ? one.value || {} : one;
        if (typeof held.kind !== "string" || !held.kind || held.kind === TYPE) return null;
        return {
          id: idOf(one, index),
          type: ITEM,
          value: { name: typeof held.name === "string" ? held.name : "", kind: held.kind, value: held.value === undefined ? null : held.value },
          children: [],
        };
      })
      .filter(Boolean);
  return walk(list);
};

// Every entry of a tree, flat, as {id, kind, name, value, section}: what reads a group's values (`section` is the
// name of the 区分 it is in, "" at the top).
export const coerceEntries = (value) => {
  const out = [];
  const walk = (nodes, section) => {
    for (const node of nodes) {
      if (node.type === SECTION) walk(node.children, node.value.name);
      else out.push({ id: node.id, kind: node.value.kind, name: node.value.name, value: node.value.value, section });
    }
  };
  walk(coerceTree(value), "");
  return out;
};

// The top of a collection is groups (区分), the variables in them: variables left at the top (what older groups held
// flat) go into one group of their own, first.
const LOOSE = "g-loose";
const groupsOnTop = (nodes) => {
  const loose = nodes.filter((node) => node.type !== SECTION);
  if (!loose.length) return nodes;
  const own = nodes.find((node) => node.id === LOOSE && node.type === SECTION);
  const holder = own ? { ...own, children: [...own.children, ...loose] } : { id: LOOSE, type: SECTION, value: { name: core.t("mu.variable.loose") }, children: loose };
  return [holder, ...nodes.filter((node) => node.type === SECTION && node.id !== LOOSE)];
};

// (`keepLoose`: a kind of group whose variables at the top are its own, as a type's json says: build/declared-hooks.js.)
export const coerceGroup = (value, { keepLoose = false } = {}) => withAbout({
  name: value && typeof value === "object" && typeof value.name === "string" ? value.name : "",
  entries: keepLoose ? coerceTree(value) : groupsOnTop(coerceTree(value)),
}, value && typeof value === "object" ? value : null);

// A variable as a line of text: its name and its value.
const lineOf = (entry) => `${nameOf(entry)}: ${typeof entry.value === "string" ? entry.value : core.portConvert(entry.value, entry.kind, "text") ?? ""}`;

// Every kind a variable may be of (not a group, nor a variable or a list of them).
const LIST_KINDS = ["list:text", "list:number", "list:picture"];
export const kindsHeld = () => [
  ...new Set([
    "number",
    "boolean",
    ...LIST_KINDS,
    ...Object.values(valueTypes)
      .flatMap((def) => [def.stash, def.port])
      .filter((one) => typeof one === "string" && one !== TYPE && one !== ITEM && one !== `list:${ITEM}`),
  ]),
];
// The plugin a kind's type comes from (its value type's `source`): what offers it, for a list of them by provider.
const kindSource = (kind) => {
  const spec = specOfKind(kind);
  const type = spec ? (spec.each ? spec.each.type : spec.type) : "";
  return (type && valueTypes[type] && valueTypes[type].source) || "";
};
const nameOf = (entry) => entry?.name || core.kindLabel(entry?.kind);

// Whether a control draws a card of its own (it takes `onDiscard`, as the card controls do).
const paramsOf = (control) => (!control ? [] : Array.isArray(control.params) ? control.params : Object.keys(control.params || {}));
const isCardControl = (control) => paramsOf(control).includes("onDiscard");

// A variable drawn: its name, and its value with its own type's control -- to be edited where `set` is given, else shown.
function entryNodes({ api, value, set, prefix, port = null, inCard = false }) {
  const { NODES, t } = core;
  const entry = value && typeof value === "object" ? value : { kind: "", name: "", value: null };
  // A group: its name (the item's own may be renamed), where it comes from, the kinds it holds, how many variables.
  if (entry.group) {
    const said = (key, label, text) => describe({ type: "string", readonly: true, read: () => text }, { api, key: `${prefix}-${key}`, label: t(label) });
    const name = describe(
      { type: "string", control: "textbox", commit: "blur", readonly: !set || entry.provided, read: () => entry.name, write: (_api, next) => set && set({ ...entry, name: String(next || "").trim() }) },
      { api, key: `${prefix}-groupname`, label: t("mu.variable.groupName") }
    );
    const about = describe(
      { type: "string", control: "texteditor", lines: 2, readonly: !set || entry.provided, read: () => entry.description || "", write: (_api, next) => set && set({ ...entry, description: String(next || "") }) },
      { api, key: `${prefix}-groupabout`, label: t("mu.variable.description") }
    );
    return [NODES.props(`${prefix}-group`, [
      name,
      about,
      said("source", "mu.variable.source", entry.group.source),
      said("types", "mu.variable.types", entry.group.types),
      said("count", "mu.variable.count", String(entry.group.count)),
    ])];
  }
  // Nothing picked: the card says so.
  if (!entry.kind) return [NODES.card(`${prefix}-none`, t("mu.vtype.variable"), [], [], { empty: t("mu.variable.nonePicked") })];
  const spec = specOfKind(entry.kind);
  // A variable given to read from (the shell's, a connected item's) is shown, not edited.
  if (entry.provided) set = null;
  const put = (patch) => set && set({ ...entry, ...patch });
  // Where the entry is (its value beside its type, at `port`), the shell's row of its name: written where it is,
  // and a port of its own (a text dropped or linked on it is the name). Else a row of its own.
  const [atPort] = port && port.item && set && core.fieldRows
    ? core.fieldRows(port, { api, prefix, only: ["name"], specs: { name: { control: "textbox", commit: "blur" } } })
    : [];
  const name = atPort || describe(
    { type: "string", control: "textbox", commit: "blur", readonly: !set, read: () => entry.name, write: (_api, next) => put({ name: String(next || "").trim() }) },
    { api, key: `${prefix}-name`, label: t("mu.variable.name") }
  );
  if (!spec) return [NODES.props(`${prefix}-rows`, [name]), NODES.card(`${prefix}-unknown`, nameOf(entry), [], [], { empty: t("mu.variable.unknown", { kind: entry.kind }) })];
  // The value in its type's own editing card (a text in a text card, a picture in a picture card), as a Preview
  // shows a value of that kind; a kind with no card of its own is edited by its control (a list in a list card).
  const drawn = core.kindNodes
    ? core.kindNodes({
        kind: entry.kind,
        // A text not written yet is empty, not "null".
        value: entry.value === null || entry.value === undefined ? (spec.type === "string" ? "" : null) : entry.value,
        set: set ? (next) => put({ value: copy(next) }) : null,
        // Where the value is (the entry's value field), so its card is a port of it -- carried out of where it cannot be
        // written too (a variable a connected item makes: its layer node is provided, never written).
        ...(port && port.item ? { port: core.portAt(port, "value") } : {}),
        api, prefix: `${prefix}-value`, label: core.kindLabel(entry.kind), compact: true,
        // Only a card of the kind's own: a number or a list of numbers is edited by its control below.
        own: true,
        // The body of a card someone else makes (a named value's on the Scratch Board): its parts, no card in it.
        inCard,
      })
    : [];
  // In a section, as a text property's card stands under its heading: the room round it is the same as the name row's
  // above it (drawn bare in the body it sat at half of that, against the window's edge).
  if (drawn && drawn.length && inCard) return [NODES.props(`${prefix}-rows`, [name]), ...drawn];
  if (drawn && drawn.length) return [NODES.props(`${prefix}-rows`, [name]), NODES.section(`${prefix}-value-section`, "", drawn)];
  const held = describe(
    { ...spec, ...(spec.type === "list" ? { control: "listof" } : {}), readonly: !set, read: () => (entry.value === null || entry.value === undefined ? (spec.type === "list" ? [] : undefined) : entry.value), write: (_api, next) => put({ value: copy(next) }) },
    { api, key: `${prefix}-value`, label: core.kindLabel(entry.kind) }
  );
  // Its card is a port of the entry's value (a list's elements are ports of the elements in it), as the kind's own
  // card is above: carried out of, and taken in where it can be written.
  const valuePort = core.portAt(port, "value");
  return isCardControl(held.control)
    ? [NODES.props(`${prefix}-rows`, [name]), NODES.control(`${prefix}-value`, { desc: held, ...(valuePort && paramsOf(held.control).includes("port") ? { port: valuePort } : {}) })]
    : [NODES.props(`${prefix}-rows`, [name, held])];
}

// The controls that draw it, declared on the variable's type (types/propgroupitem.json): `preview.control` shows it (nothing
// is written from it) and `preview.edit` writes it. Where the variable is (`port`), so its name and its value are
// ports of it.
export const nodes = {
  variable: () => (desc) =>
    entryNodes({ api: desc.api, value: desc.property.get(), set: null, prefix: desc.key, port: desc.params.port || null, inCard: Boolean(desc.params.inCard) }),
  variableeditor: () => (desc) =>
    entryNodes({ api: desc.api, value: desc.property.get(), set: (next) => desc.property.set(next), prefix: desc.key, port: desc.params.port || null, inCard: Boolean(desc.params.inCard) }),
};

export const types = {
  "propgroup.item": {
    // A named value (core `named`, any kind): its name, kind and value, how it is carried and written, are the
    // shell's. What is its own: no entry until a kind is chosen (the layer offers one to a kind), and a group shown
    // in its place (in the picked variable's window) is not carried as a value.
    defaultValue: () => null,
    portUnwrap: (entry) => (entry && !entry.group && typeof entry.kind === "string" && entry.kind ? { kind: entry.kind, value: entry.value } : null),
    // The value card shows the whole entry (its kind and its value) and writes it back whole.
    methods: { heldValue: (p) => p.get() },
    // In a group's layer: a leaf, its kind as the badge and its name as the words.
    layerHolds: () => false,
    layerLabel: (value) => (value && value.kind ? core.kindLabel(value.kind) : ""),
    layerText: (value) => (value && value.name) || "",
    // One to a kind, for the layer's add screen: an entry of that kind with nothing in it yet.
    // `from`: the plugin the kind's type comes from, so a list of them can be grouped by it.
    offers: () => kindsHeld().map((kind) => ({ id: `kind:${kind}`, name: core.kindLabel(kind), value: { kind, name: "", value: null }, ...(kindSource(kind) ? { from: kindSource(kind) } : {}) })),
  },
  propgroup: {
    // A group for a group link (ports): its variables, each by the steps to it, and the steps to its name.
    groupMembers: (value) => coerceEntries(value).map((one) => ({ id: one.id, path: ["entries", one.id], name: nameOf(one), kind: one.kind, section: one.section })),
    groupName: () => ["name"],
    // A node of a layer (a group in a group): its name kept in the node, its variables the nodes under it; read
    // whole as a group ({name, entries}), and a group put there parted again.
    // (Its variables as they stand: a group's own top puts loose variables into a group of their own, a node's does not.)
    layerValue: (node) => withAbout({ name: String((node && node.value && node.value.name) ?? ""), entries: coerceTree((node && node.children) || []) }, node && node.value),
    layerNode: (value) => {
      const group = { name: String((value && value.name) ?? ""), entries: coerceTree(value && value.entries) };
      return { value: withAbout({ name: group.name }, value), children: group.entries };
    },
    layerText: (value) => (value && value.name) || "",
    defaultValue: (p) => coerceGroup(p?.default),
    coerce: (value, options) => coerceGroup(value, options?.keepLoose ? { keepLoose: true } : {}),
    format: (value) => core.t("mu.variable.n", { n: coerceEntries(value).length }),
    portText: (value) => {
      const group = coerceGroup(value);
      const lines = coerceEntries(group).map(lineOf);
      return [group.name, ...lines].filter(Boolean).join("\n");
    },
  },
};
