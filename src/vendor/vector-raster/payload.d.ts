// SPDX-License-Identifier: Apache-2.0
declare module "virtual:sveltetv-vector-raster" {
  export function createResvgExports<T>(imports: {
    wbg: Record<string, (...args: number[]) => number | void>;
  }): T;
}
