/* Mullion -- the startup gate.
 *
 * Everything that registers -- the core's own types and every plugin's -- has
 * to match the current spec before the shell opens a layout. If anything does
 * not (a plugin that did not load, that lists what it did not register, that
 * declares a type the registry cannot hold together), the shell does not
 * start: it shows what is wrong, in the shell's own look, and opens and
 * writes nothing, so a layout it could not have read faithfully is never
 * saved back as something else.
 *
 * This decides; the page that says it is the screen's (view.showProblemPage),
 * the same page the server shows when it cannot open the data
 * (backend/problems.py).
 */

import { bodyProblems } from "./deps.js";
import { carryProblems, registryProblems } from "./deps.js";
import { CONTRACT, backend, fetchJSON, navigator, settings } from "./deps.js";

// One read the server failed, as what stops the start: which route, and what the server answered.
function failedRead(source, error) {
  const said = error.body?.error;
  return { source, kind: "server", message: said ? `${error.status} ${said}` : String(error.message || error) };
}

// What the server failed to give (5xx) of the reads after the profile's, as what stops the start:
// `failed` is [route, error] of each that did not come back. Opened without the saved values (a person's
// own apps and presets) or the plugins, the screen would be an emptied one, and saved as such. Any other
// failure, and any without a server, is not the server's answer: the start goes on as it does.
export function serverProblems(failed) {
  if (backend() !== "server") return [];
  return failed.filter(([, error]) => error?.status >= 500).map(([source, error]) => failedRead(source, error));
}

// Why the server's profile (settings, the layout in it) cannot be read, as what stops the start; [] when
// it is here, or without a server. theme-boot.js leaves none when the server failed (5xx), so it is asked
// for once more; opened without it, the first layout would be shown and saved over the one the server keeps.
export async function profileProblems() {
  if (backend() !== "server" || Object.keys(settings.cache).length) return [];
  try {
    await settings.refresh();
    return [];
  } catch (error) {
    // The page that says so is in the browser's language: the profile's is not known.
    settings.cache = { language: /^ja\b/i.test(navigator?.language || "") ? "ja" : "en" };
    return [failedRead("GET /api/settings", error)];
  }
}

// Why this page and the server do not belong together, as what stops the start: the server answers another
// major of the backend contract, a lower minor than the page's, or none (one started before the contract had
// a version); or it failed to say (5xx). [] without a server, where the page answers itself. Never rejects:
// boot asks early, and looks at the answer before it opens anything.
export async function contractProblems() {
  if (backend() !== "server") return [];
  const source = "GET /api/about";
  let given;
  try {
    given = (await fetchJSON("/api/about", { cache: "no-store" })).contract;
  } catch (error) {
    if (error.status >= 500) return [failedRead(source, error)];
    // No such route is a server that says no version. Any other failure says nothing about it.
    if (error.status !== 404) return [];
  }
  const [major, minor] = CONTRACT.split(".").map(Number);
  const [theirs, has] = String(given ?? "").split(".").map(Number);
  if (theirs === major && has >= minor) return [];
  return [{ source, kind: "contract", message: `server ${given ?? "-"} / page ${CONTRACT}`, said: { key: "mu.startup.versions", args: { server: given ?? "-", page: CONTRACT } } }];
}

// Every reason not to start: plugins that are not loaded, and what the
// registry found wrong with what is.
export function startupProblems(plugins) {
  const out = [];
  for (const one of plugins) {
    // Off in this profile is a choice, not a failure; one that needs the
    // server where there is none is said once at start (boot.js), not a stop.
    if (one.status !== "loaded" && one.status !== "disabled" && one.status !== "unavailable") out.push({ source: one.id, kind: one.status, message: one.error || one.status, ...(one.said ? { said: one.said } : {}) });
  }
  for (const one of [...registryProblems(), ...carryProblems()]) out.push({ source: one.source, kind: "spec", message: one.message });
  // Only once the registry holds together: a body is built from what it holds.
  if (!out.length) for (const one of bodyProblems()) out.push({ source: one.source, kind: "spec", message: one.message });
  return out;
}
