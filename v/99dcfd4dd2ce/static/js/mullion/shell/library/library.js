/* The library: values saved in the database and referenced from anywhere.
 *
 * A saved value has a type -- a value type registered here -- a name, the
 * value itself and tags: the words the person files it under, which belong to
 * the preset and not to its value, so every type has them. A type may besides
 * divide its values by what is in them (see `groups` in registerValueType).
 *
 * An item that uses a saved value keeps its id, so editing the value
 * changes every item that references it -- which is the point of putting it
 * here rather than in the item.
 *
 * The whole thing is cached in memory because reading a property has to be
 * synchronous: a body() runs during a render and cannot await a fetch. The
 * cache is loaded once at boot and refreshed after every write, and a write
 * from another tab arrives over the same BroadcastChannel the profile uses.
 */

import { fetchJSON, fetch, isPassingPicture, locate, packValue, unpackValue } from "./deps.js";

const cache = { saved: [], loaded: false };
const channel = typeof globalThis.BroadcastChannel === "function" ? new globalThis.BroadcastChannel("mullion-library") : null;
// It does not keep a process alive by itself (the Node tests have one too).
if (channel && typeof channel.unref === "function") channel.unref();

// Set by core once it is ready to redraw. Kept as a hook rather than an
// import so this module owes nothing to the shell.
let onChanged = () => {};

export function watchLibrary(fn) {
  onChanged = fn;
}

// ---- reading (synchronous, off the cache) -----------------------------
// A value whose type is past version 1 is kept wrapped with the version it was
// written at (values.packValue); it is read unwrapped and in the current shape
// (values.unpackValue). The library loads before the plugins, so a row of a
// type not registered yet is read as it is and brought up to date once it is.
// Nothing is done while no row is wrapped.
const current = new WeakMap(); // stored row -> row as read
function rowOf(row) {
  const done = current.get(row);
  if (done) return done;
  const { value, known } = unpackValue(row.type, row.value);
  const out = value === row.value ? row : { ...row, value };
  if (known) current.set(row, out);
  return out;
}
const rows = () => (cache.wrapped ? cache.saved.map(rowOf) : cache.saved);
const isWrapped = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v) && Number.isInteger(v.$v) && "value" in v;

export function saved() {
  return rows();
}

export function savedOfType(type) {
  return type ? rows().filter((one) => one.type === type) : rows();
}

export function savedValue(id) {
  if (id === null || id === undefined) return null;
  const row = cache.saved.find((one) => one.id === Number(id));
  return row ? (cache.wrapped ? rowOf(row) : row) : null;
}

// Which types have anything saved, and how much. The library manager and
// the inventory both want this, and neither should have to group the list
// itself.
export function savedTypes() {
  const counts = new Map();
  cache.saved.forEach((one) => counts.set(one.type, (counts.get(one.type) || 0) + 1));
  return [...counts.entries()].map(([type, count]) => ({ type, count })).sort((a, b) =>
    a.type.localeCompare(b.type)
  );
}

export function libraryLoaded() {
  return cache.loaded;
}

// ---- loading ----------------------------------------------------------
// `failed`: told of a load that did not come back (boot stops the start on a server's 5xx).
export async function loadLibrary(failed) {
  try {
    const body = await fetchJSON("/api/store/saved");
    cache.saved = body.saved || [];
    cache.wrapped = cache.saved.some((row) => isWrapped(row.value));
    cache.loaded = true;
  } catch (error) {
    // A library that will not load is not a reason to lose the layout: the
    // references stay in the items and resolve once it comes back. At the start
    // there is nothing read before to go on with, and boot decides (`failed`).
    console.error("[mullion] library did not load:", error.message || error);
    failed?.(error);
  }
  return cache;
}

// Reload and redraw, then tell the other tabs to do the same. `quiet` is
// for the reload that a message from another tab asked for -- passing it on
// would bounce forever.
async function refresh(quiet = false, silent = false) {
  await loadLibrary();
  if (!silent) onChanged();
  if (!quiet && channel) channel.postMessage({ changed: Date.now() });
}

if (channel) channel.onmessage = () => refresh(true);

// Changes made outside this browser -- another device, another server
// process, the database edited by hand -- reach no write and no broadcast
// here. Coming back to the page is the moment they might matter, so that
// is when the library is fetched again: on an event, not on a timer.
//
// Only a library that actually changed redraws anything. Fetching returns
// fresh objects every time, and redrawing every window on every focus would
// also schedule a layout save for nothing.
let catchingUp = null;
export function catchUp() {
  if (catchingUp) return catchingUp;
  const before = JSON.stringify(cache.saved);
  catchingUp = loadLibrary()
    .then(() => {
      if (JSON.stringify(cache.saved) !== before) onChanged();
    })
    .finally(() => {
      catchingUp = null;
    });
  return catchingUp;
}

// ---- writing ----------------------------------------------------------
// A picture held by an address that only serves it for a while (media
// isPassingPicture) is not one a saved value can lean on: it is fetched into
// the picture itself, a data URL, which the server then keeps as a file of its
// own (backend/blobs.py). Anything else, what cannot be fetched and an answer
// that is no picture stay as they are.
export async function pictureItself(value) {
  if (!isPassingPicture(value)) return value;
  try {
    const response = await fetch(value);
    if (!response.ok) return value;
    const blob = await response.blob();
    // A file on this disk is handed over as octet-stream: its kind is its
    // name's, which the address carries. Any other answer says its own kind,
    // and is no picture whatever the address calls it.
    const mime = blob.type.startsWith("image/") ? blob.type : value.startsWith("/api/fs/") ? locate(value).mime : "";
    if (!mime) return value;
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob.type === mime ? blob : new Blob([blob], { type: mime }));
    });
  } catch {
    return value;
  }
}

// The same for every such address anywhere in a value.
async function keepServed(value) {
  if (typeof value === "string") return pictureItself(value);
  if (Array.isArray(value)) return Promise.all(value.map(keepServed));
  if (value && typeof value === "object") {
    const kept = await Promise.all(Object.values(value).map(keepServed));
    return Object.fromEntries(Object.keys(value).map((key, index) => [key, kept[index]]));
  }
  return value;
}

// `tags`: the words it is filed under; `thumbnail`: the picture it is shown with ("" takes it away).
// Left out, those it has stay. `silent`: what is saved is not drawn anywhere (the layout an app opens with), so
// nothing is drawn again for it; the cache is read back and the other tabs are told all the same.
export async function saveValue({ id = null, type, name, value, tags, thumbnail, silent = false }) {
  const saved = await postValue({ id, type, name, value, tags, thumbnail });
  await refresh(false, silent);
  return saved ? rowOf(saved) : saved;
}

async function postValue({ id = null, type, name, value, tags, thumbnail }) {
  value = await keepServed(value);
  if (typeof thumbnail === "string") thumbnail = await keepServed(thumbnail);
  const body = await fetchJSON("/api/store/saved/save", {
    method: "POST",
    body: { id, type, name, value: packValue(type, value), ...(tags ? { tags } : {}), ...(typeof thumbnail === "string" ? { thumbnail } : {}) },
  });
  return body.saved;
}

// Many at once (an import): each written as saveValue writes one, the library read back once at the
// end. One that is refused does not stop the rest: {ok, error} each, in the order given.
export async function saveValues(values) {
  const done = [];
  try {
    for (const one of values) {
      try {
        const saved = await postValue(one);
        done.push({ ok: true, id: saved?.id });
      } catch (error) {
        done.push({ ok: false, error });
      }
    }
  } finally {
    await refresh();
  }
  return done;
}

// ---- taking many in ----------------------------------------------------
// A collection brought into the library (an export of another tool, a set of presets), writing over nothing:
// each entry ({type, name, value, tags?, thumbnail?}) is looked for under its name, then "name (2)", ...
// A row that holds the same value is that entry, already there ("present"); it is given the entry's picture
// if it has none ("thumbnail"). Otherwise the entry is saved under the first name that is free ("new"). Two
// entries alike in one call are both kept, and taking them in again finds both.
// `check`: nothing is written, the answer only says what would be (a thumbnail is looked at for being there).
// Answered in the order given: {ok, name, state, id (a new one's)} or {ok: false, name, error}.
const MAX_NAME = 200; // as the server cuts a name (backend/store.py)

// The same value however it was written: the id of a list's entry says nothing, and an empty field is no field.
const isEmpty = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
const isEntry = (value) => Boolean(value) && typeof value === "object" && "id" in value && "value" in value;

async function dataUrlAt(address) {
  const response = await fetch(address);
  if (!response.ok) return "";
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function sameValue(given, kept) {
  // A picture the server keeps as a file of its own: the address there, its data here (compared without the type named).
  if (typeof given === "string" && given.startsWith("data:") && typeof kept === "string" && (locate(kept) || {}).scheme === "kept") {
    const data = (url) => url.slice(url.indexOf(",") + 1);
    return data(given) === data(await dataUrlAt(kept));
  }
  if (Array.isArray(given) || Array.isArray(kept)) {
    if (isEmpty(given) && isEmpty(kept)) return true;
    if (!Array.isArray(given) || !Array.isArray(kept) || given.length !== kept.length) return false;
    for (let at = 0; at < given.length; at++) {
      const [one, other] = [given[at], kept[at]];
      if (!(await (isEntry(one) && isEntry(other) ? sameValue({ ...one, id: "" }, { ...other, id: "" }) : sameValue(one, other)))) return false;
    }
    return true;
  }
  if (given && typeof given === "object" && kept && typeof kept === "object") {
    for (const key of new Set([...Object.keys(given), ...Object.keys(kept)])) {
      if (!(await sameValue(given[key], kept[key]))) return false;
    }
    return true;
  }
  return given === kept || (isEmpty(given) && isEmpty(kept));
}

export async function importValues(entries, { check = false } = {}) {
  if (!Array.isArray(entries)) throw new Error("a list of { type, name, value }");
  const held = new Map(); // type -> Map(name -> {row} of the library, or {taken} by an entry of this call)
  const rowsOf = (type) => {
    if (!held.has(type)) held.set(type, new Map(savedOfType(type).map((row) => [row.name, { row }])));
    return held.get(type);
  };
  const done = [];
  let wrote = false;
  try {
    for (const entry of entries) {
      let name = String(entry?.name ?? "").trim().slice(0, MAX_NAME).trim();
      try {
        const { type, value, tags, thumbnail } = entry || {};
        if (!type || !name || value === undefined) throw new Error("an entry is { type, name, value }");
        const rows = rowsOf(String(type));
        for (let number = 1; ; number++) {
          const suffix = number === 1 ? "" : ` (${number})`;
          const at = `${name.slice(0, MAX_NAME - suffix.length).trim()}${suffix}`;
          const there = rows.get(at);
          if (!there) {
            let id;
            if (!check) {
              id = (await postValue({ type, name: at, value, tags, thumbnail: thumbnail || undefined }))?.id;
              wrote = true;
            }
            rows.set(at, { taken: true });
            done.push({ ok: true, name: at, state: "new", ...(id === undefined ? {} : { id }) });
            break;
          }
          if (there.taken || !(await sameValue(value, there.row.value))) continue;
          there.taken = true;
          let state = "present";
          if (thumbnail && !there.row.thumbnail) {
            state = "thumbnail";
            if (!check) {
              const body = await fetchJSON("/api/store/saved/thumbnail", { method: "POST", body: { id: there.row.id, thumbnail: await keepServed(thumbnail) } });
              if (body.filled) wrote = true;
              else state = "present";
            }
          }
          done.push({ ok: true, name: at, state });
          break;
        }
      } catch (error) {
        done.push({ ok: false, name, error: String((error && error.message) || error) });
      }
    }
  } finally {
    if (wrote) await refresh();
  }
  return done;
}

export async function deleteValue(id) {
  await fetchJSON("/api/store/saved/delete", { method: "POST", body: { id } });
  await refresh();
}

// Many at once (a history cleared): gone one after another, the library read back and drawn once at the end.
export async function deleteValues(ids) {
  try {
    for (const id of ids) await fetchJSON("/api/store/saved/delete", { method: "POST", body: { id } });
  } finally {
    await refresh();
  }
}

// The library for a read-through value: a port reads and writes with no api
// (see portSpec), so what such a value keeps in the library goes by this.
export const store = { saved: (type) => savedOfType(type), save: (value) => saveValue(value) };
