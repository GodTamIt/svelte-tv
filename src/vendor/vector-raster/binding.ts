// SPDX-License-Identifier: MPL-2.0
// Adapted from @resvg/resvg-wasm 2.6.2 (yisibl/resvg-js); see LICENSES/resvg-wasm-NOTICES.txt.
import { createResvgExports } from "virtual:sveltetv-vector-raster";
import { decodeUtf8, encodeUtf8 } from "./utf8.js";

interface ResvgExports {
  memory: { readonly buffer: ArrayBuffer };
  __wbindgen_add_to_stack_pointer(delta: number): number;
  __wbindgen_malloc(len: number, align: number): number;
  __wbindgen_exn_store(error: number): void;
  resvg_new(out: number, svg: number, opts: number, optsLen: number, fonts: number): void;
  resvg_imagesToResolve(out: number, tree: number): void;
  resvg_render(out: number, tree: number): void;
  renderedimage_width(image: number): number;
  renderedimage_height(image: number): number;
  renderedimage_pixels(image: number): number;
  __wbg_renderedimage_free(image: number): void;
  __wbg_resvg_free(tree: number): void;
}

export function createRasterizer(): (svg: string, w: number, h: number) => Uint8Array {
  const heap: unknown[] = new Array(128);
  heap.push(undefined, null, true, false);
  let free = heap.length;
  function add(value: unknown): number {
    if (free === heap.length) heap.push(heap.length + 1);
    const idx = free;
    free = heap[idx] as number;
    heap[idx] = value;
    return idx;
  }
  function take(idx: number): unknown {
    const value = heap[idx];
    if (idx >= 132) {
      heap[idx] = free;
      free = idx;
    }
    return value;
  }

  // Unlike Wasm, wasm2js leaves the old buffer intact on growth.
  const memory8 = (): Uint8Array => new Uint8Array(wasm.memory.buffer);
  const memory32 = (): Int32Array => new Int32Array(wasm.memory.buffer);
  const stringAt = (ptr: number, len: number): string => decodeUtf8(memory8().subarray(ptr >>> 0, (ptr >>> 0) + len));
  const wasm: ResvgExports = createResvgExports({ wbg: {
    __wbg_new_28c511d9baebfa89: (ptr, len) => add(new Error(stringAt(ptr, len))),
    __wbindgen_memory: () => add(wasm.memory),
    __wbg_buffer_12d079cc21e14bdb: (idx) => add((heap[idx] as ResvgExports["memory"]).buffer),
    __wbg_newwithbyteoffsetandlength_aa4a17c33a06e5cb: (idx, offset, len) => add(new Uint8Array(heap[idx] as ArrayBuffer, offset >>> 0, len >>> 0)),
    __wbindgen_object_drop_ref: (idx) => { take(idx); },
    __wbg_new_63b92bc8671ed464: (idx) => add(new Uint8Array(heap[idx] as ArrayLike<number>)),
    __wbg_values_839f3396d5aac002: (idx) => {
      const array = heap[idx] as unknown[];
      let i = 0;
      return add({ next: () => i < array.length ? { value: array[i++], done: false } : { done: true } });
    },
    __wbg_next_196c84450b364254: (idx) => {
      try {
        return add((heap[idx] as Iterator<unknown>).next());
      } catch (error) {
        wasm.__wbindgen_exn_store(add(error));
      }
    },
    __wbg_done_298b57d23c0fc80c: (idx) => Number((heap[idx] as IteratorResult<unknown>).done),
    __wbg_value_d93c65011f51a456: (idx) => add((heap[idx] as IteratorResult<unknown>).value),
    __wbg_instanceof_Uint8Array_2b3bbecd033d19f6: (idx) => Number(heap[idx] instanceof Uint8Array),
    __wbindgen_string_get: (out, idx) => {
      const value = heap[idx];
      const bytes = typeof value === "string" ? encodeUtf8(value) : undefined;
      const ptr = bytes === undefined ? 0 : wasm.__wbindgen_malloc(bytes.length, 1) >>> 0;
      if (bytes !== undefined) memory8().set(bytes, ptr);
      const memory = memory32();
      memory[(out >>> 2) + 1] = bytes?.length ?? 0;
      memory[out >>> 2] = ptr;
    },
    __wbg_new_16b304a2cfa7ff4a: () => add([]),
    __wbindgen_string_new: (ptr, len) => add(stringAt(ptr, len)),
    __wbg_push_a5b05aedc7234f9f: (idx, value) => (heap[idx] as unknown[]).push(heap[value]),
    __wbg_length_c20a40f15020d68a: (idx) => (heap[idx] as ArrayLike<unknown>).length,
    __wbg_set_a47bac70306a19a7: (idx, value, offset) => (heap[idx] as Uint8Array).set(heap[value] as ArrayLike<number>, offset >>> 0),
    __wbindgen_throw: (ptr, len) => { throw new Error(stringAt(ptr, len)); },
  } });

  function result(call: (out: number) => void): number {
    const out = wasm.__wbindgen_add_to_stack_pointer(-16);
    try {
      call(out);
      const memory = memory32();
      const word = out >>> 2;
      if (memory[word + 2]) throw take(memory[word + 1]!);
      return memory[word]! >>> 0;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }

  return (svg, w, h) => {
    const tree = result((out) => wasm.resvg_new(out, add(encodeUtf8(svg)), 0, 0, 0));
    try {
      const images = take(result((out) => wasm.resvg_imagesToResolve(out, tree))) as string[];
      if (images.length) throw new Error("SVG contains unresolved external images");
      const image = result((out) => wasm.resvg_render(out, tree));
      try {
        if (wasm.renderedimage_width(image) !== w || wasm.renderedimage_height(image) !== h) {
          throw new Error("SVG raster has the wrong dimensions");
        }
        const pixels = take(wasm.renderedimage_pixels(image));
        if (!(pixels instanceof Uint8Array) || pixels.length !== w * h * 4) {
          throw new Error("SVG raster has the wrong byte length");
        }
        return pixels;
      } finally {
        wasm.__wbg_renderedimage_free(image);
      }
    } finally {
      wasm.__wbg_resvg_free(tree);
    }
  };
}
