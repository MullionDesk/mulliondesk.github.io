/* popupchecklist: moved from shell/controls (BUILT_IN) as it was; plugins/docsviewer/docs/core-controls-inventory.md.
 * Several things to tick, behind one button: it says what the list is for and
 * how many are ticked, and opens a popup of check boxes beside it. The popup
 * stays open while boxes are ticked and closes on a press outside it or
 * Escape. `items` is [{value, label, checked, swatch}] (`swatch` is a colour
 * for a dot before the label); `onChange(values)` gets every ticked value.
 */

// What of the shell it draws with, taken from the core it is handed (shell/builtins/module.json: deps).
let ICONS, diffChildren, t, look, openPopup;

// The checklist that is open, and the button it belongs to (the popup itself is the shell's).
let checklistPopup = null;

// What is told of the ticks: the function a script hands it, or the action a declaration names.
function tell(button, values) {
  const p = button.__desc.params;
  if (typeof p.onChange === "function") p.onChange(values);
  else if (typeof p.change === "function") p.change({ value: values });
}

function paintChecklist(button) {
  const { rows: el, all } = checklistPopup;
  if (!button.isConnected) {
    checklistPopup.popup?.close();
    return;
  }
  const items = button.__desc.params.items || [];
  // One button for all of them, and only the one that can be pressed: all are
  // chosen, or not yet.
  const every = items.length > 0 && items.every((item) => item.checked);
  all.textContent = t(every ? "mu.action.uncheckAll" : "mu.action.checkAll");
  all.hidden = !items.length || button.__desc.params.all === false;
  all.dataset.all = every ? "none" : "all";
  diffChildren(el, items, (item) => String(item.value), {
    create: (item) => {
      const row = document.createElement("label");
      row.className = "mu-popcheck-row";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "mu-prop-check";
      box.addEventListener("change", () => {
        const values = Array.from(el.children).filter((one) => one.firstElementChild.checked).map((one) => one.__value);
        tell(button, values);
      });
      row.append(
        box,
        Object.assign(document.createElement("span"), { className: "mu-popcheck-swatch" }),
        Object.assign(document.createElement("span"), { className: "mu-popcheck-text" })
      );
      return row;
    },
    update: (row, item) => {
      row.__value = item.value;
      const [box, swatch, text] = row.children;
      box.checked = Boolean(item.checked);
      swatch.hidden = !item.swatch;
      look.set(swatch, { "--swatch": item.swatch || "transparent" });
      text.textContent = item.label;
    },
  });
}

function openChecklist(button) {
  const content = document.createDocumentFragment();
  const rows = document.createElement("div");
  rows.className = "mu-popcheck-rows";
  const all = document.createElement("button");
  all.type = "button";
  all.className = "mu-popcheck-all";
  all.addEventListener("click", (event) => {
    event.stopPropagation();
    const items = button.__desc.params.items || [];
    tell(button, all.dataset.all === "all" ? items.map((item) => item.value) : []);
  });
  content.append(all, rows);
  // Filled before it opens: it is placed by its size.
  const before = checklistPopup;
  const mine = { button, rows, all, popup: null };
  checklistPopup = mine;
  paintChecklist(button);
  const popup = openPopup(content, {
    target: button,
    className: "mu-popcheck-popup",
    escape: true,
    onClose: () => {
      button.classList.remove("is-open");
      if (checklistPopup === mine) checklistPopup = null;
    },
  });
  // The button pressed again: openPopup has closed it.
  if (!popup) {
    checklistPopup = null;
    return;
  }
  if (before) before.button.classList.remove("is-open");
  mine.popup = popup;
  checklistPopup = mine;
  button.classList.add("is-open");
  // The button to choose all or none is at the end of the list nearer what the popup stands by: the top when
  // it hangs below, the bottom when it stands above.
  const by = popup.__anchor;
  if (by && popup.getBoundingClientRect().top < by.getBoundingClientRect().top) popup.append(all);
}

function popupchecklist({ core }) {
  ({ ICONS, diffChildren, t, look, openPopup } = core);
  const hooks = {
    render(desc) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mu-popcheck";
      button.append(
        document.createElement("i"),
        Object.assign(document.createElement("span"), { className: "mu-popcheck-label" }),
        Object.assign(document.createElement("span"), { className: "mu-popcheck-count" }),
        Object.assign(document.createElement("i"), { className: "bi bi-chevron-down mu-popcheck-caret" })
      );
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        openChecklist(button);
      });
      hooks.update(button, desc);
      return button;
    },
    update(button, desc) {
      button.__desc = desc;
      const p = desc.params;
      const items = p.items || [];
      const [icon, label, count] = button.children;
      const iconClass = p.icon ? `bi bi-${ICONS[p.icon] || p.icon}` : "";
      if (icon.className !== iconClass) icon.className = iconClass;
      icon.hidden = !p.icon;
      // A declaration gives translation keys; a script, the words (said as they are).
      label.textContent = p.label ? t(p.label) : "";
      label.hidden = !p.label;
      count.textContent = `${items.filter((item) => item.checked).length}/${items.length}`;
      count.hidden = p.count === false;
      button.classList.toggle("is-active", p.count === false && items.some((item) => item.checked));
      const title = t(p.title || p.label || "");
      button.title = title;
      button.setAttribute("aria-label", title);
      button.setAttribute("aria-haspopup", "true");
      if (checklistPopup && checklistPopup.button === button) paintChecklist(button);
    },
  };
  return hooks;
}

export const controls = { popupchecklist };
