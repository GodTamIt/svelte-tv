// SPDX-License-Identifier: BSD-2-Clause

import { describe, expect, it } from "vitest";
import { emptyWindow, virtualWindow } from "../../src/navigation/utils/virtualWindow.js";

const compute = (
  cursor: number, scroll: "auto" | "always" | "edge" | "none", wrap = false,
  total = 12, scrollIndex = 0,
) => virtualWindow(emptyWindow, cursor, 0, total, 4, 2, scrollIndex, scroll, wrap);

describe("virtual window", () => {
  it("uses the mounted slot for a jump near the end", () => {
    expect(compute(11, "auto")).toMatchObject({ start: 8, selected: 3, length: 4, cursor: 11 });
    expect(compute(11, "always")).toMatchObject({ start: 6, selected: 5, length: 6, cursor: 11 });
  });

  it("keeps the start within the data when jumping before the scroll index", () => {
    expect(compute(1, "auto", false, 12, 3)).toMatchObject({ start: 0, selected: 1 });
  });

  it("does not mount duplicate indices when the wrap buffer exceeds the item count", () => {
    expect(compute(0, "none", true, 5)).toMatchObject({ start: 4, selected: 1, length: 5 });
  });
});
