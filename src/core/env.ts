// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.
// Ported from SolidTV; build flags also work without a Vite global shim.

import { DEV } from "esm-env";

declare const SVELTETV_DOM_RENDERING: boolean | undefined;
declare const SVELTETV_DISABLE_SHADERS: boolean | undefined;

export const isDev = DEV;

/** Whether the DOM renderer is built in */
export const DOM_RENDERING =
  typeof SVELTETV_DOM_RENDERING !== "undefined" &&
  SVELTETV_DOM_RENDERING === true;

/** Whether element shaders are enabled */
export const SHADERS_ENABLED =
  typeof SVELTETV_DISABLE_SHADERS === "undefined" ||
  SVELTETV_DISABLE_SHADERS !== true;
