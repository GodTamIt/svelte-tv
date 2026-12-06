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

The script waits for the gallery to paint the first print and focus highlight, presses ArrowRight and waits for the second print and highlight, then presses Enter and checks for a field-notes marker. It samples exact colors from in-memory screenshots; it does not write screenshot files or use golden images. Startup, console, network and paint failures are reported by mode and exit nonzero.

## NativeScript wrapper

The Linux `nativescript` job in [check.yml](../.github/workflows/check.yml) type-checks the wrapper once, builds the native scene, then bundles the iOS and tvOS host entry with NativeScript's webpack config and verifies the copied font files. To reproduce it with Node 24, run `npm ci` at the root and again in `hosts/nativescript`, then run `npm run check` and the bundle step from that directory. The job does not create NativeScript platform projects or require Xcode. Native app packaging remains in the manual [Host packages workflow](../.github/workflows/hosts.yml).
