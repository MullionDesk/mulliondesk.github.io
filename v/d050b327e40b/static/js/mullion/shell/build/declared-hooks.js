/* Value type hooks said as data (plugins/docsviewer/docs/plugin-guide.md 8.3.2). A sandboxed plugin's
 * functions cannot come to the page, so a type says in its json what the shell does:
 *
 *   layerText     { "use": "constant", "value" } | { "use": "joinFields", "fields": [name | {field, max}], "with"?, "max"? }
 *                 | { "use": "join", ... } (as a format's, below) | { "use": "worker", "until"?: constant or joinFields }
 *                   (`until`: the stand-in, till the answer comes and where it is not the plugin's to see)
 *   format        { "field" } (compile-type) | { "use": "constant", "value" } | { "use": "constant", "key" } (the shell's words for that key) | { "use": "joinFields", ... } (as above) | { "use": "worker", "until"?: constant or joinFields }
 *                 | { "use": "join", "parts": [part...], "with"?, "none"? } | { "use": "firstOf", "parts": [part...] } (the first that
 *                   says something)   "none": the shell's words for no value (else a dash)   a part: { "field", "before"?, "after"?, "unless"?, "joined"?, "empty"?, "label"? } (its text:
 *                   nothing while it is `unless`; of a list, what each entry says with `joined` between; `empty` the
 *                   shell's words for one that holds nothing; `max` how many entries are said, "…" for the rest), {
 *                   "field", "key" } (the shell's words for `key`, {value} in it what the field holds), { "field", "filled", "empty" } (the shell's words for
 *                   whether it holds anything), { "field", "count" } (the words, with {n} its length); "as": "itemLabel" says
 *                   the field's text, an item type's id, by that item type's label; "field" may go into
 *                   a field's fields ("source.media"); a field that is not of the value's mode says nothing
 *   portRead      { "use": "fieldOrDash", "field", "empty"? } | { "use": "property", "property", "format"? }   what is carried
 *                 is another property of the item that holds the value; where it has none of that name carried as the same
 *                 kind, the value (`format`: as that type writes it out)
 *   layerValue    { "use": "worker" }
 *   layerHolds    { "use": "constant", "value": true|false } | { "use": "fieldIn", "field", "values": [...] }
 *   layerLabel    { "use": "keyByField", "field", "key" }   the shell's words for `key`, {value} in it the field's value
 *                 | { "use": "worker" }   the badge of a value in a layer; "" for the type's name (the stand-in)
 *   portKindOf    { "use": "constant", "value" }           the kind a value carried out is
 *   variantOf     { "use": "typeByField", "field", "type" }   which type a value is drawn as: `type`, {value} in it the field's value
 *                 | { "use": "typeByField", "field", "types": { <the field's value>: <type> } }   the same, where the names differ
 *   fieldSpec     { "use": "listOf", "field", "by" }       that field is a list of the type the field `by` names (nothing while
 *                                                          it names none): a port into it is of that type
 *                 | { "use": "typeOf", "fields": [...], "by" }   those fields are of the type the field `by` names
 *   offers        { "use": "itemBlocks" }                  the blocks offered by the items connected to the one that holds the
 *                                                          value (`api.apps.blocks`), each { app, block, name, group, icon, args,
 *                                                          output, outputOf }: what `api.apps.runBlock(app, block, args)` runs,
 *                                                          its args filled in by the control `offeredblock`
 *                 | { "use": "property", "property" }      what a property of the item that holds the value lists, each
 *                                                          { id, name, value }: what there is depends on that item
 *                 | [ { "id", "name", "value" } ]          what there is to start from (the add button's choices); a
 *                                                          name is a translation key, a value need only say the fields
 *                                                          that differ from the type's defaults, and any text in it may
 *                                                          be { "mu:t": <translation key> }
 *   layerChildren { <list field>: <value type> }   the entries of those fields are the node's own children
 *                 | { "use": "ownNodes", "field", "id"?, "collapsed"? }   the value is a tree of values of its own type: those
 *                 in that field are the node's children, and (named) the fields `id` and `collapsed` are the node's own
 *   layerRefs     [ "<field>.<field>..." ]          where the value names a node of its layer by id: a copy names the copy's.
 *                 A list on the way is each of its entries (an { id, value } entry's value)
 *   nullWithout   <field>                          no value while that field holds nothing (by default too)
 *   portWrite     { "use": "intoField", "field" }  what comes as another kind is put into that field of a new value
 *                 | { "use": "intoField", "byKind": { <kind>: <field> } }   what comes as one of those kinds is put into
 *                   that field of the value there, the rest of it kept
 *   keepLoose     true   (a type on `propgroup`) its variables at the top stay there, not put into a group of their own
 *   methods       { <name>: { "use": "worker", "until"?: <stand-in> } }  beside { <name>: <field> } (compile-type)
 *   supplies      { <value type>: { "field", "name"? } }   each saved value of this type is offered as one of that type too:
 *                 that field of it, named by the `name` field (else by this type)
 *   presetName    <field>                          what a preset of it is called: that field
 *   presetEditor  [ { "field", "control"?, "wide"?, "readonly"?, "as"? } | { "propertiesOf", "in", "summaryTo"?, "summaryFrom"? } ]
 *                 the fields a preset of it is made with, each as its own row ("as": "itemLabel" as above, read only).
 *                 "propertiesOf" names the field that says an item type, "in" the field holding values by property: a row
 *                 for each property of that item type the values have, as that item declares it. Where one is changed,
 *                 "summaryTo" (a text field) takes the first text of "summaryFrom" (keys of "in") that says something.
 *   presetPreview { "use": "worker" }   what a saved value of it shows: the Worker's { images, text }, for a plugin that may
 *                 read what is kept (store:read)
 *
 * "worker": the plugin's Worker makes it (`export const types = { <type>: { <hook>(...) } }`), and only for a value held by
 * one of the plugin's own items -- what the person put in another item's property is not the plugin's to see. Elsewhere,
 * and until the first answer, the stand-in is shown.
 */

import { ITEM_TYPES, bindProperty, describe, fieldActive } from "./registry.js";
import { newName, sandboxReads } from "./reads.js";

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const str = (value) => (typeof value === "string" ? value : "");
const short = (value, most) => {
  const one = str(value).replace(/\s+/g, " ").trim();
  return most && one.length > most ? `${one.slice(0, most)}…` : one;
};

// The hooks a declaration may say, by the names of the functions that may say each.
export const DECLARED = {
  layerText: ["constant", "joinFields", "join", "worker"],
  format: ["constant", "joinFields", "join", "firstOf", "worker"],
  portRead: ["fieldOrDash", "property"],
  layerValue: ["worker"],
  presetPreview: ["worker"],
  layerHolds: ["constant", "fieldIn"],
  layerLabel: ["keyByField", "worker"],
  portKindOf: ["constant"],
  portWrite: ["intoField"],
  variantOf: ["typeByField"],
  fieldSpec: ["listOf", "typeOf"],
};
export const DECLARABLE = ["layerText", "portRead", "portWrite", "variantOf", "fieldSpec", "supplies", "layerValue", "layerHolds", "layerLabel", "portKindOf", "offers", "layerChildren", "layerRefs", "nullWithout", "presetName", "presetEditor", "presetPreview", "keepLoose"];

export const PARAMS = {
  join: ["parts", "with", "none"], firstOf: ["parts", "none"], intoField: ["field", "byKind"], constant: ["value", "key"], joinFields: ["fields", "with", "max"], fieldOrDash: ["field", "empty"],
  property: ["property", "format"], worker: ["until"], fieldIn: ["field", "values"], keyByField: ["field", "key"], typeByField: ["field", "type", "types"], listOf: ["field", "by"], typeOf: ["fields", "by"],
};

// The fields of a value that is a block an item offers (`offers`: itemBlocks).
export const OFFERED = ["app", "block", "name", "group", "icon", "args", "output", "outputOf"];

const fieldsNamed = (fields) => (name) => typeof name === "string" && Boolean(fields) && Object.hasOwn(fields, name);
const count = (value) => value === undefined || (Number.isInteger(value) && value > 0);

// The ways a part says its field, each { must, may }: its text, whether it holds anything, how many.
export const PART_KEYS = [{ must: [], may: ["before", "after", "unless", "joined", "max", "empty", "label", "as"] }, { must: ["filled", "empty"], may: [] }, { must: ["count"], may: [] }, { must: ["key"], may: [] }];
const partFits = (part, names) =>
  isObject(part) && typeof part.field === "string" && names(part.field.split(".")[0]) && Object.entries(part).every(([key, one]) => (key === "label" ? one === true : key === "max" ? Number.isInteger(one) && one > 0 && part.joined !== undefined : typeof one === "string")) &&
  (part.as === undefined || part.as === "itemLabel") &&
  PART_KEYS.some(({ must, may }) => must.every((key) => Object.hasOwn(part, key)) && Object.keys(part).every((key) => key === "field" || must.includes(key) || may.includes(key)));

// What is wrong with a `{ use }` declaration of `hook`, or "" for nothing. `sandboxed`: whether a Worker is there to make it.
function problemOf(hook, spec, fields, sandboxed, nested = false) {
  const names = fieldsNamed(fields);
  if (!isObject(spec) || !DECLARED[hook].includes(spec.use)) return `must be { "use": one of ${DECLARED[hook].join(", ")} }`;
  const unknown = Object.keys(spec).filter((key) => key !== "use" && !PARAMS[spec.use].includes(key));
  if (unknown.length) return `unknown parameter ${unknown.join(", ")} of "${spec.use}"`;
  if (spec.use === "constant" && spec.key !== undefined) {
    if (hook !== "format" || spec.value !== undefined || typeof spec.key !== "string" || !spec.key) return '"key" must be a translation key, in place of "value", of a format';
  } else if (spec.use === "constant") {
    const type = hook === "layerHolds" ? "boolean" : "string";
    if (typeof spec.value !== type) return `"value" must be a ${type}`;
  }
  if (spec.use === "fieldIn" && (!names(spec.field) || !Array.isArray(spec.values) || !spec.values.length || !spec.values.every((one) => typeof one === "string"))) {
    return '"field" must name a declared field, "values" list texts';
  }
  if (spec.use === "keyByField" && (!names(spec.field) || typeof spec.key !== "string" || !spec.key.includes("{value}"))) {
    return '"field" must name a declared field, "key" be a translation key with {value} in it';
  }
  if (spec.use === "typeByField") {
    const listed = isObject(spec.types) && Object.keys(spec.types).length && Object.values(spec.types).every((one) => typeof one === "string" && one);
    if (!names(spec.field) || (spec.types === undefined ? typeof spec.type !== "string" || !spec.type.includes("{value}") : spec.type !== undefined || !listed)) {
      return '"field" must name a declared field, "type" be a value type with {value} in it, or "types" list { <value>: <value type> }';
    }
  }
  if (spec.use === "listOf" && (!names(spec.field) || !names(spec.by))) return '"field" and "by" must name declared fields';
  if (spec.use === "typeOf" && (!Array.isArray(spec.fields) || !spec.fields.length || !spec.fields.every(names) || !names(spec.by))) return '"fields" must list declared fields, "by" name one';
  if ((spec.use === "join" || spec.use === "firstOf") && (!Array.isArray(spec.parts) || !spec.parts.length || !spec.parts.every((part) => partFits(part, names)) || (spec.with !== undefined && typeof spec.with !== "string"))) {
    return '"parts" must list { field, before?, after?, unless?, joined?, max?, empty?, label?: true }, { field, filled, empty }, { field, key } or { field, count } of declared fields, "with" be a string';
  }
  if (spec.none !== undefined && typeof spec.none !== "string") return '"none" must be a translation key';
  if (spec.use === "intoField") {
    const byKind = isObject(spec.byKind) && Object.keys(spec.byKind).length && Object.values(spec.byKind).every(names);
    if (spec.byKind === undefined ? !names(spec.field) : spec.field !== undefined || !byKind) return '"field" must name a declared field, or "byKind" list { <kind>: <declared field> }';
  }
  if (spec.use === "fieldOrDash" && (!names(spec.field) || (spec.empty !== undefined && typeof spec.empty !== "string"))) return '"field" must name a declared field, "empty" be a string';
  if (spec.use === "property" && (typeof spec.property !== "string" || !spec.property)) return '"property" must be the name of a property';
  if (spec.use === "joinFields") {
    const one = (entry) => (isObject(entry) ? names(entry.field) && count(entry.max) && Object.keys(entry).every((key) => key === "field" || key === "max") : names(entry));
    if (!Array.isArray(spec.fields) || !spec.fields.length || !spec.fields.every(one) || !count(spec.max) || (spec.with !== undefined && typeof spec.with !== "string")) {
      return '"fields" must list declared fields (or { field, max }), "with" be a string, "max" a whole number';
    }
  }
  if (spec.use === "worker") {
    if (!sandboxed) return '"worker" is for a sandboxed plugin (a shell declaration exports the hook)';
    if (nested) return '"until" cannot be "worker"';
    if (spec.until !== undefined) return problemOf("layerText", spec.until, fields, sandboxed, true);
  }
  return "";
}

/** Checks what a type's json says of hooks. `at(path, message)` says what is wrong. */
export function checkDeclaredHooks(data, fields, sandboxed, at, valueTypes = {}) {
  for (const hook of Object.keys(DECLARED)) {
    if (data[hook] === undefined || (hook === "format" && isObject(data.format) && !Object.hasOwn(data.format, "use"))) continue;
    const problem = problemOf(hook, data[hook], fields, sandboxed);
    if (problem) at(hook, problem);
    else if (data[hook].use === "property" && data[hook].format !== undefined && typeof valueTypes[data[hook].format]?.format !== "function") at(hook, '"format" must be a value type that writes its value out');
  }
  if (isObject(data.offers)) {
    const { use, property } = data.offers;
    const ofProperty = use === "property" && typeof property === "string" && property && Object.keys(data.offers).length === 2;
    if (!ofProperty && (use !== "itemBlocks" || Object.keys(data.offers).length !== 1)) at("offers", 'must be { "use": "itemBlocks" }, { "use": "property", "property" }, or list { id, name, value }');
    else if (!ofProperty && !OFFERED.every(fieldsNamed(fields))) at("offers", `"itemBlocks" gives the fields ${OFFERED.join(", ")}: declare them`);
  } else if (data.offers !== undefined) {
    const one = (entry) => isObject(entry) && typeof entry.id === "string" && entry.id && typeof entry.name === "string" && entry.name && entry.value !== undefined &&
      Object.keys(entry).every((key) => key === "id" || key === "name" || key === "value");
    if (!Array.isArray(data.offers) || !data.offers.length || !data.offers.every(one) || new Set(data.offers.map((entry) => entry.id)).size !== data.offers.length) {
      at("offers", "must list { id, name, value }, each id once");
    }
  }
  if (data.keepLoose !== undefined && (data.keepLoose !== true || data.base !== "propgroup")) at("keepLoose", "is true, of a type on propgroup");
  if (data.nullWithout !== undefined && !fieldsNamed(fields)(data.nullWithout)) at("nullWithout", "must name a declared field");
  if (data.supplies !== undefined) {
    const one = (entry) => isObject(entry) && fieldsNamed(fields)(entry.field) && (entry.name === undefined || fieldsNamed(fields)(entry.name)) && Object.keys(entry).every((key) => key === "field" || key === "name");
    if (!isObject(data.supplies) || !Object.keys(data.supplies).length || !Object.values(data.supplies).every(one)) at("supplies", "must be { <value type>: { field, name? } } of declared fields");
  }
  if (data.presetName !== undefined && (!fieldsNamed(fields)(data.presetName) || fields[data.presetName].type !== "string")) at("presetName", "must name a declared text field");
  if (data.presetEditor !== undefined) {
    const named = fieldsNamed(fields);
    const flag = (value) => value === undefined || typeof value === "boolean";
    const row = (entry) => named(entry.field) && (entry.control === undefined || (typeof entry.control === "string" && entry.control)) &&
      flag(entry.wide) && flag(entry.readonly) && (entry.as === undefined || entry.as === "itemLabel") && Object.keys(entry).every((key) => ["field", "control", "wide", "readonly", "as"].includes(key));
    const rows = (entry) => named(entry.propertiesOf) && named(entry.in) && (entry.summaryTo === undefined ? entry.summaryFrom === undefined
      : named(entry.summaryTo) && Array.isArray(entry.summaryFrom) && entry.summaryFrom.every((one) => typeof one === "string")) &&
      Object.keys(entry).every((key) => ["propertiesOf", "in", "summaryTo", "summaryFrom"].includes(key));
    const one = (entry) => isObject(entry) && (entry.propertiesOf === undefined ? row(entry) : rows(entry));
    if (!Array.isArray(data.presetEditor) || !data.presetEditor.length || !data.presetEditor.every(one)) {
      at("presetEditor", "must list { field, control?, wide?, readonly?, as? } of declared fields, or { propertiesOf, in, summaryTo?, summaryFrom? }");
    }
  }
  if (data.layerRefs !== undefined) {
    const one = (path) => typeof path === "string" && path.split(".").every(Boolean) && fieldsNamed(fields)(path.split(".")[0]);
    if (!Array.isArray(data.layerRefs) || !data.layerRefs.length || !data.layerRefs.every(one)) at("layerRefs", "must list paths that begin with a declared field");
  }
  if (data.layerChildren?.use !== undefined) {
    const { use, field, id, collapsed, ...more } = isObject(data.layerChildren) ? data.layerChildren : {};
    const said = [field, id, collapsed].filter((one) => one !== undefined);
    if (use !== "ownNodes" || Object.keys(more).length || typeof field !== "string" || !said.every((one) => typeof one === "string" && one && (!fields || Object.hasOwn(fields, one))) || new Set(said).size !== said.length) {
      at("layerChildren", 'must be { "use": "ownNodes", "field", "id"?, "collapsed"? }, each a field of the value');
    }
  } else if (data.layerChildren !== undefined) {
    const list = isObject(data.layerChildren) ? Object.entries(data.layerChildren) : [];
    if (!list.length || !list.every(([field, type]) => fields?.[field]?.type === "list" && typeof type === "string" && type)) {
      at("layerChildren", "must be { <declared list field>: <value type> }");
    }
  }
}

// The parts of a value said in one line (`join`), or the first of them that says something (`firstOf`): `def` the type (its
// `coerce`: the value as it is kept), `t` the shell's words. A field that is not of the value's mode has no part in it.
// An item type's id said by its label ("" for one that is not registered).
export const itemLabel = (id, t) => (typeof id === "string" && Object.hasOwn(ITEM_TYPES, id) && ITEM_TYPES[id].label ? t(ITEM_TYPES[id].label) : "");

// The rows of a preset's editor made of the properties of another item type (`propertiesOf`): each as that item declares it,
// read and written in the field that holds the values by property (`in`).
function propertyRows(entry, desc, { t, itemId }) {
  const value = () => desc.property.get() || {};
  const values = () => (isObject(value()[entry.in]) ? value()[entry.in] : {});
  const type = value()[entry.propertiesOf];
  const properties = (typeof type === "string" && Object.hasOwn(ITEM_TYPES, type) && ITEM_TYPES[type].properties) || {};
  const change = (key, next) => {
    const held = { ...values(), [key]: next };
    const says = entry.summaryTo && entry.summaryFrom.map((from) => str(held[from]).trim()).find(Boolean);
    desc.property.set({ ...value(), [entry.in]: held, ...(entry.summaryTo ? { [entry.summaryTo]: says || "" } : {}) });
  };
  return Object.entries(properties)
    .filter(([key, spec]) => Object.hasOwn(values(), key) && spec.label && spec.type !== "ref" && !spec.read)
    .map(([key, spec]) => {
      const { read: _read, write: _write, placed: _placed, label, ...own } = spec;
      const made = describe(
        { ...own, ...(spec.type === "list" ? { itemId } : {}), read: () => values()[key], write: (_api, next) => change(key, next) },
        { api: desc.api, key: `${desc.key}-${key}`, label: t(label) }
      );
      return { ...made, ...(spec.type === "list" || spec.type === "image" ? { wide: true } : {}) };
    });
}

function joined(spec, def, { t, valueTypes }) {
  // What an entry of a list says, by its own type.
  const entryText = (type, entry) => {
    const said = valueTypes[type];
    const value = isObject(entry) && Object.hasOwn(entry, "value") ? entry.value : entry;
    return said?.methods?.text ? said.methods.text({ get: () => value }) : said?.format ? said.format(value) : typeof value === "number" || typeof value === "boolean" ? String(value) : str(value);
  };
  const sayPart = (part, stored, field) => {
    const held = part.as === "itemLabel" ? itemLabel(stored, t) : stored;
    if (part.count !== undefined) return t(part.count, { n: Array.isArray(held) ? held.length : 0 });
    if (part.filled !== undefined) return t(held ? part.filled : part.empty);
    if (part.key !== undefined) return t(part.key.replace("{value}", String(held ?? "")));
    const entries = part.joined === undefined ? [] : (Array.isArray(held) ? held : []).map((entry) => entryText(field.each?.type, entry).trim()).filter(Boolean);
    const text = part.joined === undefined ? String(held ?? "")
      : part.max && entries.length > part.max ? [...entries.slice(0, part.max), "…"].join(part.joined) : entries.join(part.joined);
    const option = part.label && Array.isArray(field.options) ? field.options.find((one) => one?.value === held) : null;
    if (part.unless !== undefined && text === part.unless) return "";
    if (part.empty !== undefined && !text.trim()) return t(part.empty);
    return `${text && part.before ? part.before : ""}${option?.label ? t(option.label) : text}${part.after || ""}`;
  };
  return (value) => {
    const one = def.coerce(value);
    if (one === null || one === undefined) return spec.none ? t(spec.none) : "—";
    const said = spec.parts
      .filter((part) => fieldActive(def, one, part.field.split(".")[0]))
      .map((part) => sayPart(part, part.field.split(".").reduce((at, step) => at?.[step], one), def.fields[part.field] || {}));
    if (spec.use === "firstOf") return said.find((text) => text.trim()) || "";
    // (A part with words of its own to stand before it brings what parts it: nothing said, nothing put between.)
    return (spec.with === undefined || spec.with ? said : said.filter(Boolean)).join(spec.with === undefined ? " · " : spec.with);
  };
}

// constant, joinFields, fieldOrDash: of the value alone.
function sayer(spec) {
  if (spec.use === "constant") return () => spec.value;
  if (spec.use === "fieldOrDash") {
    const empty = spec.empty === undefined ? "—" : spec.empty;
    // Nothing answered yet (`undefined`) is nothing, not the empty word.
    return (value) => {
      if (value === undefined) return undefined;
      const found = value === null ? undefined : value[spec.field];
      return found === undefined || found === null || found === "" ? empty : String(found);
    };
  }
  return (value) => spec.fields
    .map((entry) => (isObject(entry) ? short(value?.[entry.field], entry.max ?? spec.max) : short(value?.[entry], spec.max)))
    .filter(Boolean)
    .join(spec.with === undefined ? " · " : spec.with);
}

// What a value is carried as where it is said by another property of the item holding it (`property`).
function carriedAs(name, port, valueTypes, writer) {
  // (A type made on `string` that names no kind is carried as a text, as the ports have it.)
  const kindOf = (type) => valueTypes[type]?.port ?? (type === "string" || valueTypes[type]?.ancestors?.includes("string") ? "text" : null);
  const spec = (item) => {
    const found = (item && ITEM_TYPES[item.type]?.properties?.[name]) || null;
    return found && kindOf(found.type) === port ? found : null;
  };
  return Object.assign((value, item) => (spec(item) ? bindProperty(item, name, null).get() : writer ? writer.format(value) : value), {
    unready: (item) => Boolean(spec(item)?.unready?.(item)),
  });
}

// The hooks of `layerChildren` "ownNodes": a node holds its value without the fields that are the tree's, and carries it whole.
function treeHooks(type, { field, id, collapsed }) {
  const nodeOf = (value) => {
    const { [field]: under, ...own } = isObject(value) ? value : {};
    const node = { type, value: own, children: (Array.isArray(under) ? under : []).filter(isObject).map(nodeOf) };
    for (const [key, name] of [["id", id], ["collapsed", collapsed]]) {
      if (name === undefined || own[name] === undefined) continue;
      if (key === "id") node.id = String(own[name]);
      else if (own[name]) node.collapsed = true;
      delete own[name];
    }
    return node;
  };
  const valueOf = (node) => ({
    ...(isObject(node.value) ? node.value : {}),
    ...(id ? { [id]: String(node.id) } : {}),
    ...(collapsed ? { [collapsed]: Boolean(node.collapsed) } : {}),
    [field]: (node.children || []).filter((one) => one && one.type === type).map(valueOf),
  });
  return {
    layerNode(value) {
      if (!isObject(value)) return { value, children: [] };
      const { value: own, children } = nodeOf(value);
      return { value: own, children };
    },
    layerValue: valueOf,
  };
}

const newId = () => Math.random().toString(36).slice(2, 10);

// The hook of `layerRefs`: the value with each id it names at those paths told the new one (`ids`: old -> new).
function renamed(value, path, ids) {
  if (!path.length) return typeof value === "string" && Object.hasOwn(ids, value) ? ids[value] : value;
  if (Array.isArray(value)) return value.map((one) => renamed(one, path, ids));
  if (!isObject(value)) return value;
  if (isObject(value.value) && typeof value.id === "string" && !Object.hasOwn(value, path[0])) return { ...value, value: renamed(value.value, path, ids) };
  return Object.hasOwn(value, path[0]) ? { ...value, [path[0]]: renamed(value[path[0]], path.slice(1), ids) } : value;
}

// The hooks of `layerChildren`: a node keeps the entries of those list fields as the nodes under it, and carries them whole.
function childHooks(def, children, portKeep, valueTypes) {
  const lists = Object.entries(children);
  const entries = (value) => (Array.isArray(value) ? value : []);
  return {
    layerNode(value) {
      const own = { ...def.coerce(value) };
      const nodes = [];
      for (const [field, type] of lists) {
        for (const entry of entries(own[field])) nodes.push({ id: entry.id, type, value: entry.value, children: [] });
        delete own[field];
      }
      return { value: own, children: nodes };
    },
    layerValue(node) {
      const whole = def.coerce({ ...(isObject(node.value) ? node.value : {}), ...Object.fromEntries(lists.map(([field]) => [field, []])) });
      for (const [field, type] of lists) {
        const coerce = valueTypes[type]?.coerce || ((value) => value);
        whole[field] = (node.children || []).filter((one) => one && one.type === type).map((one) => ({ id: one.id, value: coerce(one.value) }));
      }
      return whole;
    },
    // Put over a node or an entry: what belongs to its place (`portKeep`) stays, what is under it is its own (fresh ids).
    portWrite(value, _kind, entry) {
      if (!entry) return value;
      const next = { ...def.coerce(value) };
      for (const key of portKeep) next[key] = entry[key];
      for (const [field] of lists) next[field] = entries(next[field]).map((one) => ({ ...one, id: newId() }));
      return next;
    },
  };
}

// --- what the Worker makes --------------------------------------------------

const ANSWERS = 500;
const ANSWER_CHARS = 32000000;
const TEXT_LIMIT = 20000;

// The answers on their way, of every plugin: an action waits for them before it reads what it runs with.
const PENDING = new Set();
const track = (promise) => {
  PENDING.add(promise);
  promise.then(() => PENDING.delete(promise), () => PENDING.delete(promise));
  return promise;
};
/** Once no answer of a type's Worker-made hook is on its way (null when none is). */
export function hooksPending() {
  return PENDING.size ? Promise.allSettled([...PENDING]).then(() => hooksPending()) : null;
}

/**
 * The Worker-made hooks of one plugin. `ownsValue(at)`: whether the value at { item, key } is held by one of its own items.
 * `ask(type, hook, payload, itemId)`: a promise of the answer, set by `bind` once the plugin's sandbox is there.
 * `redraw({ reads })`: new answers to show, by the names they were noted under as they were read (`reads`, reads.js): whose value a
 * text is of is not always known, but which windows wait for it is. `language()`: the language the page is in, which an answer is said in.
 */
export function workerHooks({ ownsValue, redraw, itemNow, reads = sandboxReads({}, ""), language = () => "" }) {
  let ask = null;
  let mayAsk = () => false;
  const wanted = []; // [type, hook] the declarations leave to the Worker
  const warned = new Set();
  const warn = (error) => {
    const text = String(error?.message || error);
    if (warned.has(text)) return;
    warned.add(text);
    console.warn(`value type hook: ${text}`);
  };
  let asked = null;
  const redrawSoon = (name) => {
    if (typeof redraw !== "function") return;
    if (asked) {
      asked.push(name);
      return;
    }
    asked = [name];
    const draw = () => {
      const names = asked;
      asked = null;
      redraw({ reads: names });
    };
    // Each answer is a message of its own: while others are on their way, the redraw waits a little for them.
    if (asking.size) setTimeout(draw, 100);
    else queueMicrotask(draw);
  };

  // Text hooks, by the value and the language: the answer of a value seen before is given at once; a new one is asked, and until it comes what
  // was last shown at the same place is kept (so typing does not flicker), else the stand-in.
  const answers = new Map(); // language, type, hook, value -> { text, draw: the last draw it was read in } (the oldest first)
  // A draw: what is read in one turn of the page. What the last draws showed is not thrown out, however much it is --
  // else a long list would be asked over and over.
  let draw = 0;
  let drawing = false;
  const reading = () => {
    if (drawing) return;
    drawing = true;
    draw += 1;
    queueMicrotask(() => { drawing = false; });
  };
  const asking = new Map(); // language, type, hook, value -> the name its answer is waited for under
  const last = new Map(); // place -> the text last given there
  let chars = 0;
  const keep = (key, text) => {
    answers.set(key, { text, draw });
    chars += key.length;
    for (const [old, held] of answers) {
      if (answers.size <= ANSWERS && chars <= ANSWER_CHARS) break;
      // (Never the one just kept, or one on the screen: it would be asked again the moment it is drawn.)
      if (old === key || held.draw >= draw - 1) continue;
      answers.delete(old);
      chars -= old.length;
    }
  };
  // What a saved value shows ({ images, text }); nothing until the answer is there.
  const previewOf = (type, value) => answerOf(type, "presetPreview", value, { own: true, item: "", key: "preset", node: JSON.stringify(value ?? null) }, () => null, (answer) => ({
    ...(Array.isArray(answer?.images) ? { images: answer.images.filter((one) => typeof one === "string").slice(0, 24) } : {}),
    ...(typeof answer?.text === "string" ? { text: answer.text.slice(0, TEXT_LIMIT) } : {}),
  }));
  const textOf = (type, hook, value, at, standIn) => answerOf(type, hook, value, at, standIn, (text) => (typeof text === "string" ? text.slice(0, TEXT_LIMIT) : ""));
  // What a method of a value answers (data, not only a text); nothing said is the stand-in.
  const methodOf = (type, name, value, at, standIn) => answerOf(type, `method:${name}`, value, at, standIn, (answer) => (answer === null ? standIn() : answer));
  function answerOf(type, hook, value, at, standIn, clean) {
    // (`own`: a value the plugin's own worker gave the page, which is its to read.)
    if (!at || !(at.own || ownsValue(at))) return standIn();
    const place = `${at.item}\u0000${at.key}\u0000${at.node || ""}\u0000${type}\u0000${hook}`;
    let key;
    try {
      key = `${language() || ""}\u0000${type}\u0000${hook}\u0000${JSON.stringify(value === undefined ? null : value)}`;
    } catch {
      return standIn();
    }
    reading();
    const held = answers.get(key);
    if (held) {
      held.draw = draw;
      last.set(place, held.text);
      return held.text;
    }
    if (ask && !asking.has(key) && mayAsk()) {
      asking.set(key, newName("text"));
      track(ask(type, hook, { value: value === undefined ? null : value }, null).then(
        (text) => {
          const name = asking.get(key);
          asking.delete(key);
          keep(key, clean(text));
          redrawSoon(name);
        },
        (error) => {
          asking.delete(key);
          keep(key, standIn());
          warn(error);
        }
      ));
    }
    if (asking.has(key)) reads.note(asking.get(key));
    return last.has(place) ? last.get(place) : standIn();
  }

  // A node's value worked out of its tree and the item holding it: asked again each time it is read (what it is worked out
  // from may have changed anywhere), the last answer given at once.
  const nodes = new Map(); // place -> { item, has, value, pending, again }
  const placeOf = (type, node, layer) => `${type}\u0000${layer.item.id}\u0000${layer.key}\u0000${node.id}`;
  const ownedLayer = (layer) => Boolean(layer?.item && ownsValue({ item: layer.item.id, key: layer.key }));
  function stateOf(type, node, layer) {
    const place = placeOf(type, node, layer);
    let state = nodes.get(place);
    // Another item of the id (a layout read again, an undo) starts anew.
    if (state && state.item !== layer.item && itemNow?.(layer.item.id) === layer.item) state = null;
    if (!state) nodes.set(place, (state = { item: layer.item, name: newName("node"), read: reads.tracked(), has: false, value: undefined, pending: false, again: false }));
    return state;
  }
  function askNode(type, state, node, layer) {
    if (!ask || !mayAsk()) return;
    state.pending = true;
    state.again = false;
    state.read.asking();
    const item = layer.item;
    const payload = { node, nodes: layer.nodes(), item: { id: item.id, type: item.type, props: item.props || {} } };
    track(ask(type, "layerValue", payload, item.id, state.read.ctx).then(
      (value) => {
        state.pending = false;
        const more = state.read.answered();
        const changed = !state.has || JSON.stringify(value) !== JSON.stringify(state.value);
        state.has = true;
        state.value = value;
        if (state.again) askNode(type, state, node, layer);
        if (changed || more) redrawSoon(state.name);
      },
      (error) => {
        state.pending = false;
        warn(error);
        if (state.again) askNode(type, state, node, layer);
      }
    ));
  }
  const nodeValue = (type) => Object.assign((node, layer) => {
    // Not the plugin's own item: nothing is worked out of it.
    if (!ownedLayer(layer)) return node.value;
    const state = stateOf(type, node, layer);
    if (state.pending) state.again = true;
    else askNode(type, state, node, layer);
    reads.note(state.name);
    state.read.note();
    return state.has ? state.value : undefined;
  }, {
    // Nothing to read yet: a link from it waits (ports).
    unready(node, layer) {
      if (!ownedLayer(layer)) return false;
      const state = stateOf(type, node, layer);
      reads.note(state.name);
      return !state.has;
    },
  });

  return {
    textOf,
    methodOf,
    previewOf,
    nodeValue,
    want: (type, hook) => wanted.push([type, hook]),
    /** The sandbox of the plugin: `given` what its module exports, [[type, hook]]. What is wrong with them, as texts. */
    bind({ given, ask: asker, ready }) {
      ask = asker;
      mayAsk = ready;
      const has = (list, type, hook) => list.some(([one, two]) => one === type && two === hook);
      return [
        ...wanted.filter(([type, hook]) => !has(given, type, hook)).map(([type, hook]) => `types.${type}.${hook}: declared "worker", and not exported`),
        ...given.filter(([type, hook]) => !has(wanted, type, hook)).map(([type, hook]) => `types.${type}.${hook}: exported, and not declared "worker"`),
      ];
    },
  };
}

/** Puts the hooks a type's json says on its definition. `worker`: the plugin's (workerHooks), null for a page plugin. */
export function declaredHooks(id, data, def, { valueTypes, worker, t, describeProperty, itemBlocks, itemNow = () => null }) {
  const made = {};
  // A declared value with its words ({ "mu:t": key }) said.
  const said = (value) => (Array.isArray(value) ? value.map(said) : !isObject(value) ? value : typeof value["mu:t"] === "string" ? t(value["mu:t"]) : Object.fromEntries(Object.entries(value).map(([key, one]) => [key, said(one)])));
  if (data.presetName !== undefined) made.presetName = (value) => str(def.coerce(value)[data.presetName]);
  if (data.presetEditor !== undefined) {
    made.presetEditor = (desc, { itemId } = {}) => ({
      fields: data.presetEditor.flatMap((entry) => {
        if (entry.propertiesOf !== undefined) return propertyRows(entry, desc, { t, itemId });
        const { field, control, wide, readonly, as } = entry;
        const property = desc.property.field(field);
        const label = property.params.label ? t(property.params.label) : field;
        const key = `${desc.key}-${field}`;
        if (as === "itemLabel") return describe({ type: "string", readonly: true, read: () => itemLabel(property.get(), t) }, { key, label });
        const extra = control || readonly ? { ...(control ? { control } : {}), ...(readonly ? { readonly: true } : {}) } : null;
        return { ...describeProperty(property, { key, label, params: extra }), ...(wide ? { wide: true } : {}) };
      }),
    });
  }
  if (data.presetPreview !== undefined) {
    worker.want(id, "presetPreview");
    made.presetPreview = (value) => worker.previewOf(id, value);
  }
  // A default with words in it, said in the language of the page.
  if (data.default !== undefined && JSON.stringify(data.default).includes('"mu:t"')) made.defaultValue = () => (made.coerce || def.coerce)(said(structuredClone(data.default)));
  if (data.nullWithout !== undefined) {
    const coerce = def.coerce;
    made.coerce = (value) => (isObject(value) && value[data.nullWithout] ? coerce(value) : null);
    made.defaultValue = (p) => (p?.default ? made.coerce(structuredClone(p.default)) : null);
  }
  if (data.portWrite?.field !== undefined) made.portWrite = (value, kind) => def.coerce(kind === def.port ? value : { [data.portWrite.field]: typeof value === "string" ? value : "" });
  if (data.portWrite?.byKind !== undefined) {
    const { byKind } = data.portWrite;
    made.portWrite = (value, kind, entry) => (Object.hasOwn(byKind, kind)
      ? def.coerce({ ...(def.coerce(entry) || {}), [byKind[kind]]: typeof value === "string" ? value : "" })
      : def.coerce(value));
  }
  if (data.keepLoose) {
    const coerce = def.coerce;
    made.coerce = (value) => coerce(value, { keepLoose: true });
  }
  const workerMethods = Object.entries(data.methods || {}).filter(([, one]) => isObject(one));
  if (workerMethods.length) {
    made.methods = { ...(def.methods || {}) };
    for (const [name, one] of workerMethods) {
      worker.want(id, `method:${name}`);
      const standIn = () => (one.until === undefined ? null : structuredClone(one.until));
      // Of an item's value, or one the screen of the type's own plugin described.
      const atOf = (p) => (p.params?.sandboxValue && id.startsWith(`${String(p.params.sandboxValue).split(".")[0]}.`) ? { own: true } : p.item ? { item: p.item.id, key: p.key } : undefined);
      made.methods[name] = (p) => worker.methodOf(id, name, p.get(), atOf(p), standIn);
    }
  }
  if (data.supplies !== undefined) {
    made.supplies = Object.fromEntries(Object.entries(data.supplies).map(([type, { field, name }]) => [type, (value) => {
      const one = def.coerce(value);
      return one && one[field] ? [{ name: (name && str(one[name])) || t(data.label), value: one[field] }] : [];
    }]));
  }
  if (data.layerText !== undefined) {
    if (data.layerText.use === "worker") {
      worker.want(id, "layerText");
      const until = data.layerText.until ? sayer(data.layerText.until) : null;
      const format = def.format;
      made.layerText = (value, at) => worker.textOf(id, "layerText", value, at, () => (until ? until(value) : format ? format(value) : "—"));
    } else made.layerText = data.layerText.use === "join" ? joined(data.layerText, def, { t, valueTypes }) : sayer(data.layerText);
  }
  if (data.format?.key !== undefined) made.format = () => t(data.format.key);
  else if (data.format?.use === "constant" || data.format?.use === "joinFields") made.format = sayer(data.format);
  if (data.format?.use === "join" || data.format?.use === "firstOf") made.format = joined(data.format, def, { t, valueTypes });
  if (data.format?.use === "worker") {
    worker.want(id, "format");
    const until = data.format.until ? sayer(data.format.until) : () => "—";
    made.format = (value, _params, at) => worker.textOf(id, "format", value, at, () => until(value));
  }
  if (data.portRead !== undefined) made.portRead = data.portRead.use === "property" ? carriedAs(data.portRead.property, def.port, valueTypes, valueTypes[data.portRead.format]) : sayer(data.portRead);
  if (data.portKindOf !== undefined) made.portKindOf = sayer(data.portKindOf);
  // Of a value as the type keeps it: a field it does not have yet is read as its default.
  const kept = (value) => (def.coerce ? def.coerce(value) : value);
  if (data.layerHolds?.use === "constant") made.layerHolds = sayer(data.layerHolds);
  if (data.layerHolds?.use === "fieldIn") made.layerHolds = (value) => data.layerHolds.values.includes(String(kept(value)?.[data.layerHolds.field]));
  if (data.layerLabel?.use === "keyByField") made.layerLabel = (value) => t(data.layerLabel.key.replace("{value}", String(kept(value)?.[data.layerLabel.field] ?? "")));
  if (data.layerLabel?.use === "worker") {
    worker.want(id, "layerLabel");
    made.layerLabel = (value, at) => worker.textOf(id, "layerLabel", value, at, () => "");
  }
  if (data.variantOf !== undefined) {
    made.variantOf = (value) => {
      const held = kept(value)?.[data.variantOf.field];
      if (!held) return null;
      const { types, type } = data.variantOf;
      return types ? (Object.hasOwn(types, String(held)) ? types[String(held)] : null) : type.replace("{value}", String(held));
    };
  }
  if (data.fieldSpec !== undefined) {
    const { field: list, fields, by } = data.fieldSpec;
    made.fieldSpec = (value, field) => {
      const type = typeof value?.[by] === "string" ? value[by] : "";
      if (!type) return null;
      return fields ? (fields.includes(field) ? { type } : null) : field === list ? { type: "list", each: { type } } : null;
    };
  }
  // The blocks of the items connected to the one holding it; one about a property of its item is said with it.
  if (data.offers?.use === "itemBlocks") {
    made.offers = ({ itemId = "" } = {}) => (itemId && itemBlocks ? itemBlocks(itemId) : []).map(({ item, itemName, block }) => {
      const name = block.from === "control" && block.group ? `${block.group} · ${block.label}` : block.label;
      return {
        id: `block:${item}:${block.id}`, name,
        value: { app: item, block: block.id, name, group: itemName, icon: block.icon || "", args: {}, output: block.output?.type || "", outputOf: block.output?.of || "" },
      };
    });
  // What the item holding it lists, in the property named.
  } else if (data.offers?.use === "property") {
    const { property } = data.offers;
    made.offers = ({ itemId = "" } = {}) => {
      const item = itemId ? itemNow(itemId) : null;
      const listed = item && ITEM_TYPES[item.type]?.properties?.[property] ? bindProperty(item, property, null).get() : null;
      return (Array.isArray(listed) ? listed : []).filter((one) => isObject(one) && one.id && one.value !== undefined)
        .map((one) => ({ id: String(one.id), name: str(one.name), value: (made.coerce ? made.coerce : kept)(one.value) }));
    };
  // Each as the type keeps it: what a choice leaves out is the field's default.
  } else if (data.offers !== undefined) made.offers = () => data.offers.map((one) => ({ id: one.id, name: t(one.name), value: (made.coerce ? made.coerce : kept)(said(one.value)) }));
  if (data.layerChildren?.use === "ownNodes") Object.assign(made, treeHooks(id, data.layerChildren));
  else if (data.layerChildren !== undefined) Object.assign(made, childHooks(def, data.layerChildren, data.portKeep || [], valueTypes));
  if (data.layerRefs !== undefined) made.layerCopied = (value, ids) => data.layerRefs.reduce((held, path) => renamed(held, path.split("."), ids), value);
  if (data.layerValue?.use === "worker") {
    worker.want(id, "layerValue");
    made.layerValue = worker.nodeValue(id);
  }
  return made;
}
