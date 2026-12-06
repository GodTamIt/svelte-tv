// SPDX-License-Identifier: BSD-2-Clause

// Layout runs one container at a time and never re-enters itself, so both
// flex engines reuse these working arrays across passes instead of
// allocating each one for every pass.
const buffers: Float64Array[] = [];

/** The scratch array for `slot`, with its first `length` items zeroed. */
export function scratch(slot: number, length: number): Float64Array {
  let buffer = buffers[slot];
  if (!buffer || buffer.length < length) {
    buffers[slot] = buffer = new Float64Array(Math.max(length, 2 * (buffer?.length ?? 8)));
    return buffer;
  }
  // TypedArray#fill is missing from the oldest TV engines.
  for (let i = 0; i < length; i++) buffer[i] = 0;
  return buffer;
}
