/* Mullion's icon (backend/icons.py): an M of window panes in colours of its own, open above and below the wide pane. */

export const LOGO = { leftTop: "#7bacf7", leftFoot: "#5b8edd", middle: "#917edd", rightTop: "#f88fcc", rightFoot: "#de71b0" };

export function drawLogo(g, left, top, size) {
  const at = (part) => Math.round((size * part) / 48);
  const pillar = at(13);
  const split = at(20);
  const corner = at(6);
  const pane = (color, x, y, w, h, corners) => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, corners);
    g.fill();
  };
  g.save();
  g.translate(Math.round(left), Math.round(top));
  // The wide pane reaches under the pillars, and an upper pane under its lower one: no seam shows between them.
  g.fillStyle = LOGO.middle;
  g.beginPath();
  g.moveTo(pillar - 1, 0);
  g.lineTo(pillar, 0);
  g.lineTo(size / 2, at(8));
  g.lineTo(size - pillar, 0);
  g.lineTo(size - pillar + 1, 0);
  g.lineTo(size - pillar + 1, at(35));
  g.lineTo(pillar - 1, at(35));
  g.fill();
  pane(LOGO.leftTop, 0, 0, pillar, split + 1, [corner, 0, 0, 0]);
  pane(LOGO.leftFoot, 0, split, pillar, size - split, [0, 0, 0, corner]);
  pane(LOGO.rightTop, size - pillar, 0, pillar, split + 1, [0, corner, 0, 0]);
  pane(LOGO.rightFoot, size - pillar, split, pillar, size - split, [0, 0, corner, 0]);
  g.restore();
}
