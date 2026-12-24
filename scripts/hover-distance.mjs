/**
 * Hover Distance (Foundry v13 and v14)
 * Hover over a token while you have another token selected to see the distance between them,
 * edge to edge, using the scene's grid and diagonal rules. Height difference (elevation) counts too.
 * Display only, on your own screen: nothing is saved and nobody else sees it.
 */
const MOD = "hover-distance";
let label = null;

function clear() {
  if (label && !label.destroyed) label.destroy();
  label = null;
}

/** Centres of every grid square a token covers. */
function cells(token) {
  const { size } = canvas.grid;
  const { x, y, width, height } = token.document;
  // A Tiny token sits inside one square: use that square's centre wherever in it the token stands.
  if (width < 1 && height < 1) return [canvas.grid.getCenterPoint({ x: x + (width * size) / 2, y: y + (height * size) / 2 })];
  const out = [];
  const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) out.push({ x: x + (i + 0.5) * size, y: y + (j + 0.5) * size });
  return out;
}

function distance(a, b) {
  let flat;
  if (canvas.grid.isGridless || canvas.grid.isHexagonal) {
    // centre to centre, minus each token's radius, so touching tokens read as close to 0
    const raw = canvas.grid.measurePath([a.center, b.center]).distance;
    const ra = (a.document.width * canvas.grid.distance) / 2, rb = (b.document.width * canvas.grid.distance) / 2;
    flat = Math.max(canvas.grid.distance, raw - ra - rb + canvas.grid.distance);
  } else {
    flat = Infinity;
    for (const p of cells(a)) for (const q of cells(b)) flat = Math.min(flat, canvas.grid.measurePath([p, q]).distance);
  }
  const dz = Math.abs((a.document.elevation ?? 0) - (b.document.elevation ?? 0));
  return { total: Math.max(flat, dz), dz };
}

function show(token) {
  clear();
  const source = canvas.tokens.controlled.find((t) => t !== token);
  if (!source || !token.visible) return;
  const { total, dz } = distance(source, token);
  const units = canvas.scene.grid.units || "ft";
  const text = `${Math.round(total * 10) / 10} ${units}` + (dz ? ` (${dz} ${units} up/down)` : "");
  const style = CONFIG.canvasTextStyle.clone();
  style.fontSize = Math.max(18, Math.round(canvas.grid.size / 3.5));
  const Text = foundry.canvas?.containers?.PreciseText ?? PreciseText;
  label = new Text(text, style);
  label.anchor.set(0.5, 1);
  // Foundry writes the token's elevation ("+30 ft") just above it: go above that text, not over it.
  const tip = token.tooltip;
  label.position.set(token.w / 2, tip?.visible && tip.text ? tip.y - tip.height : -6);
  label.eventMode = "none";
  token.addChild(label);
}

Hooks.on("hoverToken", (token, hovered) => (hovered ? show(token) : clear()));
Hooks.on("controlToken", clear);
Hooks.on("canvasTearDown", clear);
Hooks.on("refreshToken", (token) => { if (label && label.parent === token && token.hover) show(token); });
