# Gallery hosts

- Build and sideload commands are in [README.md](README.md). These shells run the example gallery only. Keep scene code in `examples/gallery/src`, where every host uses it.
- Tizen and webOS launch from `file://`. Keep their scripts classic, local and self-contained; allow font data URLs to avoid a local-file XHR. ES5 parsing is a gate, not proof of compatibility with historical browser APIs.
- Android's WebView serves only the APK's assets on an intercepted HTTPS origin. Don't add a JavaScript bridge or enable universal file access for local resources.
- Xbox's WebView2 serves the packaged `dist/browser/` on a virtual HTTPS host and never takes focus. XAML preview handlers forward controller keys as DOM events; keep native XY focus and `BackRequested` out of the scene's way.
- On Apple, load the canvas polyfill and local shims before requiring the Vite scene, which bundles the engine. Pass the ready Canvas view explicitly; NativeScript owns its layout while the engine sizes only the GL buffer. Release held keys before the renderer pauses on suspend, and leave unhandled Menu presses to tvOS.
