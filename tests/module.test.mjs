import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../module.json", import.meta.url)));

const hooks = {};

test("module.json keeps the installed id and has the Grainserver title and release URLs", () => {
  // The id must stay hover-distance: worlds store this module's settings under it.
  assert.equal(manifest.id, "hover-distance");
  assert.equal(manifest.title, "[Grainserver] Hover Distance");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  for (const f of [...manifest.esmodules, ...(manifest.styles ?? [])]) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  assert.equal(manifest.url, "https://github.com/graindotpy/foundry-hover-distance");
  assert.equal(manifest.manifest, "https://github.com/graindotpy/foundry-hover-distance/releases/latest/download/module.json");
  assert.match(manifest.download, /\/hover-distance\.zip$/);
});

test("one release serves Foundry 13 and 14", () => {
  // Adam's live world is still on v13, so a new release must keep loading there.
  assert.equal(manifest.compatibility.minimum, "13");
  assert.equal(manifest.compatibility.maximum, "14");
});

test("the script loads and registers its Foundry hooks", async () => {
  const once = [], on = [], settings = [];
  globalThis.Hooks = { once: (name) => once.push(name), on: (name, fn) => { on.push(name); hooks[name] = fn; } };
  globalThis.game = { settings: { register: (ns, key) => settings.push(`${ns}.${key}`) } };
  globalThis.foundry = { applications: { api: { ApplicationV2: class {} } }, utils: {} };
  await import("../scripts/hover-distance.mjs");
  assert.deepEqual(once.sort(), [].sort());
  assert.deepEqual(on.sort(), ["hoverToken","controlToken","canvasTearDown","refreshToken"].sort());
});


// A square 100px / 5 ft grid with 5e diagonals, and just enough of a token to hover over.
class Text {
  constructor(text) { this.text = text; }
  anchor = { set() {} };
  position = { set: (x, y) => { this.x = x; this.y = y; } };
  destroy() { this.destroyed = true; }
}
const token = (x, y, { width = 1, height = 1, elevation = 0, tooltip } = {}) => ({
  document: { x, y, width, height, elevation }, w: width * 100, visible: true, tooltip,
  addChild(c) { c.parent = this; this.label = c; }
});
function hover(source, target) {
  const centre = (v) => Math.floor(v / 100) * 100 + 50;
  globalThis.CONFIG = { canvasTextStyle: { clone: () => ({}) } };
  globalThis.foundry.canvas = { containers: { PreciseText: Text } };
  globalThis.canvas = {
    tokens: { controlled: [source] }, scene: { grid: { units: "ft" } },
    grid: {
      size: 100, distance: 5,
      getCenterPoint: ({ x, y }) => ({ x: centre(x), y: centre(y) }),
      measurePath: ([p, q]) => ({ distance: (Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) / 100) * 5 })
    }
  };
  hooks.hoverToken(target, true);
  return target.label;
}

test("a Tiny token counts as standing in its square, wherever in it it is", () => {
  const tiny = { width: 0.5, height: 0.5 };
  for (const [x, y] of [[1300, 700], [1350, 700], [1300, 750], [1350, 750]]) {
    assert.equal(hover(token(1000, 700), token(x, y, tiny)).text, "15 ft", `${x},${y}`);
    assert.equal(hover(token(x, y, tiny), token(1000, 700)).text, "15 ft", `from ${x},${y}`);
  }
});

test("bigger tokens are measured from their nearest square, and height counts when it's more", () => {
  assert.equal(hover(token(1000, 700), token(600, 700, { width: 2, height: 2 })).text, "15 ft");
  assert.equal(hover(token(1000, 700), token(1300, 700, { elevation: 30 })).text, "30 ft (30 ft up/down)");
});

test("the label goes above Foundry's own elevation text", () => {
  const tooltip = { visible: true, text: "+30 ft", y: -2, height: 32 };
  assert.equal(hover(token(1000, 700), token(1300, 700, { elevation: 30, tooltip })).y, -34);
  assert.equal(hover(token(1000, 700), token(1300, 700, { tooltip: { ...tooltip, text: "" } })).y, -6);
});
