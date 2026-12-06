// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

export type AnyFunction = (this: any, ...args: any[]) => any;

export function chainFunctions<T extends AnyFunction>(...fns: T[]): T;
export function chainFunctions<T extends AnyFunction>(...fns: (T | undefined | null | false)[]): T | undefined;
export function chainFunctions(...fns: (AnyFunction | undefined | null | false)[]): AnyFunction | undefined {
  const handlers = fns.filter((fn): fn is AnyFunction => typeof fn === "function");
  if (handlers.length < 2) return handlers[0];
  return function (this: unknown, ...args: any[]) {
    let result;
    for (const handler of handlers) {
      result = handler.apply(this, args);
      if (result === true) break;
    }
    return result;
  };
}

export const chainRefs = chainFunctions as <T>(
  ...refs: (((node: T) => void) | undefined)[]
) => (node: T) => void;
