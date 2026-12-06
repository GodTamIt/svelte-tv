// SPDX-License-Identifier: BSD-2-Clause

import { createBlurredImage } from "../../src/primitives/createBlurredImage.svelte.js";

export function mountBlurredImage(initialSrc: string) {
  let src = $state.raw<string | null>(initialSrc);
  let resource!: ReturnType<typeof createBlurredImage>;
  const destroy = $effect.root(() => {
    resource = createBlurredImage(() => src);
  });
  return {
    resource,
    setSrc(next: string | null) { src = next; },
    destroy,
  };
}
