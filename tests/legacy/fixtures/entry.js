// SPDX-License-Identifier: BSD-2-Clause

import { flushSync, mount } from "svelte";
import { createClassComponent } from "svelte/legacy";
import App from "./App.svelte";
import DeepState from "./DeepState.svelte";

export function mountApp() {
  return mount(App, { target: document.body });
}

export function mountDeepState(array) {
  return mount(DeepState, { target: document.body, props: { array } });
}

export function mountLegacyClass() {
  createClassComponent({ component: App, target: document.body });
}

export { flushSync };
