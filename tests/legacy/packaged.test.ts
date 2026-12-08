// SPDX-License-Identifier: Apache-2.0

import { afterEach, expect, it, vi } from "vitest";
import { PackagedWebPlatform } from "svelte-tv-native/packaged";

afterEach(() => vi.unstubAllGlobals());

it("reads bundled glyph metadata on a file origin without XHR or TextDecoder", async () => {
  vi.stubGlobal("TextDecoder", undefined);
  const atlas = { chars: [{ char: "Ω" }, { char: "Ж" }] };
  const url = `data:application/json;base64,${Buffer.from(JSON.stringify(atlas)).toString("base64")}`;
  const platform = new PackagedWebPlatform();
  expect(await platform.fetch(url, "json")).toEqual(atlas);
  const image = await platform.fetch("data:image/png;base64,iVBORw==", "blob") as Blob;
  expect(image.type).toBe("image/png");
  expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([137, 80, 78, 71]);
});
