// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

export { default as HashRouter } from "./HashRouter.svelte";
export { default as MemoryRouter } from "./MemoryRouter.svelte";
export { default as RouteOutlet } from "./RouteOutlet.svelte";
export {
  bindEvent, collectDynamicParams, createHashRouter, createMemoryRouter, createMemoWithoutProxy,
  hashParser, KeepAliveRoute, matchRoute, resolveRoute, SUPPORTS_PROXY, useLocation, useNavigate, useRouter,
} from "./routerState.js";
export type { NavigateOptions, RouteDefinition, RouteLocation, RouteProps, Router, RouterProps } from "./routerState.js";
export { default as KeepAlive } from "./KeepAlive.svelte";
export {
  clearKeepAlive, clearKeepAliveRoute, clearKeepAliveRouteCache, keepAliveElements, keepAliveRouteElements,
  removeKeepAlive, removeKeepAliveRoute, storeKeepAlive, storeKeepAliveRoute, type KeepAliveElement,
} from "./keepAlive.js";
