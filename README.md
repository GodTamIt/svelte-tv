# Svelte TV

Svelte TV builds remote-controlled interfaces with Svelte 5. A `<view>` in a Svelte component is a scene node, not an HTML element. Svelte updates that node directly; [the SolidTV renderer](https://github.com/solid-tv/renderer) handles textures, SDF text, shaders and drawing. No SolidJS runtime or browser DOM is required by the component tree.

This is a port of [`@solidtv/solid` 1.7.4](https://github.com/solid-tv/solid/tree/b79a89c863576640393af39e915ac20494e2d8e1) to Svelte 5, with its own transitions, focus handling and fixes. The [gallery](examples/gallery/src/App.svelte) is an app built with the public API: move left or right to browse the prints, then press OK to read the field notes.

`sveltetv` is not associated in any way with the `svelte-tv` package on npm.

## Run the gallery

From the `main/` worktree, with Node 24 or the [Nix shell](CONTRIBUTING.md):

```sh
npm ci
npm run dev
npm run check
npm run build
```

## Use it in an app

The renderer protocol is experimental, so `sveltetv` pins the exact Svelte version it was built against; install that one.

```sh
npm install sveltetv svelte@5.60.2
npm install -D vite@8.4.1 @sveltejs/vite-plugin-svelte@7.3.3
```

In `vite.config.ts`, use `svelteTV()` **instead of** the DOM Svelte plugin. Both app components and library components must compile for `sveltetv/renderer`.

```ts
import { defineConfig } from "vite";
import { svelteTV } from "sveltetv/vite";

export default defineConfig({ plugins: svelteTV() });
```

`App.svelte`:

```svelte
<script lang="ts">
  import { View, useFocusManager } from "sveltetv";

  useFocusManager();
  let selected = $state(false);
</script>

<View autofocus width={320} height={180}
  color={selected ? 0xe5dbbaff : 0x55727aff}
  onEnter={() => { selected = !selected; return true; }} />
```

Create a `<div id="app"></div>` in the host page, then mount the scene. The native host binds a canvas instead. [`startGallery`](examples/gallery/src/main.ts) shows how to size the stage and load a font before drawing text.

```ts
import { createRenderer } from "sveltetv";
import App from "./App.svelte";

const scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, "app");
scene.render(App);
// When leaving the host: scene.destroy();
```

WebGL scenes register the built-in shaders before mounting. Add custom shader
names with `scene.renderer.registerShaderType()` before `scene.render(App)`.
To replace a built-in name, pass `{ defaultShaders: false }` to `createRenderer()`
and register your replacements and any other built-ins you need (using the
individual registration helpers from `sveltetv/shaders`) before rendering.
The option does not enable shaders on the DOM backend or in shader-disabled builds.

## Where to look

- [`src/core/`](src/core/) — scene graph, styles, flex layout, focus, shaders, text and the DOM backend.
- [`src/renderer.ts`](src/renderer.ts) — Svelte fragments, scene elements, text and anchors. `{#if}`, keyed `{#each}`, snippets and runes are Svelte's own.
- [`src/navigation/`](src/navigation/) — rows, columns, grids, lists and remote input.
- [Component guide](docs/components.md) — scene composition, accessibility and routing with [`sveltetv/primitives`](src/primitives.ts).
- [Svelte compatibility](docs/svelte.md) and [scene architecture](docs/architecture.md) — writing scene components and understanding which layer owns frame work.
- [Platforms](docs/platforms.md) — build formats and compatibility limits; [host recipes](hosts/README.md) cover packaging and installation.
- [Tests](docs/testing.md) and [scene inspection](docs/inspection.md) — how to verify the scene beyond a successful compilation.
- [Contributing](CONTRIBUTING.md) — development shell, worktrees and checks; [releasing](docs/releasing.md) — publishing a version to npm.

## License

Svelte TV is licensed under [Apache-2.0](LICENSE). Code and tests adapted from [`@solidtv/solid` 1.7.4](https://github.com/solid-tv/solid/tree/b79a89c863576640393af39e915ac20494e2d8e1), `@solidtv/renderer` and `@solidtv/nativescript` retain their [Apache-2.0 terms](LICENSES/Apache-2.0.txt). Portions adapted from Svelte retain their [MIT terms](LICENSES/Svelte-MIT.txt). See [NOTICE](NOTICE) for upstream attribution. The example ships [Inter under the SIL Open Font License](examples/gallery/public/fonts/Inter.txt).
