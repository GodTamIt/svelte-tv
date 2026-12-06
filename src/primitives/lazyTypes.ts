// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { Snippet } from 'svelte';
import type { NewOmit } from '../core/intrinsicTypes.js';
import type { ColumnProps, RowProps } from '../navigation/types.js';

export type LazyProps<T> = NewOmit<RowProps & ColumnProps, 'children'> & {
  each: readonly T[] | undefined | null | false;
  upCount: number;
  buffer?: number;
  delay?: number;
  sync?: boolean;
  eagerLoad?: boolean;
  noRefocus?: boolean;
  children: Snippet<[T, number]>;
};
