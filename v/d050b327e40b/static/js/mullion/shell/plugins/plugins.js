/* Mullion -- the plugin loader.
 *
 * Each plugin is a directory under plugins/ with a manifest.json. The
 * server lists them with their declarations and their one script
 * (backend/handlers/plugins_api.py). The script of every plugin, whoever wrote
 * it, runs in a sandbox (shell/sandbox): there is no way here to run a plugin's
 * code in the page. What does run in the page is the scripts of the declarations
 * the shell's own modules hold (`manifest.shell`), and the modules outside the
 * shell (modules/).
 *
 * Some properties matter more than the mechanics:
 *
 *   Failures are isolated. A plugin that throws as it is started or registered
 *   is recorded and skipped -- the shell still starts, because a broken
 *   plugin must not cost you the layout you had open.
 *
 *   The manifest is binding, in both directions. A plugin may only register
 *   what its `provides` names, and its types may only ask for permissions it
 *   declared -- so the manifest is an auditable statement of what a plugin
 *   brings and what it can reach, rather than documentation nobody enforces.
 *
 *   Dependencies are explicit. `requires` names other plugins, and one whose
 *   dependencies did not load is skipped with a reason instead of leaving
 *   half-broken types in the registry.
 */

import { ACTIONS, CONTROLS, ITEM_TYPES, LIVE_PROVIDERS, PERMISSIONS, SKINS, VALUE_TYPES, bindSpec, describe, describeProperty, registerAction, registerControl, registerItemType, registerLiveProvider, registerApp, registerSkin, registerSource, SOURCES, registerPermission, registerAbsentPermission, registerValueType, registerTranslations, registerAppSetting, registerService, setRegistrationSource, unexplainedControls, paramNames, startTask, runTask, backend, fetchJSON, fetchFile, grantApi, qs, hasService, permissionNeeds, permissionKnown, lazySandbox, sandboxMemory, sandboxVersion } from "./deps.js";
import { core, shellCores } from "./deps.js";
import { controlCardHead as buildCardHead, buildSideCard, cardBar, cardBarRow, cardPortOf, syncCardHead, cardFrame, partGrip, partButton, partEmpty, partSlider, partPager, paintPager } from "./deps.js";
import { propertyGroupOf as groupOf, groupingOf, groupsIn, groupsOf, tagsIn } from "./deps.js";
import { apiProblem, buildPlugin, pluginName } from "./deps.js";
import { addModuleGuard, sandboxGuard } from "./sandboxguard.js";

// What was loaded, what failed, and why. The catalog reads this.
export const loadedPlugins = [];
// The name the list is read under for whether each plugin's sandbox is started (items' noteRead).
export const STARTED = "plugins|started";

// The names (build/reads.js) of everything that may show what a sandboxed plugin keeps itself: its own answers, and those of
// the plugins that use it -- they name it in their manifest, or a permission of it (its services) --, and of those that use them.
function readsOfPlugin(id) {
  // ("plugin.library", and "plugin:verb": a permission it gives.)
  const uses = ({ manifest }) => new Set([...(manifest?.requires || []), ...[manifest?.uses?.libraries || manifest?.uses || []].flat(), ...(manifest?.permissions || [])].map((one) => String(one).split(/[.:/]/)[0]));
  const found = new Set([id]);
  for (const one of found) for (const entry of loadedPlugins) if (uses(entry).has(one)) found.add(entry.id);
  return [...found].map(pluginName);
}


// The `core` of a declaration set. A shell module's scripts run in the page and are handed the names their module
// stands on (its deps). A plugin's code never has one: what draws and asks for it here is the shell's own
// (build/screen-sandbox.js), and its worker has the names the sandbox gives (sandbox/prelude.js).
export function coreFor(manifest) {
  if (!manifest.shell) return core;
  if (!Object.hasOwn(shellCores, manifest.shell)) throw new Error(`no core for the declarations of shell module ${manifest.shell}`);
  return shellCores[manifest.shell];
}

// The folders, from where this module is (static/js/mullion/shell/plugins/), so the site
// works at / and under a path (GitHub Pages: /<repo>/).
const PLUGINS_ROOT = new URL("../../../../../plugins/", import.meta.url);
const MODULES_ROOT = new URL("../../../../../modules/", import.meta.url);
const SHELL_ROOT = new URL("../", import.meta.url);
// An asset of a plugin: all of its folder the server gives out (backend/handlers/pages.py), as bytes.
const assetOf = (manifest, name) => new URL([manifest.id, ...name.split("/")].map(encodeURIComponent).join("/"), PLUGINS_ROOT).href;

// What a declaration set is registered with (build/build.js). Registration is scoped to it, so
// what it registers is attributed to it and checked against its manifest.
function surfaceFor(manifest) {
  const declared = new Set(manifest.permissions || []);
  const provides = manifest.provides || {};
  // The services its permissions open, as its services/<name>.json declare them (plugin-guide.md 10.1).
  const services = new Map(((manifest.declarations && manifest.declarations.services) || []).map(({ data }) => [data.id, data.functions]));

  // Registering something the manifest does not list is refused: what a
  // plugin brings has to be readable from the manifest alone.
  const guard = (kind, register) => (name, ...rest) => {
    if (!(provides[kind] || []).includes(name)) {
      throw new Error(`${manifest.id} registers ${name}, which its provides.${kind} does not list`);
    }
    return register(name, ...rest);
  };

  return {
    manifest,
    // A permission this plugin declares, without an item: for what is the
    // same for every item (an output's address, say) and is needed where no
    // item is at hand. Only the plugin's own declared permissions.
    granted(permission) {
      if (!declared.has(permission)) throw new Error(`${manifest.id} asks for "${permission}", which its manifest does not declare`);
      return grantApi({ permissions: [permission] }, { windowId: null, itemId: null })[permission.split(":")[0]];
    },
    registerTranslations,
    registerValueType: guard("valueTypes", registerValueType),
    registerControl: guard("controls", registerControl),
    registerAction: guard("actions", registerAction),
    registerSkin: guard("skins", registerSkin),
    registerSource: guard("sources", registerSource),
    // An extension point is a source the shell fills with what plugins contribute (build.js).
    registerPoint: guard("points", registerSource),
    // A permission a plugin gives is a service: what it opens is its declaration's, checked by the shell both ways.
    registerPermission: guard("permissions", (name, factory, options) => {
      if (options !== undefined) throw new Error(`${manifest.id} registers ${name} with options: a service says what it opens in its declaration (services)`);
      if (!services.has(name)) throw new Error(`${manifest.id} registers ${name}, which no file of its services declares`);
      return registerPermission(name, factory, { functions: services.get(name) });
    }),
    registerLiveProvider: guard("liveProviders", (name, build) => {
      if (!name.startsWith(`${manifest.id}.`)) throw new Error(`live provider "${name}" must use its plugin namespace`);
      return registerLiveProvider(name, build);
    }),
    registerItemType: guard("itemTypes", (name, def) => {
      for (const permission of def.permissions || []) {
        if (!declared.has(permission)) {
          throw new Error(
            `item type "${name}" wants "${permission}", which ${manifest.id} does not declare`
          );
        }
      }
      return registerItemType(name, def);
    }),
    // The app of an item type this plugin brings (see registry.registerApp).
    registerApp: guard("itemTypes", registerApp),
    // The engine: node helpers, translation, and the item/property vocabulary (see coreFor).
    core: coreFor(manifest),
    // How a value becomes something a control can draw. A plugin that
    // brings a composite type of its own needs this to render the fields
    // inside it -- the same way the rows control renders a list's elements.
    // Read its two rules first: a spec built on the fly has to read live
    // and be keyed by what it points at.
    describe,
    describeProperty,
    bindSpec,
    types: ITEM_TYPES,
    valueTypes: VALUE_TYPES,
    controls: CONTROLS,
    actions: ACTIONS,
    // The names of the arguments a control takes (its `params`, a list or a table).
    paramNames,
    // How a value type divides its own values. A plugin that declares
    // `groups` on a type needs these to read them back, so it can build the
    // same kind of screen over them that the shell builds.
    grouping: { groupOf, groupsOf, groupsIn, groupingOf, tagsIn },
    // The header every shell card has, for a plugin card to be built from
    // rather than copy: buildHead(prefix, {lead, tools, onDiscard}) makes it
    // (grip, label, link badge, your buttons, shrink, remove -- in that
    // order), syncHead(host, parts, {port, name, onDiscard, size, sizeKey, place}) says
    // what it shows now, and portOf(desc) is where its grip takes the card
    // from. `prefix` names the card's classes (`mu-imagecard` is the shell's
    // own frame and needs no CSS of yours). buildSide(prefix) makes a card with
    // a vertical header -- {card, head, grip, body}: fill `body`, and say what
    // the grip carries with core.attachPort(card, grip, port). bar(card) is the card's bar
    // under the header, and barRow(card, key, {thirds, fold}) one row of it --
    // rows stack, as the item's bar does. frame(prefix) is the box of a card a control draws itself,
    // grip(className) a grip on its own (over a picture, a tile), button({icon, label, title, primary, badge,
    // className, disabled, run, add}) a button of the shell's, empty(text) the line of a list with nothing
    // in it -- a control makes none of these itself
    // (tests/shell-parts.mjs).
    card: { buildHead: buildCardHead, buildSide: buildSideCard, bar: cardBar, barRow: cardBarRow, syncHead: syncCardHead, portOf: cardPortOf, frame: cardFrame, grip: partGrip, button: partButton, empty: partEmpty, slider: partSlider, pager: partPager, paintPager },
  };
}

// The services a plugin cannot do without, from the permissions its manifest
// asks for: the shell's own say what they need (registry.permissionNeeds); one
// another plugin provides reaches that plugin's own routes, so it needs that
// plugin's backend ("backend:<id>"). Those not here (server.hasService).
function missingServices(manifest, providers) {
  const missing = new Set();
  for (const permission of manifest.permissions || []) {
    const provider = providers.get(permission);
    const needs = provider ? [`backend:${provider}`] : permissionNeeds(permission) || [];
    for (const one of needs) if (!hasService(one)) missing.add(one);
  }
  return [...missing].sort();
}

// The modules outside the shell (modules/<name>/): a module.json and an index.js like the shell's
// own, started on the same bridge (`addModule`, shell/modules.js). A module's api has
// `<name>Grants`, a factory for each permission its module.json `permissions` lists ({needs,
// sandbox}), registered here, and may have `<name>Guard`, put around a sandboxed plugin's calls
// (sandboxguard.js). The permissions of one this profile switched off are still asked for
// by plugins: they load all the same, and calling the api says why it does nothing.
// What it declares of its program (`program`) is the profile's setting for where it answers, and a
// service an action may require; its i18n.json comes with the listing.
function declareProgram(meta) {
  if (meta.translations) registerTranslations(meta.translations);
  const { program } = meta;
  if (!program) return;
  registerAppSetting(program.address.setting, { label: `${meta.name}.setting.address`, shownIn: "services", type: "string", default: program.address.default });
  registerService(program.id);
}

// The calls a module's grant keeps as tasks (server.js), each saying who asks: the item, the
// action of it where one is running, and that run, by which it is taken up again after the page is
// read again (boot/tasks.js).
function tasksFor(ctx) {
  const caller = () => {
    const item = ctx.itemId ? core.getItem(ctx.itemId) : null;
    if (!item) return {};
    return { item: item.id, type: item.type, action: ctx.action, title: core.presentMessage(core.itemLabel(item.id)), ...core.runOf(item.id, ctx.action) };
  };
  return {
    start: (url, body, options) => startTask(url, body, { caller: caller(), ...options }),
    run: (url, body, options) => runTask(url, body, { caller: caller(), stopped: core.t("mu.task.cancelled"), ...options }),
  };
}

export async function loadModules(listed, addModule, importModule = (name) => import(new URL(`${name}/index.js`, MODULES_ROOT).href)) {
  for (const meta of listed) {
    const permissions = Object.entries(meta.permissions || {});
    const manifest = { name: meta.title, version: meta.version, permissions: permissions.map(([name]) => name), requires: [], requiredBy: [], module: true };
    const entry = { id: `module:${meta.name}`, manifest };
    declareProgram(meta);
    if (meta.enabled === false) {
      for (const [name] of permissions) registerAbsentPermission(name, () => core.t("mu.status.pluginOff", { name: meta.title }));
      loadedPlugins.push({ ...entry, status: "disabled", error: "" });
      continue;
    }
    try {
      const api = addModule(meta, (await importModule(meta.name)).default);
      // Before the permissions: nothing is given to a sandboxed plugin that the module's guard is not around.
      if (api[`${meta.name}Guard`]) addModuleGuard(api[`${meta.name}Guard`]);
      const grants = api[`${meta.name}Grants`] || {};
      // `functions`: the ones it declares as services (checked, with a signal and progress), beside its `sandbox` list.
      for (const [name, { needs = [], sandbox = [], functions = null, internet = false }] of permissions) {
        if (typeof grants[name] !== "function") throw new Error(`${meta.name}Grants has no "${name}"`);
        registerPermission(name, (ctx) => grants[name](ctx, { say: core.presentMessage, tasks: tasksFor(ctx) }), { needs, sandbox, functions, internet });
      }
      loadedPlugins.push({ ...entry, status: "loaded" });
    } catch (error) {
      loadedPlugins.push({ ...entry, status: "failed", error: error.message || String(error) });
      console.error(`[mullion] module ${meta.name} failed:`, error);
    }
  }
}

// `onProgress(done, total)` is told how many of the plugins that are to load have been
// tried: once the list is known (none yet), and after each one.
export async function loadPlugins(onProgress = () => {}, { addModule, unlisted } = {}) {
  let listing = { plugins: [], problems: [] };
  // Asked for beside the listing: it is wanted as soon as that is there.
  storageOfAnswers ||= answersStorage();
  try {
    listing = await fetchJSON("/api/plugins");
    // An answer that is not a listing (the body did not parse: fetchJSON gives null then) is no list either.
    if (!listing || !Array.isArray(listing.plugins) || !Array.isArray(listing.problems)) throw new Error("the answer is not a list of plugins");
  } catch (error) {
    console.error("[mullion] could not list plugins:", error.message || error);
    unlisted?.(error);
    return loadedPlugins;
  }

  listing.problems.forEach((problem) => {
    loadedPlugins.push({ id: problem.id, status: "invalid", error: problem.error });
    console.error(`[mullion] plugin ${problem.id}: ${problem.error}`);
  });

  // The modules first: plugins ask for the permissions they give.
  if (addModule) await loadModules(listing.modules || [], addModule);
  // Then the declarations the shell's modules hold: the plugins build on what they provide.
  const shell = listing.shell || [];

  // Load whatever is satisfied, then go round again: a plugin only loads
  // once the plugins it requires actually loaded. Whatever is still waiting
  // after a pass that changed nothing has an unmet (or circular) dependency.
  // What this profile does not use is not loaded, and says why (see plugins_api).
  listing.plugins
    .filter((manifest) => manifest.enabled === false)
    .forEach((manifest) => {
      const off = manifest.off || {};
      loadedPlugins.push({
        id: manifest.id,
        status: "disabled",
        error: off.chosen ? "" : `requires ${(off.because || []).join(", ")}, which is off`,
        ...(off.chosen ? {} : { said: { key: "mu.plugin.offBecause", args: { names: (off.because || []).join(", ") } } }),
        manifest,
      });
    });
  // What asks for a service that is not here (Mullion without its server) is
  // not loaded, and neither is what needs it: an error on the console and in
  // the plugin list, but not a reason to stop the shell (boot says it once).
  const providers = new Map();
  for (const manifest of [...shell, ...listing.plugins]) for (const name of manifest.provides?.permissions || []) providers.set(name, manifest.id);
  const unavailable = new Map(); // id -> { error, said }: the reason
  for (const manifest of listing.plugins) {
    if (manifest.enabled === false) continue;
    const missing = missingServices(manifest, providers);
    if (missing.length) unavailable.set(manifest.id, { error: `needs ${missing.join(", ")}, which this Mullion does not have (no server)`, said: { key: "mu.plugin.needsServer", args: { names: missing.join(", ") } } });
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const manifest of listing.plugins) {
      if (manifest.enabled === false || unavailable.has(manifest.id)) continue;
      const gone = (manifest.requires || []).filter((id) => unavailable.has(id));
      if (gone.length) unavailable.set(manifest.id, { error: `requires ${gone.join(", ")}, which cannot load here`, said: { key: "mu.plugin.needsUnavailable", args: { names: gone.join(", ") } } }), (grew = true);
    }
  }
  for (const manifest of listing.plugins) {
    if (!unavailable.has(manifest.id)) continue;
    loadedPlugins.push({ id: manifest.id, status: "unavailable", ...unavailable.get(manifest.id), manifest });
    console.error(`[mullion] plugin ${manifest.id}: ${unavailable.get(manifest.id).error}`);
  }

  const done = new Set();
  let waiting = listing.plugins.filter((manifest) => manifest.enabled !== false && !unavailable.has(manifest.id));
  const total = shell.length + waiting.length;
  onProgress(0, total);
  let tried = 0;
  for (const manifest of shell) {
    await loadOne(manifest);
    onProgress(++tried, total);
  }
  let progress = true;

  while (waiting.length && progress) {
    progress = false;
    const next = [];
    for (const manifest of waiting) {
      const missing = (manifest.requires || []).filter((id) => !done.has(id));
      if (missing.length) {
        next.push(manifest);
        continue;
      }
      await loadOne(manifest);
      done.add(manifest.id);
      onProgress(++tried, total);
      progress = true;
    }
    waiting = next;
  }

  waiting.forEach((manifest) => {
    const missing = (manifest.requires || []).filter((id) => !done.has(id));
    loadedPlugins.push({
      id: manifest.id,
      status: "unmet",
      error: `requires ${missing.join(", ")}`,
      said: { key: "mu.plugin.missing", args: { names: missing.join(", ") } },
      manifest,
    });
    console.error(`[mullion] plugin ${manifest.id} needs ${missing.join(", ")}`);
  });

  // What a plugin asks for that no plugin here gave -- one not installed, off, or not loaded -- is an absent
  // permission: it loads all the same, calling it says why, and api.available says it is not there. A plugin
  // that can do without a service asks for its permission without requiring the plugin that gives it
  // (plugin-guide.md 10.1); one that requires it is not loaded without it.
  const giver = new Map();
  for (const manifest of [...shell, ...listing.plugins]) for (const name of manifest.provides?.permissions || []) giver.set(name, manifest);
  const loaded = loadedPlugins.filter((one) => one.status === "loaded" && one.manifest).map((one) => one.manifest);
  for (const manifest of [...shell, ...loaded]) {
    for (const name of manifest.permissions || []) {
      if (permissionKnown(name)) continue;
      const by = giver.get(name);
      registerAbsentPermission(name, () => (by ? core.t("mu.status.permissionUnloaded", { name, plugin: by.name }) : core.t("mu.status.permissionNobody", { name })));
    }
  }

  // The controls plugins drew for themselves, one line: each should either
  // be a shell card (see the audio, image and text cards) or say why not.
  const own = Object.entries(unexplainedControls());
  if (own.length) {
    const total = own.reduce((sum, [, names]) => sum + names.length, 0);
    console.warn(
      `[mullion] ${total} controls of plugins' own say nothing about why the shell's cards would not do (give the control a \`why\`): ` +
        own.map(([id, names]) => `${id} (${names.join(", ")})`).join("; ")
    );
  }

  return loadedPlugins;
}

// What a plugin's run reaches besides what its permissions mark (registry sandboxGrant):
// its own text files, read by the server with its manifest (plugins_api, `files`), and the assets its manifest
// lists that are not .json (it can fetch nothing itself): `assets.names()`, `assets.bytes(name)`, and
// `assets.texts(names)`, many in one call -- { text } or { error } for each, in the order asked.
export function ownFiles(manifest) {
  const files = manifest.files && typeof manifest.files === "object" ? manifest.files : {};
  const assets = new Set(((manifest.declarations && manifest.declarations.assets) || []).filter((one) => !Object.hasOwn(one, "data")).map((one) => one.file));
  const bytes = async (name) => {
    if (typeof name !== "string" || !assets.has(name)) throw new Error(`no asset "${name}" in the plugin's assets`);
    const res = await fetchFile(assetOf(manifest, name), { cache: "no-cache" });
    if (!res.ok) throw new Error(`${manifest.id}: ${name}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  // The folder it keeps files of its own in (backend/handlers/plugin_folder.py), named here and never by the plugin: text files
  // by their name in it ("vectors/a.json"). Only with fs:own.
  const inFolder = async (path, asked, init) => {
    if (!(manifest.granted || []).includes("fs:own")) throw new Error(`${manifest.id} has no folder of its own: it was not allowed fs:own`);
    const res = await fetchFile(`/api/plugins/folder${path}?${new URLSearchParams({ id: manifest.id, ...asked })}`, { cache: "no-store", ...init });
    if (res.ok || res.status === 404) return res;
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `${manifest.id}: ${res.status}`);
  };
  // Its large files of data (manifest `data`), read when asked for. What others bring to a point this plugin declares with
  // `"data": true` is read by the entry that names it: of another plugin's files, that one and no other.
  const large = new Map((manifest.data || []).map((one) => [one.file, one]));
  const textOf = async (of, file) => {
    // (Named by what is in it, so that a browser that kept another is not asked.)
    const res = await fetchFile(`${assetOf(of, file)}?${of.data.find((one) => one.file === file)?.digest || ""}`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`${of.id}: ${file}: ${res.status}`);
    return res.text();
  };
  const brought = (point) => {
    if (!(manifest.declarations?.points || []).some(({ data }) => data.id === point && data.data === true)) throw new Error(`${manifest.id} declares no point "${point}" that takes data`);
    return core.contributorsTo(point).flatMap(({ by, entry }) => {
      const of = entry.data && loadedPlugins.find((one) => one.id === by && one.status === "loaded")?.manifest;
      const file = of && (of.data || []).find((one) => one.file === entry.data);
      return file ? [{ of, id: entry.id, file }] : [];
    });
  };
  return {
    api: {
      data: {
        names: () => [...large.keys()],
        text: async (name) => {
          if (typeof name !== "string" || !large.has(name)) throw new Error(`no file "${name}" in the plugin's data`);
          return textOf(manifest, name);
        },
        // [{ id, size, digest }]: `digest` is another when what is in the file is.
        contributed: (point) => brought(point).map(({ id, file }) => ({ id, size: file.size, digest: file.digest })),
        contributedText: async (point, id) => {
          const found = brought(point).find((one) => one.id === id);
          if (!found) throw new Error(`nothing called "${id}" is brought to "${point}"`);
          return textOf(found.of, found.file.file);
        },
      },
      folder: {
        // [{ name, size, modified }], `modified` in seconds.
        names: () => inFolder("", {}).then((res) => res.json()).then((body) => body.files || []),
        // The text of one, null where there is none of that name.
        text: (name) => inFolder("/file", { name: String(name) }).then((res) => (res.ok ? res.text() : null)),
        write: (name, text) => inFolder("/file", { name: String(name) }, { method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: String(text) }).then(() => true),
        remove: (name) => inFolder("/remove", { name: String(name) }, { method: "POST" }).then((res) => res.json()).then((body) => Boolean(body.existed)),
      },
      files: { read: (name) => {
        if (typeof name !== "string" || !Object.hasOwn(files, name)) throw new Error(`no file "${name}" in the plugin's files`);
        return files[name];
      } },
      assets: {
        names: () => [...assets],
        bytes,
        texts: (names) => Promise.all((Array.isArray(names) ? names : []).map((name) => bytes(name).then(
          (data) => ({ text: new TextDecoder().decode(data) }),
          (error) => ({ error: (error && error.message) || String(error) })
        ))),
      },
    },
    allowed: ["data.names", "data.text", "data.contributed", "data.contributedText", "files.read", "assets.names", "assets.bytes", "assets.texts", "folder.names", "folder.text", "folder.write", "folder.remove"],
  };
}

/** The text of a plugin's notice (`"<plugin>/<file>"`), as it is: other people wrote it, so it is only ever shown as text. */
export async function noticeOf(address) {
  const [id, name] = address.split("/");
  const known = loadedPlugins.find((one) => one.id === id)?.manifest;
  if (!id || !name || (known && known.notice !== name)) throw new Error(`${id}: no such notice`);
  const res = await fetchFile(assetOf({ id }, name), { cache: "no-cache" });
  if (!res.ok) throw new Error(`${id}: ${name}: ${res.status}`);
  return res.text();
}

// A stylesheet among a plugin's assets, for the frame of one of its documents: a font it names beside it (`url("./fonts/a.woff2")`,
// all the server lets it name: plugin_css.py) put in as the file itself, where the assets list it -- the frame loads nothing.
// One they do not list (the same font in another form) is nothing.
const FONT_URL = /url\(\s*(["']?)(?:\.\/)?((?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(woff2|woff|ttf|otf))(?:[?#][\w.=&-]*)*\1\s*\)/g;
async function styleTextOf({ names, bytes }, name) {
  const text = new TextDecoder().decode(await bytes(name));
  const folder = name.slice(0, name.lastIndexOf("/") + 1);
  const listed = new Set(names());
  const fonts = new Map();
  for (const [, , file, kind] of text.matchAll(FONT_URL)) {
    if (fonts.has(file)) continue;
    fonts.set(file, listed.has(folder + file) ? `data:font/${kind};base64,${base64(await bytes(folder + file))}` : "data:,");
  }
  return text.replace(FONT_URL, (_all, _quote, file) => `url("${fonts.get(file)}")`);
}
function base64(bytes) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

// A plugin uses what it is allowed (plugins_api `granted`, chosen in Plugin Status),
// not what it asks for: its item types and actions keep only those; an action that asks for one not
// allowed says so instead of running (action-runtime, `ungranted`). Built with all it asks for, so its
// declarations are checked the same whatever is allowed.
function narrowToGranted(manifest) {
  const granted = new Set(Array.isArray(manifest.granted) ? manifest.granted : []);
  const keep = (list) => (list || []).filter((one) => granted.has(one));
  const narrow = (action) => {
    const ungranted = (action.permissions || []).filter((one) => !granted.has(one));
    action.permissions = keep(action.permissions);
    if (ungranted.length) action.ungranted = ungranted;
  };
  for (const id of manifest.provides?.actions || []) if (ACTIONS[id]) narrow(ACTIONS[id]);
  // An item holds its own copy of each action it uses (with its inputs): narrowed the same.
  for (const def of Object.values(ITEM_TYPES)) {
    if (def.source !== manifest.id) continue;
    def.permissions = keep(def.permissions);
    for (const action of Object.values(def.actions || {})) if (action && typeof action === "object") narrow(action);
  }
}

// The services a sandboxed plugin gives (plugin-guide.md 10.1): each declared permission registered as the page's
// would be (the registry holds it to its declaration and checks both ways), its functions those of the worker's
// `services`, called there with the call's signal, progress and number. What the provider's own calls reach is what
// the person allowed it, with no item (its guard as for its runs).
function registerSandboxedServices(manifest, surface, box) {
  const declared = ((manifest.declarations && manifest.declarations.services) || []).map(({ data }) => data.id);
  for (const name of declared) {
    if (name.split(":")[0] !== manifest.id) throw new Error(`${manifest.id} gives ${name}: a sandboxed plugin's permissions are named ${manifest.id}:<verb>`);
    const names = box.services[name] || [];
    surface.registerPermission(name, () => Object.fromEntries(names.map((fn) => [fn, (...args) => {
      const { signal, progress, call } = args.pop();
      const permissions = (Array.isArray(manifest.granted) ? manifest.granted : []).filter((one) => (manifest.permissions || []).includes(one));
      return box.serve(name, fn, args, { permissions, ctx: { windowId: null, itemId: null, signal, progress }, signal, progress, call });
    }])));
  }
  const stray = Object.keys(box.services).filter((name) => !declared.includes(name));
  if (stray.length) throw new Error(`its script gives ${stray.join(", ")}, which no file of its services declares`);
}

// The list of plugins drawn again for the sandboxes that have started (what waits for one is drawn by its answers): once for those that start one after another (a screen
// showing the controls of a dozen plugins starts them all), when none has for a moment. A draw for each kept the page
// from what the next one's start waits for, too.
let startedTimer = 0;
function drawStartedSoon() {
  clearTimeout(startedTimer);
  startedTimer = setTimeout(() => core.refreshAll({ reads: [STARTED] }), 200);
}

// Where that is kept, in the shape of a browser's storage: by the server, in the profile's data
// (backend/handlers/plugin_answers.py) -- the browser's own is of one port, and the port is another at every start. In the
// browser's where there is no server.
async function answersStorage() {
  if (backend() !== "server") {
    try {
      return globalThis.localStorage || null;
    } catch {
      return null;
    }
  }
  const kept = new Map();
  try {
    for (const [id, answers] of Object.entries((await fetchJSON("/api/plugins/answers", { cache: "no-store" })).answers)) kept.set(id, JSON.stringify(answers));
  } catch {
    // Nothing remembered: every sandbox is started once, and remembered then.
  }
  const idOf = (name) => name.slice(name.indexOf(":") + 1);
  // One that is not taken is taken the next time: the page has it for as long as it is open.
  const keep = (id, answers) => fetchJSON("/api/plugins/answers", { method: "POST", body: { id, answers } }).catch(() => {});
  return {
    getItem: (name) => kept.get(idOf(name)) ?? null,
    setItem(name, text) {
      kept.set(idOf(name), text);
      keep(idOf(name), JSON.parse(text));
    },
    removeItem(name) {
      kept.delete(idOf(name));
      keep(idOf(name), null);
    },
  };
}

// What was remembered of a sandboxed plugin's load (sandbox/lazy.js): for this version of the
// plugin (the hash its listing carries) and of the sandbox (a hash of its files' texts, read once). Nothing where there is no
// storage, no hash, or the sandbox's files cannot be read: the plugin is then loaded in a sandbox that stays, as it was before.
let versionOfSandbox = null;
let storageOfAnswers = null;
async function memoryOf(manifest) {
  if (typeof manifest.hash !== "string" || !manifest.hash) return null;
  const storage = await (storageOfAnswers ||= answersStorage());
  if (!storage) return null;
  versionOfSandbox ||= sandboxVersion(async (name) => {
    const res = await fetchFile(new URL(`../sandbox/${name}`, import.meta.url).href);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return res.text();
  }).catch(() => null);
  const version = await versionOfSandbox;
  return version ? sandboxMemory(storage, manifest.id, `${manifest.hash}:${version}`) : null;
}

// The keys of each plugin's own words, by its id (a plugin is loaded after those whose libraries it takes in).
const WORDS = new Map();

async function loadOne(manifest) {
  WORDS.set(manifest.id, [...new Set(Object.values(manifest.declarations?.translations?.data || {}).flatMap((table) => (table && typeof table === "object" ? Object.keys(table) : [])))]);
  // A plugin's one script runs in a sandbox (plugins/docsviewer/docs/wiki/untrusted-plugins.md), whose action names are what build
  // takes as its implementations. Only the scripts of a shell module's declarations are the page's to import: `shell` is said by
  // the server of the sets it lists apart, and no plugin's manifest may hold it.
  const sandboxes = [];
  const ofShell = Boolean(manifest.shell);
  try {
    const unread = apiProblem(manifest.api);
    if (unread) throw new Error(unread);
    setRegistrationSource(manifest.id);
    const surface = surfaceFor(manifest);
    await buildPlugin(manifest, surface, {
      controls: CONTROLS, valueTypes: VALUE_TYPES, actions: ACTIONS, chooseControl: core.chooseControl, NODES: core.NODES, t: core.t, say: core.presentMessage,
      // The live item of an id (what a sandboxed plugin's kept screen or control is checked against).
      itemNow: (id) => core.getItem(id),
      signatureOf: core.signatureOf, readsDuring: core.readsDuring, noteRead: core.noteRead, heldInDraw: core.heldInDraw, pluginReads: () => readsOfPlugin(manifest.id),
      // What a run in a sandbox reads (build/action-registry.js): the links brought up to date, and nothing of it still to come.
      wholeRead: (read) => core.whenConverted(() => {
        core.syncLinks();
        return read();
      }),
      // The item that holds the value at `at` { item, key } (where it shares another, that one's) and its type: whose value it is.
      holderItem: (at) => core.underShare({ item: at.item, key: at.key }).item,
      holderType: (at) => core.getItem(core.underShare({ item: at.item, key: at.key }).item)?.type || "",
      // Where the property at `at` { item, key } takes its value from by a link, or null.
      linkedFrom: (at) => core.linkSource({ item: at.item, key: at.key }),
      // An item's own api, and whether one is connected to another (a control drawn over a value of an item elsewhere is given that item's).
      itemApi: (id) => {
        const item = core.getItem(id);
        return item ? core.itemApi(item) : null;
      },
      linked: core.linksInto,
      // The blocks the items connected to one offer it, each { item, itemName, block } (`offers`: itemBlocks, build/declared-hooks.js).
      itemBlocks: (id) => {
        const item = core.getItem(id);
        const api = item && core.itemApi(item);
        return !api ? [] : [...new Set(core.linksOf(item).map((one) => one.to))].flatMap((to) => api.apps.blocks(to).map((block) => ({ item: to, itemName: core.presentMessage(core.itemLabel(to)), block })));
      },
      language: core.language, speaks: core.speaks,
      itemProperties: core.itemProperties, portConvert: core.portConvert, canConvertPort: core.canConvertPort, noteWorkedOut: core.noteWorkedOut, registerAskedConversion: core.registerAskedConversion,
      registerSuggestions: core.registerSuggestions, registerPresetSource: core.registerPresetSource, hasPresetSource: core.hasPresetSource, registerExplainer: core.registerExplainer,
      hotkeyActions: core.hotkeyActions, listView: core.listView, setListView: core.setListView, drawSerial: core.currentDrawSerial, pressCount: core.pressCount, sourceValue: core.sourceValue,
      runAction: core.runAction, cancelAction: core.cancelAction, openValuePicker: core.openValuePicker, releaseTool: core.releaseTool, actionStatus: core.actionStatus, refreshAll: core.refreshAll,
      styleText: (name) => styleTextOf(ownFiles(manifest).api.assets, name),
      importScript: ofShell ? (file) => import(new URL(`${manifest.shell}/${file}`, SHELL_ROOT).href) : null,
      sandboxScript: ofShell ? null : async () => {
        // What its worker reads of extension points: what it added to them, and of one it declares itself every entry.
        const pointEntries = () => ({ ...core.contributedBy(manifest.id), ...Object.fromEntries((manifest.declarations?.points || []).map(({ data }) => [data.id, core.contributedTo(data.id)])) });
        // The item types the entries of its own points are about, told to it beside its own, each with who says it: a plugin
        // is told of the types their own plugin says to it (declarationFacts).
        const namedTypes = () => (manifest.declarations?.points || []).flatMap(({ data }) => core.contributorsTo(data.id).map(({ by, entry }) => ({ item: entry.item, by })));
        // A run's t in the worker says the plugin's own words as the page says them now (its language as it is then).
        // With them, the words of the plugins whose libraries it takes in (what a library's code says).
        const publishers = new Set((manifest.libraryFiles || []).map(([key]) => key.split("/")[0]));
        // And the shell's words its code names ("mu.variable.name"): not among those handed to it, one was shown as its key.
        let named = null;
        // The same object until the language is another: the worker is sent it once (sandbox/host.js).
        let said = null;
        let saidIn;
        const words = () => {
          const language = core.language();
          if (!said || saidIn !== language) {
            named ??= [...new Set(JSON.stringify([manifest.source, manifest.libraryFiles || []]).match(/\bmu(?:\.\w+)+/g))];
            said = Object.fromEntries([manifest.id, ...publishers].flatMap((id) => WORDS.get(id) || []).concat(named).map((key) => [key, core.t(key)]));
            saidIn = language;
          }
          return said;
        };
        // Started when used (sandbox/lazy.js): the sandbox is made when a call needs it, not now, once what it answered when it loaded is remembered.
        // The plugin asked for the page to be drawn again: what is remembered of its answers is asked again (build.js).
        const renew = [];
        const box = await lazySandbox({ source: manifest.source, libraries: manifest.libraryFiles || [], extra: ownFiles(manifest), wrap: sandboxGuard(manifest), words, refresh: () => {
          for (const one of renew) one();
          core.refreshAll({ reads: readsOfPlugin(manifest.id) });
        }, types: core.typeFacts, declarations: () => core.sourcesStarted()
          // (Made once from the start on: until then a plugin still to load may add to a point.)
          ? core.declarationFacts(manifest.id, pointEntries, namedTypes)
          : core.declarationFacts(manifest.id, pointEntries(), namedTypes()) }, {
          memory: await memoryOf(manifest),
          mayStart: () => core.sourcesStarted(),
          // The plugin list shows whether it is started: drawn again when that changes (not before the page has started).
          // One that was closed is drawn at once, and every window with it: what its screens show is no longer there to be pressed,
          // and what others asked of it fails.
          onChange: (started) => {
            if (!core.sourcesStarted()) return;
            if (started) drawStartedSoon();
            else core.refreshAll();
          },
          // Its worker did not answer after a cancel and is closed (the next use starts another): what was under way in it says so.
          onStuck: () => {
            console.warn(`[mullion] plugin ${manifest.id} did not answer after a cancel: its worker is closed and started again when it is used`);
            return Object.assign(new Error(core.t("mu.action.pluginStuck")), { said: { key: "mu.action.pluginStuck" } });
          },
          // A start that failed: the plugin is failed now, with the reason (plugin status), and says so on the console once.
          onFailed: (error) => {
            const entry = loadedPlugins.find((one) => one.id === manifest.id);
            if (entry) Object.assign(entry, { status: "failed", error: error.message || String(error), said: error.said });
            console.error(`[mullion] plugin ${manifest.id} failed when it was started:`, error);
          },
        });
        box.onRefresh = (fn) => renew.push(fn);
        sandboxes.push(box);
        registerSandboxedServices(manifest, surface, box);
        return box;
      },
    });
    // What the manifest lists is what the plugin brings: listed and not
    // registered is as wrong as registered and not listed (the surface
    // refuses that one already).
    const provided = [
      ["itemTypes", ITEM_TYPES],
      ["valueTypes", VALUE_TYPES],
      ["controls", CONTROLS],
      ["actions", ACTIONS],
      ["permissions", PERMISSIONS],
      ["skins", SKINS],
      ["sources", SOURCES],
      ["points", SOURCES],
    ].flatMap(([kind, table]) => ((manifest.provides || {})[kind] || []).filter((name) => !(name in table)).map((name) => `${kind} ${name}`));
    for (const name of manifest.provides?.liveProviders || []) {
      if (LIVE_PROVIDERS.get(name)?.source !== manifest.id) provided.push(`liveProviders ${name}`);
    }
    if (provided.length) throw new Error(`its manifest lists what it did not register: ${provided.join(", ")}`);
    if (!ofShell) narrowToGranted(manifest);
    // Every check passed: what the sandboxes answered is remembered, and the ones made to load are closed (sandbox/lazy.js).
    for (const box of sandboxes) box.settle();
    // The shell's own declarations are not a plugin: in the list only when they fail.
    if (!ofShell) loadedPlugins.push({ id: manifest.id, status: "loaded", manifest, sandboxes });
  } catch (error) {
    for (const box of sandboxes) {
      box.close();
      box.forget();
    }
    loadedPlugins.push({ id: manifest.id, status: "failed", error: error.message || String(error), said: error.said });
    console.error(`[mullion] plugin ${manifest.id} failed:`, error);
  } finally {
    setRegistrationSource(null);
  }
}
