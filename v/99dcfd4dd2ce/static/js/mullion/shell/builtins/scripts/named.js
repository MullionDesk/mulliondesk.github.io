/* 名前付きバリュー (`named`): a name and one value of a kind, {name, kind, value}. A type built on it
 * (`"base": "named"`) says which kinds its value may be in `defaults.accepts` (port kinds: "text", "image",
 * "video", "audio", ...; none said: any). Its port takes those kinds as they are: a value dropped or linked
 * where one is wanted becomes one with an empty name (on a list's add button, a new entry).
 *
 * The hooks are methods (`this` is the type they are called on): a type built on this one shares them, and
 * each reads its own `accepts`. `defaults.emptyTakes`: one that holds nothing yet takes a value of another kind it accepts too. */

let core, describe, valueTypes;
const LIST_KINDS = ["list:text", "list:number", "list:picture"];
const copy = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function initialize(api) {
  core = api.core;
  describe = api.describe;
  valueTypes = api.valueTypes;
}

// The type that carries a kind (a value type whose `stash` or `port` it is).
export function shownAs(kind) {
  const types = Object.entries(valueTypes || {});
  const found = types.find(([, def]) => def.stash === kind) || types.find(([, def]) => def.port === kind);
  return found ? found[0] : kind === "number" || kind === "boolean" ? kind : null;
}
// A kind's value as a property spec: the type that carries it, or a list of those (its element named by its kind, or by
// the type that holds it).
export function specOfKind(kind) {
  // A property ID that says what it points at is a property ID.
  if (typeof kind === "string" && kind.startsWith("propertyid:")) return { type: "propertyid" };
  if (typeof kind === "string" && kind.startsWith("list:")) {
    const each = kind === "list:picture" ? "picture" : valueTypes?.[kind.slice(5)] ? kind.slice(5) : shownAs(kind.slice(5));
    return each ? { type: "list", each: { type: each } } : null;
  }
  const type = shownAs(kind);
  return type ? { type } : null;
}
// Every kind a value may be of, where a type accepts any.
export function kindsHeld(except = []) {
  return [
    ...new Set([
      "number",
      "boolean",
      ...LIST_KINDS,
      ...Object.entries(valueTypes || {})
        .filter(([id, def]) => id !== "named" && !(def.ancestors || []).includes("named"))
        .flatMap(([, def]) => [def.stash, def.port])
        .filter((one) => typeof one === "string" && !one.startsWith("list:named") && !except.includes(one)),
    ]),
  ];
}

// The kinds a type built on this one takes (its `defaults.accepts`), or null for any.
function acceptsOf(def) {
  const accepts = def && def.defaults && def.defaults.accepts;
  return Array.isArray(accepts) && accepts.length ? accepts : null;
}
// One with no name given the type's default name and the first number not taken in the list.
export function withDefaultNames(def, list) {
  const key = def && def.defaults && def.defaults.defaultName;
  if (typeof key !== "string" || !key) return list;
  const base = core?.t ? core.t(key) : key;
  const taken = new Set(list.map((one) => one && one.name).filter(Boolean));
  let n = 0;
  return list.map((one) => {
    if (!one || one.name) return one;
    let name;
    do name = `${base} ${(n += 1)}`;
    while (taken.has(name));
    taken.add(name);
    return { ...one, name };
  });
}

// Its own kinds: the type's port, and the ports of what it is built on (a value of those is carried whole).
const ownKinds = (def) => new Set([def?.port, "named"].filter(Boolean));

// Drawn where it is (the card it stands in names it, and renames it from its header): its value alone, as it is
// -- a text to type in, a picture or a video on a stage, a sound in the player -- in no card of its own. A value
// of its kind is put in by dropping or pasting it on that card (its port takes the kinds it accepts).
function namedNodes({ api, value, set, prefix, port = null, inCard = false }) {
  const { NODES, t } = core;
  // Where the entry stands (the card that holds it is its port): its value, and the fields of that, are ports of their own.
  const valuePort = core.portAt(port, "value");
  const fieldPort = (field) => core.portAt(port, "value", field);
  const entry = isRecord(value) ? value : { name: "", kind: "", value: null };
  const held = entry.value;
  const empty = t("mu.named.dropHere", { type: core.kindLabel(entry.kind) });
  // A kind whose value has fields (a profile: a text and a sound) and no Preview of its own: its fields.
  const typeId = shownAs(entry.kind);
  const fields = typeId && valueTypes[typeId] && valueTypes[typeId].fields;
  if (fields && !valueTypes[typeId].preview && !inCard) {
    // As rows of the value's fields: each field's card, named outside it by the field (a profile's
    // プロフィール and 声), as a property's card is.
    const own = valueTypes[typeId];
    const record = isRecord(held) ? (typeof own.coerce === "function" ? own.coerce(held, own.defaults || {}) : held) : {};
    const rows = Object.entries(fields)
      .filter(([, spec]) => spec && spec.type && valueTypes[spec.type])
      .map(([field, spec]) =>
        describe(
          { ...spec, ...(spec.type === "string" ? { control: "texteditor" } : {}), ...(fieldPort(field) ? { port: fieldPort(field) } : {}), readonly: !set, read: () => record[field], write: (_api, next) => set && set({ ...entry, value: { ...record, [field]: next } }) },
          { api, key: `${prefix}-${field}`, label: spec.label ? t(spec.label) : field }
        )
      );
    return [NODES.props(`${prefix}-fields`, rows)];
  }
  // The body of a card someone else makes (`inCard`: the Scratch Board's): the fields as parts of it, one under the other.
  if (fields && !valueTypes[typeId].preview) {
    // Read as its type keeps it (a value kept in an older shape comes to the fields the type has now).
    const own = valueTypes[typeId];
    const record = isRecord(held) ? (typeof own.coerce === "function" ? own.coerce(held, own.defaults || {}) : held) : {};
    // Each field as Preview draws a value of its type, a part of the card the entry stands in, one under the other.
    return Object.entries(fields)
      .filter(([, spec]) => spec && spec.type && valueTypes[spec.type])
      .flatMap(([field, spec]) =>
        core.kindNodes({
          kind: valueTypes[spec.type].port || spec.type,
          value: record[field],
          set: set ? (next) => set({ ...entry, value: { ...record, [field]: copy(next) } }) : null,
          port: fieldPort(field),
          api,
          prefix: `${prefix}-${field}`,
          name: `${field}-`,
          label: spec.label ? t(spec.label) : field,
          compact: true,
          inCard: true,
        }) || []
      );
  }
  // Any other kind: shown as Preview shows it, as the body of the card the entry stands in.
  return core.kindNodes({ kind: entry.kind, value: held, set: set ? (next) => set({ ...entry, value: copy(next) }) : null, port: valuePort, api, prefix: `${prefix}-value`, label: entry.name || core.kindLabel(entry.kind), empty, compact: true, inCard: true }) || [];
}

// The controls that draw it: a type built on `named` declares them as its preview (`preview.control` shows it,
// `preview.edit` writes it), so what draws a named value is a control with a name like any other.
// Two controls, as a control is one that writes the value or one that shows it: the one that shows it draws the
// value alone and takes nothing in, the one that writes it (the type's `preview.edit`) draws it to be edited.
export const nodes = {
  namedvalue: () => (desc) => namedNodes({ api: desc.api, value: desc.property.get(), set: null, prefix: desc.key, port: core.valuePort(desc), inCard: Boolean(desc.params.inCard) }),
  namededitor: () => (desc) => namedNodes({ api: desc.api, value: desc.property.get(), set: (next) => desc.property.set(next), prefix: desc.key, port: core.valuePort(desc), inCard: Boolean(desc.params.inCard) }),
};

export const types = {
  named: {
    defaultValue(params) {
      // A property's own `default`, as every other type takes it.
      if (params && params.default !== undefined) return this.coerce(params.default);
      const accepts = acceptsOf(this);
      return { name: "", kind: accepts ? accepts[0] : "", value: null };
    },
    coerce(value) {
      const one = isRecord(value) ? value : {};
      const accepts = acceptsOf(this);
      const given = typeof one.kind === "string" ? one.kind : "";
      const kind = accepts && !accepts.includes(given) ? accepts[0] : given;
      return {
        name: typeof one.name === "string" ? one.name : "",
        kind,
        value: kind === given ? (one.value === undefined ? null : one.value) : null,
      };
    },
    // A list of them: each as the type keeps it, and -- where the type says a default name
    // (`defaults.defaultName`, a translation key) -- one with no name is given that name and the first number not
    // taken ("Reference 1", "Reference 2", ...).
    coerceList(value) {
      const list = (Array.isArray(value) ? value : []).map((one) => this.coerce(one));
      return withDefaultNames(this, list);
    },
    format(value) {
      return (value && (value.name || (typeof value.value === "string" ? value.value : core.kindLabel(value.kind)))) || "—";
    },
    // Its value is of its kind: a port into the field is of that kind's type.
    fieldSpec(entry, field) {
      return field === "value" && entry && entry.kind ? specOfKind(entry.kind) : null;
    },
    // Carried as itself where one is taken, else as what it holds.
    portUnwrap(entry) {
      return entry && typeof entry.kind === "string" && entry.kind ? { kind: entry.kind, value: entry.value } : null;
    },
    // One of its own kind is it now; a value of a kind it takes is a new one with no name yet, or the value of one of
    // that kind.
    portWrite(value, kind, entry) {
      if (ownKinds(this).has(kind)) return value;
      const accepts = acceptsOf(this);
      if (accepts && !accepts.includes(kind)) {
        // Another named value whose value is of a kind it takes (a Variable Group's variable, where its port takes one): its
        // name and its value, both.
        const from = Object.values(valueTypes || {}).find((def) => def.port === kind && (def.ancestors || []).includes("named"));
        if (!from || !isRecord(value) || !accepts.includes(value.kind)) return entry || value;
        const own = isRecord(entry) ? entry : {};
        return { ...own, name: String(value.name ?? "").trim() || String(own.name ?? ""), kind: value.kind, value: copy(value.value) };
      }
      const held = value === undefined ? null : copy(value);
      // The kind an entry has stays: only a value of that kind goes into it -- or, where the type says so
      // (`defaults.emptyTakes`), of any it takes into one that holds nothing yet.
      const empty = (one) => one === null || one === undefined || one === "" || (Array.isArray(one) && !one.length);
      if (entry && isRecord(entry)) return entry.kind === kind || (this.defaults?.emptyTakes === true && empty(entry.value)) ? { ...entry, kind, value: held } : entry;
      return { name: "", kind, value: held };
    },
    fromWords(text) {
      const accepts = acceptsOf(this);
      return !accepts || accepts.includes("text") ? { name: "", kind: "text", value: String(text ?? "") } : null;
    },
    // One to a kind, for a list's add button: none yet of that kind.
    offers() {
      return (acceptsOf(this) || kindsHeld()).map((kind) => ({ id: `kind:${kind}`, name: core.kindLabel(kind), value: { name: "", kind, value: null } }));
    },
  },
};
