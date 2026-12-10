# Chromium bundle tests

This reproduces the scratchpad testing approach in the repository. It serves the **built distribution bundle**, mounts `flatwhite-home-card`, supplies fake Home Assistant registries/states, records service calls and echoes delayed acknowledgements. Playwright clicks the real rendered controls across shadow roots.

## Run

```sh
bun install
bunx playwright install chromium
bun run test:e2e
```

For functional coverage only (also used in CI):

```sh
bun run test:e2e --functional-only
```

To run just the mapped-devices scenarios (a car described by its entities, a Roborock-style vacuum), which is quick:

```sh
E2E_ONLY=mapping bun run test:e2e --functional-only
```

`E2E_ONLY=scale` runs just the page-size scenario, `E2E_ONLY=sizes` just the card-size one, `E2E_ONLY=layout` just the free-layout one and `E2E_ONLY=covers` just the covers one (all below).

Outputs are in `artifacts/e2e/` (ignored by Git): JSON results, desktop (1280×900), Pixel 10 Pro and iPhone 17 Pro profile screenshots of the overview and individual cards, and Chromium traces. Set `E2E_OUTPUT` to change the destination. A failing run exits nonzero and saves a failure screenshot.

Functional navigation uses real wheel input to reveal offscreen cards. This keeps programmatic test scrolls from being mistaken for the phantom jumps that Flatwhite intentionally restores after a tap/state update.

The functional scenarios cover two German-named Stellantis cars, explicit selection and selection changes, delayed command confirmation, unlock confirmation, charging/limit actions, photo and room placement, missing devices, discovery disabled, room-grouped light switching, camera privacy/offline/visibility, pan/tilt, presets, sensitivity restoration and simulated service failure/recovery. The page receives 20 unrelated state updates per second throughout these scenarios. A separate pair of scenarios (desktop and Android profiles, no churn) covers a car described only by its entities (readings in its own units, actions by entity kind) and a Roborock-style vacuum found with its image map, rooms picked from a list and cleaned through the raw command. One more, on a 1400×900 wall-tablet viewport, covers the page's size: the size buttons step it and remember it, a page drawn at 70% keeps its backdrop and width filled, and its geometry holds up (the moving light is drawn where it is on every panel, Customise's covers lie over their cards and a dragged card follows the pointer one to one); a phone has no buttons but still takes `scale` from the YAML. A last one, on the same viewport, covers a card's own size: widths in columns and exact or at-least heights from the YAML (a lights section laying its tiles out for its width, a set height never under its content and not stretched to its row), what a medium and a narrow page do with them, Customise's Width and Height steps with Reset and keyboard focus, and a step being of the card's own pixels on a page drawn at 70%. The last one, again on the wall-tablet viewport, covers the free layout: cells written in the YAML (cards placed in their columns and rows, a tall card sharing two rows with the cards beside it), a medium page flowing in reading order inside its width, and the Layout board (a card made one row taller leaves the others where they were while the cards below it come up under its neighbour, a block dragged across columns, Automatic layout with Done and Cancel/Discard, and a block dragged cell for cell on a page drawn at 70%). A last pair (desktop and Android profiles) covers the covers: found by area with the controls each can use, a button setting a cover off and its tile following it there, a slider that tells the cover once, on letting go, and stays where it was put (with real mouse input), a tilt slider, a garage door opening on a second tap, a cover on the move or a garage door left open under Happening now and on the Rooms card, a room page with its own covers and the eye in Customise.

The default run also performs four Android-profile scroll passes at 4× CPU slowdown: 0 or 20 updates/second, with and without refraction. Each pass sends native touch start and two moves, then touch end and a wheel gesture. Chromium 159 on macOS suppresses wheel input while a native touch remains active, so this differs from the scratchpad sequence by ending the touch before the wheel. Actual scroll positions are checked; a no-op scroll fails the run. The report includes rAF FPS and frame p50/p95, CDP task/script/style/layout durations, trace paint/raster/style durations, and style invalidation reasons. Raster totals sum work across raster threads and can exceed wall time. Traces can be opened in Chrome's Performance panel or Perfetto for paint/raster/style investigation. Performance figures are observations, not pass/fail thresholds; local load and headless rendering affect them.

For a performance-only comparison against an alternate bundle served from inside the repo:

```sh
E2E_BUNDLE=/artifacts/base.bundle.js E2E_OUTPUT=artifacts/baseline node tools/e2e/run.mjs --perf-only
```

The performance fixture puts the selected car first in discovery order for both bundles, so an older bundle without the selector can render the same car and layout. The functional fixture keeps the second car selected to reproduce the bug. Reports record the bundle SHA-256, checkout commit and Chromium version.

## Interactive harness

```sh
bun run build
node tools/e2e/server.mjs
```

Open the printed loopback URL. Query parameters:

- `extra=1`: two Stellantis cars, Tapo camera and grouped lights, alongside 8 lights, 2 TVs, 3 rooms and 40 unrelated sensors.
- `mapping=1`: a car from a make Flatwhite doesn't know, described only by `car.entities`, and a Roborock-style vacuum (an `image` map per floor, rooms from `roborock.get_maps`), found by themselves from the registry.
- `device=car1` / `device=car2`: choose a car; omit to test automatic selection.
- `multiCamera=1` with `extra=1`: add a second Tapo device for tabs/grid testing.
- `wallbox=1` with `extra=1&energy=1`: stale car reports plus a live wallbox; tests safe association, fallback and controls.
- `today=1` with `energy=1`: return today’s partial statistics instead of delayed history.
- `privacy=1`: privacy on initially.
- `admin=1`: the user is a Home Assistant admin, so the page offers Customise.
- `covers=1`: four covers found by area: a blind with a position, a shutter, a venetian blind that also tilts and a garage door that only opens and closes. The fake Home Assistant sets them off and has them arrive a moment later.
- `churn=20`: 20 unrelated state changes per second.
- `bundle=/path/from/repo/root.js`: load an alternate browser bundle.
- `nolens`: emulate reduced transparency to turn refraction off.

`window.harness` exposes `calls`, `states`, `patch(entityId, state)`, `configure(config)`, `clearCalls()` and `rejectNext()` for manual inspection. The server serves placeholders for `/api/camera_proxy/*` and `/local/*` and binds only to loopback.

## Boundaries

This is browser integration coverage with a **fake HA backend**. `ha-card` and `ha-icon` are stubs; the icon stub renders the real MDI paths for visual review. Individual-card screenshots temporarily hide the fixed room dock so it does not cover the captured card. Photos and camera snapshots are placeholders. The real `ha-camera-stream`, authentication, websocket entity registries, Tapo hardware and Stellantis command processing are not exercised. Phone profiles are Chromium emulation, including the iPhone profile; physical Android and iOS/Safari still require manual testing. A passing run supports reviewing/merging the implementation and trying a beta, but does not establish physical-device compatibility.


`?energy=1` adds realistic Energy preferences with grid import/export, solar, battery and an EV charger device, plus optional live power sensors. The browser suite tests Day/Week/Month, signed power, missing sensors and statistics retry on desktop, Android and a 320px dark layout. Numbers are illustrative. History requests return hourly or daily statistics and do not call a real Home Assistant server.

To measure scrolling with the energy diagram in view, including its visibility-gated line motion, run:

```sh
E2E_OUTPUT=artifacts/energy-perf bun run test:e2e --perf-only --energy-perf
```
