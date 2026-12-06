// SPDX-License-Identifier: BSD-2-Clause

import { defineConfig } from "vite";
import { svelteTV } from "sveltetv/vite";

export default defineConfig({ plugins: svelteTV(), logLevel: "warn" });
