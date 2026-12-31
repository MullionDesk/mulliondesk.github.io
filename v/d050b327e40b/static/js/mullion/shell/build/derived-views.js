/* Mullion -- the views of another property a declaration says itself (plugins/docsviewer/docs/plugin-guide.md `derived`):
 * a `derived` whose `from` is not a script, so the value is read and written on the page, at once, with no code of the
 * plugin's -- a sandboxed one included.
 *
 *   { "field": "<property>.<field>" }           a field of a record the item keeps
 *   { "entries": "<property>.<field>" }         a list in it (or "<property>", a list itself), as the nodes of a layer
 *   { "entry": <list or view>, "picked": <property> }   the value of the entry whose id that property holds (none: null)
 *   { "record": { <field>: <property>, ... } }  those properties of the item as one record, of the type the view is of
 *   { "filled": <view> }                        whether that one holds something (a boolean, never written)
 *
 * The first four are written back into the property they are a view of; `entry` also says where a place in it really is
 * (`anchor`), so what is linked through it stays with the entry it was made on.
 */

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
export const FORMS = ["field", "entries", "entry", "record", "filled"];

// The views of one item declaration: `get(key)` the { read, write?, anchor? } of the derived `key` (as a script's entry
// of `derived` is), `has(key)`, `problem(key)` what is wrong with one that could not be made.
export function viewsOf(decl, properties, env) {
  const made = new Map();
  const problems = new Map();
  const derived = isObject(decl.derived) ? decl.derived : {};

  // The record a property keeps, as its type reads it (the value as kept may be anything).
  const whole = (api, item, root) => {
    const at = env.bindProperty(item, root, api);
    const kept = at.get();
    return at.def.coerce ? at.def.coerce(kept, at.params) : kept;
  };
  // "<property>" or "<property>.<field>": the root and field, with the spec of what is there; null where there is none.
  const target = (path) => {
    if (typeof path !== "string") return null;
    const [root, field, ...rest] = path.split(".");
    const spec = Object.hasOwn(properties, root) ? properties[root] : null;
    if (!spec || rest.length) return null;
    if (field === undefined) return { root, spec };
    const fields = env.valueTypes[spec.type]?.fields;
    return fields && Object.hasOwn(fields, field) ? { root, field, spec: fields[field] } : null;
  };
  const isList = (spec) => spec?.type === "list" || Boolean(env.valueTypes[spec?.type]?.ancestors?.includes("list"));
  const readAt = (api, item, at) => {
    const value = whole(api, item, at.root);
    return at.field === undefined ? value : value?.[at.field];
  };
  const writeAt = (api, item, at, value) => {
    env.bindProperty(item, at.root, api).set(at.field === undefined ? value : { ...whole(api, item, at.root), [at.field]: value });
  };

  const build = (key, from, type) => {
    const keys = Object.keys(from);
    const form = keys.find((one) => FORMS.includes(one));
    if (!form) return `expected one of ${FORMS.join(", ")}, or "script"`;
    if (form === "record") {
      const parts = isObject(from.record) ? Object.entries(from.record) : [];
      const fields = env.valueTypes[type]?.fields;
      if (keys.length !== 1 || !parts.length || !parts.every(([field, name]) => fields && Object.hasOwn(fields, field) && typeof name === "string" && Object.hasOwn(properties, name))) {
        return `"record" must be { <field of ${type}>: <property of this item> }`;
      }
      const coerce = env.valueTypes[type].coerce || ((value) => value);
      return {
        read: (api, item) => coerce(Object.fromEntries(parts.map(([field, name]) => [field, whole(api, item, name)]))),
        write: (api, value, item) => {
          const next = coerce(value);
          for (const [field, name] of parts) env.bindProperty(item, name, api).set(next[field]);
        },
      };
    }
    const wanted = form === "entry" ? ["entry", "picked"] : [form];
    if (keys.length !== wanted.length || !wanted.every((one) => typeof from[one] === "string")) return `expected { ${wanted.map((one) => `"${one}"`).join(", ")} }`;
    if (form === "field") {
      const at = target(from.field);
      if (!at || at.field === undefined) return `"field" must be "<property>.<field>" of this item`;
      return { read: (api, item) => readAt(api, item, at), write: (api, value, item) => writeAt(api, item, at, value) };
    }
    if (form === "entries") {
      const at = target(from.entries);
      const each = at && (at.spec.each || env.valueTypes[at.spec.type]?.defaults?.each);
      if (!at || !isList(at.spec) || !each?.type) return `"entries" must name a list of this item`;
      return {
        read: (api, item) => (readAt(api, item, at) || []).map(({ id, value }) => ({ id, type: each.type, value, children: [] })),
        write: (api, value, item) => writeAt(api, item, at, (Array.isArray(value) ? value : []).map(({ id, value: one }) => ({ id, value: one }))),
      };
    }
    // `entry` and `filled` are views of another view (or, for `entry`, of a list the item keeps).
    if (form === "filled") {
      const source = made.get(from.filled);
      if (!source) return `"filled" must name a view declared before this one`;
      return { read: (api, item) => Boolean(source.read(api, item)) };
    }
    const at = target(from.entry);
    const source = made.get(from.entry) || (at && isList(at.spec) ? { read: (api, item) => readAt(api, item, at), write: (api, value, item) => writeAt(api, item, at, value) } : null);
    if (!source || !source.write) return `"entry" must name a list of this item, or a view of one declared before this one`;
    if (!Object.hasOwn(properties, from.picked)) return `"picked" must name a property of this item`;
    const pickedIn = (api, item) => {
      const list = source.read(api, item) || [];
      const picked = env.bindProperty(item, from.picked, api).get();
      return { list, one: list.find((entry) => entry.id === picked) || null };
    };
    return {
      read: (api, item) => pickedIn(api, item).one?.value ?? null,
      write: (api, value, item) => {
        const { list, one } = pickedIn(api, item);
        if (one) source.write(api, list.map((entry) => (entry.id === one.id ? { ...entry, value } : entry)), item);
      },
      anchor: (api, item, path) => {
        const { one } = pickedIn(api, item);
        return one ? [from.entry, one.id, ...path] : null;
      },
    };
  };

  for (const [key, spec] of Object.entries(derived)) {
    if (!isObject(spec) || !isObject(spec.from) || typeof spec.from.script === "string" || Object.hasOwn(properties, key)) continue;
    const view = build(key, spec.from, spec.type);
    if (typeof view === "string") problems.set(key, view);
    else if (spec.writable && !view.write) problems.set(key, "is never written back: not writable");
    else made.set(key, view);
  }
  return {
    has: (key) => made.has(key),
    get: (key) => made.get(key),
    problem: (key) => problems.get(key) || "a property of the item has this name",
  };
}
