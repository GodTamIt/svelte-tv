# Svelte without Proxy

Add `legacyProps()` from `src/legacy/plugin.js` alongside the Svelte compiler plugin in the Vite config for browser bundles that must run without `Proxy`. It patches the **client runtime of Svelte 5.60.2** at build time; browsers with `Proxy` continue to run the native Svelte runtime. The plugin does not install a global `Proxy`, change server transforms, lower JavaScript syntax, or polyfill other APIs. Use your platform's usual browser targeting and polyfills separately.

On browsers without `Proxy`:

- `$props()` rest and `<Child {...props} />` use the own keys present at creation. Values remain live, including after replacing a spread object with one of the same shape. Later spreads and explicit props still override earlier ones in source order. A `bind:` setter must be present on the winning prop at creation and stay available.
- Spread objects must be ready when the child is created. Do not add or remove keys or change their enumerability. Use an explicit `undefined` value for an optional key that will be supplied later, or recreate the child with a `{#key ...}` block when the shape changes. Inherited props and dynamic key discovery are not supported.
- Use `$state.raw` for objects and arrays and replace the value to update readers, e.g. `items = [...items, next]`. Nested mutations of raw state are not reactive. Any operation that requests a deep Svelte proxy, including `$state` on a plain object or array, throws a diagnostic instead of silently losing reactivity.
- Use Svelte 5 `mount` and `$props()`. The Svelte 4 component class API, `$$props`, and `$$restProps` are not supported.

The patch relies on Svelte's internal runtime functions. Review those functions and rerun the no-Proxy integration tests before changing the Svelte version.
