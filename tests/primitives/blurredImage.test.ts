// SPDX-License-Identifier: BSD-2-Clause

import { flushSync } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import { mountBlurredImage } from "./blurredImageFixture.svelte.js";

afterEach(() => vi.unstubAllGlobals());

it("skips canvas work for replaced and unmounted image loads", async () => {
  const images: FakeImage[] = [];
  class FakeImage {
    src = "";
    width = 8;
    height = 8;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;

    constructor() { images.push(this); }

    removeAttribute(name: string) {
      if (name === "src") this.src = "";
    }
  }

  const drawImage = vi.fn();
  const toDataURL = vi.fn(() => "data:image/png;base64,active");
  const createElement = vi.fn(() => ({
    getContext: () => ({ filter: "none", drawImage }),
    toDataURL,
  }));
  vi.stubGlobal("Image", FakeImage);
  vi.stubGlobal("document", { createElement });

  const fixture = mountBlurredImage("old.jpg");
  let destroy: (() => void) | undefined = fixture.destroy;
  try {
    const { resource, setSrc } = fixture;
    flushSync();
    const old = images[0]!;
    const oldLoad = old.onload!;
    expect(old.src).toBe("old.jpg");
    expect(resource.loading).toBe(true);

    flushSync(() => setSrc("active.jpg"));
    const active = images[1]!;
    expect(active.src).toBe("active.jpg");
    oldLoad();
    expect(createElement).not.toHaveBeenCalled();
    expect(old).toMatchObject({ src: "", onload: null, onerror: null });

    active.onload!();
    await vi.waitFor(() => expect(resource.loading).toBe(false));
    expect(resource()).toBe("data:image/png;base64,active");
    expect(resource.error).toBeUndefined();
    expect(createElement).toHaveBeenCalledExactlyOnceWith("canvas");
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(active, 0, 0, 8, 8);
    expect(toDataURL).toHaveBeenCalledOnce();
    expect(active).toMatchObject({ src: "", onload: null, onerror: null });

    flushSync(() => setSrc("failed.jpg"));
    expect(resource()).toBe("data:image/png;base64,active");
    const failed = images[2]!;
    failed.onerror!();
    await vi.waitFor(() => expect(resource.loading).toBe(false));
    expect(resource.error).toEqual(new Error("Failed to load image"));
    expect(resource()).toBe("data:image/png;base64,active");
    expect(failed).toMatchObject({ src: "", onload: null, onerror: null });

    flushSync(() => setSrc(null));
    expect(resource()).toBeNull();
    expect(resource.error).toBeUndefined();
    expect(resource.loading).toBe(false);

    flushSync(() => setSrc("pending.jpg"));
    const pending = images[3]!;
    const pendingLoad = pending.onload!;
    destroy();
    destroy = undefined;
    pendingLoad();
    expect(createElement).toHaveBeenCalledOnce();
    expect(pending).toMatchObject({ src: "", onload: null, onerror: null });
    expect(resource()).toBeNull();
  } finally {
    destroy?.();
  }
});
