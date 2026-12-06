// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

export const suspenseContext = Symbol("svelte-tv.suspense");
export type RegisterPending = () => () => void;
