# Deploy the Svelte TV gallery

From the repository root, run `npm ci` with Node 24. Each `npm run build -- --mode <target>` writes a fresh `dist/<target>/`. The build uses Svelte's custom scene renderer and fixed-shape props runtime on every target.

| Mode | Output | Where it runs |
| --- | --- | --- |
| `browser` | Modern modules plus classic ES5 fallback | HTTP(S) browser with WebGL, or the Xbox WebView2 package |
| `dom` | One classic ES5 script, DOM renderer, shaders off | HTTP(S) browser without WebGL, including PlayStation |
| `tizen` | Classic ES5 script, `config.xml`, icon | Samsung TV `file://` web app |
| `webos` | Classic ES5 script, `appinfo.json`, icons | LG TV `file://` web app |
| `android` | Classic ES5 script and local assets | Android TV WebView inside the APK |
| `firebolt` | Classic ES5 script and local assets | RDK operator-hosted web app |
| `native` | `gallery.cjs` and font files, no HTML | NativeScript host on tvOS or iOS |

The classic files and browser fallback must parse as ES5. This checks syntax, not device APIs: verify first paint, text, remote input, and Back on the oldest hardware you intend to ship. For browser and DOM previews, serve the output directory over HTTP rather than opening the HTML as a local file.

## Network access in consuming apps

The gallery uses bundled assets. Keep its manifests and Android asset interceptor offline; configure network access in the consuming app's own hosts.

- **Android:** Add `android.permission.INTERNET` in the app manifest. Keep the intercepted HTTPS asset origin for bundled files, but let permitted HTTPS API and media requests reach the network rather than returning the gallery's offline 404. Keep top-level WebView navigation restricted. Plain HTTP LAN servers need a separate app-specific transport policy; the Internet permission does not allow cleartext or mixed content.
- **Tizen:** Add the `http://tizen.org/privilege/internet` privilege and `<access origin="…"/>` entries for the required origins in the app's [`config.xml`](https://developer.samsung.com/smarttv/develop/faq/networking-and-connectivity.html).
- **webOS and hosted browsers:** Ordinary HTTP(S) requests do not require a webOS Luna permission. Configure the API for the app's actual origin and any CORS preflights, and check the operator policy for hosted TV deployments.
- **iOS and tvOS:** Keep HTTPS by default. Configure App Transport Security exceptions only where needed. If the iOS app connects to a LAN server, supply `NSLocalNetworkUsageDescription`; add `NSBonjourServices` if it browses for Bonjour services.

On the target device, verify both the API request and media playback. Manifest permissions do not fix CORS, mixed content, or an unreachable LAN server.

## Tizen

Install Tizen Studio with the TV extension and Samsung Certificate Extension. Enable TV developer mode, connect the target in Device Manager and create an active signing profile. If needed, change the package/application IDs in `hosts/tizen/config.xml` before building.

```sh
npm run build -- --mode tizen
tizen package -t wgt -s "$TIZEN_PROFILE" -- dist/tizen
tizen install -n SvelteTV00.wgt -t "$TIZEN_DEVICE" -- dist/tizen
tizen run -p SvelteTV00.gallery -t "$TIZEN_DEVICE"
```

Use the `.wgt` path reported by `tizen package` if the CLI names it differently. On real hardware the first install also needs the TV's device ID on the certificate.

## webOS

Enable the LG Developer Mode app and register the TV via `ares-setup-device` and `ares-novacom --device tv --getkey`. Install the LG webOS TV CLI (`@webos-tools/cli`). Keep `--no-minify` so the packager doesn't rewrite the verified ES5 script.

```sh
npm run build -- --mode webos
ares-package dist/webos --outdir dist --no-minify
ares-install --device tv dist/dev.sveltetv.gallery_0.1.0_all.ipk
ares-launch --device tv dev.sveltetv.gallery
```

## Android TV

Install JDK 17, Gradle 8.11.1, Android SDK Platform 35, Build-Tools 35.0.0 and Platform-Tools. Set `ANDROID_HOME` and accept the SDK licenses. The shell is an Android TV launcher app with an offline hardware-accelerated WebView; it does not require a local web server.

```sh
npm run build -- --mode android
gradle -p hosts/android assembleDebug
adb install -r hosts/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n dev.sveltetv.gallery/.MainActivity
```

Use an Android TV emulator image or a TV with USB/network debugging enabled. The device's System WebView still needs WebGL. This is a debug APK for sideloading; configure release signing separately for distribution.

## Vizio SmartCast

```sh
npm run build -- --mode browser
```

Serve all of `dist/browser/` over HTTPS. Use [Vizio's partner onboarding](https://www.vizio.com/en/content-partners) to register the hosted `index.html` URL. The gallery uses the browser's ordinary remote key events; it has no native wrapper, vendor script, or separate build mode. Check first paint, text, directions and OK on the target firmware. If your app needs to return to the Vizio launcher on unhandled Back, follow the partner guidance for Vizio's companion library.

## Xbox One and Series X|S

On Windows, install Node 24, Visual Studio 2022 with UWP development tools (including C++ v143 UWP tools), and Windows SDK 10.0.26100.0. Microsoft [supports WinUI 2 WebView2 on Xbox](https://learn.microsoft.com/en-us/microsoft-edge/webview2/get-started/winui2#platforms).

```sh
npm run build -- --mode browser
```

Open [`hosts/xbox/Gallery.csproj`](xbox/Gallery.csproj) in Visual Studio and select `x64`. The project packages the same `dist/browser/` output locally; WebView2 loads it from a virtual HTTPS origin so modules and fonts work offline without a web server. Select **Local Machine** to try it on Windows 10 1809 or later before deploying to a console.

Update the console, [activate Xbox Dev Mode](https://learn.microsoft.com/en-us/windows/uwp/xbox-apps/devkit-activation), then select **Remote Machine** in Visual Studio. Enter the console's IP address, choose **Universal (Unencrypted Protocol)** authentication, and start debugging. Pair when prompted. The project defaults to unsigned for Dev Mode deployment. Configure release signing separately; keep signing keys and passwords out of the repository.

On the console, check startup and fonts offline. The D-pad and left stick move focus, A opens or closes field notes, and B sends Back to the scene. The single-page gallery does not quit on unhandled Back. If the page process crashes, the host reloads the gallery; a second crash within a minute shows an error instead. Verify that a tap moves focus once, holding a direction repeats, and input still works after opening and closing the Xbox guide.

## Firebolt / RDK

```sh
npm run build -- --mode firebolt
```

Upload the contents of `dist/firebolt/` to your web host. Register the HTTPS URL for `index.html` through the operator's application catalog; the catalog manifest, permissions and any signing are operator-specific. The launcher must expose a Firebolt transport before startup, such as `window.__firebolt.endpoint` or `window.ServiceManager`. The Firebolt SDK subscribes before signaling ready. The gallery pauses in the background or when suspended, resumes in the foreground, acknowledges unload, and requests close on unhandled Back. Without a launcher transport, the build opens as an ordinary browser preview.

## tvOS and iOS

Use a Mac with Xcode 26.4, the iOS/tvOS platforms and any matching simulator runtimes you need, Node 24 and the Ruby `xcodeproj` gem. Use a UTF-8 locale. The NativeScript host pins the matching canvas alpha and tvOS-capable CLI/runtime. SVG images are not supported by this host.

```sh
npm ci
cd hosts/nativescript
npm ci
LC_ALL=en_US.UTF-8 npm run run:tvos    # or run:ios
LC_ALL=en_US.UTF-8 npm run build:tvos  # or build:ios
```

Vite builds `dist/native/gallery.cjs` with the scene and the WebGL engine from `src/engine/`. NativeScript's webpack includes that bundle and copies the font files. Host-local adapters bind the canvas before loading the scene and bridge remote input and app lifecycle events. On iOS, swipe for arrows, tap for OK, and long-press for Back. See the [native testing checklist](../docs/testing.md#native-gallery) for simulator and device checks. For device builds, change the bundle ID if necessary, add your `DEVELOPMENT_TEAM` to both `App_Resources/*/build.xcconfig` files, then use `npm run scene` and `npx ns run tvos --device <id> --no-hmr` (or `ios`). App Store distribution also requires platform store assets and provisioning; the sample does not include layered Apple TV icons or Top Shelf artwork.
