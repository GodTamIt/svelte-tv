// SPDX-License-Identifier: BSD-2-Clause

import { describe, expect, it } from "vitest";
import type { ElementNode } from "../../src/core/elementNode.js";
import flex from "../../src/core/flex.js";
import flexLayout from "../../src/core/flexLayout.js";

type Props = Partial<Record<keyof ElementNode, unknown>>;

// Plain objects stand in for nodes: both engines only read and write props.
function node(props: Props, children: Props[] = []): ElementNode {
  return {
    _type: "element",
    ...props,
    children: children.map((c) => ({ _type: "element", children: [], ...c })),
  } as unknown as ElementNode;
}

const child = (n: ElementNode, i: number) => n.children[i] as ElementNode;

describe.each([
  ["flex", flex],
  ["flexLayout", flexLayout],
])("%s", (_name, layout) => {
  it("regrows a flex-grow item from its own size after a sibling changes", () => {
    const n = node({ width: 1000, height: 100 }, [
      { width: 100, height: 50, flexGrow: 1 },
      { width: 100, height: 50 },
    ]);
    layout(n);
    expect(child(n, 0).width).toBe(900);

    child(n, 1).width = 200;
    layout(n);
    layout(n);
    expect(child(n, 0).width).toBe(800);
    expect(child(n, 1).x).toBe(800);

    child(n, 1).width = 1000;
    layout(n);
    expect(child(n, 0).width).toBe(100);
  });

  it("grows from a size the author sets on a grown item", () => {
    const n = node({ width: 1000, height: 100 }, [
      { width: 100, height: 50, flexGrow: 1 },
      { width: 100, height: 50, flexGrow: 1 },
    ]);
    layout(n);
    expect(child(n, 0).width).toBe(500);

    child(n, 0).width = 300;
    layout(n);
    expect(child(n, 0).width).toBe(600);
    expect(child(n, 1).width).toBe(400);
  });

  it("centers items within the padding", () => {
    const n = node({ width: 400, height: 100, padding: 50, justifyContent: "center" }, [
      { width: 100, height: 50 },
    ]);
    layout(n);
    expect(child(n, 0).x).toBe(150);
  });

  it("grows items into the space inside the padding", () => {
    const n = node({ width: 400, height: 100, padding: 50 }, [
      { width: 100, height: 50, flexGrow: 1 },
      { width: 100, height: 50 },
    ]);
    layout(n);
    expect(child(n, 0).width).toBe(200);
    expect(child(n, 1).x).toBe(250);
  });

  it.each([
    ["row", 12, "x", 62],
    ["row", 0, "x", 50],
    ["row", undefined, "x", 70],
    ["column", 12, "y", 62],
    ["column", 0, "y", 50],
    ["column", undefined, "y", 70],
  ] as const)("uses the %s main-axis gap override %s", (direction, gap, axis, offset) => {
    const n = node({
      flexDirection: direction,
      gap: 20,
      rowGap: direction === "column" ? gap : 35,
      columnGap: direction === "row" ? gap : 35,
    }, [
      { width: 50, height: 50 },
      { width: 50, height: 50 },
    ]);
    layout(n);
    expect(child(n, 1)[axis]).toBe(offset);
    expect(n[direction === "row" ? "width" : "height"]).toBe(offset + 50);
  });

  it.each([
    ["spaceBetween", [10, 72, 134]],
    ["spaceAround", [14, 72, 130]],
    ["spaceEvenly", [16, 72, 128]],
  ] as const)("keeps the nowrap row gap with %s", (justifyContent, positions) => {
    const n = node({
      height: 174,
      padding: 10,
      gap: 8,
      rowGap: 20,
      columnGap: 5,
      flexDirection: "column",
      flexWrap: "nowrap",
      justifyContent,
    }, [
      { height: 30 },
      { height: 30 },
      { height: 30 },
    ]);
    layout(n);
    expect(n.children.map((c) => c.y)).toEqual(positions);

    n.height = 130;
    layout(n);
    expect(n.children.map((c) => c.y)).toEqual([10, 60, 110]);
  });

  it("wraps an item that would overlap the end padding", () => {
    const n = node({ width: 350, height: 0, padding: 50, columnGap: 60, flexWrap: "wrap" }, [
      { width: 100, height: 50 },
      { width: 100, height: 50 },
      { width: 100, height: 50 },
    ]);
    layout(n);
    expect(n.children.map((c) => c.x)).toEqual([50, 50, 50]);
    expect(n.children.map((c) => c.y)).toEqual([50, 100, 150]);
  });

  it("sizes each wrapped line by its largest item", () => {
    const n = node({ width: 200, flexWrap: "wrap", alignItems: "center" }, [
      { width: 100, height: 20, marginTop: 9, marginBottom: 3 },
      { width: 100, height: 80 },
      { width: 100, height: 20 },
    ]);
    layout(n);
    expect(child(n, 0).y).toBe(33);
    expect(child(n, 1).y).toBe(0);
    expect(child(n, 2).y).toBe(80);
    expect(n.height).toBe(100);
  });

  it("stacks wrap-reverse lines upward without shrinking the main axis", () => {
    const n = node({ width: 200, height: 500, flexWrap: "wrap-reverse" }, [
      { width: 100, height: 20 },
      { width: 100, height: 80 },
      { width: 100, height: 20 },
    ]);
    for (let pass = 0; pass < 2; pass++) {
      layout(n);
      expect(n.width).toBe(200);
      expect(n.height).toBe(100);
      expect(child(n, 0).y).toBe(20);
      expect(child(n, 1).y).toBe(20);
      expect(child(n, 2).x).toBe(0);
      expect(child(n, 2).y).toBe(0);
    }
  });

  it.each([
    ["wrap", [5, 35]],
    ["wrap-reverse", [85, 45]],
  ] as const)("keeps the fixed cross size with %s", (flexWrap, positions) => {
    const n = node({
      width: 100,
      height: 110,
      padding: 5,
      rowGap: 10,
      flexCrossBoundary: "fixed",
      flexWrap,
      justifyContent: "center",
    }, [
      { width: 60, height: 20 },
      { width: 60, height: 30 },
    ]);
    expect(layout(n)).toBe(false);
    expect(n.height).toBe(110);
    expect(n.children.map((c) => c.y)).toEqual(positions);
  });

  it("stacks reverse-wrapped columns from the minimum width when content is narrower", () => {
    const n = node({
      width: 150,
      minWidth: 110,
      height: 100,
      padding: 5,
      columnGap: 10,
      flexDirection: "column",
      flexWrap: "wrap-reverse",
    }, [
      { width: 20, height: 60 },
      { width: 30, height: 60 },
    ]);
    layout(n);
    expect(n.width).toBe(110);
    expect(n.children.map((c) => c.x)).toEqual([85, 45]);
  });

  it("separates wrapped rows by rowGap and wrapped columns by columnGap", () => {
    const row = node({ width: 230, height: 500, flexWrap: "wrap", rowGap: 10, columnGap: 30 }, [
      { width: 100, height: 50 },
      { width: 100, height: 50 },
      { width: 100, height: 50 },
    ]);
    layout(row);
    expect(child(row, 1).x).toBe(130);
    expect(child(row, 2).y).toBe(60);

    const column = node(
      { width: 500, height: 230, flexDirection: "column", flexWrap: "wrap", rowGap: 30, columnGap: 10 },
      [
        { width: 50, height: 100 },
        { width: 50, height: 100 },
        { width: 50, height: 100 },
      ],
    );
    layout(column);
    expect(child(column, 1).y).toBe(130);
    expect(child(column, 2).x).toBe(60);
  });

  it.each([
    ["center", [40, 80, 25, 95, 30]],
    ["flexEnd", [70, 110, 40, 110, 50]],
    ["spaceBetween", [10, 110, 10, 110, 10]],
    ["spaceAround", [25, 95, 17.5, 102.5, 30]],
    ["spaceEvenly", [30, 90, 20, 100, 30]],
  ] as const)("justifies wrapped lines independently with %s", (justifyContent, positions) => {
    const n = node({
      width: 160,
      padding: 10,
      gap: 15,
      columnGap: 10,
      rowGap: 0,
      flexWrap: "wrap",
      justifyContent,
      alignItems: "flexEnd",
    }, [
      { width: 30, height: 20 },
      { width: 40, height: 50 },
      { width: 60, height: 30 },
      { width: 40, height: 10 },
      { width: 100, height: 20 },
    ]);
    layout(n);
    expect(n.children.map((c) => c.x)).toEqual(positions);
    expect(n.children.map((c) => c.y)).toEqual([40, 10, 60, 80, 90]);
    expect(n.height).toBe(120);
  });

  it("centers reverse-wrapped columns within their own cross sizes", () => {
    const n = node({
      height: 90,
      padding: 5,
      gap: 12,
      rowGap: 0,
      flexDirection: "column",
      flexWrap: "wrap-reverse",
      justifyContent: "center",
      alignItems: "center",
    }, [
      { width: 20, height: 30 },
      { width: 50, height: 30 },
      { width: 30, height: 30 },
    ]);
    for (let pass = 0; pass < 2; pass++) {
      layout(n);
      expect(n.children.map((c) => c.x)).toEqual([62, 47, 5]);
      expect(n.children.map((c) => c.y)).toEqual([15, 45, 30]);
      expect(n.width).toBe(102);
    }
  });

  it("aligns items on the cross axis within the padding", () => {
    const n = node({ width: 400, height: 100, padding: 10, flexBoundary: "fixed" }, [
      { width: 100, height: 50, alignSelf: "flexEnd" },
      { width: 100, height: 50, alignSelf: "center" },
    ]);
    layout(n);
    expect(child(n, 0).y).toBe(40);
    expect(child(n, 1).y).toBe(25);
  });

  it("fits a calculated height to its items and padding", () => {
    const n = node({ width: 400, height: 999, padding: 10, _calcHeight: true }, [
      { width: 100, height: 50, alignSelf: "center" },
    ]);
    layout(n);
    expect(n.height).toBe(70);
    expect(child(n, 0).y).toBe(10);
  });
});

describe("flexLayout", () => {
  it("justifies reverse-wrapped rows inside asymmetric padding overrides", () => {
    const n = node({
      width: 150,
      padding: [9, 20, 15, 10],
      paddingTop: 0,
      paddingRight: 25,
      gap: 5,
      flexWrap: "wrap-reverse",
      justifyContent: "center",
      alignItems: "flexEnd",
    }, [
      { width: 50, height: 14, alignSelf: "center" },
      { width: 55, height: 30 },
      { width: 72, height: 10 },
    ]);
    flexLayout(n);
    expect(n.children.map((c) => c.x)).toEqual([12.5, 67.5, 31.5]);
    expect(n.children.map((c) => c.y)).toEqual([23, 15, 0]);
    expect(n.height).toBe(60);
  });

  it("regrows a flex-shrink item from its own size after a sibling changes", () => {
    const n = node({ width: 500, height: 100 }, [
      { width: 400, height: 50, flexShrink: 1 },
      { width: 200, height: 50 },
    ]);
    flexLayout(n);
    expect(child(n, 0).width).toBe(300);

    child(n, 1).width = 100;
    flexLayout(n);
    expect(child(n, 0).width).toBe(400);
  });
});
