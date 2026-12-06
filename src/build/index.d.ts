// SPDX-License-Identifier: BSD-2-Clause

import type { Plugin } from "vite";

export interface ClassicPageOptions {
  /** Absolute path to the input HTML page. */
  index: string;
  /** Entry path relative to the page, exactly as written in the module script's src. */
  entry: string;
  /** Filename of the generated classic script, e.g. app.js. */
  fileName: string;
}

export function classicPage(options: ClassicPageOptions): Plugin;
export function legacyES5(): Plugin;
