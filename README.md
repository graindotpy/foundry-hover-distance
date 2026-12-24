# [Grainserver] Hover Distance

Hover over a token while another token is selected to see how far apart they are.

- Foundry VTT v13 and v14, from the same release. Works with any game system.

## Use

Select a token, then hover over another one. A label above the hovered token shows the distance, edge to edge, using the scene's grid and diagonal rules. A height difference (elevation) counts too and is shown as "(N ft up/down)".

It's display only and on your own screen: nothing is saved and nobody else sees it. There are no settings.

## Install

In Foundry's **Add-on Modules → Install Module**, paste this manifest URL:

```
https://github.com/graindotpy/foundry-hover-distance/releases/latest/download/module.json
```

If the module is already installed by hand (as `hover-distance`), installing from the manifest replaces it and keeps
your world's settings, because the module id is the same.

## Releases

Every merge to `main` publishes a GitHub release (`.github/workflows/release.yml`), so Foundry's
**Check for updates** picks it up. The version is MAJOR.MINOR from `module.json` plus the workflow run
number, so it always goes up. Bump MAJOR.MINOR in `module.json` by hand when you want to.

## Develop

- `npm test` runs the unit tests.
- `node tests/live/run-live.mjs [instance]` runs the live test on a private Foundry instance with FoundryKeeper's
  `fk-live` tool (Adam-PC). `FK_LIVE_HOME` picks the live-test folder, and so the Foundry version. The expected
  distances are the same on v13 and v14. Run it on both, because one release serves both.
