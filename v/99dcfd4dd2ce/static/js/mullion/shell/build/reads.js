/* Which windows show what a plugin's sandbox answers, so that a new answer draws those again and no other.
 *
 * Something read is noted by its name as it is read (items' noteRead), as an item is by its id: the window being drawn then
 * holds the name, and whoever has another answer asks for a redraw of what read it (render refreshAll `{ reads }`).
 *   "<kind>|..."      one thing its sandbox answers (a tree, a derived value, a text of a type)
 *   "plugin|<id>"     anything at all of that plugin's sandbox: what it keeps itself may be shown in any of it
 *   "sandbox|<item>"  an item the sandbox read to make what it answered: drawn whole when that item is written to, since no
 *                     node of the window says it reads the item ("sandbox|*": the whole list of items)
 */
let count = 0;
/** A name nothing else has. */
export const newName = (kind) => `${kind}|${(count += 1)}`;

export const pluginName = (id) => `plugin|${id}`;

/**
 * `env`: { noteRead, readsDuring } (items) and `pluginReads()`, the names of the plugin and of those that may show what it
 * keeps (plugins.js). Without them (a Node test) nothing is noted.
 */
export function sandboxReads(env, id) {
  const note = (name, options) => env.noteRead?.(name, options);
  return {
    /** Something of this plugin's sandbox is read now: `name` where it has one, `shown` where it is read to be drawn (noteRead). */
    note(name = "", { shown = true } = {}) {
      note(pluginName(id));
      if (name) note(name, { shown });
    },
    /** What shows anything this plugin's sandbox draws or works out, and nothing of the plugins that use it. */
    own: pluginName(id),
    /** The names of everything that may show what the plugin keeps itself. */
    plugin: () => env.pluginReads?.() || [pluginName(id)],
    /**
     * What one place's sandbox reads of the items through its api: `ctx` goes with the calls of its job (plugins/sandboxguard.js
     * `reading`, `listed`); `asking()` as it is asked, `answered()` once it has answered; `note()` where the answer is read.
     * `answered()` says whether it read an item it had not read for the answer before: what shows it is drawn again then, the
     * same answer or not, or it would not know that it is to be drawn when that item changes.
     */
    tracked() {
      let kept = new Set();
      let before = kept;
      let seen = new Set();
      return {
        ctx: {
          reading(fn) {
            const [found, ids] = env.readsDuring ? env.readsDuring(fn) : [fn(), []];
            for (const one of ids) seen.add(one);
            return found;
          },
          listed: () => seen.add("*"),
        },
        asking() {
          for (const one of seen) kept.add(one);
          seen = new Set();
        },
        answered() {
          const more = [...seen].some((one) => !before.has(one));
          kept = before = new Set(seen);
          return more;
        },
        note() {
          for (const one of new Set([...kept, ...seen])) {
            note(one);
            if (!one.includes("|")) note(`sandbox|${one}`);
          }
        },
      };
    },
  };
}
