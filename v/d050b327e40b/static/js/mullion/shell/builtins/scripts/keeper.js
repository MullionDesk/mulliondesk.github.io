/* The keeper -- a picture a run made, kept as a preset.
 *
 * A preview's own window for keeping what it shows: the picture, a name, and what to keep it as --
 * a plain picture, or whole, as the value the opener gave with it (an output card whose grip carries
 * a panorama gives the panorama). The preview opens it on a picture; saving closes it again.
 *
 * What opens it says (the screen's properties):
 *   src    the picture it was opened on
 *   kept   what to keep whole, a named value {name, kind, value}: `kind` the value type it is kept as
 *          and `value` that type's value, as it was when the keeper was opened. Its `image` (a picture's
 *          address) is made as big as the type takes and kept in it; its `name` is the one typed.
 *   note   what keeping it whole keeps (a translation key)
 *   shown  the picture shown while keeping it whole is chosen (where `src` is another, a depth map)
 */

let CORE = null;
let VALUE_TYPES = null;
export function initialize({ core, valueTypes }) {
  CORE = core;
  VALUE_TYPES = valueTypes;
}

// The run settings' picture box takes 4 MB; as base64, a third more.
const KEEP_IMAGE_CHARS = Math.floor((4 * 1024 * 1024 * 4) / 3);

// A picture as a data URL, whichever way it is held: kept pictures are an address and are fetched.
async function asDataUrl(src) {
  if (!src || src.startsWith("data:")) return src || "";
  const response = await fetch(src);
  if (!response.ok) throw new Error(`${response.status} ${src.slice(0, 80)}`);
  const blob = await response.blob();
  // A file on this disk is handed out as octet-stream; its kind is its name's (the address carries it).
  const found = CORE.locate(src);
  return CORE.blobToDataUrl(blob, found && found.name ? found.name : "");
}

// A picture no bigger than it has to be. One that already fits is kept as it is; one that does not is drawn
// again smaller, as a JPEG, until it does -- softer is better than refused.
async function fitImage(api, src, maxChars, inline = false) {
  return (await api.pictures.fit(src, { maxChars, sides: [1024, 768, 512, 384, 256], type: "image/jpeg", quality: 0.82, inline })) || "";
}

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// What the picture can be kept as: the value given to keep whole first, then a plain picture -- which any picture
// is, whatever else it is.
function look(kept, as) {
  const whole = isRecord(kept) && isRecord(kept.value) && VALUE_TYPES[kept.kind] ? kept : null;
  const kinds = [...new Set([whole && whole.kind, "image"].filter((one) => one && VALUE_TYPES[one]))];
  const chosen = kinds.includes(as) ? as : kinds[0];
  return { whole: whole && whole.kind === chosen ? whole : null, offered: whole ? whole.kind : "", kinds, chosen };
}

// As big as the type takes: a panorama is kept whole, where a plain picture is held to the picture box's size.
const roomFor = (type) => Math.max(KEEP_IMAGE_CHARS, Math.floor(((((VALUE_TYPES[type] || {}).defaults || {}).maxBytes || 0) * 4) / 3));

async function keptImage(api, src, type, inline = false) {
  const image = await fitImage(api, inline ? src : await asDataUrl(src), roomFor(type), inline);
  if (!image) throw new Error(CORE.t("mu.keeper.status.imageTooBig"));
  return image;
}

// Back to the preview it was opened from; a window of its own (an older layout) closes.
const leave = (api) => {
  if (!api.window.back()) api.window.close();
};

export const actions = {
  "core.keeper.save": {
    async run({ src, name, as, kept }, { api, status }) {
      const named = String(name || "").trim();
      if (!named) {
        status("mu.keeper.status.nameFirst");
        return {};
      }
      const { whole, chosen } = look(kept, as);
      try {
        let value;
        if (whole) {
          value = { ...whole.value };
          // `inline`: kept in the value as the picture itself, not as the address it has now.
          if (typeof value.image === "string" && value.image) value.image = await keptImage(api, value.image, chosen, true);
          if (Object.hasOwn(value, "name")) value.name = named;
        } else {
          value = await keptImage(api, src, chosen);
        }
        await api.store.save({ type: chosen, name: named, value });
        status("mu.keeper.status.kept", { name: named });
        leave(api);
        return { src: "" };
      } catch (error) {
        status("mu.keeper.status.failed", { error: error.message || String(error) });
        return {};
      }
    },
  },
  "core.keeper.cancel": {
    async run(_inputs, { api }) {
      leave(api);
      return { src: "" };
    },
  },
};

// The screen of the keeper: what is drawn is the picture, the name and what to keep it as, or -- with nothing
// to keep -- a line that says so.
export const screens = {
  "keeper": (api) => {
    const { NODES, t } = api.core;
    const { describe } = api;
    return {
      body(screen) {
        const p = screen.props;
        const src = String(p.src || "");
        if (!src) return [NODES.section("empty", "", [], { empty: t("mu.keeper.value.nothingToKeep") })];
        const { whole, offered, kinds, chosen } = look(p.kept, p.as);
        const typeLabel = (type) => t(VALUE_TYPES[type].label || type);
        const itemId = screen.item.id;
        const as = describe(
          {
            type: "enum",
            options: kinds.map((value) => ({ value, label: typeLabel(value) })),
            // What is kept when it is kept whole, said by the choice it is about.
            ...(chosen === offered && p.note ? { hint: String(p.note) } : {}),
            read: () => chosen,
            write: (_api, value) => screen.set("as", value),
          },
          { api: screen.api, key: `${itemId}-as-${kinds.join(",")}`, label: t("mu.keeper.prop.keepAs") }
        );
        const name = describe(
          { type: "string", read: () => String(p.name || ""), write: (_api, value) => screen.set("name", value) },
          { api: screen.api, key: `${itemId}-name`, label: t("mu.keeper.prop.keepName") }
        );
        // Kept whole, what is kept is the value given, not the picture the keeper was opened on: its own
        // picture is shown (the first the run made -- a depth item's panorama, not its depth map), which the
        // one that opened the keeper said the address of.
        const shown = whole && p.shown ? String(p.shown) : src;
        return [
          NODES.section("picture", "", [NODES.control("picture", { control: "imagestage", images: [shown], showSize: false })]),
          NODES.props("fields", [name, as]),
          NODES.actions("actions", [
            { key: "save", verb: "save", title: t("mu.keeper.action.keep"), run: () => screen.run("save") },
            { key: "cancel", verb: "cancel", title: t("mu.keeper.action.cancelKeep"), run: () => screen.run("cancel") },
          ]),
        ];
      },
    };
  },
};
