/* What a block an item offers is filled in with (`api.apps.blocks`, run by `api.apps.runBlock`), and a value edited on a card
 * of its own: both know their controls only when they are drawn, from what is given then.
 *
 * `fieldcard`: a value on a card of its own, edited by the control its spec names (`spec`, else its type) -- the type's own
 *   card where that control draws one, else a card named `title` with the control in it, or (`row`) a row with no card. `port` is
 *   where the value stands: a value carried or linked there is what it holds, and while it follows a link it is only shown.
 *   `chosen` false: nothing is held yet -- a button that has a value of its type picked (a list with nothing to choose from
 *   starts empty). `onDiscard` lets go of it. `tools`, `sink` and `icon` are the card's.
 * `offeredblock`: the fields of one block (`app`, `block`) of an item connected to the one it is drawn for, as the item offers
 *   them now, over their values ({ <field>: value }). What the block works on (its `target`, a layer) is what its fields pick
 *   in. `made`: what it hands on ({ type, kind, value }), shown first. `port` is where the values stand. */

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const copyOf = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
// The layer itself, as a block picks it (layer.js LAYER_ROOT).
const ROOT = "@root";

const parts = ({ core, describe, controls, valueTypes }) => {
  const takes = (control, param) => Boolean(control) && core.paramNames(control).includes(param);
  // Whether a control draws a card of its own (it can let go of what it holds).
  const isCard = (control) => takes(control, "onDiscard");
  const typeDef = (type) => (typeof type === "string" && Object.hasOwn(valueTypes, type) ? valueTypes[type] : null);
  const typeLabel = (type) => (typeDef(type)?.label ? core.t(typeDef(type).label) : type);
  const blankOf = (type) => {
    const def = typeDef(type);
    return typeof def?.defaultValue === "function" ? def.defaultValue({ type }) : "";
  };
  return { takes, isCard, typeDef, typeLabel, blankOf, describe, controls };
};

// The list a value of a list type is edited with: the control a list of its elements names, else element by element.
const listControl = (spec, typeDef) => (spec.type === "list" && spec.each ? typeDef(spec.each.type)?.list?.defaultControl || "listof" : "");

function fieldCard(tools) {
  const { core } = tools;
  const { takes, isCard, typeDef, describe, controls } = parts(tools);
  const { NODES, t } = core;
  return (desc) => {
    const p = desc.params;
    const property = desc.property;
    const key = desc.key;
    const title = p.title || desc.label || "";
    const port = core.valuePort(desc);
    const { control: _own, ...declared } = property.params || {};
    const spec = isRecord(p.spec) && typeof p.spec.type === "string" ? p.spec : { ...declared, type: property.type };
    const locked = Boolean(desc.readonly || (port && core.portLink(port)));
    const set = (value) => property.set(copyOf(value));
    const place = (suffix = "", label = title) => ({ api: desc.api, key: `${key}${suffix}`, label });
    if (p.chosen === false) {
      const nothing = () => {
        try {
          return !desc.api.store.candidates(spec, { ...(port ? { for: port.item } : {}), suggest: true }).length;
        } catch (error) {
          return false;
        }
      };
      const pick = (anchor) => (spec.type === "list" && nothing()
        ? set([])
        : core.openValuePicker(describe({ ...spec, control: "preset", inner: "none", read: () => (spec.type === "list" ? [] : null), write: (_api, value) => set(value) }, place("-pick")), anchor, { once: true }));
      return locked ? [] : [NODES.control(`${key}-pick`, { control: "propertypick", label: t("mu.block.pickValue"), title, onPick: pick })];
    }
    const cardTools = Array.isArray(p.tools) ? p.tools : [];
    const list = p.onDiscard ? listControl(spec, typeDef) : "";
    const icon = p.icon || typeDef(spec.type === "list" ? spec.each?.type : spec.type)?.icon || "box";
    const held = (extra = {}, label = title) => describe(
      { ...spec, ...extra, ...(locked ? { readonly: true } : {}), read: () => property.get(), write: (_api, value) => set(value) },
      place("-value", label)
    );
    // A list whose control can be a card's body (a tag list's badges) is that alone on the list's card, which is its port.
    if (list && takes(controls[list], "inCard")) {
      const inner = NODES.control(`${key}-list`, { desc: held({ control: list, port, inCard: true }, "") });
      return [NODES.listCard(key, [inner], { title, tools: [...cardTools, ...(locked ? [] : [core.releaseTool(p.onDiscard, { key: "unpick" })])], icon, type: "list", port })];
    }
    if (list) return [NODES.control(key, { desc: held({ control: list, port, title, ...(locked ? {} : { onDiscard: p.onDiscard }) }) })];
    const value = held();
    // (What stands on the value's card stands on one after it, where the card is the control's own.)
    if (isCard(value.control)) {
      return [
        NODES.control(key, { desc: value, ...(port ? { port } : {}), ...(p.sink ? { sink: p.sink } : {}) }),
        ...(cardTools.length ? [NODES.card(`${key}-tools`, title, [], cardTools, { icon })] : []),
      ];
    }
    if (p.row) return [NODES.props(key, [value])];
    // Named by the card, the row by what the value is of.
    const row = held({}, desc.label || title);
    return [NODES.card(key, title, [NODES.props(`${key}-rows`, [row])], cardTools, { icon, ...(p.sink ? { sink: p.sink } : {}), ...(port ? { port } : {}) })];
  };
}

function offeredBlock(tools) {
  const { core } = tools;
  const { isCard, typeDef, typeLabel, blankOf, describe, controls } = parts(tools);
  const { NODES } = core;
  return (desc) => {
    const { app, block, made } = desc.params;
    const { api, key } = desc;
    const readonly = Boolean(desc.readonly);
    const port = core.valuePort(desc);
    let offered = null;
    try {
      offered = api.apps.blocks(app).find((one) => one.id === block) || null;
    } catch (error) {
      offered = null;
    }
    const argsOf = () => (isRecord(desc.property.get()) ? desc.property.get() : {});
    const setArgs = (more) => {
      if (!readonly) desc.property.set({ ...argsOf(), ...more });
    };
    // What the block works on (a layer, for a layer's blocks), as a property of its own: the fields that pick in it are drawn
    // from it. Where it is, as a property ID's place ({item, key, itemType}).
    const target = offered?.target ? describe({ ...offered.target.spec, read: () => offered.target.value }, { api, key: `${key}-target`, label: "" }).property : null;
    const within = offered?.target?.item ? { item: offered.target.item, key: offered.target.key, ...(offered.target.itemType ? { itemType: offered.target.itemType } : {}) } : null;
    const portOf = (address) => {
      try {
        return api.apps.port(address);
      } catch (error) {
        return null;
      }
    };
    // The node a field's property ID picks: a node of the target (its id), the target itself (ROOT), or -- where it picks a
    // variable that holds a property ID (a block's output) -- the node that variable points at now (what the block added at the
    // last run). "" where it picks nothing of the target. (A variable is followed even where it stands in the target itself: a
    // Variable Group's own layer holds the variables it is offered.)
    const nodeIdOf = (picked) => {
      let at = isRecord(picked) && Array.isArray(picked.path) ? picked : null;
      if (!at || !within) return "";
      const followed = portOf(at);
      if (followed && followed.holds !== undefined) at = isRecord(followed.holds) && Array.isArray(followed.holds.path) ? followed.holds : null;
      if (!at || at.item !== within.item || at.key !== within.key) return "";
      return at.path.length ? String(at.path[at.path.length - 1]) : ROOT;
    };
    // A variable that points at nothing yet (what a block before adds, known only when the blocks run): every way is offered,
    // and what goes there is chosen among every type the layer takes; the block says at the run whether it goes there.
    const byVariable = (picked) => isRecord(picked) && !nodeIdOf(picked) && portOf(picked)?.holds !== undefined;
    const picking = {
      nodes: target ? target.nodes() : [],
      ...(within ? { within } : {}),
    };
    const first = [];
    const rows = [];
    const cards = [];

    // What it hands on, before a run "—". Named by its kind: what it will point at (a list of pictures' property ID) is known
    // before it runs.
    if (isRecord(made) && typeDef(made.type)) {
      first.push(NODES.card(`${key}-made`, offered?.output?.label || core.t("mu.block.added"), [
        NODES.control(`${key}-made-value`, {
          desc: describe({ type: made.type, control: typeDef(made.type).defaultControl, readonly: true, ...picking, read: () => made.value ?? null }, { api, key: `${key}-output`, label: core.kindLabel(made.kind || made.type) }),
        }),
      ], [], { icon: typeDef(made.type).icon || "box" }));
    }

    // A value of a type that goes where `place` says (a node and how: below it, inside it; the node's own type when no how is
    // given), chosen among those types and their presets, then edited as its type is.
    const content = (name, shown, place) => {
      const args = argsOf();
      const entry = isRecord(args[name]) && typeof args[name].type === "string" && args[name].type ? args[name] : null;
      const node = place?.node ? nodeIdOf(args[place.node]) : "";
      const found = target && node && node !== ROOT ? target.find(node) : null;
      // The layer itself picked: its top level.
      const atRoot = node === ROOT;
      // Shown once the node it goes by is picked -- or, what is already chosen, while the node is one a variable points at only
      // when the blocks run (what a block before adds).
      const later = Boolean(place?.node && byVariable(args[place.node]));
      if (place?.node && !found && !atRoot && !entry && !later) return;
      if (!entry) {
        const how = place?.op ? (args[place.op] === "child" ? "child" : "sibling") : "sibling";
        const where = target ? target.placeAt(atRoot || later ? "" : node, atRoot || later ? "child" : how) : null;
        // Picked in the layer's own add screen (a child item), over a copy of the layer.
        if (where && (found || atRoot || later) && !readonly) {
          cards.push(NODES.control(`${key}-${name}`, {
            control: "layerentry",
            spec: offered.target.spec,
            nodes: target.nodes(),
            place: where,
            ...(place?.op ? {} : found ? { only: found.node.type } : {}),
            // Where the node is known only when the blocks run: every type the layer takes.
            ...(later ? { anywhere: true } : {}),
            onPick: (picked) => setArgs({ [name]: { type: picked.type, value: copyOf(picked.value) } }),
          }));
        }
        return;
      }
      const at = core.portAt(port, name);
      const { type } = entry;
      const now = () => {
        const held = argsOf()[name];
        return isRecord(held) && held.value !== undefined ? held.value : blankOf(type);
      };
      const held = (extra, suffix = "") => describe(
        { type, ...extra, ...(readonly ? { readonly: true } : {}), read: now, write: (_api, value) => setArgs({ [name]: { type, value } }) },
        { api, key: `${key}-${name}-${type}${suffix}`, label: typeLabel(type) }
      );
      // A type that says how it is edited as a whole -- a control its preview names for that, which draws nodes of its own (a
      // variable) -- is drawn so; one with fields (a group: its name) field by field where it is, the shell's rows, each a port
      // of its own; any other by its control.
      const preview = typeDef(type)?.preview;
      const whole = preview && (preview.edit || preview.control);
      const fields = () => (at ? core.fieldRows(core.portAt(at, "value"), { api, prefix: `${key}-${name}` }) : []);
      const inner = () => {
        if (whole && controls[whole]?.nestedNodes) return [NODES.control(`${key}-${name}-whole`, { control: whole, ...(at ? { port: at } : {}), desc: held({ control: whole }, "-whole") })];
        const of = fields();
        if (of.length) return [NODES.props(`${key}-${name}-fields`, of)];
        const one = held({});
        return [isCard(one.control) ? NODES.control(`${key}-${name}-value`, { desc: one }) : NODES.props(`${key}-${name}-value`, [one])];
      };
      // The card is the port of the value it holds (its type's kind): a value of that kind dropped or linked on it.
      cards.push(NODES.card(`${key}-${name}`, shown, inner(), readonly ? [] : [core.releaseTool(() => setArgs({ [name]: null }), { key: "unpick" })],
        { icon: typeDef(type)?.icon || "box", type, typeName: typeLabel(type), ...(at ? { port: at } : {}) }));
    };

    // The ways a node may be gone by (`ways` names the field that picks it): only those it takes. Null where there is nothing to
    // choose: no node picked, or the layer itself (into it). A variable known only when the blocks run: all of them.
    const waysOf = (spec) => {
      const picked = argsOf()[spec.ways];
      if (byVariable(picked)) return spec.options;
      const id = nodeIdOf(picked);
      const found = target && id && id !== ROOT ? target.find(id) : null;
      if (!found) return null;
      return spec.options.filter(({ value: how }) => {
        if (how === "child" && (!target.holds(found.node) || target.fixed(found.node.id))) return false;
        // Beside what is read-only only where what holds it is not.
        if (how === "sibling" && found.parent && target.fixed(found.parent.id)) return false;
        const place = target.placeAt(id, how);
        return target.typesAt(Number(place.depth) || 0, { room: true, parent: place.parent || "" }).length > 0;
      });
    };

    for (const [name, given] of Object.entries(offered?.fields || {})) {
      const { label, paste, place, ways, ...spec } = given;
      const shown = typeof label === "string" && label ? label : name;
      const place_ = { api, key: `${key}-${name}`, label: shown };
      const lock = readonly ? { readonly: true } : {};
      if (spec.type === "propertyid") {
        // A node of the target (or the target itself, `root`), as a property ID; or a variable that holds one (`variables`: a
        // block's output, what it added). Picked, the node's value is pasted into the field named by `paste`.
        rows.push(describe(
          {
            type: "propertyid", control: "propertyid", ...picking, ...lock,
            // The layer itself may be picked (into an empty layer), and what is read-only (to add beside it).
            ...(spec.root ? { root: true } : {}), ...(spec.fixed ? { fixed: true } : {}), ...(spec.variables ? { variables: true } : {}),
            read: () => (isRecord(argsOf()[name]) ? argsOf()[name] : null),
            write: (_api, picked) => {
              const id = nodeIdOf(picked);
              const found = target && id && id !== ROOT ? target.find(id) : null;
              setArgs({ [name]: picked || null, ...(paste ? { [paste]: found ? { type: found.node.type, value: copyOf(target.valueOf(id)) } : null } : {}) });
            },
          },
          place_
        ));
        continue;
      }
      if (spec.control === "layerentry") {
        content(name, shown, place);
        continue;
      }
      if (ways) {
        const options = waysOf({ ...spec, ways });
        if (!options) continue;
        spec.options = options;
        const held = argsOf()[name];
        const fits = (value) => options.some((one) => one.value === value);
        if (options.length && !fits(held !== undefined ? held : spec.default)) spec.default = options[0].value;
        // One held that the node no longer takes gives way to the first it does.
        if (held !== undefined && options.length && !fits(held) && !readonly) setTimeout(() => setArgs({ [name]: options[0].value }));
      }
      const one = describe(
        { ...spec, ...lock, read: () => (argsOf()[name] !== undefined ? argsOf()[name] : spec.default !== undefined ? spec.default : blankOf(spec.type)), write: (_api, value) => setArgs({ [name]: value }) },
        place_
      );
      if (isCard(one.control)) cards.push(NODES.control(`${key}-${name}`, { desc: one }));
      else rows.push(one);
    }
    return [...first, ...(rows.length ? [NODES.props(`${key}-rows`, rows)] : []), ...cards];
  };
}

export const nodes = { fieldcard: fieldCard, offeredblock: offeredBlock };
