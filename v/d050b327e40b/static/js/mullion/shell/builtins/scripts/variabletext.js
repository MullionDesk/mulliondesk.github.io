/* A text with variables in it: the shell's text card with each variable drawn as a badge (control `variabletext`), and the
 * value that holds such a text whole (type `variabletext`, { text, embeds }). textruns.js says how a text holds them.
 *
 * What is typed is taken back here, at every key: the text shown is the stored text with each run given its variable's
 * name (`display`), and what the field then holds is read back into the text and the list of variables in it (`store`), so
 * a badge cut or copied is a variable removed or copied. What the variables are is told by whoever places the card, as data
 * (it may be worked out in a plugin's sandbox, a beat later):
 *
 *   value      the text, with `embeds` the list of variables in it (written back when it changes) -- or both in one value
 *              ({ text, embeds }), which can also be read as what it comes to (a toggle in the card's bar)
 *   variables  { names: { <var>: name }, embeds: { <id>: { title, text } } } -- what each variable is called in its badge,
 *              and of each one in the text what a click on it tells: where it comes from and what it is now, as the text has
 *              it written. A variable it does not name is called by the last part of its own key ("now:date", date), or as
 *              its type says (`names` of the type's defaults: { <var>: translation key }).
 */

import { HANDLE, expand, fill, reconcile, runsOf, toCompactOffset } from "./textruns.js";

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const varOf = (embed) => String((isRecord(embed?.value) && embed.value.var) || "");

// What a variable is called, by the id of its entry (null: the text has no such entry).
const labels = (embeds, names, said) => (id) => {
  const embed = embeds.find((one) => one?.id === id);
  if (!embed) return null;
  const name = varOf(embed);
  return names[name] ?? said[name] ?? (name.split(":").slice(1).join(":") || name);
};
const listOf = (value) => (Array.isArray(value) ? value : []);

export const textmarks = {
  variabletext: ({ core }) => {
    const heldBy = (desc) => {
      const whole = isRecord(desc.value);
      const embeds = listOf(whole ? desc.value.embeds : desc.params.embeds);
      const variables = isRecord(desc.params.variables) ? desc.params.variables : {};
      const words = Object.fromEntries(Object.entries(desc.property?.params?.names || {}).map(([name, key]) => [name, core.t(key)]));
      return {
        whole,
        text: String((whole ? desc.value.text : desc.value) ?? ""),
        embeds,
        labelOf: labels(embeds, isRecord(variables.names) ? variables.names : {}, words),
        said: isRecord(variables.embeds) ? variables.embeds : {},
      };
    };
    const written = (desc) => {
      const { text, said } = heldBy(desc);
      return fill(text, (id) => said[id]?.text);
    };
    return {
      display: (desc) => {
        const { text, labelOf } = heldBy(desc);
        return expand(text, labelOf);
      },
      store(display, desc) {
        const { whole, embeds, labelOf } = heldBy(desc);
        const next = reconcile(display, embeds, labelOf);
        if (whole) return { ...desc.value, ...next };
        if (JSON.stringify(next.embeds) !== JSON.stringify(embeds) && desc.set) desc.set("embeds", next.embeds);
        return next.text;
      },
      // A badge from the run's first character to its last; its handle is the handle character in it.
      marks(display, desc) {
        const { labelOf, said } = heldBy(desc);
        return runsOf(display).map((run) => {
          // The badge starts at its handle: the space before it is the gap to what precedes it.
          const at = run.from + display.slice(run.from, run.to).indexOf(HANDLE);
          const label = run.label.slice(run.label.indexOf(HANDLE) + HANDLE.length).replace(/[\u00a0\u2002]+$/, "").replace(/\u00a0/g, " ");
          const info = said[run.id] || { title: labelOf(run.id) || "", text: "" };
          return { from: at, to: run.to, grip: [at, at + HANDLE.length], atom: [run.from, run.to], badge: true, label, info };
        });
      },
      copy: written,
      preview: (desc) => (isRecord(desc.value) ? written(desc) : null),
      stored: toCompactOffset,
    };
  },
};

export const types = {
  variabletext: ({ core }) => ({
    // Read as a text away from the item that fills it: each variable by its name, in braces (left out of a text alone, which
    // has no list to name it by).
    format(value, params) {
      const embeds = listOf(value?.embeds);
      const labelOf = labels(embeds, {}, Object.fromEntries(Object.entries(params?.names || {}).map(([name, key]) => [name, core.t(key)])));
      return fill(isRecord(value) ? value.text : value, (id) => {
        const label = labelOf(id);
        return label === null ? "" : `{${label || "?"}}`;
      });
    },
    // What a text card writes when its text is set from outside (find and replace): the text alone.
    methods: {
      setText: (p, text) => p.set({ ...p.get(), text: String(text ?? "") }),
    },
  }),
};
