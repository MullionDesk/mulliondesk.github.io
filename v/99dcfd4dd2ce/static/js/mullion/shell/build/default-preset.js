/* Mullion -- an item's default values, kept apart from its declaration.
 *
 * An item that says `"defaultPreset": "default.json"` has its values in presets/default.json, shaped as an
 * item's saved preset ({ type: "itempreset", name, value: { item, values } }). Beside it may stand one file
 * a language, named from it (`default.ja.json`, `default.en.json`), with the values that differ by language.
 * What a property starts as is read as: the current language's file, then the common one, then what its value
 * type gives -- never copied into the library.
 *
 * The server reads the files with the declaration (backend/handlers/plugins_api.py); here they are checked and
 * put on the property specs as their `default`, so that everything reading `spec.default` reads them. One that
 * differs by language is a getter, so it follows the language as it is when read.
 */
import { valueCompatibleWithSpec } from "./compile-app.js";

export const FILE_KEYS = ["type", "name", "value"];
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const shapeOf = (value) => (Array.isArray(value) ? "list" : value === null ? "null" : typeof value);

// The `values` of one preset file, or null (with the reason in `problems`).
function valuesOf({ file, data }, item, problems) {
  const bad = (message) => {
    problems.push(`${file}: ${message}`);
    return null;
  };
  if (!isObject(data) || Object.keys(data).some((key) => !FILE_KEYS.includes(key)) || data.type !== "itempreset" || typeof data.name !== "string" || !data.name) {
    return bad('expected { "type": "itempreset", "name", "value": { "item", "values" } }');
  }
  const { value } = data;
  if (!isObject(value) || Object.keys(value).some((key) => key !== "item" && key !== "values") || !isObject(value.values)) return bad("value: expected { item, values }");
  if (value.item !== item) return bad(`value.item: is "${value.item}", not "${item}"`);
  return value.values;
}

// Whether `value` is one the property can start with: what its type says it takes, and, where the type's empty
// value is a list, a switch, a number or a text, one of those.
function fits(value, spec, valueTypes) {
  if (!valueCompatibleWithSpec(value, spec, valueTypes)) return false;
  const def = valueTypes[spec.type];
  let empty;
  try {
    empty = def?.defaultValue?.({ ...(def.defaults || {}), ...spec, default: undefined });
  } catch {
    return true;
  }
  return !["list", "boolean", "number", "string"].includes(shapeOf(empty)) || shapeOf(value) === shapeOf(empty);
}

/** What a preset gives, checked for its shape only: { common: {property: value}, languages: Map(language -> {property: value}) }. */
export function readDefaultPreset(found, item, env, problems) {
  const out = { file: "", common: {}, languages: new Map() };
  if (!found) return out;
  out.file = found.common.file;
  out.common = valuesOf(found.common, item, problems) || {};
  for (const one of found.languages || []) {
    if (env.speaks && !env.speaks(one.language)) {
      problems.push(`${one.file}: "${one.language}" is not a language the shell speaks`);
      continue;
    }
    const values = valuesOf(one, item, problems);
    if (values) out.languages.set(one.language, values);
  }
  return out;
}

/**
 * Puts a preset on `properties` as each spec's `default`. `declared`: the properties as the declaration says them
 * (one that writes `default` there too is refused). `takes`: the keys this call is for.
 */
export function applyDefaultPreset(properties, preset, { item, env, problems, declared = {}, takes = () => true }) {
  const keys = new Set(Object.keys(preset.common));
  for (const values of preset.languages.values()) for (const key of Object.keys(values)) keys.add(key);
  for (const key of keys) {
    if (!takes(key)) continue;
    const at = `${preset.file}: values.${key}`;
    if (!Object.hasOwn(properties, key)) {
      problems.push(`${at}: "${item}" has no property "${key}"`);
      continue;
    }
    const spec = properties[key];
    // (One that is written back is put to its default as any other is.)
    if ((spec.read && !spec.write) || spec.source !== undefined) {
      problems.push(`${at}: a property that is worked out has no default`);
      continue;
    }
    if (isObject(declared[key]) && Object.hasOwn(declared[key], "default")) {
      problems.push(`${at}: the declaration gives "${key}" a default too`);
      continue;
    }
    const given = [preset.common, ...preset.languages.values()].filter((values) => Object.hasOwn(values, key));
    if (!given.every((values) => fits(values[key], spec, env.valueTypes))) {
      problems.push(`${at}: the value is not compatible with the property (type "${spec.type}")`);
      continue;
    }
    const common = preset.common[key];
    const byLanguage = new Map([...preset.languages].filter(([, values]) => Object.hasOwn(values, key)).map(([language, values]) => [language, values[key]]));
    if (!byLanguage.size) spec.default = common;
    else {
      Object.defineProperty(spec, "default", {
        enumerable: true,
        configurable: true,
        get: () => (byLanguage.has(env.language?.()) ? byLanguage.get(env.language?.()) : common),
      });
    }
  }
}
