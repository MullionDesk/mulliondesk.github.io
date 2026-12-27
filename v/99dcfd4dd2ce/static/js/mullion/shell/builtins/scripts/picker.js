/* picker: moved from shell/controls (BUILT_IN) as it was; plugins/docsviewer/docs/core-controls-inventory.md.
 * Selecting from a list is an edit like any other: the chosen id goes
 * through the property's set(), not straight into props.
 * A list to choose one from. Always in a card -- a list is a card, like every
 * other list control (see listCard) -- so it folds, has the grip of one, and
 * is not a bare run of rows among a window's properties.
 */

// What of the shell it draws with, taken from the core it is handed (shell/builtins/module.json: deps).
let diffChildren, listCard;

// The place before a row's name: its picture, else (where every row is to show something) the mark of what the
// row is. A picture whose file is gone counts as none, and is not asked for again.
function pictureSlot() {
  const slot = Object.assign(document.createElement("span"), { className: "mu-list-picture" });
  const image = Object.assign(document.createElement("img"), { alt: "", loading: "lazy" });
  const mark = document.createElement("i");
  image.addEventListener("error", () => {
    slot.dataset.gone = image.getAttribute("src") || "";
    showPicture(slot, "");
  });
  slot.append(image, mark);
  return slot;
}

function showPicture(slot, src) {
  const [image, mark] = slot.children;
  if (!src) image.removeAttribute("src");
  else if (image.getAttribute("src") !== src) image.setAttribute("src", src);
  image.hidden = !src;
  mark.hidden = Boolean(src);
  slot.classList.toggle("is-empty", !src);
}

function picker({ core }) {
  ({ diffChildren, listCard } = core);
  const { ICONS } = core;
  const hooks = {
    cardName: (desc) => (desc && desc.params && desc.params.bare ? "bare" : ""),
    render(desc, onChange) {
      const list = document.createElement("div");
      list.className = "mu-list mu-arrow-nav";
      // Focused by the keys as its rows are (a list card in pages gives it back after turning one).
      list.tabIndex = -1;
      // The up and down arrow keys choose the row above or below the one pressed (else the one chosen), as a
      // press would; the list card's left and right turn its pages.
      list.addEventListener("keydown", (event) => {
        if ((event.key !== "ArrowUp" && event.key !== "ArrowDown") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const rows = [...list.children].filter((one) => one.classList.contains("mu-list-row"));
        if (!rows.length) return;
        event.preventDefault();
        event.stopPropagation();
        const down = event.key === "ArrowDown";
        const focused = rows.indexOf(document.activeElement);
        const from = focused >= 0 ? focused : rows.findIndex((one) => one.classList.contains("is-selected"));
        const to = from < 0 ? (down ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, from + (down ? 1 : -1)));
        const row = rows[to];
        row.focus();
        if (!row.classList.contains("is-selected")) list.__onChange(row.dataset.nodeKey);
      });
      const wrap = desc.params.bare ? Object.assign(list, { __list: list }) : listCard(list, { key: `picker:${desc.place || desc.key || ""}` });
      wrap.__onChange = onChange;
      hooks.update(wrap, desc);
      return wrap;
    },
    update(wrap, desc) {
      const el = wrap.__list;
      el.__onChange = wrap.__onChange;
      // Entries kept as { id, value } are read as the value with the list's id.
      const entries = (desc.params.entries || []).map((one) =>
        one && typeof one === "object" && Object.hasOwn(one, "value") && Object.keys(one).length === 2 && one.value && typeof one.value === "object" ? { ...one.value, id: one.id } : one
      );
      if (!entries.length) {
        el.replaceChildren();
        return;
      }
      // Pictures before the names, where any entry has one: every row keeps the place, so the names stand in a line.
      // `pictures`: every row has one, a stand-in where the entry has none.
      el.classList.toggle("has-placeholders", Boolean(desc.params.pictures));
      el.classList.toggle("has-pictures", Boolean(desc.params.pictures) || entries.some((entry) => entry.image));
      diffChildren(el, entries, (entry) => entry.id, {
        create: () => {
          const row = document.createElement("button");
          row.type = "button";
          row.className = "mu-list-row";
          row.append(
            pictureSlot(),
            Object.assign(document.createElement("span"), { className: "mu-list-primary" }),
            Object.assign(document.createElement("span"), { className: "mu-list-secondary" })
          );
          row.addEventListener("click", (event) => {
            event.stopPropagation();
            el.__onChange(desc.params.toggle && row.classList.contains("is-selected") ? "" : row.dataset.nodeKey);
          });
          return row;
        },
        update: (row, entry) => {
          const [picture, primary] = row.children;
          showPicture(picture, entry.image && picture.dataset.gone !== entry.image ? entry.image : "");
          const icon = entry.icon || "image";
          picture.lastElementChild.className = `bi bi-${ICONS[icon] || icon}`;
          primary.textContent = entry.primary;
          row.lastElementChild.textContent = entry.secondary || "";
          row.classList.toggle("is-selected", entry.id === desc.params.selected);
        },
      });
    },
  };
  return hooks;
}

export const controls = { picker };
