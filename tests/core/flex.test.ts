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

  it("wraps an item that would overlap the end padding", () => {
    const n = node({ width: 350, height: 0, padding: 50, flexWrap: "wrap" }, [
      { width: 100, height: 50 },
      { width: 100, height: 50 },
      { width: 100, height: 50 },
    ]);
    layout(n);
    expect(child(n, 2).x).toBe(50);
  });

  it("sizes each wrapped line by its largest item", () => {
    const n = node({ width: 200, height: 500, flexWrap: "wrap", alignItems: "center" }, [
      { width: 100, height: 20 },
      { width: 100, height: 80 },
      { width: 100, height: 20 },
    ]);
    layout(n);
    expect(child(n, 0).y).toBe(30);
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

  it("separates wrapped rows by rowGap and wrapped columns by columnGap", () => {
    const row = node({ width: 200, height: 500, flexWrap: "wrap", rowGap: 10, columnGap: 30 }, [
      { width: 100, height: 50 },
      { width: 100, height: 50 },
      { width: 100, height: 50 },
    ]);
    layout(row);
    expect(child(row, 2).y).toBe(60);

    const column = node(
      { width: 500, height: 200, flexDirection: "column", flexWrap: "wrap", rowGap: 30, columnGap: 10 },
      [
        { width: 50, height: 100 },
        { width: 50, height: 100 },
        { width: 50, height: 100 },
      ],
    );
    layout(column);
    expect(child(column, 2).x).toBe(60);
  });
});

describe("flexLayout", () => {
  it("aligns items on the cross axis within the padding", () => {
    const n = node({ width: 400, height: 100, padding: 10, flexBoundary: "fixed" }, [
      { width: 100, height: 50, alignSelf: "flexEnd" },
      { width: 100, height: 50, alignSelf: "center" },
    ]);
    flexLayout(n);
    expect(child(n, 0).y).toBe(40);
    expect(child(n, 1).y).toBe(25);
  });

  it("fits a calculated height to its items and padding", () => {
    const n = node({ width: 400, height: 999, padding: 10, _calcHeight: true }, [
      { width: 100, height: 50, alignSelf: "center" },
    ]);
    flexLayout(n);
    expect(n.height).toBe(70);
    expect(child(n, 0).y).toBe(10);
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
