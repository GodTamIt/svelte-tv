// SPDX-License-Identifier: Apache-2.0

export function encodeUtf8(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length * 3);
  let pos = 0;
  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdfff) {
      const low = value.charCodeAt(i + 1);
      if (code <= 0xdbff && low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + low - 0xdc00;
        i++;
      } else {
        code = 0xfffd;
      }
    }
    if (code <= 0x7f) {
      bytes[pos++] = code;
    } else if (code <= 0x7ff) {
      bytes[pos++] = 0xc0 | (code >>> 6);
      bytes[pos++] = 0x80 | (code & 63);
    } else if (code <= 0xffff) {
      bytes[pos++] = 0xe0 | (code >>> 12);
      bytes[pos++] = 0x80 | ((code >>> 6) & 63);
      bytes[pos++] = 0x80 | (code & 63);
    } else {
      bytes[pos++] = 0xf0 | (code >>> 18);
      bytes[pos++] = 0x80 | ((code >>> 12) & 63);
      bytes[pos++] = 0x80 | ((code >>> 6) & 63);
      bytes[pos++] = 0x80 | (code & 63);
    }
  }
  return bytes.subarray(0, pos);
}

const hex = "0123456789abcdef";

export function decodeUtf8(bytes: Uint8Array): string {
  let encoded = "";
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!;
    encoded += `%${hex[byte >>> 4]}${hex[byte & 15]}`;
  }
  return decodeURIComponent(encoded);
}
