// SPDX-License-Identifier: Apache-2.0
// Adapted for Svelte TV; see NativeScript-NOTICE.txt.

interface HostEvent {
  type: string;
  defaultPrevented?: boolean;
}

type Listener = (event: HostEvent) => void;

interface ShimDocument {
  baseURI?: unknown;
  addEventListener?(type: string, listener: Listener): void;
  removeEventListener?(type: string, listener: Listener): void;
  dispatchEvent?(event: HostEvent): boolean;
}

interface LocationTarget {
  location?: unknown;
}

interface ShimHost extends LocationTarget {
  window?: LocationTarget;
  self?: LocationTarget;
  document?: ShimDocument;
  XMLHttpRequest?: { prototype: object };
  TextDecoder?: new () => { decode(bytes: Uint8Array): string };
}

const patchedDocuments = new WeakSet<ShimDocument>();
const patchedXhr = new WeakSet<object>();

function shimDocument(document: ShimDocument) {
  if (patchedDocuments.has(document)) return;
  patchedDocuments.add(document);
  // The polyfill's document has no emitter, so its listener methods drop key events.
  const listeners = new Map<string, Set<Listener>>();
  document.addEventListener = (type, listener) => {
    let set = listeners.get(type);
    if (!set) listeners.set(type, set = new Set());
    set.add(listener);
  };
  document.removeEventListener = (type, listener) => { listeners.get(type)?.delete(listener); };
  document.dispatchEvent = (event) => {
    for (const listener of [...(listeners.get(event.type) ?? [])]) {
      try {
        listener(event);
      } catch (error) {
        console.error(`Uncaught error in a ${event.type} listener`, error);
      }
    }
    return event.defaultPrevented !== true;
  };
}

export const APP_ROOT_URL = "file:///app/";

interface FileXhr {
  open(method: string, url: string, ...args: unknown[]): void;
  _toJSString(data: unknown): string | undefined;
}

function fromByteString(text: string) {
  // The tvOS decoder returns valid UTF-8 as one code unit per byte.
  return decodeURIComponent(text.replace(/[%\x80-\xff]/g, (byte) => `%${byte.charCodeAt(0).toString(16)}`));
}

function shimFileXhr(xhr: NonNullable<ShimHost["XMLHttpRequest"]>, root: string, Decoder: ShimHost["TextDecoder"]) {
  const proto = xhr.prototype as FileXhr;
  if (patchedXhr.has(proto)) return;
  const { open, _toJSString: decode } = proto;
  let fixBytes = false;
  try {
    fixBytes = Decoder !== undefined && new Decoder().decode(new Uint8Array([0xe2, 0x80, 0x94])) === "\xe2\x80\x94";
  } catch {
    // Leave other decoder implementations alone.
  }
  // NativeScript's virtual module root isn't a directory on disk.
  proto.open = function (method, url, ...args) {
    const target = typeof url === "string" && url.startsWith(APP_ROOT_URL) ? root + url.slice(APP_ROOT_URL.length) : url;
    open.call(this, method, target, ...args);
  };
  proto._toJSString = function (data) {
    // The file reader wraps its bytes; the polyfill's text and JSON paths pass the wrapper to the decoder.
    if (data && typeof data === "object" && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data) && "buffer" in data) {
      const text = decode.call(this, data.buffer);
      return fixBytes && text !== undefined ? fromByteString(text) : text;
    }
    return decode.call(this, data);
  };
  patchedXhr.add(proto);
}

export function installShims(host: ShimHost = globalThis as unknown as ShimHost) {
  const { document, XMLHttpRequest } = host;
  if (!document || typeof document.baseURI !== "string" || !document.baseURI.startsWith("/") || !XMLHttpRequest) {
    throw new Error("Load the NativeScript canvas polyfill before installing gallery shims");
  }
  shimDocument(document);
  // The engine reads self.location.protocol at import time; the polyfill supplies an empty href.
  const path = document.baseURI.replace(/\/$/, "");
  const root = `file://${path}/`;
  const pathname = `${path}/index.html`;
  const href = `${root}index.html`;
  const current = host.location as { href?: unknown; protocol?: unknown } | undefined;
  const location = current?.href === href && current.protocol === "file:"
    ? current : { protocol: "file:", href, pathname, origin: "file://", hash: "" };
  host.location = location;
  if (host.window) host.window.location = location;
  if (host.self) host.self.location = location;
  shimFileXhr(XMLHttpRequest, root, host.TextDecoder);
}
