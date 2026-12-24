/**
 * Live test of [Grainserver] Hover Distance on a private Foundry instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test for Foundry v13, live-test-v14 for v14). Needs no LegendKeeper access.
 *
 *   node tests/live/run-live.mjs [instance=hd1]
 *
 * Creates the instance on first use (a copy of the test world, with the FoundryKeeper module removed so nothing
 * talks to LegendKeeper), links this checkout in as the hover-distance module, holds the instance's test lock, runs
 * the checks in a headless Chrome as GM user claude2 with real mouse movement, then stops the server again.
 * The expected distances are the same on every Foundry version.
 *
 * Env: FK_LIVE_HOME (which live-test folder, so which Foundry version), FOUNDRY_USER (default claude2), HEADED=1,
 *      KEEP_UP=1 (leave the server running), SHOTS (screenshot folder, default <FK_LIVE_HOME>/hover-distance-shots).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test"));
const FK = join(HOME, "repo/tools/live/fk-live.mjs");
const NAME = process.argv[2] ?? "hd1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "hover-distance-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const MOD = "hover-distance";
const SCENE = "Hover Distance Test";
const win = process.platform === "win32";

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: process.env });
  if (r.status !== 0) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
function link(target, at) {
  try { if (lstatSync(at)) rmSync(at, { recursive: false, force: true }); } catch {}
  symlinkSync(resolve(target), at, win ? "junction" : "dir");
}

// 1. Instance: create once, swap FoundryKeeper out for this module.
if ( !existsSync(join(INST, "instance.json")) ) fk("init", NAME);
const fkLink = join(INST, "Data/modules/foundrykeeper");
try { if (lstatSync(fkLink)) rmSync(fkLink, { recursive: false, force: true }); } catch {}
link(MODULE_DIR, join(INST, "Data/modules", MOD));
const meta = JSON.parse(readFileSync(join(INST, "instance.json"), "utf8"));
const URL_ = `http://127.0.0.1:${meta.port}`;

// 2. Lock (same format as fk-live, so `fk-live down` and the idle timer respect it).
const lockFile = join(INST, "test.lock");
const lockText = () => `hover distance live test pid ${process.pid} ${new Date().toISOString()}\n`;
try { writeFileSync(lockFile, lockText(), { flag: "wx" }); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, lockText());
}
let cleaned = false;
const cleanUp = () => {
  if ( cleaned ) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if ( process.env.KEEP_UP ) { console.log(`KEEP_UP set: server left running (stop with fk-live stop ${NAME})`); return; }
  try { fk("stop", NAME); } catch (e) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

// 3. Run.
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`);
};

let browser;
try {
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED,
    args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  let phase = "login";
  // Uncaught errors from Foundry or the game system are only reported, not failed.
  const others = new Set();
  page.on("pageerror", e => /hover-distance/.test(e.stack ?? "") ? errors.push(`[${phase}] ${e.stack}`) : others.add(String(e)));
  // Errors, and v14 deprecation warnings, that come from this module.
  page.on("console", m => { if ( ["error", "warning"].includes(m.type()) && /hover-distance/i.test(`${m.text()} ${m.location().url}`) ) errors.push(`[${phase}] ${m.text()}`); });

  const login = async () => {
    await page.goto(`${URL_}/join`);
    await page.selectOption('select[name="userid"], select[name="userId"]', { label: USER });
    await page.click('button[name="join"]');
    await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  };
  await login();
  const wasOff = await page.evaluate(async MOD => {
    const conf = foundry.utils.deepClone(game.settings.get("core", "moduleConfiguration"));
    if ( conf[MOD] && !conf.foundrykeeper ) return false;
    await game.settings.set("core", "moduleConfiguration", { ...conf, [MOD]: true, foundrykeeper: false });
    return true;
  }, MOD);
  if ( wasOff ) { await page.waitForTimeout(1000); await login(); }

  const info = await page.evaluate(MOD => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return { foundry: game.version, dnd5e: game.system.version, active: game.modules.get(MOD)?.active, title: game.modules.get(MOD)?.title,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown", modules: game.modules.filter(m => m.active).map(m => m.id) };
  }, MOD);
  console.log("versions", JSON.stringify(info));
  const v14 = Number(info.foundry.split(".")[0]) >= 14;
  check("module active", info.active === true);
  check("title has the [Grainserver] prefix", info.title === "[Grainserver] Hover Distance", info.title);

  // A scene with a selected token "HD A" at (1000, 700) and a second token "HD B", which each check places.
  const removeFixtures = () => page.evaluate(async SCENE => {
    for ( const s of game.scenes.filter(s => s.name === SCENE) ) await s.delete();
    for ( const a of game.actors.filter(a => a.name.startsWith("HD ")) ) await a.delete();
  }, SCENE);
  const fixture = async gridType => {
    await removeFixtures();
    await page.evaluate(async ({ SCENE, gridType }) => {
      const scene = await Scene.create({ name: SCENE, width: 2400, height: 1600, padding: 0, tokenVision: false,
        grid: { type: CONST.GRID_TYPES[gridType], size: 100, distance: 5, units: "ft" } });
      const tokens = [];
      for ( const [name, x] of [["HD A", 1000], ["HD B", 1300]] ) {
        const actor = await Actor.create({ name, type: "npc", img: "icons/svg/mystery-man.svg" });
        tokens.push({ ...actor.prototypeToken.toObject(), name, actorId: actor.id, x, y: 700, width: 1, height: 1, elevation: 0,
          displayName: CONST.TOKEN_DISPLAY_MODES.NONE });
      }
      await scene.activate();
      if ( canvas.scene?.id !== scene.id ) await scene.view();
      while ( !canvas.ready || canvas.scene?.id !== scene.id ) await new Promise(r => setTimeout(r, 100));
      await scene.createEmbeddedDocuments("Token", tokens);
      while ( canvas.tokens.placeables.length < 2 ) await new Promise(r => setTimeout(r, 100));
      await canvas.animatePan({ x: 1200, y: 800, scale: 1, duration: 0 });
      const byName = n => canvas.tokens.placeables.find(t => t.name === n);
      window.hd = {
        get a() { return byName("HD A"); }, get b() { return byName("HD B"); },
        // The module's label on a token: a text child that isn't core's name or elevation text.
        label: t => t.children.find(c => typeof c.text === "string" && c !== t.nameplate && c !== t.tooltip) ?? null,
        labels: () => canvas.tokens.placeables.map(t => hd.label(t)?.text).filter(Boolean),
        screen: t => { const p = canvas.stage.toGlobal ? canvas.stage.toGlobal(t.center) : t.center; return { x: p.x, y: p.y }; },
        bounds: o => { const r = o.getBounds(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) }; }
      };
    }, { SCENE, gridType });
  };
  const away = async () => { await page.mouse.move(420, 850, { steps: 4 }); await page.waitForTimeout(150); };
  const over = async which => {
    const p = await page.evaluate(w => hd.screen(hd[w]), which);
    await page.mouse.move(p.x, p.y, { steps: 6 });
    await page.waitForTimeout(250);
  };
  // Place both tokens, select A, hover B with the mouse, and return the label's text.
  const base = { x: 1000, y: 700, width: 1, height: 1, elevation: 0 };
  const read = async (b, a = {}) => {
    await away();
    await page.evaluate(async ({ a, b }) => {
      await canvas.scene.updateEmbeddedDocuments("Token", [{ _id: hd.a.id, ...a }, { _id: hd.b.id, ...b }], { animate: false, teleport: true, forced: true });
      await new Promise(r => setTimeout(r, 200));
      // On v14, selecting a token on another level would otherwise switch the view to that level.
      hd.a.control({ releaseOthers: true, switchView: false });
    }, { a: { ...base, ...a }, b: { ...base, x: 1300, ...b } });
    await over("b");
    return page.evaluate(() => hd.label(hd.b)?.text ?? null);
  };
  const expect = async (name, want, b, a) => { const got = await read(b, a); check(name, got === want, `"${got}" (expected "${want}")`); };

  phase = "square";
  await fixture("SQUARE");
  await expect("side by side reads 5 ft", "5 ft", { x: 1100 });
  await expect("three squares over reads 15 ft", "15 ft", { x: 1300 });
  await page.screenshot({ path: join(SHOTS, `1-flat-${info.foundry}.png`) });
  await expect("three squares diagonally reads 15 ft (5e diagonals)", "15 ft", { x: 1300, y: 1000 });
  await expect("a Large token is measured from its nearest square (15 ft to its right)", "15 ft", { x: 1300, width: 2, height: 2 });
  await expect("a Large token is measured from its nearest square (15 ft to its left)", "15 ft", { x: 600, width: 2, height: 2 });
  await expect("a selected Huge token is measured from its nearest square", "10 ft", { x: 1400 }, { width: 3, height: 3 });
  await expect("a Tiny token in the left half of its square reads 15 ft", "15 ft", { x: 1300, width: 0.5, height: 0.5 });
  await expect("a Tiny token in the right half of its square reads 15 ft", "15 ft", { x: 1350, width: 0.5, height: 0.5 });

  phase = "elevation";
  await expect("30 ft up and 15 ft across reads 30 ft", "30 ft (30 ft up/down)", { elevation: 30 });
  await page.screenshot({ path: join(SHOTS, `2-elevation-${info.foundry}.png`) });
  const overlap = await page.evaluate(() => {
    const l = hd.bounds(hd.label(hd.b)), t = hd.b.tooltip?.text ? hd.bounds(hd.b.tooltip) : null;
    return { label: l, elevationText: t, text: hd.b.tooltip?.text ?? "", overlaps: !!t && l.left < t.right && l.right > t.left && l.top < t.bottom - 2 && l.bottom > t.top + 2 };
  });
  check("the label doesn't cover Foundry's own elevation text", !overlap.overlaps, JSON.stringify(overlap));
  await expect("10 ft up and 15 ft across reads 15 ft", "15 ft (10 ft up/down)", { elevation: 10 });
  await expect("below ground counts too (20 ft down)", "20 ft (20 ft up/down)", { elevation: -20 });
  await expect("both flying at the same height reads the flat distance", "15 ft", { elevation: 40 }, { elevation: 40 });

  phase = "behaviour";
  await read({});
  await away();
  check("the label goes when the mouse leaves", (await page.evaluate(() => hd.labels())).length === 0);
  await over("a");
  check("hovering the selected token itself shows nothing", (await page.evaluate(() => hd.labels())).length === 0);
  await away();
  await page.evaluate(() => canvas.tokens.releaseAll());
  await over("b");
  check("with nothing selected there is no label", (await page.evaluate(() => hd.labels())).length === 0);
  await read({});
  await page.evaluate(() => canvas.tokens.releaseAll());
  check("deselecting removes the label", (await page.evaluate(() => hd.labels())).length === 0);
  await read({});
  const moved = await page.evaluate(async () => {
    await hd.b.document.update({ elevation: 25 }, { animate: false });
    await new Promise(r => setTimeout(r, 400));
    return hd.labels();
  });
  check("the label updates while the hovered token changes height", moved.length === 1 && moved[0] === "25 ft (25 ft up/down)", JSON.stringify(moved));

  // Foundry's Diagonals setting (5-10-5), read when the page loads.
  phase = "diagonals";
  const diagonals = await page.evaluate(async () => {
    const before = game.settings.get("core", "gridDiagonals");
    await game.settings.set("core", "gridDiagonals", CONST.GRID_DIAGONALS.ALTERNATING_1);
    return before;
  });
  try {
    await page.waitForTimeout(1000);
    await login();
    await fixture("SQUARE");
    await expect("with 5-10-5 diagonals, three squares diagonally reads 20 ft", "20 ft", { x: 1300, y: 1000 });
  } finally {
    await page.evaluate(d => game.settings.set("core", "gridDiagonals", d), diagonals);
    await page.waitForTimeout(1000);
    await login();
  }

  phase = "gridless";
  await fixture("GRIDLESS");
  await expect("gridless: 15 ft centre to centre reads 15 ft", "15 ft", { x: 1300 });
  await expect("gridless: touching tokens read 5 ft", "5 ft", { x: 1100 });
  await expect("gridless: 30 ft up reads 30 ft", "30 ft (30 ft up/down)", { elevation: 30 });
  phase = "hex";
  await fixture("HEXODDR");
  const hex = await page.evaluate(() => {
    const at = (i, j) => canvas.grid.getTopLeftPoint({ i, j });
    return { a: at(8, 10), b: at(8, 13) };
  });
  await expect("hex: three hexes over reads 15 ft", "15 ft", { ...hex.b }, { ...hex.a });
  await expect("hex: 30 ft up reads 30 ft", "30 ft (30 ft up/down)", { ...hex.b, elevation: 30 }, { ...hex.a });

  if ( v14 ) {
    phase = "v14 depth and levels";
    await fixture("SQUARE");
    await expect("v14: token depth doesn't change the flat distance", "15 ft", { depth: 3 }, { depth: 1 });
    await expect("v14: height is measured between the tokens' elevations, whatever their depth", "30 ft (30 ft up/down)", { depth: 3, elevation: 30 }, { depth: 1 });
    // dnd5e 6 can size a token from its creature without saving it on the token ("token size sync").
    const synced = await page.evaluate(async () => {
      await hd.b.actor.update({ "system.traits.size": "lrg" });
      await hd.b.document.update({ "flags.dnd5e.lockSize": false, width: 1, height: 1, depth: 1 }, { animate: false });
      await new Promise(r => setTimeout(r, 500));
      return { sync: game.settings.get("dnd5e", "tokenSizeSync"), saved: hd.b.document._source.width, used: hd.b.document.width, drawn: hd.b.w, lock: hd.b.document.flags.dnd5e?.lockSize };
    });
    await away();
    await page.evaluate(() => hd.b.document.update({ x: 600, y: 700, elevation: 0 }, { animate: false }));
    await page.evaluate(() => hd.a.control({ releaseOthers: true, switchView: false }));
    await over("b");
    const large = await page.evaluate(() => hd.label(hd.b)?.text ?? null);
    check("v14: a token that dnd5e sizes from a Large creature is measured at that size", synced.used === 2 && large === "15 ft", `"${large}" ${JSON.stringify(synced)}`);
    // A second level above the first, shown together with it, with B standing on it.
    const level = await page.evaluate(async () => {
      const scene = canvas.scene;
      const first = scene.levels.contents[0];
      if ( !first ) return { error: "scene has no level" };
      await first.update({ elevation: { bottom: 0, top: 20 } });
      const [upper] = await scene.createEmbeddedDocuments("Level", [{ name: "HD Upper", elevation: { bottom: 20, top: 40 }, visibility: { levels: [first.id] } }]);
      return { first: first.toObject(), upper: upper.toObject() };
    });
    console.log("levels", JSON.stringify(level));
    if ( level.upper ) {
      await page.evaluate(async id => {
        await canvas.scene.view({ level: id });
        while ( !canvas.ready ) await new Promise(r => setTimeout(r, 100));
        await new Promise(r => setTimeout(r, 1500));
        await canvas.animatePan({ x: 1200, y: 800, scale: 1, duration: 0 });
      }, level.upper._id);
      await expect("v14: a token on the level above reads the height between the levels", "20 ft (20 ft up/down)",
        { level: level.upper._id, elevation: 20 }, { level: level.first._id, elevation: 0 });
      await page.screenshot({ path: join(SHOTS, `3-levels-${info.foundry}.png`) });
    } else check("v14: a second level could be made", false, JSON.stringify(level));
  }

  check("no page errors or deprecation warnings from the module", errors.length === 0, errors.join("\n"));
  if ( others.size ) console.log(`NOTE  ${others.size} errors from elsewhere, first: ${[...others].slice(0, 3).join(" | ")}`);
  await removeFixtures();
  await page.evaluate(() => game.logOut()).catch(() => {});
} catch (e) {
  console.error(e);
  check("run completed", false, e.message);
} finally {
  await browser?.close();
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots: ${SHOTS}`);
process.exitCode = failed.length ? 1 : 0;
