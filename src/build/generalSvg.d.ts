// SPDX-License-Identifier: Apache-2.0

import type { SvgVectorData } from "../vector.js";
import type { VectorAssetsOptions } from "../vite.js";

export function normalizeGeneralSvg(svg: string, file?: string, options?: VectorAssetsOptions): Promise<Pick<SvgVectorData, "viewBox" | "svg">>;
