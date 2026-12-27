/* gallery: moved from shell/controls (BUILT_IN) as it was; plugins/docsviewer/docs/core-controls-inventory.md.
 * A set of actions to choose from, as icon tiles or as rows. The items are
 * the same either way -- {key, label, icon, image, title, run, active, tint, lit} -- so the layout
 * is a presentation choice and belongs to whoever placed the control. An item with an `image` (a
 * preset's thumbnail) shows it where its icon would be.
 */

// What of the shell it draws with, taken from the core it is handed (shell/builtins/module.json: deps).
let ICONS, diffChildren, look;

function gallery({ core }) {
  ({ ICONS, diffChildren, look } = core);
  const hooks = {
    render(desc) {
      const el = document.createElement("div");
      el.className = "mu-gallery";
      hooks.update(el, desc);
      return el;
    },
    update(el, desc) {
      const list = desc.params.layout === "list";
      el.classList.toggle("is-list", list);
      el.classList.toggle("is-grid", !list);
      diffChildren(el, desc.params.items || [], (spec) => spec.key, {
        create: () => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "mu-tile";
          button.append(
            Object.assign(document.createElement("i"), { className: "bi" }),
            Object.assign(document.createElement("span"), { className: "mu-tile-label" })
          );
          return button;
        },
        update: (button, spec) => {
          let mark = button.firstElementChild;
          if (Boolean(spec.image) !== (mark.tagName === "IMG")) {
            const next = spec.image
              ? Object.assign(document.createElement("img"), { className: "mu-tile-image", alt: "", loading: "lazy", draggable: false })
              : Object.assign(document.createElement("i"), { className: "bi" });
            mark.replaceWith(next);
            mark = next;
          }
          if (spec.image) {
            if (mark.getAttribute("src") !== spec.image) mark.setAttribute("src", spec.image);
          } else {
            const icon = `bi bi-${ICONS[spec.icon] || spec.icon || ICONS.value}`;
            if (mark.className !== icon) mark.className = icon;
          }
          button.classList.toggle("has-image", Boolean(spec.image));
          const label = button.lastElementChild;
          if (label.textContent !== spec.label) label.textContent = spec.label;
          button.title = spec.title || spec.label || "";
          // Which one is in effect now, where there is such a thing -- the
          // template an item has loaded, say.
          button.classList.toggle("is-active", Boolean(spec.active));
          button.setAttribute("aria-pressed", String(Boolean(spec.active)));
          // A colour of its own, for what has one -- an app wears its
          // theme colour on its tile.
          const tint = typeof spec.tint === "string" ? spec.tint : "";
          button.classList.toggle("has-tint", Boolean(tint));
          button.classList.toggle("is-lit", Boolean(tint) && Boolean(spec.lit));
          if (tint) {
            look.set(button, { "--tile-tint": tint });
          } else {
            look.set(button, { "--tile-tint": null });
          }
          // Replaced rather than added: body() hands over a fresh closure
          // each pass, the same rule applyButton follows.
          button.onclick = (event) => {
            event.stopPropagation();
            spec.run();
          };
        },
      });
    },
  };
  return hooks;
}

export const controls = { gallery };
