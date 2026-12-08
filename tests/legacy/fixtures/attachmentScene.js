// SPDX-License-Identifier: Apache-2.0

import { flushSync, mount, unmount } from "svelte";
import renderer from "svelte-tv-native/renderer";
import Attachments from "../../renderer/Attachments.svelte";

export function mountScene(record) {
  const target = renderer.createElement("view");
  const app = mount(Attachments, { target, renderer, props: { record } });
  flushSync();
  return {
    nodes: target.children.slice(),
    replace: () => flushSync(app.replace),
    clear: () => flushSync(() => app.clear()),
    destroy: () => unmount(app),
  };
}
