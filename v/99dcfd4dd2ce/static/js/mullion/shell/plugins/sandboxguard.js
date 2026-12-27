/* What a plugin may reach with what it was allowed (plugins/docsviewer/docs/wiki/untrusted-plugins.md).
 * The permissions open their functions to the sandbox (permissions.js SANDBOX); what a permission
 * would give beyond the plugin's own is narrowed here, in the page, before a run's call reaches it
 * (shell/sandbox `wrap`):
 *
 * - items: those of its own item types. Another's only where it is connected to the item running,
 *   and only with items:read (read) or items:write (write, run): the connection alone, which the
 *   plugin's own app can lay, is not enough.
 * - windows: it opens its own item types only, and shows its own or the connected items.
 * - saved values: those it saved (kept in the profile, `pluginSaved`). No app is saved without apps:write.
 *   `store.count(type)` is not narrowed: the number of saved values of a type, whoever saved them, and nothing of them.
 * - addresses of this server (/api/...): kept files and pictures it made with a program. Drawing or keeping one is
 *   reading it, and such an address can name any file of the PC. A picture, video or sound on this PC (the address
 *   a path linked into a port gives, `diskMedia`) with fs:media (or fs:read, which reads every file): what a module
 *   outside the shell sends by address asks the same (its guard is given `ctx.readable`). One more for `store.inline`: a picture a program made
 *   the running action was handed in its inputs (a person carried it there), kept for that run only (`ctx.received`,
 *   which the page makes from the inputs: build/action-registry.js). And for `pictures.size` (how large a picture is, nothing
 *   of what is in it): one such a run was handed, or one an item connected to the one asking holds, read in the same job.
 * - app:write: not the servers' addresses (a way out to the network), and services:write: not what a program is started
 *   with (`configure`, the command `start` runs), unless the plugin was allowed shell:exec, which reaches both anyway.
 *
 * What is about the whole screen (layout, apps, bays, hotkeys, history, ...) is not narrowed: those
 * permissions are asked for once more (plugins_api DANGEROUS). What a module outside the shell gives is
 * narrowed by the module's own guard (addModuleGuard). */
import { ITEM_TYPES, core, diskAddress, fetchJSON, isMadeAddress, mediaOfName } from "./deps.js";

const MAX_DEPTH = 8;
const SERVED = /^\/api\//;
// A kept picture or sound (backend/blobs.py): named by what is in it, so one cannot be asked for unseen.
const KEPT = /^\/api\/blob\?name=[0-9a-f]{24}-\d+\.[a-z0-9]+$/;

// The pictures a drawing over another plugin's item may be handed (shell/sandbox canvasHooks, of those in what it draws):
// addresses of this server. One that has written something may have put an address there itself, so it is then handed
// only kept pictures.
const showable = (src, wrote) => typeof src === "string" && SERVED.test(src) && (!wrote || KEPT.test(src));

const refuse = (what) => {
  throw new Error(what);
};

// A picture, video or sound on this PC by the address the shell hands it out at. Only as the shell writes that address:
// anything else (a second parameter, a `#` the request would be cut at) could name one file here and another there.
export function diskMedia(src) {
  if (typeof src !== "string" || !src.startsWith("/api/fs/download?")) return false;
  const path = new URLSearchParams(src.slice(src.indexOf("?") + 1)).get("path");
  return Boolean(path) && src === diskAddress(path) && ["image", "video", "audio"].includes(mediaOfName(path).media);
}

// The addresses of what programs made (media isMadeAddress) and of pictures on this PC anywhere in what a job was given,
// put into `into`: a person put them where the job was given them from.
function addressesIn(value, into, depth = 0) {
  if (typeof value === "string") {
    if (isMadeAddress(value) || diskMedia(value)) into.add(value);
  } else if (value && typeof value === "object" && depth < MAX_DEPTH && into.size < 256) for (const one of Object.values(value)) addressesIn(one, into, depth + 1);
}

const shellOf = () => ({
  typeOf: (id) => core.getItem(id)?.type,
  sourceOf: (type) => ITEM_TYPES[type]?.source,
  linked: (holder, target) => core.linksInto(holder, target),
  savedValue: (id) => core.savedValue(id),
});

// The guards of the modules outside the shell (plugins.loadModules): (manifest) => wrap(path, call, ctx),
// narrowing what the module's permissions give; `wrap.ownsAddress(src)` says whether an address of the
// server is a picture that plugin made or uploaded through it.
const moduleGuards = [];
export const addModuleGuard = (guard) => moduleGuards.push(guard);

/** The wrap of one plugin's sandbox (createSandbox `wrap`). `shell`: what it is asked of the page (a test gives its own). */
export function sandboxGuard(manifest, shell = shellOf()) {
  const outside = moduleGuards.map((guard) => guard(manifest));
  const ownsAddress = (src) => outside.some((wrap) => wrap.ownsAddress?.(src));
  const rest = (path, call, ctx) => {
    const asked = { ...ctx, readable: (src) => readable(ctx, src) };
    return outside.reduce((wrapped, wrap) => wrap(path, wrapped, asked), call);
  };
  const mine = new Set((Array.isArray(manifest.saved) ? manifest.saved : []).filter(Number.isInteger));
  const keep = () => fetchJSON("/api/plugins/saved", { method: "POST", body: { id: manifest.id, saved: [...mine] } });

  const ownType = (type) => typeof type === "string" && shell.sourceOf(type) === manifest.id;
  const allowed = (ctx, name) => (ctx.permissions || []).includes(name);
  // A saved value it may read: one it saved itself, or one of a type it was allowed to read ("saved:<type>").
  const seen = (ctx, id, row) => mine.has(id) || Boolean(row && allowed(ctx, `saved:${row.type}`));
  const reaches = (ctx, id, write = false) => {
    if (typeof id !== "string") return false;
    if (id === ctx.itemId || ownType(shell.typeOf(id))) return true;
    if (!ctx.itemId || !shell.linked(ctx.itemId, id)) return false;
    return allowed(ctx, "items:write") || (!write && allowed(ctx, "items:read"));
  };
  // An item as the sandbox is given it: every value read now, not as the answer is sent. (`ctx.reading`: what is read for the job
  // is read through whoever asked it: a derived value is made again when that changes (build/compile-item.js), a run is given
  // it once it is whole (build/action-registry.js). It may answer later.)
  const readFor = (ctx, fn) => (ctx.reading ? ctx.reading(fn) : fn());
  // `values` (`api.items.get(id, { values: [kind, ...] })`): only the properties of those kinds carry their value. A value
  // worked out in a sandbox is then worked out only where it is wanted: every read of an item would otherwise make all of them.
  const listed = (one) => Object.fromEntries(Object.keys(one).filter((key) => key !== "value" && key !== "property").map((key) => [key, one[key]]));
  // (Without its accessor: functions do not cross, and what is left of one is the whole item, sent once a property.)
  const held = ({ property: _accessor, ...one }) => one;
  const whole = (entry, values) => entry && { ...entry, properties: entry.properties.map((one) => (!Array.isArray(values) || values.includes(one.kind) ? held(one) : listed(one))) };
  const reading = (ctx, id) => reaches(ctx, id) || refuse(`${id} is not this plugin's to read`);
  const writing = (ctx, id) => reaches(ctx, id, true) || refuse(`${id} is not this plugin's to change`);
  const own = (type) => ownType(type) || refuse(`${type} is not an item type of this plugin`);
  // What a group or a placing is made of: this plugin's item types, and items it reaches (layout/structure.js contentNode).
  const content = (ctx, spec, depth = 0) => {
    if (depth > MAX_DEPTH) return false;
    if (typeof spec === "string") return ownType(spec);
    if (Array.isArray(spec)) return spec.every((one) => content(ctx, one, depth + 1));
    if (!spec || typeof spec !== "object") return false;
    if (typeof spec.launch === "string") return ownType(spec.launch);
    if ("node" in spec) return false;
    if ("item" in spec) return reaches(ctx, spec.item);
    return Array.isArray(spec.children) && spec.children.every((one) => content(ctx, one, depth + 1));
  };
  const arranged = (ctx, spec) => content(ctx, spec) || refuse("only this plugin's own item types can be opened");

  // A picture given by address: a data URL, a kept one, one a program made for this plugin, or (allowed) one on this PC.
  const media = (ctx, src) => (allowed(ctx, "fs:media") || allowed(ctx, "fs:read")) && diskMedia(src);
  const readable = (ctx, src) => src === "" || (typeof src === "string" && (src.startsWith("data:") || KEPT.test(src) || ownsAddress(src) || media(ctx, src)));
  const picture = (call, ctx) => (src, ...rest) => {
    if (!readable(ctx, src)) {
      refuse(diskMedia(src) ? "a picture, video or sound on this PC is read with fs:media" : "a sandboxed plugin works on data URLs and its own pictures only");
    }
    return call(src, ...rest);
  };
  // No address of this server anywhere in what is kept: saving fetches it in (library keepServed).
  const unserved = (ctx, value, depth = 0) => {
    if (depth > 40) refuse("nested too deep");
    if (typeof value === "string") {
      if (SERVED.test(value) && !readable(ctx, value)) refuse("an address of this server cannot be saved");
    } else if (value && typeof value === "object") for (const one of Object.values(value)) unserved(ctx, one, depth + 1);
  };
  const savable = (ctx, one) => {
    if (!one || typeof one !== "object" || Array.isArray(one)) refuse("a saved value is { type, name, value }");
    if (one.id !== undefined && one.id !== null && !mine.has(one.id)) refuse("not a value this plugin saved");
    // A person's own app is a saved value: making one is apps:write's.
    if (one.type === "app" && !allowed(ctx, "apps:write")) refuse("an app is saved with apps:write");
    unserved(ctx, one.value);
    unserved(ctx, one.thumbnail);
  };
  const note = async (ids) => {
    const added = ids.filter((id) => Number.isInteger(id) && !mine.has(id));
    if (!added.length) return;
    for (const id of added) mine.add(id);
    // Kept for this page even when it cannot be saved.
    await keep().catch(() => {});
  };

  const guards = {
    // ---- items (base, items:read, items:write) and what is connected ----
    "items.get": (call, ctx) => (id, options) => {
      if (!reaches(ctx, id)) return null;
      const given = (entry) => {
        // What another plugin's item holds, a person put there: its pictures may be measured (pictures.size, below).
        if (entry && ctx.received instanceof Set && !ownType(entry.type)) addressesIn(entry.properties.map((one) => one.value), ctx.received);
        return entry;
      };
      const found = readFor(ctx, () => whole(call(id), options?.values));
      return typeof found?.then === "function" ? found.then(given) : given(found);
    },
    // (`ctx.listed`: told that the list was read, where whoever asked is drawn again when what it read changes.)
    "items.list": (call, ctx) => () => {
      ctx.listed?.();
      return call().filter((one) => reaches(ctx, one.id));
    },
    "items.set": (call, ctx) => (id, key, value) => writing(ctx, id) && call(id, key, value),
    "items.wrapText": (call, ctx) => (id, key, before, after, words) => writing(ctx, id) && call(id, key, before, after, words),
    "items.insertText": (call, ctx) => (id, key, text) => writing(ctx, id) && call(id, key, text),
    "items.create": (call) => (type) => own(type) && call(type),
    "items.runAction": (call, ctx) => (id, name, _report, payload) => writing(ctx, id) && call(id, name, undefined, payload ?? undefined),
    "items.cancelAction": (call, ctx) => (id, name) => writing(ctx, id) && call(id, name),
    // (Of an action it may run: whether it is busy, or what stands in its way.)
    "items.actionStatus": (call, ctx) => (id, name) => writing(ctx, id) && call(id, name),
    "apps.surface": (call, ctx) => (id) => reading(ctx, id) && readFor(ctx, () => call(id)),
    "apps.surfaceReady": (call, ctx) => (id) => reading(ctx, id) && readFor(ctx, () => call(id)),
    "apps.problems": (call, ctx) => (id) => reading(ctx, id) && readFor(ctx, () => call(id)),
    "apps.blocks": (call, ctx) => (id) => reading(ctx, id) && readFor(ctx, () => call(id)),
    "apps.output": (call, ctx) => (id, key) => reading(ctx, id) && readFor(ctx, () => call(id, key)),
    "apps.input": (call, ctx) => (id, key) => reading(ctx, id) && readFor(ctx, () => call(id, key)),
    "apps.fed": (call, ctx) => (id, key) => reading(ctx, id) && call(id, key),
    "apps.runBlock": (call, ctx) => (id, block, args) => writing(ctx, id) && call(id, block, args),
    "apps.press": (call, ctx) => (id, key) => writing(ctx, id) && call(id, key),
    "apps.stop": (call, ctx) => (id) => writing(ctx, id) && call(id),
    "apps.setInput": (call, ctx) => (id, key, value, kind) => writing(ctx, id) && call(id, key, value, kind ?? undefined),
    "apps.unfeed": (call, ctx) => (id, key) => writing(ctx, id) && call(id, key),
    "apps.port": (call, ctx) => (address) => (address && reaches(ctx, address.item) ? readFor(ctx, () => call(address)) : null),
    "apps.read": (call, ctx) => (address) => (address && reaches(ctx, address.item) ? readFor(ctx, () => call(address)) : undefined),
    "apps.write": (call, ctx) => (address, value, kind) => (address && reaches(ctx, address.item, true) ? call(address, value, kind ?? undefined) : false),
    "apps.pick": (call, ctx) => async (what) => {
      const found = await call(what);
      return found && reaches(ctx, found.item) ? found : null;
    },

    "settings.get": (call) => (type) => own(type) && call(type),

    // ---- windows ----
    "window.split": (call) => (direction, type) => (type === undefined || own(type)) && call(direction, type),
    "window.openScreen": (call) => (type, props, options) => own(type) && call(type, props ?? {}, options ?? {}),
    "window.splitWith": (call, ctx) => (direction, id) => reading(ctx, id) && call(direction, id),
    "window.groupWith": (call, ctx) => (id, direction) => reading(ctx, id) && call(id, direction ?? undefined),
    "window.group": (call, ctx) => (items, direction) => {
      if (items === undefined) return call();
      return arranged(ctx, items) && call(items, direction ?? undefined);
    },
    "window.splitGroup": (call, ctx) => (direction, items) => arranged(ctx, items) && call(direction, items),
    "window.setGroupDefault": (call) => (type) => (type === null || own(type)) && call(type),
    "window.open": (call, ctx) => (id) => reading(ctx, id) && call(id),
    "window.openChild": (call, ctx) => (id) => reading(ctx, id) && call(id),
    "window.reveal": (call, ctx) => (id) => reading(ctx, id) && call(id),
    "window.setItem": (call, ctx) => (id) => reading(ctx, id) && call(id),
    "layout.start": (call, ctx) => (items) => arranged(ctx, items) && call(items),
    "layout.startApp": (call) => (id) => own(id) && call(id),
    "layout.startAlone": (call) => (type) => own(type) && call(type),
    "layout.reveal": (call, ctx) => (id) => reading(ctx, id) && call(id),
    "frames.item": (call, ctx) => (id) => (reaches(ctx, id) ? call(id) : null),
    "frames.facts": (call, ctx) => (id, frameId) => (reaches(ctx, id) ? call(id, frameId) : []),
    "frames.typeSettings": (call) => (type) => (ownType(type) ? call(type) : []),

    // ---- pictures ----
    "pictures.fit": picture,
    "pictures.scale": picture,
    "pictures.columns": picture,
    "pictures.size": (call, ctx) => (src, options) => (ctx.received instanceof Set && ctx.received.has(src) ? call(src, options ?? {}) : picture(call, ctx)(src, options ?? {})),
    "pictures.resize": picture,
    "pictures.bytes": picture,
    "pictures.check": picture,

    // (Read as its size, a picture is loaded from its address by the page: asked with `pictures.size`, which looks at whose it is.)
    "types.convert": (call) => (value, from, to) => (to === "image_size" ? refuse("a picture is measured with pictures.size") : call(value, from, to)),

    // ---- saved values ----
    "store.saved": (call, ctx) => (type) => call(type).filter((one) => seen(ctx, one.id, one)),
    "store.value": (call, ctx) => (id) => (seen(ctx, id, shell.savedValue(id)) ? call(id) : null),
    "store.types": () => () => {
      const counts = new Map();
      for (const id of mine) {
        const row = shell.savedValue(id);
        if (row) counts.set(row.type, (counts.get(row.type) || 0) + 1);
      }
      return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => a.type.localeCompare(b.type));
    },
    // What it may read, and what types offer besides (their ids are no saved value's).
    // (`for`: the item asking, whose types offer what it reaches -- only one the plugin reaches itself.)
    "store.candidates": (call, ctx) => (spec, options) => {
      const asked = { ...(options ?? {}) };
      if (asked.for !== undefined && !reaches(ctx, asked.for)) delete asked.for;
      return call(spec, asked).filter((one) => !shell.savedValue(one.id) || seen(ctx, one.id, shell.savedValue(one.id)));
    },
    "store.save": (call, ctx) => async (one) => {
      savable(ctx, one);
      const done = await call(one);
      await note([done?.id]);
      return done;
    },
    "store.saveMany": (call, ctx) => async (values) => {
      if (!Array.isArray(values)) refuse("a list of saved values");
      for (const one of values) savable(ctx, one);
      const done = await call(values);
      await note(done.map((one) => one.id));
      return done;
    },
    // A collection taken in (library importValues): it writes over nothing, so it needs no row to be its own; the new
    // ones become its own, the rows it only gave a picture do not.
    "store.importMany": (call, ctx) => async (entries, options) => {
      if (!Array.isArray(entries)) refuse("a list of saved values");
      for (const one of entries) {
        if (!one || typeof one !== "object" || Array.isArray(one)) refuse("a saved value is { type, name, value }");
        if (one.type === "app" && !allowed(ctx, "apps:write")) refuse("an app is saved with apps:write");
        unserved(ctx, one.value);
        unserved(ctx, one.thumbnail);
      }
      const done = await call(entries.map(({ type, name, value, tags, thumbnail }) => ({ type, name, value, tags, thumbnail })), { check: Boolean(options?.check) });
      await note(done.map((one) => one.id));
      return done;
    },
    "store.remove": (call) => async (id) => {
      if (!mine.has(id)) refuse("not a value this plugin saved");
      const done = await call(id);
      mine.delete(id);
      await keep().catch(() => {});
      return done;
    },
    "store.removeMany": (call) => async (ids) => {
      if (!Array.isArray(ids) || ids.some((id) => !mine.has(id))) refuse("not a value this plugin saved");
      const done = await call(ids);
      for (const id of ids) mine.delete(id);
      await keep().catch(() => {});
      return done;
    },
    "store.keepFile": (call) => (dataUrl) => {
      if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) refuse("a data URL");
      return call(dataUrl);
    },
    // A picture a program made that the run was handed (ctx.received, a Set the page filled from the run's inputs and emptied when it ended)
    // is kept as well as the plugin's own: the address was the person's to carry, not the plugin's to name.
    "store.inline": (call, ctx) => (src, ...rest) => {
      if (!(typeof src === "string" && ctx.received instanceof Set && ctx.received.has(src))) return picture(call, ctx)(src, ...rest);
      return call(src, ...rest);
    },

    // ---- the profile ----
    "app.set": (call, ctx) => (key, value) => {
      if (/url$/i.test(String(key)) && !allowed(ctx, "shell:exec")) refuse("the servers' addresses are set with shell:exec");
      return call(key, value);
    },
    // How a program gives way to another is no command.
    "services.configure": (call, ctx) => (id, config) => {
      if (!config || typeof config !== "object" || Array.isArray(config)) refuse("a program's settings are an object");
      const { switch: way, ...started } = config;
      if (Object.keys(started).length && !allowed(ctx, "shell:exec")) refuse("what a program is started with is set with shell:exec");
      return call(String(id), config);
    },
  };
  return Object.assign((path, call, ctx) => (guards[path] ? guards[path](call, ctx) : rest(path, call, ctx)), { showable });
}
