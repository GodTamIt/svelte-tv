// SPDX-License-Identifier: Apache-2.0

declare module "*.svg?vector" {
  const vector: import("./vector.js").VectorData;
  export default vector;
}
