/* Presets: every saved value in one list, searched by name and tag and filtered by
 * value type and category tag; the one picked is shown beside it (a Preview linked
 * to it), carried off by its grip, and opened to be edited. */

let CORE = null;
let GROUPING = null;
export function initialize({ core, grouping }) {
  CORE = core;
  GROUPING = grouping;
}

// The one value type each list is narrowed to ("" while it shows several): what
// the new button makes a preset of.
const only = new Map();

// Not what is kept on its own (a run history entry): it is made by running, not filed as a preset.
const typesOf = (api) => api.props.types().filter((type) => type.storable && type.listed);
const lower = (value) => String(value ?? "").toLowerCase();

// The kind a value of this type is carried as: the one a preset of it stands
// for, else the one its port carries, else what it is made of.
function kindOf(type) {
  const def = CORE.presetTypeDef(type) || {};
  if (def.stash || def.port) return def.stash || def.port;
  const made = ["boolean", "number", "image"].find((base) => CORE.derivesFrom(type, base));
  return made || (CORE.derivesFrom(type, "string") ? "text" : "value");
}

function pictureOf(row) {
  if (row.thumbnail) return row.thumbnail;
  const kind = kindOf(row.type);
  if (kind === "image") return typeof row.value === "string" ? row.value : "";
  return kind === "list:picture" || kind === "list:keyframe" ? CORE.imageSrcsOf(row.value)[0] || "" : "";
}

// The picked preset, while it is still there.
function picked(api, item) {
  const id = String(item?.props?.picked ?? "");
  return id ? api.store.value(Number(id)) : null;
}

export const derived = {
  "core.presetlist.results": (api, item, { t, view }) => {
    const known = new Map(typesOf(api).map((type) => [type.name, type]));
    const all = api.store
      .saved()
      .filter((row) => known.has(row.type))
      .map((row) => ({ row, groups: GROUPING.groupsOf(row.type, row) }));

    const off = view.off || {};
    const typesOff = new Set((off.type || []).map(String));
    const tagsOff = new Set((off.tag || []).map(String));
    const shownTypes = [...new Set(all.map(({ row }) => row.type))].filter((name) => !typesOff.has(name));
    only.set(item?.id, shownTypes.length === 1 ? shownTypes[0] : "");

    const words = lower(view.query).trim();
    const found = all
      .filter(({ row, groups }) =>
        !typesOff.has(row.type) &&
        groups.some((group) => !tagsOff.has(group)) &&
        (!words || [row.name, ...(row.tags || [])].some((text) => lower(text).includes(words))))
      .sort((a, b) => a.row.name.localeCompare(b.row.name));

    // The value types there are presets of, the most kept first.
    const counts = new Map();
    all.forEach(({ row }) => counts.set(row.type, (counts.get(row.type) || 0) + 1));
    const typeChoices = [...counts.keys()]
      .map((name) => known.get(name))
      .sort((a, b) => counts.get(b.name) - counts.get(a.name) || a.label.localeCompare(b.label))
      .map((type) => ({ value: type.name, label: `${type.label} (${counts.get(type.name)})` }));
    const tags = [...new Set(all.flatMap(({ groups }) => groups))].sort((a, b) => (!a) - (!b) || a.localeCompare(b));

    const pages = Math.max(1, Math.ceil(found.length / view.size));
    const page = Math.min(Math.max(1, Number(view.page) || 1), pages);
    // Kept by the list as { id, value }: each named by its row in the library.
    const rows = found.slice((page - 1) * view.size, page * view.size).map(({ row }) => ({
      id: String(row.id),
      value: {
        id: String(row.id),
        primary: row.name,
        icon: CORE.presetTypeDef(row.type)?.icon || "preset",
        secondary: [known.get(row.type).label, ...(row.tags || [])].join(" · "),
        image: pictureOf(row),
      },
    }));
    return {
      total: found.length,
      rows,
      choices: { type: typeChoices, tag: tags.map((id) => ({ value: id, label: id || t("mu.value.ungrouped") })) },
    };
  },
  "core.presetlist.hasPicked": (api, item) => Boolean(picked(api, item)),
  "core.presetlist.pickedName": (api, item) => picked(api, item)?.name || "",
  // What the grip carries and the Preview shows: a copy, as its kind. With none
  // picked an empty text: a value of no kind is not one the app's link to its
  // Preview can be made to.
  "core.presetlist.pickedValue": (api, item) => {
    const row = picked(api, item);
    return row ? { kind: kindOf(row.type), value: JSON.parse(JSON.stringify(row.value)) } : { kind: "text", value: "" };
  },
};

export const actions = {
  "core.presetlist.edit": {
    async run({ id }, { api }) {
      const row = api.store.value(Number(id));
      if (row) api.window.openScreen("presetmaker", { type: row.type, from: String(row.id) });
      return {};
    },
  },
  // Of the one type the list is narrowed to, its editor; else the creator, which
  // takes the type of what is carried to it.
  "core.presetlist.create": {
    async run(_inputs, { api, itemId }) {
      const type = only.get(itemId);
      const def = type ? CORE.presetTypeDef(type) : null;
      if (def && def.presetNew !== false) api.window.openScreen("presetmaker", { type });
      else api.window.openScreen("presetcreate");
      return {};
    },
  },
};
