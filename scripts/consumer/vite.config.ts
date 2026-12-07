// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vite";
import { svelteTV } from "sveltetv/vite";

export default defineConfig({ plugins: svelteTV(), logLevel: "warn" });
