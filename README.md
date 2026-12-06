# Svelte TV

Svelte TV builds remote-controlled interfaces with Svelte 5. A `<view>` in a Svelte component is a scene node, not an HTML element. Svelte updates that node directly; [the SolidTV renderer](https://github.com/solid-tv/renderer) handles textures, SDF text, shaders and drawing. No SolidJS runtime or browser DOM is required by the component tree.

This is a port of [`@solidtv/solid` 1.7.4](https://github.com/solid-tv/solid/tree/b79a89c863576640393af39e915ac20494e2d8e1), not the NoFlex media client. The [gallery](examples/gallery/src/App.svelte) is an app built with the public API: move left or right to browse the prints, then press OK to read the field notes.

## Run the gallery

From the `main/` worktree, with Node 24 or the [Nix shell](CONTRIBUTING.md):

```sh
npm ci
npm run dev
npm run check
npm run build
```

## Use it in an app

Install this checkout, not the unrelated `svelte-tv` package on the npm registry. The package ships TypeScript and Svelte source for an app bundler. The renderer protocol is experimental; use the same Svelte compiler and runtime version.

```sh
npm install /path/to/svelte-tv/main svelte@5.60.2
npm install -D vite@8.4.1 @sveltejs/vite-plugin-svelte@7.3.3
```

In `vite.config.ts`, use `svelteTV()` **instead of** the DOM Svelte plugin. Both app components and library components must compile for `svelte-tv/renderer`.

```ts
import { defineConfig } from 'vite';
import { svelteTV } from 'svelte-tv/vite';

export default defineConfig({ plugins: svelteTV() });
```

`App.svelte`:

```svelte
<script lang="ts">
  import { View, useFocusManager } from 'svelte-tv';

  useFocusManager();
  let selected = $state(false);
</script>

<View autofocus width={320} height={180}
  color={selected ? 0xe5dbbaff : 0x55727aff}
  onEnter={() => { selected = !selected; return true; }} />
```

Create a `<div id="app"></div>` in the host page, then mount the scene. The native host binds a canvas instead. [`startGallery`](examples/gallery/src/main.ts) shows how to size the stage and load a font before drawing text.

```ts
import { createRenderer } from 'svelte-tv';
import App from './App.svelte';

const scene = createRenderer({ appWidth: 1920, appHeight: 1080 }, 'app');
scene.render(App);
// When leaving the host: scene.destroy();
```

## Where to look

- [`src/core/`](src/core/) — scene graph, styles, flex layout, focus, shaders, text and the DOM backend.
- [`src/renderer.ts`](src/renderer.ts) — Svelte fragments, scene elements, text and anchors. `{#if}`, keyed `{#each}`, snippets and runes are Svelte's own.
- [`src/navigation/`](src/navigation/) — rows, columns, grids, lists and remote input.
- [Component guide](docs/components.md) — scene composition, accessibility and routing with [`svelte-tv/primitives`](src/primitives.ts).
- [Svelte compatibility](docs/svelte.md) and [scene architecture](docs/architecture.md) — writing scene components and understanding which layer owns frame work.
- [Platforms](docs/platforms.md) — build formats and compatibility limits; [host recipes](hosts/README.md) cover packaging and installation.
- [Tests](docs/testing.md) and [scene inspection](docs/inspection.md) — how to verify the scene beyond a successful compilation.
- [Contributing](CONTRIBUTING.md) — development shell, worktrees and checks.

## License

Svelte TV contributions are [BSD-2-Clause](LICENSE). Code adapted from SolidTV retains its [Apache-2.0 terms](LICENSES/Apache-2.0.txt); see [NOTICE](NOTICE). The example ships [Inter under the SIL Open Font License](examples/gallery/public/fonts/Inter.txt).
