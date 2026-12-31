// Window facts are measured by frames; convert them to translated descriptors here.
export function windowPropertyInfo(w, t) {
  if (!w) return [];
  const field = (key, type, value) => ({ key, label: t(`mu.winprop.${key}`), type, params: {}, value, readonly: true });
  return [
    field("id", "string", w.id),
    field("item", "string", w.itemId),
    field("itemPath", "string", w.itemPath.join(" › ")),
    field("path", "string", w.path),
    field("depth", "number", w.depth),
    field("parent", "string", w.parent),
    field("group", "string", w.group || t("mu.value.dash")),
    field("newItem", "string", w.newItem),
    field("sibling", "string", w.sibling),
    field("share", "percent", w.share),
    field("size", "string", `${w.width} × ${w.height}`),
    field("mode", "string", w.mode),
    field("focused", "boolean", w.focused),
  ];
}

export function frameMessage(kind, params, t) {
  if (kind === "resize") return t(params.direction === "row" ? "mu.win.resizeRow" : "mu.win.resizeCol");
  if (kind === "settings") return t("mu.win.settings");
  if (kind === "detail") return t("mu.win.detail");
  if (kind === "full") return t("mu.win.full");
  if (kind === "removeBay") return t("mu.bay.confirmRemove", { name: params.name, n: params.count });
  throw new Error(`unknown frame message: ${kind}`);
}

// Registry uses shown in the value type's details: who uses each value type, found in one walk of the
// registry and kept while it stays as it is (a listing of every type asks for each type's users, and the
// walk per type was most of what a preset list's drawing cost).
let usersOf = null;
export function propertyUsers(typeName, itemTypes, appSettings) {
  const signature = `${Object.keys(itemTypes).length}|${Object.keys(appSettings).length}`;
  if (!usersOf || usersOf.itemTypes !== itemTypes || usersOf.appSettings !== appSettings || usersOf.signature !== signature) {
    const index = new Map();
    const add = (type, user) => {
      if (!index.has(type)) index.set(type, []);
      index.get(type).push(user);
    };
    for (const [name, def] of Object.entries(itemTypes)) {
      for (const [key, spec] of Object.entries(def.properties || {})) add(spec.type, `${name}.${key}`);
    }
    for (const [key, spec] of Object.entries(appSettings)) add(spec.type, `app.${key}`);
    usersOf = { itemTypes, appSettings, signature, index };
  }
  return [...(usersOf.index.get(typeName) || [])];
}
