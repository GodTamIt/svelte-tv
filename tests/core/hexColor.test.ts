// SPDX-License-Identifier: BSD-2-Clause

import { expect, it } from "vitest";
import { hexColor } from "../../src/utils.js";

it.each([
  ["#fff", 0xffffffff],
  ["#f008", 0xff000088],
  ["#336699", 0x336699ff],
  ["#33669980", 0x33669980],
  ["0xff0000", 0xff0000ff],
  ["0x00ff0080", 0x00ff0080],
  ["336699", 0x336699ff],
])("reads %s as RGBA", (input, expected) => {
  expect(hexColor(input)).toBe(expected);
});
