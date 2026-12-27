/* values: the one door through which a live item's value is written
 * (plugins/docsviewer/docs/wiki/values.md). The values themselves stay where the layout keeps
 * them, in item.props; what changes is that nothing else assigns to them:
 * a property's set (registry), the shell's own bookkeeping (bays, boot,
 * mount, pickers, builtins) and whatever comes later all call writeValue, so
 * a write can be seen, counted and, later, versioned in one place
 * (tests/boundaries.mjs keeps it so).
 *
 * Building a new set of values -- an item made, a layout read -- is not a
 * write to a live item and is left to whoever builds it.
 *
 * It also says what a value is worth beyond being stored: a type's default
 * (defaultFor) and a value as text (formatValue). The value types themselves
 * are registered in the registry, which this depends on; the registry's
 * properties reach these through slots this fills (registry.write,
 * registry.defaultOf, registry.format). */

let emit = () => {};
let types = null; // registry: valueTypeFor, paramsFor, presetSpecOf
export function connect(emitter, registry) {
  emit = emitter;
  types = registry;
}

// The long texts signatures were made of (a picture as a data URL), each by a number: the one used longest ago first.
const LONG_FROM = 20000;
const LONGS_KEPT = 64000000;
const longs = new Map();
let longChars = 0;
let nextLong = 1;
function numberOf(text) {
  let id = longs.get(text);
  if (id === undefined) {
    id = nextLong++;
    longChars += text.length;
  } else longs.delete(text);
  longs.set(text, id);
  for (const [one] of longs) {
    if (longChars <= LONGS_KEPT || one === text) break;
    longs.delete(one);
    longChars -= one.length;
  }
  return id;
}

/** A value as one string, to ask later whether it is still the same: as JSON.stringify writes it, but a long text by a number
 * of its own. A picture is a text of millions of characters, and what holds one is asked this at every edit. Only to be
 * compared: it says nothing outside this page, and one let go is given another number. */
export function signatureOf(value) {
  return JSON.stringify(numbered(value));
}

// The value with its long texts by their numbers: itself where it has none, else a copy of what is on the way to them. (Walked
// rather than asked of each member as JSON.stringify writes it, which takes several times as long.)
function numbered(value) {
  if (typeof value === "string") return value.length >= LONG_FROM ? `\u0000${numberOf(value)}` : value;
  if (!value || typeof value !== "object" || typeof value.toJSON === "function") return value;
  let copy = null;
  for (const key of Object.keys(value)) {
    const held = value[key];
    const one = numbered(held);
    if (one !== held && !(one !== one && held !== held)) (copy ||= Array.isArray(value) ? value.slice() : { ...value })[key] = one;
  }
  return copy || value;
}

/** The value a property of this spec starts with (its type's default, under the spec's parameters). */
export function defaultFor(spec) {
  const def = types.valueTypeFor(spec);
  if (!def) throw new Error(`unknown value type: ${spec.type}`);
  return def.defaultValue(types.paramsFor(spec));
}

// ---- versions -------------------------------------------------------------
// A value type may say which shape its values are in (`version`, 1 when it
// says nothing) and how a value of an older shape becomes the next one
// (`migrate(value, from, params)`: from `from` to `from + 1`). Values in memory
// are always of the current shape; what is stored says the shape it was
// written in -- the layout per property (`versions`), the library around the
// value ({"$v": n, "value": ...}, only past 1) -- and is brought up to date
// when it is read back.

/** The shape a value of this spec is in now. A list of a versioned element is its element's. */
export function versionOf(spec) {
  const def = spec && types.valueTypeFor(spec);
  if (def && def.version) return def.version;
  if (spec && spec.type === "list" && spec.each) return versionOf(spec.each);
  return 1;
}

/** `value`, written when the spec's type was at `from`, in the current shape. */
export function upgradeValue(spec, value, from = 1) {
  const to = versionOf(spec);
  const start = Number.isInteger(from) && from > 0 ? from : 1;
  if (start >= to || value === undefined) return value;
  const def = types.valueTypeFor(spec);
  if (!(def && def.version) && spec.type === "list" && spec.each) {
    // An element the list keeps as { id, value }: its value is upgraded, the id stays.
    const entry = (one) => Boolean(one) && typeof one === "object" && typeof one.id === "string" && "value" in one && Object.keys(one).length === 2;
    return Array.isArray(value) ? value.map((one) => (entry(one) ? { id: one.id, value: upgradeValue(spec.each, one.value, start) } : upgradeValue(spec.each, one, start))) : value;
  }
  const params = types.paramsFor(spec);
  let out = value;
  for (let at = start; at < to; at++) out = def.migrate(out, at, params);
  return out;
}

const ENVELOPE = "$v";
const wrapped = (stored) => Boolean(stored) && typeof stored === "object" && !Array.isArray(stored) && Number.isInteger(stored[ENVELOPE]) && "value" in stored && Object.keys(stored).length === 2;

/** A value of the type key (a value type, or a list preset "list:<element>") as the library keeps it. */
export function packValue(typeKey, value) {
  const spec = types.presetSpecOf(typeKey);
  const version = spec ? versionOf(spec) : 1;
  return version > 1 ? { [ENVELOPE]: version, value } : value;
}

/** What the library kept, in the current shape; `known` false when the type key is not registered (yet), so the caller may ask again later. */
export function unpackValue(typeKey, stored) {
  const from = wrapped(stored) ? stored[ENVELOPE] : 1;
  const value = wrapped(stored) ? stored.value : stored;
  const spec = types.presetSpecOf(typeKey);
  if (!spec) return { value, known: false };
  return { value: upgradeValue(spec, value, from), known: true };
}

/** A value as text, the way its type says ({ type, params, value }). */
export function formatValue(descriptor) {
  const spec = { ...(descriptor.params || {}), type: descriptor.type };
  const def = types.valueTypeFor(spec);
  if (!def) return String(descriptor.value);
  return def.format ? def.format(descriptor.value, types.paramsFor(spec), descriptor.at) : String(descriptor.value);
}

/** The value of `key` on `item` as it is stored (no read-through, no share: that is the property's get). */
export function readValue(item, key) {
  return item && item.props ? item.props[key] : undefined;
}

const sameContent = (a, b) => {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/** Writes `value` to `key` on `item`. `by` says who (for whoever listens to `changed`). */
export function writeValue(item, key, value, { by = "" } = {}) {
  if (!item || typeof item !== "object") throw new Error(`values: writing ${key} to no item`);
  if (typeof key !== "string" || !key) throw new Error(`values: writing to a bad key ${JSON.stringify(key)}`);
  if (!item.props || typeof item.props !== "object") item.props = {};
  const before = item.props[key];
  item.props[key] = value;
  // A value written as a fresh copy of what it already is (a link follows its source on every redraw) is no
  // change: whoever reads it has nothing to draw again.
  if (before !== value && !sameContent(before, value)) emit("changed", { itemId: item.id, key, by, before });
  return value;
}
