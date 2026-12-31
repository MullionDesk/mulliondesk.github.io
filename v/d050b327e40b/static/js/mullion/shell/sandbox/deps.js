/* What sandbox uses of other modules, handed in by setup (index.js). */
// render's: given a sandbox frame's document, { post(message, transfer), remove(), isPicture(value) } once it has loaded.
export let frame;
// registry's: what a run reaches with its permissions (the functions they mark for the sandbox).
export let sandboxGrant;
// registry's: whether a permission is there (not absent), for api.available in the worker.
export let permissionThere;

export function connect(slots, registry) {
  ({ frame } = slots);
  ({ sandboxGrant, permissionThere } = registry);
}
