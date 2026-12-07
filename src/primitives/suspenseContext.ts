// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.

export const suspenseContext = Symbol("sveltetv.suspense");
export type RegisterPending = () => () => void;
