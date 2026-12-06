// SPDX-License-Identifier: BSD-2-Clause

import { WebPlatform, type FetchResponseType } from "@solidtv/renderer/platform";

/** Read bundled data URLs without XHR; Chrome 38 rejects data: requests from file: pages. */
export class PackagedWebPlatform extends WebPlatform {
  override async fetch(url: string, type: FetchResponseType): Promise<unknown> {
    if (!url.startsWith("data:")) return super.fetch(url, type);
    const comma = url.indexOf(",");
    if (comma === -1) throw new Error("Malformed data URL: no payload");
    const header = url.slice(5, comma);
    const payload = url.slice(comma + 1);
    if (type === "json" && !header.endsWith(";base64")) return JSON.parse(decodeURIComponent(payload));
    if (!header.endsWith(";base64")) return super.fetch(url, type);

    const raw = atob(payload);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    if (type === "arraybuffer") return bytes.buffer;
    if (type === "blob") return new Blob([bytes.buffer], { type: header.split(";")[0] });
    // A font's glyph names are UTF-8, not the Latin-1 string returned by atob.
    if (typeof TextDecoder !== "undefined") return JSON.parse(new TextDecoder().decode(bytes));
    const encoded = new Array<string>(bytes.length);
    for (let i = 0; i < bytes.length; i++) encoded[i] = "%" + (bytes[i] + 256).toString(16).slice(1);
    return JSON.parse(decodeURIComponent(encoded.join("")));
  }
}
