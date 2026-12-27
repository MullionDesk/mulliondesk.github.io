/* What this module uses of other modules, handed in by setup (index.js). */
export let ACTIONS;
export let apiProblem;
export let CONTROLS;
export let LIVE_PROVIDERS;
export let ITEM_TYPES;
export let PERMISSIONS;
export let SKINS;
export let VALUE_TYPES;
export let bindSpec;
export let buildPlugin;
export let buildSideCard;
export let cardFrame;
export let partGrip;
export let partButton;
export let partEmpty;
export let partSlider;
export let partPager;
export let paintPager;
export let cardBar;
export let cardBarRow;
export let cardPortOf;
export let controlCardHead;
export let core;
// What each shell module that holds declarations hands their scripts as `core`, by module.
export let shellCores;
export let describe;
export let describeProperty;
export let groupingOf;
export let groupsIn;
export let groupsOf;
export let tagsIn;
export let paramNames;
export let propertyGroupOf;
export let registerAction;
export let registerApp;
export let registerControl;
export let registerLiveProvider;
export let registerItemType;
export let registerPermission;
export let registerAbsentPermission;
export let registerSkin;
export let registerSource;
export let SOURCES;
export let registerTranslations;
export let registerAppSetting;
export let registerService;
export let registerValueType;
export let setRegistrationSource;
export let syncCardHead;
export let unexplainedControls;

export let backend;
export let fetchJSON;
// items': a read noted for the window being drawn; build's: the name a plugin's answers are read under.
export let noteRead;
export let pluginName;
// media's: what a file name says it is, and the address the server hands a file on this PC out at.
export let mediaOfName;
export let diskAddress;
export let isMadeAddress;
export let runTask;
export let startTask;
// A plugin file that is text (a text asset, plugins.js `assets`): asked for when it is used.
export let fetchFile;
export let grantApi;
export let qs;
export let hasService;
export let permissionNeeds;
// Whether a permission is registered, given or absent (an optional service: plugin-guide.md 10.1).
export let permissionKnown;
// sandbox's: a plugin's script loaded in a sandbox of its own, started when it is used, and what is remembered of its load.
export let lazySandbox;
export let sandboxMemory;
export let sandboxVersion;

export function connect(apis) {
  ({ backend, fetchJSON, qs, hasService, fetch: fetchFile, runTask, startTask } = apis.server);
  ({ mediaOfName, diskAddress, isMadeAddress } = apis.media);
  ({ grantApi, permissionNeeds, permissionKnown } = apis.registry);
  ({ lazySandbox, sandboxMemory, sandboxVersion } = apis.sandbox);
  ({ registerTranslations } = apis.i18n);
  ({ registerAppSetting } = apis.apps);
  ({ registerService } = apis.build);
  // Every module's surface in one, for what the shell does for a plugin; the declarations of a shell
  // module are handed a part of it (shellCores).
  // render's parts for plugins are one of its api names (module.json members): in core by their own names.
  core = Object.assign({}, ...Object.values(apis), apis.render.pluginParts);
  // A port's label is a message (ports' portLabel): a plugin is handed it said.
  const said = (found) => found && found.label !== undefined ? { ...found, label: apis.presentation.presentMessage(found.label) } : found;
  core.portLink = (port) => said(apis.ports.portLink(port));
  // What items and mount tell the person are messages too: a property's name, what a run says.
  core.itemProperties = (item, api) => apis.items.itemProperties(item, api).map(said);
  core.runText = (itemId, service) => apis.presentation.presentMessage(apis.mount.runText(itemId, service));
  core.portInfo = (port) => said(apis.ports.portInfo(port));
  // The rows of a value's fields, named in the screen's words.
  core.fieldRows = (port, options = {}) => apis.ports.fieldRows(port, { t: apis.i18n.t, ...options });
  // The declarations of a shell module are handed the names it gives as `<module>Core`, as a plugin would take them; what is
  // no other module's, as it gives it.
  const theirs = {
    builtins: apis.builtins.builtinsCore, manager: apis.manager.managerCore, about: apis.about.aboutCore, filemanager: apis.filemanager.filemanagerCore,
    applist: apis.applist.applistCore, sashlist: apis.sashlist.sashlistCore, hotkeylist: apis.hotkeylist.hotkeylistCore, services: apis.services.servicesCore,
    tutorial: apis.tutorial.tutorialCore,
  };
  shellCores = Object.fromEntries(Object.entries(theirs).map(([module, names]) => [module, Object.freeze(Object.fromEntries(Object.entries(names()).map(([name, own]) => [name, core[name] === undefined ? own : core[name]])))]));
  ({ ACTIONS, CONTROLS, LIVE_PROVIDERS, ITEM_TYPES, PERMISSIONS, SKINS, VALUE_TYPES, bindSpec, describe, describeProperty, paramNames, registerAction, registerApp, registerControl, registerLiveProvider, registerItemType, registerPermission, registerAbsentPermission, registerSkin, registerSource, SOURCES, registerValueType, setRegistrationSource, unexplainedControls } = apis.registry);
  ({ buildSideCard, cardBar, cardBarRow, cardPortOf, syncCardHead, cardFrame, partGrip, partButton, partEmpty, partSlider, partPager, paintPager } = apis.render);
  ({ buildCardHead: controlCardHead } = apis.render);
  ({ groupingOf, groupsIn, groupsOf, tagsIn, groupOf: propertyGroupOf } = apis.properties);
  ({ apiProblem, buildPlugin, pluginName } = apis.build);
  ({ noteRead } = apis.items);
}
