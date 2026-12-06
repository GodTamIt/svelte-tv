# Gallery hosts

- Build and sideload commands are in [README.md](README.md). These shells run the example gallery only. Keep scene code in `examples/gallery/src`, where every host uses it.
- Tizen and webOS launch from `file://`. Keep their scripts classic, local and self-contained; allow font data URLs to avoid a local-file XHR. ES5 parsing is a gate, not proof of compatibility with historical browser APIs.
- Android's WebView serves only the APK's assets on an intercepted HTTPS origin. Don't add a JavaScript bridge or enable universal file access for local resources.
- The Apple host binds the canvas before loading the Vite scene, and both use the host's `@solidtv/renderer` instance. Use the runtime/shims entry points of `@solidtv/nativescript`, not its Solid JSX integration.
