// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vite";
import { svelteTV } from "svelte-tv-native/vite";

export default defineConfig({ plugins: svelteTV(), logLevel: "warn" });
