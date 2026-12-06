// SPDX-License-Identifier: BSD-2-Clause

import { getContext, setContext } from "svelte";

const shownContext = Symbol("sveltetv.shown");
type Shown = () => boolean;

/**
 * Whether the content around the caller is on screen, for what it renders
 * elsewhere, such as a Portal's content. Call during component setup.
 */
export function useShown(): Shown {
  return getContext<Shown | undefined>(shownContext) ?? (() => true);
}

/**
 * Hides the content below while `shown` is false, within whatever already
 * hides it. A component that mounts its children itself passes the
 * context map they mount with.
 */
export function provideShown(shown: Shown, context?: Map<unknown, unknown>): void {
  const outer = useShown();
  const value: Shown = () => outer() && shown();
  if (context) context.set(shownContext, value);
  else setContext(shownContext, value);
}
