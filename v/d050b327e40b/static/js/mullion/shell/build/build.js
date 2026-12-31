/* Mullion -- a declarative plugin, built and registered.
 *
 * A plugin has no entry module: the server reads
 * its files (items, apps, translations; JSONC) and hands them over with the
 * manifest (`declarations`, see backend/handlers/plugins_api.py). Here they are
 * checked and compiled (compile-item.js), and registered through the same
 * surface a plugin written in code is given (surfaceFor in plugins.js), so the
 * manifest binds them just as it binds code: only what `provides` lists, only
 * the permissions it declares.
 *
 * Every problem in every file is collected first, with the file and where in
 * it; one is enough for the plugin not to load (the shell reports it as it
 * reports a plugin whose code throws).
 *
 * Action declarations and their item bindings are checked before importing
 * action scripts. Registration happens only after both pass.
 */

import { compileApp } from "./compile-app.js";
import { newName, sandboxReads } from "./reads.js";
import { changedAt, compileItem, renewal, withPropertyKeys } from "./compile-item.js";
import { LIST_IN_LIST, listInList } from "./spec-type.js";
import { prepareActions } from "./action-registry.js";
import { compileControls, loadControlScripts } from "./compile-control.js";
import { compileTypePreviews, compileTypes, loadTypeScripts } from "./compile-type.js";
import { workerControl, workerDocument, workerLive, workerSaid, workerScreen } from "./screen-sandbox.js";
import { workerHooks } from "./declared-hooks.js";
import { ACTIONS, ITEM_TYPES, SOURCES, askedAnswers, bindElementById, bindEntryValue, keptOf, bindProperty, bindSpec, defaultFor, describe, describeProperty, elementId, isResultAddress, mediaToShow, pageToOpen, paramNames, VALUE_ADAPTERS } from "./registry.js";

// The version of the surface plugins are written to -- the manifest's keys, the permissions and their functions, the words of the
// declarations, what a script is handed in its sandbox -- as <major>.<minor>: a name gone or changed is a new major, one added a
// new minor. All of it is written down in tests/plugin-surface.json, and tests/plugin-surface.mjs fails when it changed and this
// did not (plugins/docsviewer/docs/plugin-guide.md 2.1).
export const API_VERSION = "1.11";
/** Why a plugin written to the version `asked` (its manifest's `api`) is not read here, or "": it is of this major, and no newer. */
export function apiProblem(asked) {
  const [major, minor] = API_VERSION.split(".").map(Number);
  const theirs = /^(\d+)\.(\d+)$/.exec(typeof asked === "string" ? asked : "");
  if (!theirs) return `api must be "<major>.<minor>" (this Mullion has ${API_VERSION}), not ${JSON.stringify(asked)}`;
  if (Number(theirs[1]) !== major) return `written to api ${asked}: this Mullion has ${API_VERSION}, and reads only ${major}.x`;
  if (Number(theirs[2]) > minor) return `needs api ${asked}: this Mullion has only ${API_VERSION}`;
  return "";
}
// What a screen may give (`export const screens`): its body, and what it does
// when a window opens and closes it, when the item goes, what it says of itself
// in Window Settings, and what a chain may press, set and read of it.
export const SCREEN_HOOKS = ["body", "mount", "unmount", "destroy", "facts", "appSurface"];

// The conversions a plugin in a sandbox gives (`export const conversions = { "<from>><to>": (value, { api, t }) => value }`, wiki/untrusted-plugins.md 書けるもの):
// each registered as a port conversion whose answer is asked of the plugin's worker (links.js
// registerAskedConversion). What it may convert is what it carries: one of the two kinds is its own -- named for it (its id, or
// under it: `prompt`, `comfyrun.run:*`, `list:prompt.tag`), or the port or stash of a value type it declares -- and the pair is not
// one that is registered already (it cannot take another's over).
function registerSandboxedConversions(sandbox, manifest, env, problems, file) {
  const keys = sandbox.conversions || [];
  if (!keys.length) return;
  const id = manifest.id;
  const own = new Set([id]);
  for (const { data } of manifest.declarations?.types || []) {
    for (const one of [data?.id, data?.port, data?.stash]) if (typeof one === "string" && one) own.add(one);
  }
  const ours = (kind) => {
    const bare = kind.replace(/^(?:list|propertyid):/, "");
    return own.has(bare) || bare.startsWith(`${id}.`) || bare.startsWith(`${id}:`);
  };
  for (const key of keys) {
    const at = key.indexOf(">");
    const from = key.slice(0, at).trim();
    const to = key.slice(at + 1).trim();
    if (!from || !to || from === to) {
      problems.push(`${file}: conversions.${key}: expected "<from kind>><to kind>" of two kinds`);
    } else if (!ours(from) && !ours(to)) {
      problems.push(`${file}: conversions.${key}: neither kind is the plugin's own (named for "${id}", or the port of a value type it declares)`);
    } else if (typeof env.registerAskedConversion !== "function") {
      problems.push(`${file}: conversions.${key}: this shell registers no conversion that is asked of a worker`);
    } else {
      try {
        env.registerAskedConversion(from, to, (value) => sandbox.convert(key, value));
      } catch (error) {
        problems.push(`${file}: conversions.${key}: ${error.message}`);
      }
    }
  }
}

// What a plugin in a sandbox offers beside what is kept, each by the value type it is for:
//   suggestions = { "<preset type>": { label, find({ query }, { api, t, refresh }) => [{ id, name, value }] } }
//   presetSources = { "<preset type>": { label, list({ api, t, refresh }) => [{ id, name, value }] } }
//   explainers = { "<value type>": (values, { api, t, refresh }) => [text, multilingual text or null, one a value] }
// each registered as the page's own are (registerSuggestions, registerPresetSource, registerExplainer) with the answers of its
// worker, remembered by what was asked until the plugin asks for a redraw (`refresh`). What it may call is what it was allowed.
// An explainer is handed the values it is to explain: for a type that is another's, only with saved:<type>, the permission to
// read the values of that type.
const EXPLAINED_TOGETHER = 200;
const explained = (one) => (typeof one === "string" || (one && typeof one === "object" && !Array.isArray(one) && Object.values(one).every((text) => typeof text === "string")) ? one : null);
function registerSandboxedOffers(sandbox, manifest, env, problems, file) {
  const permissions = (Array.isArray(manifest.granted) ? manifest.granted : []).filter((one) => (manifest.permissions || []).includes(one));
  const kept = [];
  const reads = sandboxReads(env, manifest.id);
  let asked = null;
  const redrawOf = (name) => {
    if (typeof env.refreshAll !== "function") return;
    if (asked) {
      asked.add(name);
      return;
    }
    asked = new Set([name]);
    queueMicrotask(() => {
      const names = [...asked];
      asked = null;
      env.refreshAll({ reads: names });
    });
  };
  for (const [kind, type, label] of sandbox.offers || []) {
    const name = newName("offer");
    const answers = askedAnswers({
      ask: (value) => sandbox.offer(kind, type, value, { permissions }),
      ready: () => (sandbox.mayStart ? sandbox.mayStart() : true),
      told: () => redrawOf(name),
      of: () => env.language?.(),
      failed: (error) => console.error(`[mullion] ${manifest.id}: its ${kind} for ${type} failed:`, error),
      ...(kind === "explainers" ? { together: EXPLAINED_TOGETHER, limit: 5000 } : {}),
    });
    const read = (value) => {
      reads.note(name);
      return answers.read(value);
    };
    const list = (value) => {
      const { answer } = read(value);
      return Array.isArray(answer) ? answer : [];
    };
    const from = { label, by: manifest.id };
    if (kind === "suggestions") env.registerSuggestions(type, ({ query }) => list({ query }), from);
    else if (kind === "presetSources") env.registerPresetSource(type, () => list(null), from);
    else {
      const needs = `saved:${type}`;
      const own = (manifest.provides?.valueTypes || []).includes(type);
      if (!own && !(manifest.permissions || []).includes(needs)) {
        problems.push(`${file}: explainers.${type}: a type of another's: its values are read with "${needs}", missing from the manifest's permissions`);
        continue;
      }
      // Not allowed it: it explains nothing.
      if (!own && !permissions.includes(needs)) continue;
      env.registerExplainer(type, (value) => explained(read(value).answer), from);
    }
    kept.push(answers);
  }
  sandbox.onRefresh?.(() => {
    for (const one of kept) one.renew();
  });
}

// The hooks of a sandboxed drawing: the window it is drawn in shows something of the plugin's.
const drawnFor = (hooks, reads) => ({ ...hooks, shown: () => reads.note() });

// `env`: { controls, valueTypes, NODES, t } -- the registry's tables and the
// node helpers, handed in rather than imported, as compile-item.js wants.
export async function buildPlugin(manifest, surface, env) {
  env = {
    actions: ACTIONS,
    ...env,
    manifest,
    itemTypes: surface.types,
    valueAdapters: VALUE_ADAPTERS,
    bindProperty,
    bindSpec,
    defaultFor,
    describe,
    bindElementById,
    bindEntryValue,
    keptOf,
    describeProperty,
    elementId,
    paramNames,
    portConvert: env.portConvert ?? surface?.core?.portConvert,
    canConvertPort: env.canConvertPort ?? surface?.core?.canConvertPort,
    hotkeyActions: env.hotkeyActions ?? surface?.core?.hotkeyActions,
    language: env.language ?? surface?.core?.language,
    sourceValue: env.sourceValue ?? surface?.core?.sourceValue,
    openValuePicker: env.openValuePicker ?? surface?.core?.openValuePicker,
    // Values the plugin's scripts make (`export const derived`), filled once they are imported.
    derivedScripts: new Map(),
    // What items draw their whole body with (`export const screens`), filled once they are imported.
    screenScripts: new Map(),
  };
  const declarations = manifest.declarations || {};
  const problems = [];
  // The hooks a sandboxed plugin's types leave to its Worker, asked only for the values its own items hold.
  const ownItems = new Set(manifest.provides?.itemTypes || []);
  // Whose value is at an address: the item that holds it there or, where that is not one of the plugin's and only follows a link
  // (a Preview: what it holds is a copy, not to be written), the plugin's own it is copied from.
  const holderOf = (at) => {
    const heldAt = (place) => ({ type: env.holderType?.(place) || "", item: env.holderItem?.(place) || place.item });
    if (!at?.item) return { type: "", item: "" };
    const seen = new Set();
    for (let place = at; place?.item && !seen.has(`${place.item}|${place.key}`); place = env.linkedFrom?.(place)) {
      seen.add(`${place.item}|${place.key}`);
      const held = heldAt(place);
      if (ownItems.has(held.type)) return held;
    }
    return heldAt(at);
  };
  const ownsValue = (at) => ownItems.has(holderOf(at).type);
  // What is read of its sandbox, noted for the window being drawn (reads.js).
  const reads = sandboxReads(env, manifest.id);
  // Whether this is a declaration set of the shell's own, whose scripts run in the page; a plugin's run in a Worker. (A plugin
  // read without a sandbox -- a Node test hands `importScript` for one -- has none bound: what its Worker would make is stood in for.)
  const ofShell = Boolean(manifest.shell);
  env.declaredHooks = !ofShell ? workerHooks({ ownsValue, redraw: env.refreshAll, itemNow: env.itemNow, reads, language: () => env.language?.() }) : null;
  // The sandboxes made (each says in `typed` the [type, hook] its module exports).
  const sandboxes = [];
  const { valueTypes, definitions: typeDefinitions } = compileTypes(manifest, env, problems);
  const { registered, actions, load } = prepareActions(manifest, { ...env, valueTypes }, problems);
  const { controls, definitions } = compileControls(manifest, { ...env, valueTypes, actions }, problems);
  compileTypePreviews(typeDefinitions, valueTypes, controls, env, problems);
  if (problems.length) throw new Error(problems.join("\n"));

  const items = [];
  const modules = [];
  // The controls of another plugin's that this one draws (`drawnBy: "host"`), as [control, drawing]: put to them once the
  // whole plugin passes.
  const borrowed = [];
  // What a worker works out (`derived`) and draws (`screens`), as the page holds them: each name a function that asks the worker.
  const workerDerived = (sandbox, names) => {
    // Asked for a redraw, what it worked out before is asked again wherever it is read.
    const renewed = renewal();
    sandbox.onRefresh?.(renewed.note);
    return Object.fromEntries(Object.entries(names).map(([name, writes]) => {
      // `ready`: whether a read may ask (a sandbox started when it is used is not started by the start-up check: lazy.js).
      const later = { name, ask: (payload, options) => sandbox.derive(name, payload, options), ready: () => sandbox.mayStart ? sandbox.mayStart() : true, renewedAt: renewed.at,
        // Its last answer for an item, kept for the next page (`remember` of a derived value: compile-item rememberedOf).
        remembered: (id) => sandbox.shown?.get(`${id}\u0000${name}`) || null,
        remember: (id, answer, itemNow) => sandbox.shown?.set(`${id}\u0000${name}`, answer, (key) => Boolean(itemNow?.(key.split("\u0000")[0]))) };
      const read = Object.assign(() => undefined, { later });
      return [name, writes ? { read, write: () => undefined, later } : read];
    }));
  };
  const workerScreens = (sandbox, hooked) => Object.fromEntries(Object.entries(hooked).map(([name, hooks]) => [name, (screenApi) => workerScreen({ sandbox, name, reads, hooks, core: screenApi.core, describe: screenApi.describe, settingsOf, presses: env.pressCount })]));
  // What a sandboxed plugin's controls keep for an item, let go when the item goes (compileItem onItemDestroy).
  const kept = [];
  const permissionsOf = (type) => items.find((one) => one.name === type)?.def.permissions || null;
  const settingsOf = (type) => items.find((one) => one.name === type)?.def.settings || null;
  // Whether a control of its own is drawn over the value there where the item it is in is not the plugin's (a Preview).
  const drawsFor = (at) => permissionsOf(holderOf(at).type) !== null;
  const workerControls = (sandbox, names) => Object.fromEntries(names.map((name) => [name, () => {
    const control = workerControl({ sandbox, name, reads, core: surface.core, describe: surface.describe, itemNow: env.itemNow, permissionsOf, holderOf, itemApi: env.itemApi, linked: env.linked, settingsOf, isResultAddress, presses: env.pressCount });
    kept.push(control);
    return Object.assign((desc) => control.nodes(desc), { drawsFor });
  }]));
  // For each control of another's this plugin draws (`drawnBy`): [control, { nodes, surface, probe }] of what its worker
  // answers (its `nodes`, `surfaces`, `probes`).
  const hostHooks = (sandbox, file, borrows) => {
    const names = [...new Set([...(sandbox.nodes || []), ...(sandbox.surfaces || []), ...(sandbox.probes || [])])];
    for (const [kind, key] of [["surfaces", "surface"], ["probes", "probe"]]) {
      for (const name of sandbox[kind] || []) {
        if (!borrows(name) || env.controls[name][key] === undefined) problems.push(`${file}: ${kind}.${name}: expected a control declared elsewhere with drawnBy and ${key}: true`);
      }
    }
    return names.filter(borrows).flatMap((name) => {
      const control = env.controls[name];
      if (!(manifest.requires || []).includes(control.owner)) {
        problems.push(`${file}: ${name}: drawing a control of "${control.owner}" needs it in requires`);
        return [];
      }
      const hooks = {};
      if ((sandbox.nodes || []).includes(name)) hooks.nodes = workerControls(sandbox, [name])[name]();
      for (const [kind, key] of [["surfaces", "surface"], ["probes", "probe"]]) {
        if (!(sandbox[kind] || []).includes(name)) continue;
        const made = workerSaid({ sandbox, name, reads, kind, core: surface.core, describe: surface.describe, itemNow: env.itemNow, permissionsOf, holderOf, isResultAddress, changedAt });
        kept.push(made);
        hooks[key] = made[key];
      }
      return [[control, hooks]];
    });
  };
  const workerDocuments = (sandbox, hooked) => Object.fromEntries(Object.entries(hooked).map(([name, hooks]) => [name, () => {
    const written = workerDocument({ sandbox, name, reads, hooks, core: surface.core, itemNow: env.itemNow, permissionsOf, holderOf, styles: manifest.documentStyles || [], styleText: env.styleText, pageToOpen, mediaToShow });
    kept.push(written);
    return { ...written.hooks, drawsFor };
  }]));
  // Its live providers stand in the items of other plugins too: what one calls is what the plugin was allowed and the item it
  // stands in may do as well.
  const allowedIn = (type) => {
    const granted = Array.isArray(manifest.granted) ? manifest.granted : [];
    return (ITEM_TYPES[type]?.permissions || []).filter((one) => granted.includes(one) && (manifest.permissions || []).includes(one));
  };
  const workerLives = (sandbox, names) => Object.fromEntries(names.map((name) => [name, workerLive({ sandbox, name, reads, itemNow: env.itemNow, allowedIn, owns: (type) => ownItems.has(type) })]));
  const importModule = async (file) => {
    // A plugin's script: loaded in a sandbox, where nothing of it but its action names and
    // its drawings' names reaches the page (action-registry takes the first; the second become canvas
    // hooks that hand the canvas to the sandbox). It has no initialize (what one did is `api.types` and `conversions`), nor anything else to export.
    if (env.sandboxScript) {
      const sandbox = await env.sandboxScript(file);
      // Each given the api of the item it is placed in, where that item is one of the plugin's own.
      const canvases = Object.fromEntries((sandbox.canvases || []).map((id) => [id, drawnFor(sandbox.canvasHooks(id, { permissionsOf }), reads)]));
      // Its sources are read in its worker, with each source's own permissions (compileSources).
      const sources = Object.fromEntries((sandbox.sources || []).map((name) => [name, () => sandbox.read(name)]));
      // Its derived values are worked out in its worker and kept by the item that reads them (compile-item `later`):
      // each a function marked `later`, and one it takes back { read, write } as the page's.
      const derived = workerDerived(sandbox, sandbox.derived || {});
      // Its screens are drawn in its worker: each a factory giving the page's drawing of it (screen-sandbox.js).
      const screens = workerScreens(sandbox, sandbox.screens || {});
      // The bodies of its controls that extend nodes, the same way; each drawn only in the plugin's own items. Among them may
      // be another's that is drawn by whoever places it (`drawnBy`), where this plugin requires that one.
      const borrows = (name) => !(manifest.provides?.controls || []).includes(name) && Boolean(env.controls?.[name]?.drawnBy);
      const nodes = workerControls(sandbox, (sandbox.nodes || []).filter((name) => !borrows(name)));
      borrowed.push(...hostHooks(sandbox, file, borrows));
      // And the documents of those that extend document.
      const documents = workerDocuments(sandbox, sandbox.documents || {});
      // Its live providers: each the page's, giving the row its worker sends.
      const liveProviders = workerLives(sandbox, sandbox.live || []);
      // Its conversions (how one kind of port is read as another) are asked of its worker, the answers kept by value (links.js).
      registerSandboxedConversions(sandbox, manifest, env, problems, file);
      // What it offers beside what is kept: suggestions, presets of its own, explanations.
      registerSandboxedOffers(sandbox, manifest, env, problems, file);
      sandboxes.push(sandbox);
      return { file, module: { canvases, sources, ...(Object.keys(derived).length ? { derived } : {}), ...(Object.keys(screens).length ? { screens } : {}), ...(Object.keys(nodes).length ? { nodes } : {}), ...(Object.keys(documents).length ? { documents } : {}), ...(Object.keys(liveProviders).length ? { liveProviders } : {}) }, sandbox };
    }
    // A script of the shell's own declarations, in the page.
    const module = await env.importScript(file);
    if (module.initialize !== undefined) {
      if (typeof module.initialize !== "function") throw new Error(`${file}: initialize must be a function`);
      await module.initialize({ core: surface.core, controls: surface.controls, valueTypes: surface.valueTypes, types: surface.types, describe: surface.describe, describeProperty: surface.describeProperty, grouping: surface.grouping, card: surface.card, registerPermission: surface.registerPermission, granted: surface.granted });
    }
    return { file, module };
  };
  const declared = new Set();
  const provided = new Set(manifest.provides?.itemTypes || []);
  const accept = (file, result) => {
    for (const one of result.problems) problems.push(`${file}: ${one}`);
    if (result.def?.permissions.some((permission) => !manifest.permissions?.includes(permission))) {
      problems.push(`${file}: permissions: item asks for a permission missing from its manifest`);
    }
    if (result.def) items.push(result);
  };
  // What an item's control needs of a type this plugin declares, asked once its scripts gave the type its methods.
  const laterNeeds = [];
  const ownTypes = new Set((declarations.types || []).map(({ data }) => data?.id).filter(Boolean));
  for (const { file, data, defaultPreset } of declarations.items || []) {
    const name = data?.id;
    if (!provided.has(name) || declared.has(name)) problems.push(`${file}: id: expected a unique item in provides.itemTypes`);
    declared.add(name);
    // An item with slots (`{ "slot": name }` in its layout) is kept as declared, to be built again with what
    // other plugins put in them; built now, its slots are empty.
    const slots = slotsOf(data.layout);
    const itemEnv = { ...env, valueTypes, controls, registered: (name) => env.controls?.[name], actions, laterNeeds, ownTypes, defaultPreset, ...(env.sandboxScript ? { onItemDestroy: (item) => kept.forEach((one) => one.destroy(item)) } : {}) };
    if (slots.size) SLOT_OWNERS.set(name, { decl: structuredClone(data), env: itemEnv, manifest, slots, fills: [] });
    accept(file, compileItem(slots.size ? withFills(data, []) : data, itemEnv));
  }
  for (const name of provided) if (!declared.has(name)) problems.push(`provides.itemTypes: "${name}" has no declaration`);
  // The scripts come before the apps: an app's links are checked against the conversions the plugin's own script
  // gives, and they are imported only after every item declaration is checked.
  if (problems.length) throw new Error(problems.join("\n"));
  for (const file of declarations.scripts || []) modules.push(await importModule(file));
  const apps = [];
  const declaredApps = new Map();
  for (const { data } of declarations.apps || []) {
    if (data && typeof data.type === "string" && declared.has(data.type)) {
      declaredApps.set(data.type, data.type);
    }
  }
  const seenAppTypes = new Set();
  for (const { file, data } of declarations.apps || []) {
    const result = compileApp(data, { items, declared, declaredApps, valueTypes, env });
    for (const one of result.problems) problems.push(`${file}: ${one}`);
    if (result.type && seenAppTypes.has(result.type)) {
      problems.push(`${file}: type: duplicate app declaration for "${result.type}"`);
    }
    if (result.type) seenAppTypes.add(result.type);
    if (result.app) apps.push({ type: result.type, app: result.app });
  }
  if (problems.length) throw new Error(problems.join("\n"));
  load(modules);
  // The values items read from the scripts: each declared one exported once, nothing exported unread.
  // A name ending in "!" is a value declared writable: its export must be { read, write }.
  const writableNames = new Set(items.flatMap((one) => one.derivedScripts || []).filter((one) => one.endsWith("!")).map((one) => one.slice(0, -1)));
  const wanted = new Set(items.flatMap((one) => one.derivedScripts || []).map((one) => one.replace(/!$/, "")));
  for (const { file, module } of modules) {
    if (module.derived === undefined) continue;
    if (!module.derived || typeof module.derived !== "object" || Array.isArray(module.derived)) {
      problems.push(`${file}: derived must be an object of functions`);
      continue;
    }
    for (const [name, fn] of Object.entries(module.derived)) {
      const shaped = writableNames.has(name)
        ? fn && typeof fn.read === "function" && typeof fn.write === "function"
        : typeof fn === "function" || (fn && typeof fn.read === "function" && fn.write === undefined);
      if (!shaped || env.derivedScripts.has(name) || !wanted.has(name)) {
        problems.push(`${file}: derived.${name}: expected one function for a value an item declares`);
      } else env.derivedScripts.set(name, fn);
    }
  }
  for (const name of wanted) if (!env.derivedScripts.has(name)) problems.push(`derived: "${name}" is not exported by the plugin's scripts`);
  // The screens items name: each exported once as a factory that returns `{ body(screen) -> nodes, mount?(screen) }`.
  const wantedScreens = new Set(items.flatMap((one) => [one.screenScript, one.editScreen]).filter(Boolean));
  const screenApi = { core: surface.core, controls: surface.controls, valueTypes: surface.valueTypes, describe: surface.describe, card: surface.card };
  for (const { file, module } of modules) {
    if (module.screens === undefined) continue;
    if (!module.screens || typeof module.screens !== "object" || Array.isArray(module.screens)) {
      problems.push(`${file}: screens must be an object of factories`);
      continue;
    }
    for (const [name, factory] of Object.entries(module.screens)) {
      if (!wantedScreens.has(name) || env.screenScripts.has(name) || typeof factory !== "function") {
        problems.push(`${file}: screens.${name}: expected one factory for a screen an item names`);
        continue;
      }
      let drawing;
      try {
        drawing = factory(screenApi);
      } catch (error) {
        problems.push(`${file}: screens.${name}: ${error?.message || String(error)}`);
        continue;
      }
      if (!drawing || typeof drawing.body !== "function" || Object.entries(drawing).some(([key, fn]) => !SCREEN_HOOKS.includes(key) || typeof fn !== "function")) {
        problems.push(`${file}: screens.${name}: expected { body, ${SCREEN_HOOKS.slice(1).map((one) => `${one}?`).join(", ")} } only`);
        continue;
      }
      env.screenScripts.set(name, drawing);
    }
  }
  for (const name of wantedScreens) if (!env.screenScripts.has(name)) problems.push(`screen: "${name}" is not exported by the plugin's scripts`);
  // An item drawn by a screen has the screen's hooks, and only those the screen gives.
  for (const one of items) {
    const drawing = one.screenScript && env.screenScripts.get(one.screenScript);
    if (!drawing) continue;
    for (const hook of SCREEN_HOOKS.slice(1)) if (!drawing[hook] && one.def[hook]?.fromScreen) delete one.def[hook];
  }
  // (A plugin's `types` are its Worker's hooks, not the page's.)
  loadTypeScripts(typeDefinitions, !ofShell ? modules.map(({ file, module }) => ({ file, module: { ...module, types: undefined } })) : modules, surface, problems);
  if (env.sandboxScript) {
    const boxOf = (type, hook) => sandboxes.find((box) => (box.typed || []).some(([one, two]) => one === type && two === hook));
    problems.push(...env.declaredHooks.bind({
      given: sandboxes.flatMap((box) => box.typed || []),
      // What a node's value is worked out with: the api of the item that holds it; a text is made of the value alone. What a
      // saved value shows (presetPreview) is asked with what the plugin was allowed, and only where it may read what is kept.
      ask: (type, hook, payload, itemId, read = {}) => {
        const given = hook === "presetPreview" ? (Array.isArray(manifest.granted) ? manifest.granted : []).filter((one) => (manifest.permissions || []).includes(one)) : [];
        if (hook === "presetPreview" && !given.includes("store:read")) return Promise.resolve(null);
        const permissions = itemId ? permissionsOf(env.itemNow(itemId)?.type) || [] : given;
        return boxOf(type, hook).typeHook(type, hook, payload, { permissions, ctx: { windowId: null, itemId: itemId ?? null, ...read } });
      },
      ready: () => sandboxes.every((box) => (box.mayStart ? box.mayStart() : true)),
    }));
  }
  for (const one of laterNeeds) {
    const missing = one.needs.find((method) => typeof valueTypes[one.type]?.methods?.[method] !== "function");
    if (missing) problems.push(`${one.path}: element value type ${one.type} does not support ${missing}`);
  }
  loadControlScripts(definitions, modules, surface, problems, (name) => !ofShell && env.controls?.[name]?.drawnBy === "host");

  const providedLive = new Set(manifest.provides?.liveProviders || []);
  const declaredLive = new Map();
  for (const { file, module } of modules) {
    if (module.liveProviders === undefined) continue;
    if (!module.liveProviders || typeof module.liveProviders !== "object" || Array.isArray(module.liveProviders)) {
      problems.push(`${file}: liveProviders must be an object of provider functions`);
      continue;
    }
    for (const [name, build] of Object.entries(module.liveProviders)) {
      if (!providedLive.has(name) || declaredLive.has(name) || typeof build !== "function")
        problems.push(`${file}: liveProviders.${name}: expected a unique provider function in provides.liveProviders`);
      else declaredLive.set(name, build);
    }
  }
  for (const name of providedLive) if (!declaredLive.has(name)) problems.push(`provides.liveProviders: "${name}" is not exported by the plugin's scripts`);
  const sources = compileSources(manifest, modules, valueTypes, problems);
  const points = compilePoints(manifest, valueTypes, problems);
  const contributed = compileContributions(manifest, points, valueTypes, problems);
  for (const [name, def] of points) sources.set(name, def);
  // A property that names a source (`source`): a source this plugin declares or one already registered,
  // giving the type the property holds.
  for (const { file, data } of declarations.items || []) {
    for (const [key, spec] of Object.entries(data && typeof data.properties === "object" && data.properties ? data.properties : {})) {
      if (!spec || typeof spec.source !== "string" || !spec.source) continue;
      const def = sources.get(spec.source) || SOURCES[spec.source];
      const at = `${file}: properties.${key}.source`;
      if (!def) problems.push(`${at}: "${spec.source}" is not a known source`);
      else if (def.type !== spec.type || (def.each?.type || "") !== (spec.each?.type || "")) {
        problems.push(`${at}: source "${spec.source}" gives ${def.type}${def.each ? `<${def.each.type}>` : ""}, not the ${spec.type}${spec.each ? `<${spec.each.type}>` : ""} the property holds`);
      }
    }
  }

  if (problems.length) throw new Error(problems.join("\n"));

  if (declarations.translations) surface.registerTranslations(declarations.translations.data);
  // Skins: a name, a label and the CSS variables it moves, as the server read them (backend/handlers/plugin_skins.py).
  for (const { id, label, values } of manifest.skins || []) surface.registerSkin(id, { label, values });
  for (const { id, def } of typeDefinitions) surface.registerValueType(id, def);
  for (const [id, def] of registered) surface.registerAction?.(id, def);
  for (const { id, def } of definitions) surface.registerControl(id, def);
  for (const [name, build] of declaredLive) surface.registerLiveProvider(name, build);
  for (const { name, def } of items) surface.registerItemType(name, def);
  for (const [control, drawing] of borrowed) for (const { name } of items) control.hostDrawings.set(name, drawing);
  for (const [name, def] of sources) {
    if (points.has(name)) (surface.registerPoint || surface.registerSource)?.(name, def);
    else surface.registerSource?.(name, def);
  }
  for (const { point, entries } of contributed) {
    POINT_ENTRIES.get(point)?.push(...entries);
    const own = CONTRIBUTED.get(manifest.id) || CONTRIBUTED.set(manifest.id, {}).get(manifest.id);
    (own[point] ||= []).push(...entries);
  }
  fillSlots(manifest, surface);
  for (const { type, app } of apps) surface.registerApp(type, app);
  for (const { file, module } of modules) {
    if (module.afterRegister !== undefined) {
      if (typeof module.afterRegister !== "function") throw new Error(`${file}: afterRegister must be a function`);
      await module.afterRegister();
    }
  }
}

// Extension points (`points/*.json`, plugins/docsviewer/docs/plugin-guide.md 9.6): a catalog an item offers and
// other plugins add entries to -- { id, label?, each: { type } }, the type a record type; each entry is
// contributed under a name (`id`, beside its fields). The point is a source (type data) whose value is every
// entry contributed so far, in the order the plugins loaded, each with `value` (its name) and `label` (translated) for a
// select's choices. A plugin that goes takes its entries with it, as nothing else keeps them.
export const POINT_ENTRIES = new Map();
// What each plugin contributed, by plugin id then point.
const CONTRIBUTED = new Map();
/** The entries contributed to a point so far (a copy of the list), for code that reads a catalog at once. */
export const contributedTo = (point) => [...(POINT_ENTRIES.get(point) || [])];
/** The entries of a point with who contributed each: [{ by: <plugin id>, entry }]. */
export const contributorsTo = (point) => [...CONTRIBUTED].flatMap(([by, own]) => (own[point] || []).map((entry) => ({ by, entry })));
/** What one plugin contributed: { <point>: [entry] }. */
export const contributedBy = (plugin) => CONTRIBUTED.get(plugin) || {};
// `"data": true`: each entry of another plugin names one of that plugin's own large files (its manifest's `data`), which the
// point's plugin may read by the entry (plugins/plugins.js ownFiles, `data.contributedText`).
export const POINT_KEYS = new Set(["id", "label", "each", "data"]);
function compilePoints(manifest, valueTypes, problems) {
  const out = new Map();
  const provided = new Set(manifest.provides?.points || []);
  for (const { file, data } of manifest.declarations?.points || []) {
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    const { id, label, each } = data;
    for (const key of Object.keys(data)) if (!POINT_KEYS.has(key)) at(key, "unknown point field");
    if (typeof id !== "string" || !id.startsWith(`${manifest.id}.`) || !provided.has(id) || out.has(id)) {
      at("id", "must be a unique point listed in provides.points under this plugin's namespace");
      continue;
    }
    if (label !== undefined && (typeof label !== "string" || !label)) at("label", "must be a translation key");
    if (data.data !== undefined && typeof data.data !== "boolean") at("data", "must be true or false");
    const type = each && typeof each === "object" ? valueTypes[each.type] : null;
    if (!type || !type.fields) {
      at("each", "must be { type } of a known record type");
      continue;
    }
    POINT_ENTRIES.set(id, []);
    // An entry is named by the `id` it is contributed under (beside its type's fields).
    out.set(id, {
      label, type: "data", point: true, takesData: data.data === true, owner: manifest.id, entries: each.type, permissions: [], refreshMs: 0,
      read: (_api, { t } = {}) => (POINT_ENTRIES.get(id) || []).map((entry) => ({
        ...entry, value: entry.id, label: typeof t === "function" && entry.label ? t(entry.label) : entry.label || entry.id,
      })),
    });
  }
  for (const name of provided) if (!out.has(name)) problems.push(`provides.points: "${name}" has no declaration in points`);
  return out;
}

// What a plugin adds to a point (`contributes: [{ point, file }]`, each file a list of entries of
// the point's type). A point of another plugin needs that plugin in `requires`, so it is built
// first; an entry's name is put in the contributing plugin's namespace, so two plugins never
// give the same one (the point's own plugin keeps its entries as written).
function compileContributions(manifest, points, valueTypes, problems) {
  const out = [];
  for (const { point, file, data } of manifest.declarations?.contributes || []) {
    const at = (message) => problems.push(`${file}: ${message}`);
    if (point.includes("#")) continue; // a slot (fillSlots)
    const own = points.get(point);
    const def = own || (SOURCES[point]?.point ? SOURCES[point] : null);
    if (!def) {
      at(`"${point}" is not a known extension point`);
      continue;
    }
    if (!own && !(manifest.requires || []).includes(def.owner)) {
      at(`contributing to "${point}" needs "${def.owner}" in requires`);
      continue;
    }
    const type = valueTypes[def.entries];
    const known = new Set(["id", ...(def.takesData ? ["data"] : []), ...Object.keys(type.fields)]);
    const seen = new Set((POINT_ENTRIES.get(point) || []).map((entry) => entry.id));
    const entries = [];
    data.forEach((entry, index) => {
      const where = `[${index}]`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return at(`${where}: must be an object of ${def.entries}`);
      const unknown = Object.keys(entry).filter((key) => !known.has(key));
      if (unknown.length) return at(`${where}: ${unknown.join(", ")} not fields of ${def.entries}`);
      if (typeof entry.id !== "string" || !entry.id || entry.id.includes(".")) return at(`${where}.id: must be a name without dots`);
      const name = own ? entry.id : `${manifest.id}.${entry.id}`;
      if (seen.has(name)) return at(`${where}.id: "${name}" is given twice`);
      seen.add(name);
      const { id: _given, ...fields } = entry;
      const file = def.takesData ? entry.data : undefined;
      if (def.takesData) delete fields.data;
      if (def.takesData && !own && !(manifest.data || []).some((one) => one.file === file)) return at(`${where}.data: must be a file of the plugin's data`);
      const value = { id: name, ...(typeof type.coerce === "function" ? type.coerce(fields) : fields), ...(def.takesData && file ? { data: file } : {}) };
      entries.push(value);
    });
    out.push({ point, entries });
  }
  return out;
}

// Slots (plugins/docsviewer/docs/plugin-guide.md 9.7): an item puts `{ "slot": name, "gives"?: [its properties] }` in its
// layout; another plugin contributes `{ properties?, actions?, layout }` to "<item type>#<name>". The
// contribution's properties and action bindings are put in the item under the contributor's namespace
// (`<plugin>_<key>`), its layout goes where the slot is, and the item type is built again from its
// declaration with every fill so far. A fill binds only its own properties; the item's own values reach
// it only as inputs of its actions, and only those the slot gives. Its actions run with their own
// permissions; the item's API is not widened.
const SLOT_OWNERS = new Map();
export const FILL_KEYS = new Set(["properties", "actions", "layout"]);
function slotsOf(layout, out = new Map()) {
  if (Array.isArray(layout)) for (const one of layout) slotsOf(one, out);
  else if (layout && typeof layout === "object") {
    if (typeof layout.slot === "string" && !("control" in layout)) out.set(layout.slot, layout);
    else for (const value of Object.values(layout)) if (value && typeof value === "object") slotsOf(value, out);
  }
  return out;
}
// The declaration with each slot node replaced by the layouts put in it (nothing when none).
function withFills(decl, fills) {
  const walk = (value) => {
    if (Array.isArray(value)) {
      return value.flatMap((one) => (one && typeof one === "object" && typeof one.slot === "string" && !("control" in one)
        ? fills.filter((fill) => fill.slot === one.slot).flatMap((fill) => structuredClone(fill.layout))
        : [walk(one)]));
    }
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, walk(one)]));
    return value;
  };
  return {
    ...structuredClone(decl),
    properties: { ...structuredClone(decl.properties || {}), ...Object.assign({}, ...fills.map((fill) => fill.properties)) },
    actions: { ...structuredClone(decl.actions || {}), ...Object.assign({}, ...fills.map((fill) => fill.actions)) },
    layout: walk(decl.layout),
  };
}
// One contribution to a slot, put in the contributor's namespace.
function fillOf(manifest, owner, slot, file, data, problems) {
  const at = (message) => problems.push(`${file}: ${message}`);
  if (!data || typeof data !== "object" || Array.isArray(data)) return at("a slot takes { properties?, actions?, layout }"), null;
  const unknown = Object.keys(data).filter((key) => !FILL_KEYS.has(key));
  if (unknown.length) return at(`${unknown.join(", ")}: not a field of a slot's contribution`), null;
  if (!Array.isArray(data.layout) || !data.layout.length) return at("layout: must be a nonempty list"), null;
  const ns = (key) => `${manifest.id}_${key}`;
  const props = new Set(Object.keys(data.properties || {}));
  const acts = new Set(Object.keys(data.actions || {}));
  const gives = new Set(Array.isArray(slot.gives) ? slot.gives : []);
  const before = problems.length;
  const rename = (value, where) => {
    if (Array.isArray(value)) return value.map((one, index) => rename(one, `${where}[${index}]`));
    if (value && typeof value === "object") {
      const out = {};
      for (const [key, one] of Object.entries(value)) {
        if (key === "key" && typeof one === "string") out.key = ns(one);
        // A button's verb is the shell's word, never one of the contribution's names.
        else if (key === "verb" && typeof one === "string") out.verb = one;
        else if (key === "bind" && typeof one === "string") {
          const root = one.split(/[.[]/)[0];
          if (!props.has(root)) at(`${where}.bind: "${one}" is not a property of this contribution`);
          out.bind = ns(root) + one.slice(root.length);
        } else out[key] = rename(one, `${where}.${key}`);
      }
      return out;
    }
    return typeof value === "string" && (props.has(value) || acts.has(value)) ? ns(value) : value;
  };
  const actions = {};
  for (const [key, spec] of Object.entries(data.actions || {})) {
    // { the action's param or result: the property it is read from or written to }, the names as the item has them.
    const names = (list, out) => Object.fromEntries((Array.isArray(list) ? list.map((name) => [name, name]) : Object.entries(list || {})).map(([param, name]) => {
      if (props.has(name)) return [param, ns(name)];
      if (!out && gives.has(name)) return [param, name];
      at(`actions.${key}: "${name}" is not a property of this contribution${out ? "" : " nor one the slot gives"}`);
      return [param, name];
    }));
    if (!spec || typeof spec !== "object") {
      at(`actions.${key}: must name an action with "use"`);
      continue;
    }
    actions[ns(key)] = { ...spec, ...(spec.inputs ? { inputs: names(spec.inputs, false) } : {}), ...(spec.outputs ? { outputs: names(spec.outputs, true) } : {}) };
  }
  const properties = Object.fromEntries(Object.entries(withPropertyKeys(data.properties || {}, manifest)).map(([key, spec]) => {
    const one = structuredClone(spec);
    // A property says which action it is handed to by name: the contribution's own, never the item's.
    if (one?.actions && typeof one.actions === "object") {
      one.actions = Object.fromEntries(Object.entries(one.actions).map(([name, argument]) => {
        if (!acts.has(name)) at(`properties.${key}.actions.${name}: is not an action of this contribution`);
        return [ns(name), argument];
      }));
    }
    return [ns(key), one];
  }));
  const layout = rename(data.layout, "layout");
  if (problems.length !== before) return null;
  return { plugin: manifest.id, slot: slot.slot, properties, actions, layout };
}
// The slot contributions of a plugin, once its actions are registered: each owner item built again.
function fillSlots(manifest, surface) {
  const problems = [];
  const touched = new Set();
  for (const { point, file, data } of manifest.declarations?.contributes || []) {
    if (!point.includes("#")) continue;
    const [type, name] = point.split("#");
    const owner = SLOT_OWNERS.get(type);
    const slot = owner?.slots.get(name);
    if (!slot) { problems.push(`${file}: "${point}" is not a known slot`); continue; }
    if (owner.manifest.id !== manifest.id && !(manifest.requires || []).includes(owner.manifest.id)) {
      problems.push(`${file}: filling "${point}" needs "${owner.manifest.id}" in requires`);
      continue;
    }
    const fill = fillOf(manifest, owner, slot, file, data, problems);
    if (fill) owner.fills.push(fill), touched.add(type);
  }
  for (const type of touched) {
    const owner = SLOT_OWNERS.get(type);
    const decl = withFills(owner.decl, owner.fills);
    const fillPermissions = Object.values(decl.actions).map((spec) => ACTIONS[spec.use]?.permissions || []).flat();
    const permissions = [...new Set([...(owner.decl.permissions || []), ...fillPermissions])];
    const requires = [...new Set([...(owner.manifest.requires || []), ...owner.fills.map((fill) => fill.plugin)])];
    const result = compileItem({ ...decl, permissions }, { ...owner.env, actions: ACTIONS, manifest: { ...owner.manifest, requires } });
    if (result.problems.length || !result.def) {
      owner.fills = owner.fills.filter((fill) => fill.plugin !== manifest.id);
      problems.push(...result.problems.map((one) => `${type} with what ${manifest.id} puts in it: ${one}`));
      continue;
    }
    // The item's API stays the one its own declaration asks for; the fill's actions run with their own.
    result.def.permissions = owner.decl.permissions || [];
    ITEM_TYPES[type] = { ...ITEM_TYPES[type], ...result.def };
  }
  if (problems.length) throw new Error(problems.join("\n"));
}

// Sources (`sources/*.json`): where a value comes from outside every item, by
// name -- { id, label?, type, each?, permissions?, script, refreshMs? }. What it
// gives is the function the plugin's scripts export as `sources[script]`,
// handed the API of the source's own permissions (and { t }); it may return a
// promise. An item never names a source: an app's layout links one into a
// property (`from: { source }`), and shell/sources keeps what it answered.
export const SOURCE_KEYS = new Set(["id", "label", "type", "each", "permissions", "script", "refreshMs"]);
function compileSources(manifest, modules, valueTypes, problems) {
  const out = new Map();
  const provided = new Set(manifest.provides?.sources || []);
  const known = (type) => typeof type === "string" && Boolean(valueTypes[type]);
  for (const { file, data } of manifest.declarations?.sources || []) {
    const at = (path, message) => problems.push(`${file}: ${path}: ${message}`);
    const { id, label, type, each, permissions = [], script, refreshMs } = data;
    for (const key of Object.keys(data)) if (!SOURCE_KEYS.has(key)) at(key, "unknown source field");
    const inNamespace = typeof id === "string" && (id.startsWith(`${manifest.id}.`) || Boolean(manifest.shell));
    if (!inNamespace || !provided.has(id) || out.has(id)) {
      at("id", "must be a unique source listed in provides.sources under this plugin's namespace");
      continue;
    }
    if (label !== undefined && (typeof label !== "string" || !label)) at("label", "must be a translation key");
    if (!known(type)) at("type", `"${type}" is not a known value type`);
    if (each !== undefined && !(each && typeof each === "object" && known(each.type))) at("each", "must be { type } of a known value type");
    else if (each !== undefined && listInList({ type, each }, valueTypes)) at("each", LIST_IN_LIST);
    if (!Array.isArray(permissions) || !permissions.every((one) => typeof one === "string" && (manifest.permissions || []).includes(one))) {
      at("permissions", "must name permissions the manifest declares");
    }
    if (refreshMs !== undefined && !(typeof refreshMs === "number" && refreshMs >= 0)) at("refreshMs", "must be a number of milliseconds");
    const found = modules.filter(({ module }) => module.sources && Object.hasOwn(module.sources, script));
    if (typeof script !== "string" || found.length !== 1 || typeof found[0].module.sources[script] !== "function") {
      at("script", `"${script}" must be exported once as sources["${script}"] (a function) by the plugin's scripts`);
      continue;
    }
    out.set(id, { label, type, ...(each ? { each } : {}), permissions, ...(refreshMs !== undefined ? { refreshMs } : {}), read: found[0].sandbox ? () => found[0].sandbox.read(script, { permissions }) : found[0].module.sources[script] });
  }
  for (const name of provided) if (!out.has(name)) problems.push(`provides.sources: "${name}" has no declaration in sources`);
  return out;
}
