// SPDX-License-Identifier: Apache-2.0
import type { VectorData } from '../../../vector.js';
import { NULL } from '../nodes/NodeFlags.js';
import { KIND_VECTOR, type TextureStore } from './TextureStore.js';

export interface VectorTextureProps {
  vector: VectorData;
  w: number;
  h: number;
  maxRetryCount: number;
}

const identities = new WeakMap<TextureStore, {
  ids: WeakMap<VectorData, number>;
  next: number;
}>();

/** Look up an exact device size, without taking a reference or want. */
export function vectorTexture(
  store: TextureStore,
  vector: VectorData,
  w: number,
  h: number,
  create: boolean,
): number {
  if (!(w > 0 && h > 0 && Number.isSafeInteger(w) && Number.isSafeInteger(h))) {
    return NULL;
  }
  let identity = identities.get(store);
  let id = identity?.ids.get(vector);
  if (id === undefined) {
    if (create === false) {
      return NULL;
    }
    if (identity === undefined) {
      identity = { ids: new WeakMap(), next: 1 };
      identities.set(store, identity);
    }
    id = identity.next++;
    identity.ids.set(vector, id);
  }
  const key = `VectorTexture,${id},${w},${h}`;
  const cached = store.cache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  if (create === false) {
    return NULL;
  }
  const props: VectorTextureProps = { vector, w, h, maxRetryCount: 0 };
  return store.create(KIND_VECTOR, props, key);
}
