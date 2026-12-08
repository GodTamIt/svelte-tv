# Legacy builds with Vite

Import the build plugins from `svelte-tv-native/build` in a Vite config. They run in Node, not in the TV application. This example uses Node 24.15 or newer on the 24.x LTS line, as `package.json` requires.

In a project with `svelte-tv-native` installed, install the build tools:

```sh
npm install -D vite@^8.4.1 @babel/core@^8.1.5 @babel/preset-env@^8.1.5 acorn@^8.19.0 terser@^5.51.4
```

## Packaged apps (`file:`)

Install the HTML parser and polyfills, then create these three files:

```sh
npm install -D parse5@8.1.1 core-js@^3.51.0
```

```html
<!-- index.html -->
<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>TV app</title></head>
  <body>
    <main id="app"></main>
    <script type="module" src="./src/main.ts"></script>
  </body>
</html>
```

```ts
// src/main.ts
const app = document.querySelector('#app');
if (app) app.textContent = Array.from(['Hello', 'TV']).join(' ');
```

```js
// vite.config.mjs
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { classicPage } from 'svelte-tv-native/build';

export default defineConfig({
  base: './',
  plugins: [classicPage({
    index: fileURLToPath(new URL('./index.html', import.meta.url)),
    entry: './src/main.ts',
    fileName: 'app.js',
  })],
});
```

Run `npx vite build` and open `dist/index.html` directly from disk. Deploy `dist/` with the TV host's packaging metadata. The plugin sets up a single IIFE entry, lowers it to ES5, and prepends separately lowered `core-js` polyfills. It replaces the one matching module script with `<script defer src="./app.js"></script>` and preserves the rest of the page as written. The `entry` path is relative to `index` and must match the parsed `src` exactly. The bootstrap must have no inline code, no other script may reuse that entry, and no other module script is allowed. The rest of the HTML is not processed by Vite; use local asset URLs and put files referenced directly from HTML in `public/` so Vite copies them.

`classicPage()` does not support sourcemaps: the final script is lowered and prepended with polyfills after Vite generates the bundle.

## Hosted apps (HTTP(S))

Install `@vitejs/plugin-legacy` alongside the build tools above, and use this config instead with the same HTML and app entry:

```sh
npm install -D @vitejs/plugin-legacy@^8.2.4
```

```js
// vite.config.mjs
import legacy from '@vitejs/plugin-legacy';
import { defineConfig } from 'vite';
import { legacyES5 } from 'svelte-tv-native/build';

export default defineConfig({
  base: './',
  plugins: [
    legacy({
      targets: ['ie 11'],
      modernTargets: ['chrome>=64', 'firefox>=67', 'safari>=11.1', 'edge>=79'],
      modernPolyfills: true,
    }),
    legacyES5(),
  ],
});
```

Run `npx vite build` and serve `dist/` over HTTP(S). `legacyES5()` supplements `@vitejs/plugin-legacy`: it restores Unicode regexp literals for the legacy Babel pass and lowers legacy chunks that still contain syntax newer than ES5. It does not replace Vite's modern/legacy loader or configure browser targets. Do not combine it with `classicPage()`.

For Svelte TV scenes, also add `svelteTV()` from `svelte-tv-native/vite` and `legacyProps()` from `svelte-tv-native/legacy`, as in the [gallery config](../examples/gallery/vite.config.ts). ES5 syntax and the included polyfills do not guarantee device APIs such as WebGL or native `Proxy`; verify the output on the target hardware.
