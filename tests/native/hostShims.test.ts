// SPDX-License-Identifier: Apache-2.0

import { afterEach, expect, it, vi } from "vitest";
import { installShims } from "../../hosts/nativescript/app/hostShims.js";

afterEach(() => vi.unstubAllGlobals());

it("requires the polyfill before installing file and input shims", () => {
  expect(() => installShims({})).toThrow("Load the NativeScript canvas polyfill");
});

it("sets the file origin before the engine initializes and lets it read the packaged atlas", async () => {
  vi.resetModules();
  const self = { location: { protocol: "http", href: "" } };
  vi.stubGlobal("self", self);
  class Xhr {
    url = "";
    open(_method: string, url: string) { this.url = url; }
    _toJSString(data: Uint8Array) { return new TextDecoder().decode(data); }
  }
  const host = { self, window: {}, document: { baseURI: "/sandbox/app" }, XMLHttpRequest: Xhr };
  installShims(host);
  installShims(host);
  const { convertUrlToAbsolute } = await import("../../src/engine/common/utils.js");
  const xhr = new Xhr();
  xhr.open("GET", convertUrlToAbsolute("./fonts/Inter-400.msdf.json"));
  expect(xhr.url).toBe("file:///sandbox/app/fonts/Inter-400.msdf.json");
  xhr.open("GET", "file:///app/fonts/Inter-400.msdf.json");
  expect(xhr.url).toBe("file:///sandbox/app/fonts/Inter-400.msdf.json");
  const buffer = new TextEncoder().encode('{"glyph":"%—"}');
  expect(JSON.parse(xhr._toJSString({ buffer } as unknown as Uint8Array))).toEqual({ glyph: "%—" });
  xhr.open("GET", "https://example.com/asset");
  expect(xhr.url).toBe("https://example.com/asset");
});

it("corrects the tvOS byte-string decoder only on the wrapped file path", () => {
  class ByteStringDecoder {
    decode(bytes: Uint8Array) { return String.fromCharCode(...bytes); }
  }
  class Xhr {
    open() {}
    _toJSString(data: Uint8Array) { return new ByteStringDecoder().decode(data); }
  }
  installShims({ document: { baseURI: "/sandbox/app" }, XMLHttpRequest: Xhr, TextDecoder: ByteStringDecoder });
  const buffer = new TextEncoder().encode("%—📺");
  const xhr = new Xhr();
  expect(xhr._toJSString({ buffer } as unknown as Uint8Array)).toBe("%—📺");
  expect(xhr._toJSString(buffer)).toBe(new ByteStringDecoder().decode(buffer));
});
