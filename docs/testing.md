# Testing

Run `npm run check` and `npm run build` from the project root for the project checks and browser gallery build. To build and smoke-test selected gallery modes:

```sh
npm run build:all
npm run smoke
```

With no arguments the smoke script requires all six artifacts. Pass mode names to run a subset, for example `node scripts/smoke.mjs browser dom`. The default entry is `dist/<mode>/index.html`. To use a different build directory containing `index.html`, set `SMOKE_<MODE>_ARTIFACT` (for example `SMOKE_BROWSER_ARTIFACT=/path/to/build`). A missing requested entry or an unknown mode fails the run. The native bundle has no browser page and is not a smoke mode.

The script uses the project's `playwright-core`. It looks for system Chrome/Chromium, then falls back to Playwright Chromium (`npx playwright-core install chromium`; CI may also need `--with-deps`). Use `BROWSER_BIN` to explicitly choose an executable path or a command on `PATH`.

Browser, DOM, Android and Firebolt run over a temporary loopback HTTP server, so module scripts can load normally. Tizen and webOS run from `file://`, with `window.Proxy` disabled before startup. The packaged pages must load their bundled fonts with Chromium's default file-origin restrictions. This is desktop Chromium automation, not validation on physical devices.

For an engine check, open `dist/webos/index.html` as a file in isolated Linux Chromium 38.0.2125.0 (Chromium snapshot `290008`), with WebGL enabled and the default file-origin policy. For the hosted path serve `dist/browser/` on loopback instead. Confirm that `typeof Proxy` is `"undefined"`, the first print and its title appear, Right selects *Sea bath*, and OK opens and closes its notes. Do not use an obsolete browser for general browsing. Both paths have been exercised on this engine; it is not a Samsung or LG firmware emulator.

The script waits for the gallery to paint the first print and focus highlight, presses ArrowRight and waits for the second print and highlight, then holds Enter to open field notes once. It checks that the close button replaces the background controls in the browser's role queries and that Back closes notes on the same print even after an arrow press. On every WebGL mode it then drops the context with `WEBGL_lose_context` and waits for the page to reload and paint the first print again. It samples exact colors from in-memory screenshots; it does not write screenshot files or use golden images. Startup, console, network and paint failures are reported by mode and exit nonzero.

## Performance audit

Run from the project root after `npm ci`, with Chrome or Chromium installed:

```sh
scratch=$(mktemp -d /tmp/sveltetv-perf.XXXXXX)
BROWSER_BIN="$(command -v google-chrome)" node scripts/perf.mjs > "$scratch/perf.json"
```

`BROWSER_BIN` accepts an executable path or a command on `PATH`. Without it, the runner looks for Chrome/Chromium on `PATH` and then tries Playwright's system Chrome channel. It builds the isolated fixture with Vite in a temporary directory, serves it on loopback, and runs headless Chromium against a real 1920×1080 WebGL canvas at 1×. The temporary build is removed on exit. The report is JSON on stdout; there are no screenshots in the measurement path.

Both virtual lists stay mounted throughout the run. The fixture measures one second of idle after the first render settles, a 12 ms D-pad Down repeat in a 2,400-item `VirtualGrid`, and a 16 ms D-pad Right repeat scrolling a 1,200-item `VirtualRow`. Each burst is one initial keydown and 95 repeat keydowns, followed by keyup. The checks verify input consumption, the expected focus and logical index after each keydown, bounded windows (90 grid tiles and 11 row tiles), window advancement, horizontal scrolling, and rendering. The settled flat scene must record zero idle frame callbacks and draws. No latency or FPS threshold determines pass/fail.

- `dispatchDelayMs` compares browser timer dispatch against the planned schedule; `focusLatencyMs` measures dispatch to publication of scene focus. These nearest-rank percentiles use synthetic DOM keyboard events after they reach the page, not the physical remote, OS input stack, or focus-to-visible-pixel latency. Timer and clock quantization can affect both distributions.
- `frameCallbacks` counts renderer `frameTick` events per case, not all browser animation callbacks. `renderedFrames` counts actual renderer draws, and `undrawnTicks` counts renderer ticks without a draw. Callback rate uses elapsed case time, including the settle tail; `animatedFps` uses only the renderer's paired animated frames and is null if none were sampled. Neither is a compositor or display presentation rate.
- `layoutCallbacks` counts passes observed through each list's `onLayout`, not all scene or browser layouts. `lastDraw` reports renderer quads and draw ops for the last drawn frame, not GPU time. `textureMemory` and `uploadedTextures` are renderer accounting, not GPU process memory. By default the fixture uses only flat shapes. It does not sample CPU utilization.

Headless Chromium is forced to use SwiftShader (software WebGL). Compare measurements only on a comparable machine and browser configuration; the results are not hardware GPU or TV performance measurements.

### Texture and allocation probes

```sh
PERF_TEXTURES=1 BROWSER_BIN=google-chrome node scripts/perf.mjs > "$scratch/textures.json"
PERF_TEXTURES=1 PERF_HEAP=1 BROWSER_BIN=google-chrome node scripts/perf.mjs > "$scratch/allocations.json"
```

`PERF_TEXTURES=1` adds tiny local SVGs with per-tile query URLs and a mounted control tile well beyond the renderer's viewport margin. Both lists must fetch art and the control must not be requested. `textureProbe.resources` counts browser-observed requests, completed requests, and unique URLs by list across the run, including startup. It does not count wire transfers separately from browser cache hits. `textureProbe.uploadAttempts` sums renderer upload attempts from telemetry delivered through the last case, including startup samples; per-case `uploadedTextures` covers only that case. Fetches and uploads are not one-to-one: a completed fetch does not prove decode, upload, or cancellation after a tile leaves the window. In-flight art at the first idle event can wake the renderer, so the zero-frame idle assertion applies only to the default flat run.

`PERF_HEAP=1` can also run without textures. It samples JavaScript heap allocations via Chromium CDP over the whole fixture invocation, including startup and teardown. `heapSampling` reports the sample count, bytes represented by those samples, and the top allocation sites in the built bundle; it asks Chromium to include objects collected by both major and minor GC. It is not an exact allocation total, retained heap size, native/GPU memory, or a per-frame budget. Use runs without `PERF_HEAP` for timing comparisons.

## Native gallery

From the project root, run `npm test -- tests/native` for the native-focused tests. The Linux `nativescript` job in [check.yml](../.github/workflows/check.yml) type-checks the host, builds the Vite native CJS with the bundled engine, then uses NativeScript's webpack config for both iOS and tvOS. It checks that each output has a nonempty bundle and that the copied Inter atlas, metrics, font license and project notices match the native build. To reproduce it with Node 24, run `npm ci` at the root and again in `hosts/nativescript/`, then run `npm run check` and the workflow's bundle step from the host directory. These checks do not run the Apple runtime, create NativeScript platform projects or require Xcode. Native app packaging remains in the manual [Host packages workflow](../.github/workflows/hosts.yml).

On a Mac with Xcode and the matching simulator runtime, follow the [Apple host setup](../hosts/README.md#tvos-and-ios), then run `npm run run:ios` or `npm run run:tvos` from `hosts/nativescript/`. Check the gallery manually:

- Start offline. The first print and focus highlight should paint, and titles and field notes should show Inter glyphs from the bundled font.
- Send Right to select the second print and OK to open its field notes. Back with notes open should be handled by the scene: it closes the notes and keeps focus on that print. Check Back again with no notes open: the scene should leave it unhandled for the host or system.
- Suspend while holding a direction, release it while suspended, then resume. Focus should not keep moving, and a fresh press should work normally.

On physical Apple TV hardware, repeat the input checks with the Siri Remote. Check the system's App Home behavior separately from scene-handled Back. Neither is covered by simulator checks.
