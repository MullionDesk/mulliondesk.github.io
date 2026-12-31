/* Mullion -- declared value types (types/<name>.json) and their optional
 * JS hooks (export const types = { [id]: { ... } } in scripts).
 *
 * A value type declaration specifies what a value is as data: its fields, its
 * port kind, its default control, how it is grouped, how its list is kept,
 * and how the generic Preview shows it (`preview`). Record types (`fields`)
 * automatically receive defaultValue, coerce and format (from `format: { field }`)
 * (a list keeps their ids: plugins/docsviewer/docs/archive/list-ids-proposal.md); non-record types with `default`
 * automatically receive defaultValue. Only behavior that cannot be expressed
 * as data is supplied in `scripts` via `export const types`, restricted to
 * the allowed hook names. A sandboxed plugin's scripts give the page no function: what its types
 * do besides is said as data, or made in its Worker (declared-hooks.js).
 */

import { ICONS, paramNames } from "./registry.js";
import { compileItem } from "./compile-item.js";
import { LIST_IN_LIST, listInList } from "./spec-type.js";
import { DECLARABLE, checkDeclaredHooks, declaredHooks, itemLabel } from "./declared-hooks.js";

export const TYPE_KEYS = new Set([
  "id", "label", "icon", "base", "default", "fields", "format",
  "defaultControl", "params", "sample", "port", "portAccepts",
  "portKeep", "list", "preview", "groups", "storable", "presetNew", "listed",
  "stash", "shareFrom", "defaults", "version", "preset", "elementControl", "picture", "methods", "modes",
  ...DECLARABLE,
]);

export const LIST_KEYS = new Set([
  "portAccepts",
  "defaultControl", "sample", "each", "preview", "storable", "presetNew", "addLabel",
]);

export const PREVIEW_KEYS = ["control", "options", "edit"];

const FIELD_BANNED = new Set(["section", "sections", "group"]);

const HOOK_FUNCTIONS = new Set([
  "defaultValue", "coerce", "format", "portRead", "portWrite", "portUnwrap",
  "portKindOf", "portText", "fieldSpec", "presetName",
  "presetEditor", "presetPreview", "coerceList", "fromWords", "fromBytes",
  "dataNodes", "migrate", "offers", "groupMembers", "groupName", "layerNode", "layerValue", "layerHolds", "layerCopied", "layerLabel", "layerText", "variantOf", "entryTitle",
]);

const HOOK_TABLES = new Set(["methods", "supplies", "yields"]);

const ALIAS_NAMESPACES = {
  textcompose: "compose",
  lists: "list",
};

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const clone = (value) => (value === undefined ? undefined : structuredClone(value));

function derivesFromIn(valueTypes, name, ancestor) {
  if (!name || !ancestor) return false;
  if (name === ancestor) return true;
  const def = valueTypes[name];
  return Boolean(def && (def.ancestors || []).includes(ancestor));
}

function defaultForIn(valueTypes, spec) {
  const def = valueTypes[spec?.type];
  if (!def || typeof def.defaultValue !== "function") return null;
  const params = def.defaults ? { ...def.defaults, ...spec } : spec;
  return def.defaultValue(params);
}

const wrapped = (value, min, max) => {
  if (value === undefined || !Number.isFinite(Number(value))) return value;
  const span = max - min;
  return ((((Number(value) - min) % span) + span) % span) + min;
};

function coerceFieldIn(valueTypes, spec, rawValue) {
  const def = valueTypes[spec?.type];
  const params = def?.defaults ? { ...def.defaults, ...spec } : spec;
  // A number that goes round (`wrap`: into [min, max), an angle) and one kept to some places (`places`).
  const given = spec.wrap ? wrapped(rawValue, spec.min, spec.max) : rawValue;
  let value = given === undefined ? defaultForIn(valueTypes, spec) : typeof def?.coerce === "function" ? def.coerce(given, params) : given;
  if (spec.places !== undefined && typeof value === "number") value = Math.round(value * 10 ** spec.places) / 10 ** spec.places;
  // One of the texts the field names (`enum`), else its default (or the first of them).
  return spec.enum && !spec.enum.includes(value) ? spec.default ?? spec.enum[0] : value;
}

// The methods a type's json gives (`methods`: { <name>: <field> }): `<name>()` the field's value and `set<Name>(value)`; of a
// list of records, the texts its entries say (their `text` method), an entry whose text is still there keeping its id.
function fieldMethods(table, fields, valueTypes) {
  const out = {};
  for (const [name, field] of Object.entries(table)) {
    // (One the plugin's Worker makes: build/declared-hooks.js.)
    if (typeof field !== "string") continue;
    const spec = fields[field];
    const setter = `set${name[0].toUpperCase()}${name.slice(1)}`;
    if (spec.type !== "list") {
      out[name] = (p) => coerceFieldIn(valueTypes, spec, p.get()?.[field]);
      out[setter] = (p, value) => p.set({ ...p.get(), [field]: value });
      continue;
    }
    const each = valueTypes[spec.each.type];
    const say = (entry) => String(each.methods.text({ get: () => entry?.value }) ?? "").trim();
    const entries = (p) => coerceFieldIn(valueTypes, spec, p.get()?.[field]);
    out[name] = (p) => entries(p).map(say).filter(Boolean);
    out[setter] = (p, texts) => {
      const free = [...entries(p)];
      const next = (Array.isArray(texts) ? texts : []).map((one) => String(one ?? "").trim()).filter(Boolean).map((text) => {
        const at = free.findIndex((one) => say(one) === text);
        if (at >= 0) return free.splice(at, 1)[0];
        let value = defaultForIn(valueTypes, spec.each);
        each.methods.setText({ get: () => value, set: (given) => { value = each.coerce ? each.coerce(given) : given; } }, text);
        return { id: `n${Math.random().toString(36).slice(2, 10)}`, value };
      });
      return p.set({ ...p.get(), [field]: next });
    };
  }
  return out;
}

function makeRecordSynthetics(fields, formatSpec, valueTypes, modes) {
  const defaultValue = (p) => {
    if ((p && p.default !== undefined) || modes) return coerce(clone(p?.default) || {});
    const out = {};
    for (const [field, spec] of Object.entries(fields)) {
      out[field] = defaultForIn(valueTypes, spec);
    }
    return out;
  };
  // What it does not know is kept (a value a source made keeps its key beside its fields).
  const coerce = (value) => {
    const from = isObject(value) ? value : {};
    const out = { ...from };
    for (const [field, spec] of Object.entries(fields)) {
      out[field] = coerceFieldIn(valueTypes, spec, from[field]);
    }
    // A field that is not of the value's mode holds nothing (its default).
    if (modes) for (const [field, spec] of Object.entries(fields)) if (spec.modes && !spec.modes.includes(out[modes.by])) out[field] = defaultForIn(valueTypes, spec);
    return out;
  };
  const format = formatSpec?.field
    ? (value) => {
        const current = isObject(value) ? value : coerce(value);
        const fieldName = formatSpec.field;
        const raw = current?.[fieldName];
        if (raw === "" || raw === null || raw === undefined) return "—";
        const fieldSpec = fields[fieldName];
        const fieldDef = fieldSpec && valueTypes[fieldSpec.type];
        if (typeof fieldDef?.format === "function") {
          const params = fieldDef.defaults ? { ...fieldDef.defaults, ...fieldSpec } : fieldSpec;
          return fieldDef.format(raw, params);
        }
        return String(raw) || "—";
      }
    : () => "—";
  return { defaultValue, coerce, format };
}

export function compileTypes(manifest, env, problems) {
  const valueTypes = Object.assign(Object.create(null), env.valueTypes);
  const definitions = [];
  const provided = new Set(manifest.provides?.valueTypes || []);
  const claimed = new Set();

  for (const { file, data } of manifest.declarations?.types || []) {
    const before = problems.length;
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    if (!isObject(data)) {
      at("type", "must be an object");
      continue;
    }
    const { id } = data;
    const ns = ALIAS_NAMESPACES[manifest.id] || manifest.id;
    // The shell's own declarations keep the names they have always had ("catalog.entry", "app").
    const inNamespace = typeof id === "string" && (id === manifest.id || id.startsWith(`${manifest.id}.`) || id === ns || id.startsWith(`${ns}.`) || Boolean(manifest.shell));
    if (!inNamespace || !provided.has(id) || claimed.has(id) || Object.hasOwn(env.valueTypes, id)) {
      at("id", "must be a unique value type listed in provides.valueTypes under this plugin's namespace");
      continue;
    }
    for (const key of Object.keys(data)) {
      if (!TYPE_KEYS.has(key)) at(key, "unknown value type field");
    }
    if (data.label !== undefined && (typeof data.label !== "string" || !data.label)) {
      at("label", "must be a translation key");
    }
    if (data.icon !== undefined && (typeof data.icon !== "string" || !data.icon)) {
      at("icon", "must be an icon name");
    }
    let base = null;
    if (data.base !== undefined) {
      if (typeof data.base !== "string" || !valueTypes[data.base]) {
        at("base", "must name a registered or earlier declared value type");
      } else {
        base = valueTypes[data.base];
      }
    }
    let fields = null;
    if (data.fields !== undefined) {
      if (!isObject(data.fields) || !Object.keys(data.fields).length) {
        at("fields", "must be a nonempty object of field specs");
      } else {
        fields = {};
        for (const [field, spec] of Object.entries(data.fields)) {
          const where = `fields.${field}`;
          if (!isObject(spec) || typeof spec.type !== "string" || !valueTypes[spec.type]) {
            at(where, "must name a registered value type");
            continue;
          }
          for (const banned of FIELD_BANNED) {
            if (Object.hasOwn(spec, banned)) at(`${where}.${banned}`, `fields of a value are flat and cannot name a ${banned}`);
          }
          const fieldType = valueTypes[spec.type];
          if (spec.type === "list" || derivesFromIn(valueTypes, spec.type, "list")) {
            const each = spec.each || fieldType?.defaults?.each;
            // (Its elements are kept by the list as { id, value }.)
            if (listInList({ type: spec.type, each }, valueTypes)) at(where, LIST_IN_LIST);
          }
          if (spec.enum !== undefined && (!Array.isArray(spec.enum) || !spec.enum.length || !spec.enum.every((one) => typeof one === "string") || (spec.default !== undefined && !spec.enum.includes(spec.default)))) {
            at(`${where}.enum`, "must be a list of texts, the default one of them");
          }
          if (spec.wrap !== undefined && (typeof spec.wrap !== "boolean" || !(Number.isFinite(spec.min) && Number.isFinite(spec.max) && spec.max > spec.min))) {
            at(`${where}.wrap`, "must be true or false, with a min below its max");
          }
          if (spec.places !== undefined && !(Number.isInteger(spec.places) && spec.places >= 0)) at(`${where}.places`, "must be a whole number");
          fields[field] = { ...spec };
        }
      }
    }
    // One of its fields says the value's mode (`modes`, as an item's), and the others may be of some modes only.
    if (data.modes !== undefined) {
      const by = isObject(data.modes) && Object.keys(data.modes).every((key) => key === "by") ? fields?.[data.modes.by] : null;
      if (!by || by.type !== "string" || !Array.isArray(by.enum)) at("modes", 'is { "by": a declared text field with an enum, which says the mode }');
      else for (const [field, spec] of Object.entries(fields)) {
        if (spec.modes !== undefined && (!Array.isArray(spec.modes) || !spec.modes.length || !spec.modes.every((one) => by.enum.includes(one)))) at(`fields.${field}.modes`, `must list modes of ${data.modes.by}`);
      }
    } else if (fields) for (const [field, spec] of Object.entries(fields)) if (spec.modes !== undefined) at(`fields.${field}.modes`, "the type has no modes");
    if (data.methods !== undefined) {
      const fits = (field) => {
        const spec = fields && Object.hasOwn(fields, field) ? fields[field] : null;
        const each = spec?.type === "list" ? valueTypes[spec.each?.type] : null;
        return spec && (spec.type !== "list" || Boolean(each?.methods?.text && each.methods.setText));
      };
      // Or made by the plugin's Worker: what it answers, the stand-in (`until`) till then.
      const made = (one) => isObject(one) && one.use === "worker" && Boolean(env.declaredHooks) && Object.keys(one).every((key) => key === "use" || key === "until");
      if (!isObject(data.methods) || !Object.entries(data.methods).every(([name, field]) => /^[a-z][A-Za-z]*$/.test(name) && (typeof field === "string" ? fits(field) : made(field)))) {
        at("methods", 'must be { <name>: <declared field> } (of a list, of entries that have a text) or, in the sandbox, { <name>: { "use": "worker", "until"? } }');
      }
    }
    checkDeclaredHooks(data, fields || base?.fields, Boolean(env.declaredHooks), at, valueTypes);
    if (data.format !== undefined && !(isObject(data.format) && Object.hasOwn(data.format, "use"))) {
      if (!isObject(data.format) || Object.keys(data.format).length !== 1 || typeof data.format.field !== "string" ||
          !fields || !Object.hasOwn(fields, data.format.field)) {
        at("format", 'must be { "field": fieldName } naming a declared field');
      }
    }
    // The field that is the picture of a value: what shows a picture shows that of it (method `src`).
    if (data.picture !== undefined && (typeof data.picture !== "string" || !fields || !Object.hasOwn(fields, data.picture.split(".")[0]))) {
      at("picture", "must name a declared field");
    }
    const defaultControl = data.defaultControl ?? base?.defaultControl;
    if (typeof defaultControl !== "string" || !defaultControl) {
      at("defaultControl", "is required unless inherited from base");
    }
    if (data.params !== undefined) {
      if (!isObject(data.params) || !Object.values(data.params).every((spec) => isObject(spec) && typeof spec.type === "string")) {
        at("params", "must be a typed parameter table ({ param: { type } })");
      }
    }
    if (data.port !== undefined && data.port !== false && (typeof data.port !== "string" || !data.port)) {
      at("port", "must be a port kind string or false");
    }
    if (data.portAccepts !== undefined && data.portAccepts !== "*" && (!Array.isArray(data.portAccepts) || !data.portAccepts.every((k) => typeof k === "string" && k))) {
      at("portAccepts", "must be \"*\" or the list of every port kind it takes ([] for none)");
    }
    // A field kept whatever is carried in, or (`when`: "converted") only what comes as another kind, which has none of its own ("unsaid": where it came without one).
    const keeps = (one) => (typeof one === "string" ? Boolean(one) : isObject(one) && typeof one.field === "string" && one.field && ["converted", "unsaid"].includes(one.when) && Object.keys(one).length === 2);
    if (data.portKeep !== undefined && (!Array.isArray(data.portKeep) || !data.portKeep.every(keeps))) {
      at("portKeep", 'must be a list of field keys, or { "field", "when": "converted" | "unsaid" }');
    }
    if (data.storable !== undefined && typeof data.storable !== "boolean") {
      at("storable", "must be true or false");
    }
    if (data.presetNew !== undefined && typeof data.presetNew !== "boolean") {
      at("presetNew", "must be true or false");
    }
    if (data.listed !== undefined && typeof data.listed !== "boolean") {
      at("listed", "must be true or false");
    }
    if (data.stash !== undefined && (typeof data.stash !== "string" || !data.stash)) {
      at("stash", "must be a stash kind string");
    }
    if (data.shareFrom !== undefined && (typeof data.shareFrom !== "string" || !valueTypes[data.shareFrom])) {
      at("shareFrom", "must name a registered value type");
    }
    if (data.defaults !== undefined && !isObject(data.defaults)) {
      at("defaults", "must be an object");
    }
    let groups = undefined;
    if (data.groups !== undefined) {
      if (!isObject(data.groups) || typeof data.groups.label !== "string" || !data.groups.label ||
          !Object.keys(data.groups).every((k) => k === "label" || k === "field" || k === "key" || k === "as") ||
          (data.groups.as !== undefined && (data.groups.as !== "itemLabel" || !data.groups.field || data.groups.key !== undefined)) ||
          (data.groups.key !== undefined && (typeof data.groups.key !== "string" || !data.groups.key.includes("{value}") || !data.groups.field)) ||
          (data.groups.field !== undefined && (typeof data.groups.field !== "string" || !data.groups.field || (fields && !Object.hasOwn(fields, data.groups.field))))) {
        at("groups", 'must be { "label": translationKey, "field"?: fieldName, "key"?: a translation key with {value} in it | "as"?: "itemLabel" }');
      } else {
        groups = {
          label: data.groups.label,
          // (`key`: the shell's words for a group, {value} in it what the field holds.)
          ...(data.groups.field ? { field: data.groups.field, of: (v) => {
            const held = isObject(v) ? String(v[data.groups.field] || "") : "";
            if (data.groups.as === "itemLabel") return itemLabel(held, env.t) || held;
            return held && data.groups.key ? env.t(data.groups.key.replace("{value}", held)) : held;
          } } : {}),
        };
      }
    }
    if (data.preview !== undefined) {
      validatePreviewDecl(data.preview, "preview", at);
    }
    let list = undefined;
    if (data.list !== undefined) {
      if (!isObject(data.list)) {
        at("list", "must be an object");
      } else {
        for (const key of Object.keys(data.list)) {
          if (!LIST_KEYS.has(key)) at(`list.${key}`, "unknown list type field");
        }
        if (data.list.preview !== undefined) {
          validatePreviewDecl(data.list.preview, "list.preview", at);
        }
        // A list does not hold lists: a list type has no list of itself.
        if (data.base === "list" || derivesFromIn(valueTypes, data.base, "list")) at("list", LIST_IN_LIST);
        const { addLabel, ...listed } = data.list;
        if (addLabel !== undefined && (typeof addLabel !== "string" || !addLabel)) at("list.addLabel", "must be a translation key");
        list = { ...listed, ...(addLabel ? { methods: { addLabel: () => addLabel } } : {}) };
      }
    }
    // How the type is kept as a preset: `preset.list` names the list of it (label, icon)
    // when a list of it can be kept as one.
    if (data.preset !== undefined) {
      if (!isObject(data.preset) || Object.keys(data.preset).some((key) => key !== "list")) {
        at("preset", "must be { list: { label, icon } }");
      } else if (data.preset.list !== undefined) {
        const one = data.preset.list;
        if (!isObject(one) || Object.keys(one).some((key) => key !== "label" && key !== "icon")) at("preset.list", "must be { label, icon }");
        else if (typeof one.label !== "string" || !one.label) at("preset.list.label", "must be a translation key");
        else if (one.icon !== undefined && (typeof one.icon !== "string" || !one.icon)) at("preset.list.icon", "must be an icon name");
      }
    }
    if (before !== problems.length) continue;

    const { id: _id, default: defaultLiteral, format: formatSpec, groups: _groups, fields: _fields, list: _list, picture, methods, ...said } = data;
    // (What it says of hooks becomes functions below, not data of the definition.)
    const rest = Object.fromEntries(Object.entries(said).filter(([key]) => !DECLARABLE.includes(key)));
    const def = {
      ...rest,
      ...(fields ? { fields } : {}),
      ...(groups ? { groups } : {}),
      ...(list ? { list } : {}),
    };
    if (fields) {
      Object.assign(def, makeRecordSynthetics(fields, formatSpec?.use ? undefined : formatSpec, valueTypes, data.modes));
    } else if (Object.hasOwn(data, "default")) {
      def.defaultValue = (p) => clone(p && p.default !== undefined ? p.default : defaultLiteral);
      if (!base) {
        def.coerce = (value) => (value === undefined ? clone(defaultLiteral) : value);
      }
    }
    if (picture !== undefined) {
      const coerce = def.coerce;
      def.methods = { src: (p) => picture.split(".").reduce((at, step) => at?.[step], coerce(p.get())) || "" };
    }

    if (methods !== undefined) def.methods = { ...(def.methods || {}), ...fieldMethods(methods, fields, valueTypes) };

    const merged = base
      ? {
          ...base,
          ...def,
          params: def.params || base.params,
          defaults: { ...(base.defaults || {}), ...(def.defaults || {}) },
          methods: { ...(base.methods || {}), ...(def.methods || {}) },
          ancestors: [data.base, ...(base.ancestors || [])],
        }
      : { icon: ICONS.value, ...def, methods: { ...(def.methods || {}) }, ancestors: [] };

    const declared = declaredHooks(id, data, merged, { valueTypes, worker: env.declaredHooks, t: env.t, describeProperty: env.describeProperty, itemBlocks: env.itemBlocks, itemNow: env.itemNow });
    Object.assign(def, declared);
    Object.assign(merged, declared);

    // A named value's type (built on `named`) takes the kinds it accepts as they are, besides itself.
    const accepts = merged.defaults?.accepts;
    if (merged.ancestors.includes("named") && data.portAccepts === undefined && Array.isArray(accepts) && accepts.length) {
      merged.portAccepts = def.portAccepts = [merged.port || id, ...accepts];
    }
    claimed.add(id);
    valueTypes[id] = merged;
    definitions.push({ id, def, staged: merged, file, hasBase: Boolean(base), hasDefault: Boolean(fields || Object.hasOwn(data, "default")), declared: new Set(DECLARABLE.filter((key) => Object.hasOwn(data, key))) });
  }

  for (const id of provided) {
    if (!claimed.has(id)) problems.push(`provides.valueTypes: "${id}" has no valid declaration`);
  }
  return { valueTypes, definitions };
}

function validatePreviewDecl(preview, path, at) {
  if (!isObject(preview)) {
    at(path, "must be an object");
    return;
  }
  const hasControl = Object.hasOwn(preview, "control");
  const hasLayout = Object.hasOwn(preview, "layout");
  if (hasControl === hasLayout) {
    at(path, 'must specify either "control" or "layout"');
    return;
  }
  if (hasControl) {
    for (const key of Object.keys(preview)) {
      if (!PREVIEW_KEYS.includes(key)) at(`${path}.${key}`, "unknown preview field");
    }
    if (typeof preview.control !== "string" || !preview.control) {
      at(`${path}.control`, "must name a control");
    }
    // The control that draws it where it may be written (the preview's `control` only shows it).
    if (preview.edit !== undefined && (typeof preview.edit !== "string" || !preview.edit)) {
      at(`${path}.edit`, "must name a control");
    }
    if (preview.options !== undefined && !isObject(preview.options)) {
      at(`${path}.options`, "must be an object");
    }
  } else {
    for (const key of Object.keys(preview)) {
      if (!["layout"].includes(key)) at(`${path}.${key}`, "unknown preview field");
    }
    if (!Array.isArray(preview.layout)) {
      at(`${path}.layout`, "must be a list of nodes");
    }
  }
}

export function compileTypePreviews(definitions, valueTypes, controls, env, problems) {
  for (const entry of definitions) {
    const { id, def, file } = entry;
    if (def.preview) {
      compileOnePreview(id, def, def.preview, "preview", file, valueTypes, controls, env, problems);
    }
    if (def.list?.preview) {
      // The list of this element, previewed as a plain list of it.
      const own = { label: def.preset?.list?.label, port: `list:${id}`, defaults: { type: "list", each: { type: id, ...(def.list.each || {}) } } };
      compileOnePreview("list", own, def.list.preview, "list.preview", file, valueTypes, controls, env, problems, `${id}.list`);
    }
  }
}

function compileOnePreview(typeName, targetDef, preview, path, file, valueTypes, controls, env, problems, idName = typeName) {
  const at = (where, message) => problems.push(`${file}: ${where}: ${message}`);
  if (typeof targetDef.port !== "string" || !targetDef.port) {
    at(path, "requires a port kind on the value type");
  }
  if (typeof preview.control === "string") {
    const control = controls[preview.control];
    if (!control) {
      at(`${path}.control`, `"${preview.control}" is not a control`);
      return;
    }
    if (typeof preview.edit === "string" && !controls[preview.edit]) at(`${path}.edit`, `"${preview.edit}" is not a control`);
    const options = preview.options || {};
    const allowed = new Set(paramNames(control));
    for (const [arg, given] of Object.entries(options)) {
      if (arg === "value") {
        if (!isObject(given) || Object.keys(given).length !== 1 || given.bind !== "value") {
          at(`${path}.options.value`, 'must be { "bind": "value" }');
        }
        continue;
      }
      if (!allowed.has(arg)) {
        at(`${path}.options.${arg}`, `is not something "${preview.control}" takes`);
      }
    }
    return;
  }
  if (Array.isArray(preview.layout)) {
    const compiled = compileItem(
      {
        id: `${idName}.$preview`,
        label: targetDef.label || typeName,
        properties: {
          value: {
            ...(targetDef.defaults || {}),
            type: typeName,
          },
        },
        layout: preview.layout,
      },
      { ...env, valueTypes, controls, shellMade: true }
    );
    for (const problem of compiled.problems) at(`${path}.${problem}`, "");
    if (!compiled.def) return;
    preview.build = ({ api, value, port, clear, set, readonly, prefix }) => {
      let current = value;
      const item = {
        id: prefix || "preview",
        type: `${idName}.$preview`,
        props: { value: current },
      };
      const fakeEnv = {
        ...env,
        shellMade: true,
        valueTypes,
        controls,
        bindProperty: (_item, key, _api) =>
          env.bindSpec(
            {
              ...(targetDef.defaults || {}),
              type: typeName,
              readonly: Boolean(readonly || !set),
              read: () => current,
              ...(set && !readonly
                ? {
                    write: (_a, next) => {
                      current = next;
                      set(next);
                    },
                  }
                : {}),
            },
            { item, key, api }
          ),
        itemProperties: () => [
          env.describe(
            {
              ...(targetDef.defaults || {}),
              type: typeName,
              readonly: Boolean(readonly || !set),
              read: () => current,
              ...(set && !readonly
                ? {
                    write: (_a, next) => {
                      current = next;
                      set(next);
                    },
                  }
                : {}),
            },
            { item, key: "value", api, label: targetDef.label ? env.t(targetDef.label) : typeName }
          ),
        ],
      };
      const recompiled = compileItem(
        {
          id: `${idName}.$preview`,
          label: targetDef.label || typeName,
          properties: {
            value: {
              ...(targetDef.defaults || {}),
              type: typeName,
              ...(readonly ? { readonly: true } : {}),
            },
          },
          layout: preview.layout,
        },
        fakeEnv
      );
      const built = recompiled.def ? recompiled.def.body(api, item) : [];
      if (built.length === 1 && built[0].kind === "card") {
        return [{ ...built[0], port: built[0].port || port, onDiscard: built[0].onDiscard || clear }];
      }
      return [
        env.NODES.card("preview", targetDef.label ? env.t(targetDef.label) : typeName, built, [], {
          port,
          onDiscard: clear,
        }),
      ];
    };
  }
}

export function loadTypeScripts(definitions, modules, surface, problems) {
  const byId = new Map(definitions.map((one) => [one.id, one]));
  const loaded = new Set();
  for (const { file, module } of modules) {
    if (module.types === undefined) continue;
    if (!isObject(module.types)) {
      problems.push(`${file}: types must be an object of value type hooks`);
      continue;
    }
    for (const [id, exported] of Object.entries(module.types)) {
      const entry = byId.get(id);
      const hooks = typeof exported === "function" ? exported({ core: surface.core }) : exported;
      if (!entry || loaded.has(id) || !isObject(hooks)) {
        problems.push(`${file}: ${id}: must match one declared value type`);
        continue;
      }
      loaded.add(id);
      for (const [key, value] of Object.entries(hooks)) {
        if (key === "list") {
          if (!entry.def.list || !isObject(value) ||
              Object.keys(value).some((name) => !["portRead", "portWrite", "methods"].includes(name)) ||
              Object.entries(value).some(([name, hook]) => name === "methods"
                ? !isObject(hook) || !Object.values(hook).every((fn) => typeof fn === "function")
                : typeof hook !== "function")) {
            problems.push(`${file}: ${id}.list: expected list port hooks or methods for a declared list type`);
          } else {
            entry.def.list = { ...entry.def.list, ...value };
            entry.staged.list = entry.def.list;
          }
          continue;
        }
        if (TYPE_KEYS.has(key) && key !== "format" && key !== "groups" && key !== "methods" && (!DECLARABLE.includes(key) || entry.declared.has(key))) {
          problems.push(`${file}: ${id}.${key}: cannot overwrite a declarative value type field in scripts`);
          continue;
        }
        if (HOOK_FUNCTIONS.has(key)) {
          if (typeof value !== "function") {
            problems.push(`${file}: ${id}.${key}: must be a function`);
            continue;
          }
          entry.def[key] = value;
          entry.staged[key] = value;
        } else if (HOOK_TABLES.has(key)) {
          if (!isObject(value) || !Object.values(value).every((fn) => typeof fn === "function")) {
            problems.push(`${file}: ${id}.${key}: must be an object of functions`);
            continue;
          }
          if (key === "methods") {
            entry.def.methods = { ...(entry.def.methods || {}), ...value };
            entry.staged.methods = { ...(entry.staged.methods || {}), ...value };
          } else {
            entry.def[key] = value;
            entry.staged[key] = value;
          }
        } else if (key === "groups") {
          if (!isObject(value) || Object.keys(value).length !== 1 || typeof value.of !== "function") {
            problems.push(`${file}: ${id}.groups: expected { of(value) }`);
            continue;
          }
          if (!entry.def.groups?.label) {
            problems.push(`${file}: ${id}.groups: requires groups.label in the type declaration`);
            continue;
          }
          entry.def.groups = { ...entry.def.groups, of: value.of };
          entry.staged.groups = entry.def.groups;
        } else {
          problems.push(`${file}: ${id}.${key}: unknown value type hook`);
        }
      }
    }
  }
  for (const entry of definitions) {
    if (!entry.hasBase && !entry.hasDefault && typeof entry.def.defaultValue !== "function") {
      problems.push(`${entry.file}: defaultValue: required when neither fields, default, nor base is declared`);
    }
    if (entry.def.groups && typeof entry.def.groups.of !== "function") {
      problems.push(`${entry.file}: groups: requires either a declared field or a groups.of hook in scripts`);
    }
  }
}
