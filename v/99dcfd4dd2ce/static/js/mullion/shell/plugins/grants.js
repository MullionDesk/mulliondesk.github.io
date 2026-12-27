// What a plugin is handed under plugins:read and plugins:write (permissions hands it out).
import { STARTED, loadedPlugins, noticeOf } from "./plugins.js";
import { core, fetchJSON, noteRead } from "./deps.js";

// Why one did not load, in the language of the page: `said` where there are words for it, else its own error.
const reasonOf = ({ status, error, said }) => (said ? core.presentMessage(said) : !error ? "" : status === "failed" ? core.t("mu.plugin.notLoaded", { error }) : error);

// What a plugin calls itself in the language of the page (its keys <id>.plugin.name and .description), else as its manifest
// has it: also of one that is off, whose words are not among the page's.
function wordsOf(manifest) {
  const own = manifest.declarations?.translations?.data?.[core.language()] || {};
  const said = (key) => String(own[`${manifest.id}.plugin.${key}`] || manifest[key] || "").trim();
  return { name: said("name"), description: said("description") };
}

export const pluginsGrants = {
  // What the shell loaded from outside itself, including what refused to
  // load. Read-only: installing is not something an item gets to do.
  "plugins:read": () => ({
    list: () => {
      // Whether each is started is in it: a window that shows it is drawn again when one is (plugins.js drawStartedSoon).
      noteRead(STARTED);
      return loadedPlugins.map((entry) => ({
        id: entry.id,
        status: entry.status,
        error: reasonOf(entry),
        ...(entry.manifest ? wordsOf(entry.manifest) : { name: entry.id, description: "" }),
        version: entry.manifest ? entry.manifest.version : "",
        // The name of its license, the file that says whose work it carries (`notice` reads it), and whether it brings large files of data.
        license: entry.manifest?.license || "",
        notice: entry.manifest?.notice || "",
        data: Boolean(entry.manifest?.data?.length),
        permissions: entry.manifest ? entry.manifest.permissions : [],
        // The libraries of other plugins it takes in (manifest uses.libraries): run as its own code.
        libraries: entry.manifest ? entry.manifest.uses || [] : [],
        requires: entry.manifest ? entry.manifest.requires || [] : [],
        requiredBy: entry.manifest ? entry.manifest.requiredBy || [] : [],
        // Switched off by this profile, or off because a plugin it requires is.
        enabled: entry.status !== "disabled",
        // A module from outside the shell (modules/), not a plugin.
        module: Boolean(entry.manifest && entry.manifest.module),
        offBecause: entry.manifest && entry.manifest.off ? entry.manifest.off.because || [] : [],
        // Whether it is allowed from the start (one config.ALLOWED_PLUGINS names, or as it was got from the official repository):
        // it has what it asks for, but for what the person took away. Any other has what the person allowed. null: a module, or
        // one whose manifest was not read.
        allowed: entry.manifest && !entry.manifest.module ? Boolean(entry.manifest.allowed) : null,
        // The repository the launcher got it from ("" from a zip); null for one it did not put here.
        repository: entry.manifest?.repository ?? null,
        // Whether its sandbox is started (a sandbox is made when the plugin is first used, sandbox/lazy.js): null for one with no script.
        started: entry.sandboxes && entry.sandboxes.length ? entry.sandboxes.some((box) => box.started()) : null,
        // Of what it asks for: what it may use, and which are dangerous (asked for once more).
        granted: entry.manifest && !entry.manifest.module ? entry.manifest.granted || [] : null,
        dangerous: entry.manifest?.dangerous || [],
        // Of the dangerous, those with which the sandbox protects nothing.
        escapes: entry.manifest?.escapes || [],
        // The ComfyUI nodes, other than ComfyUI's own, the person allowed its graphs (modules/comfy/guard.js).
        nodes: entry.manifest?.nodes || [],
        // Its files changed since the person allowed it something: { granted, nodes } it had then (none now).
        changed: entry.manifest?.changed || null,
      }));
    },
    // The text of a plugin's notice, by "<plugin>/<file>" (in the launcher, which loads no plugins, the server knows which are).
    notice: (address) => noticeOf(String(address)),
  }),
  // Which plugins this profile uses. The shell loads plugins once, so a change is
  // taken up when the page is read again (the caller reloads it).
  "plugins:write": () => ({
    // {id, enabled, together}. Others that have to change with it, and `together` not
    // true: it rejects with `.conflict = {needs: "dependents" | "requirements", others: [{id, name}]}`
    // and nothing changed.
    setEnabled: async (id, enabled, together = false) => {
      try {
        return await fetchJSON("/api/plugins/enabled", { method: "POST", body: { id, enabled, together } });
      } catch (error) {
        if (error.status === 409 && error.body && error.body.needs) error.conflict = error.body;
        throw error;
      }
    },
    // The ComfyUI nodes a plugin may use besides ComfyUI's own: the whole list.
    setNodes: (id, nodes) => fetchJSON("/api/plugins/nodes", { method: "POST", body: { id, nodes } }),
    // What a plugin may use: {id, permissions, dangerous}. A dangerous one not allowed
    // before, and `dangerous` not true: it rejects with `.dangerous = [names]` and nothing changed.
    setGrants: async (id, permissions, dangerous = false) => {
      try {
        return await fetchJSON("/api/plugins/grants", { method: "POST", body: { id, permissions, dangerous } });
      } catch (error) {
        if (error.status === 409 && error.body && Array.isArray(error.body.dangerous)) {
          error.dangerous = error.body.dangerous;
          error.escapes = error.body.escapes || [];
        }
        throw error;
      }
    },
  }),
};
