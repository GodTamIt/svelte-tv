// SPDX-License-Identifier: BSD-2-Clause

import type { Plugin, PluginOption } from "vite";
export function svelteTV(): PluginOption[];
/** Keeps handler props on `<view>` and `<text>` from becoming Svelte listeners. `svelteTV()` includes it; list it before `svelte()` otherwise. */
export function sceneHandlers(): Plugin;
