// Values set out by two headings, a picture or a text in each cell (controls/table.json).
const el = (tag, className, text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
const listOf = (value) => (Array.isArray(value) ? value : []);

const table = ({ core } = {}) => {
  const heading = (text, scope) => {
    const cell = el("th", "", String(text ?? ""));
    cell.scope = scope;
    return cell;
  };

  // The headings are made anew when one of them is another; of the cells only those that hold something else are, so
  // a table that fills as something runs keeps what it shows (and how far it is scrolled).
  const frame = (host, { columns, rows, columnsName, rowsName }) => {
    const signature = JSON.stringify([columns, rows.map((one) => one?.label), columnsName, rowsName]);
    if (host.__signature === signature) return;
    host.__signature = signature;
    const headed = Boolean(rowsName) || rows.some((one) => one?.label);
    const head = el("thead", "");
    const names = el("tr", "");
    const line = el("tr", "");
    if (headed) {
      const corner = heading(rowsName, "col");
      if (columnsName) corner.rowSpan = 2;
      (columnsName ? names : line).append(corner);
    }
    if (columnsName) {
      const over = heading(columnsName, "colgroup");
      over.colSpan = Math.max(1, columns.length);
      names.append(over);
      head.append(names);
    }
    line.append(...columns.map((one) => heading(one, "col")));
    head.append(line);
    host.__cells = rows.map(() => columns.map(() => el("td", "")));
    const body = el("tbody", "");
    body.append(...rows.map((one, r) => {
      const tr = el("tr", "");
      if (headed) tr.append(heading(one?.label, "row"));
      tr.append(...host.__cells[r]);
      return tr;
    }));
    host.firstElementChild.replaceChildren(head, body);
  };

  const update = (host, desc) => {
    const p = desc.params;
    const given = { columns: listOf(p.columns), rows: listOf(p.rows), columnsName: p.columnsName || "", rowsName: p.rowsName || "" };
    frame(host, given);
    host.__cells.forEach((line, r) => line.forEach((td, c) => {
      const cell = listOf(given.rows[r]?.cells)[c] || {};
      const image = typeof cell.image === "string" ? cell.image : "";
      const text = image ? "" : String(cell.text ?? "");
      if (td.__image === image && td.__text === text) return;
      td.__image = image;
      td.__text = text;
      if (image) td.replaceChildren(core.picture({ src: image, lazy: true, alt: [given.rows[r]?.label, given.columns[c]].filter(Boolean).join(", ") }));
      else td.textContent = text;
    }));
  };

  return {
    render(desc) {
      const host = el("div", "mu-table");
      host.append(el("table", ""));
      // The pictures a pressed one is turned among: every cell's, as the table reads.
      host.__pictures = (img) => {
        const all = [...host.querySelectorAll("td > img")];
        return { images: all.map((one) => one.getAttribute("src")), index: all.indexOf(img) };
      };
      update(host, desc);
      return host;
    },
    update,
  };
};

export const controls = { table };
