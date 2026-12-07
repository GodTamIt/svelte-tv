# Platforms

The component tree is shared. Choose a **build format** for the loader on the device and a **backend** for what it can draw. A WebView, a DOM renderer and a native canvas are not interchangeable.

Run `npm run build -- --mode <target>` from the worktree. Output goes to `dist/<target>/`. `npm run build:all` builds the full matrix, including the scene used by both Apple hosts.

| Target | Where it runs | What to deploy |
| --- | --- | --- |
| `browser` | Desktop browsers and hosted TV browsers with WebGL, including Vizio SmartCast, Hisense and Titan OS; Xbox One and Series X\|S via WinUI 2 WebView2 | Modern modules and classic legacy chunks share `dist/browser/index.html`. Host it over HTTPS for SmartCast, or package the same output locally for Xbox. See the [hosts guide](../hosts/README.md). |
| `dom` | Browsers without WebGL, including the PlayStation browser deployment path | Serve `dist/dom/`. The scene uses HTML elements and system fonts; GPU shaders and SDF text are not available on this backend. |
| `tizen` | Samsung Tizen TVs, targeting Tizen 3 (2017) onward | `dist/tizen/` contains `config.xml`, the icon, the classic script and the entry page. Package and sign it with the Samsung TV SDK. |
| `webos` | LG webOS TVs, targeting webOS 3 (2016) onward | Package `dist/webos/` with `ares-package dist/webos --no-minify`. Install the IPK on a TV with Developer Mode enabled. |
| `android` | Android TV, Google TV and Fire TV | Build `dist/android/`, then `gradle -p hosts/android :app:assembleDebug` with JDK 17 and Android SDK 35. The host serves the assets inside a hardware-accelerated WebView. |
| `firebolt` | Hosted apps on RDK/Firebolt devices such as Comcast, Sky and Xumo | Serve `dist/firebolt/` over HTTPS. Register the URL with the operator's launcher; a desktop browser has no Firebolt lifecycle service. |
| `native` | tvOS and iOS via NativeScript | Vite bundles the scene and WebGL engine into `dist/native/gallery.cjs`, **not** an installable Apple app. In `hosts/nativescript/`, run `npm ci`, then `npm run run:tvos` or `npm run run:ios` on a Mac with Xcode and the matching simulator. Devices need signing. |

## Legacy engines

- The Tizen and webOS builds must load from `file://` without module scripts, dynamic imports or cross-origin asset fetches. A successful Vite dev-server run does not test this path.
- ES5 syntax and runtime support are separate gates. Acorn checks the emitted classic scripts. `core-js` provides built-ins; [the version-locked Svelte adapter](../src/legacy/README.md) handles stable-shape props on engines without `Proxy`. Use `$state.raw` with reassignment for reactive objects and arrays on these devices.
- Use `svelteTV()` and `legacyProps()` together for a TV app that covers the oldest engines. Use the [classic build recipe](legacy-build.md) for an external app, or the [gallery build config](../examples/gallery/vite.config.ts) for a complete working example. Applying the prop adapter alone does not produce ES5.
- webOS 3 and Tizen 3 report no `KeyboardEvent.key`. The default map covers numeric arrows, Enter, Back, Escape and Samsung media transport codes. Media actions such as `onMediaPlayPause` and `onMediaPlayPauseRelease` also accept standard key names. Map extra keys by name and code in `useFocusManager`.
- The bundled WebGL engine in [`src/engine/`](../src/engine/) does not provide a Canvas2D backend. Use `native`, not `dom`, on Apple TV: the host provides a native WebGL canvas, not HTML.

## Device acceptance

[The smoke test](testing.md) checks a painted scene and responds to remote input in Chromium. It does not exercise vendor package signatures, the Siri Remote, the Firebolt service or a TV's GPU driver. Before distribution, run the hosted app or install its package on the target and check startup, text, directional focus, select, media keys, handled and unhandled Back, suspend and resume. No store approvals or hardware certifications are implied.
