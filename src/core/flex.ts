// SPDX-License-Identifier: Apache-2.0
// Modified for Svelte TV.

import { type ElementNode } from "./elementNode.js";
import { isTextNode, isElementText } from "./utils.js";
import { isDev } from "./env.js";
import { scratch } from "./layoutScratch.js";

export default function (node: ElementNode): boolean {
  const direction = node.flexDirection || "row";
  const isRow = direction === "row" || direction === "row-reverse";
  const isReverse =
    direction === "row-reverse" || direction === "column-reverse";
  const dimension = isRow ? "width" : "height";
  const crossDimension = isRow ? "height" : "width";
  const marginOne = isRow ? "marginLeft" : "marginTop";
  const crossMarginOne = isRow ? "marginTop" : "marginLeft";
  const marginTwo = isRow ? "marginRight" : "marginBottom";
  const crossMarginTwo = isRow ? "marginBottom" : "marginRight";
  const minDimension = isRow ? "minWidth" : "minHeight";
  const crossMinDimension = isRow ? "minHeight" : "minWidth";

  const children = node.children;
  const numChildren = children.length;

  if (numChildren === 0) {
    return false;
  }

  const processableChildrenIndices: number[] = [];
  let hasOrder = false;
  let totalFlexGrow = 0;

  for (let i = 0; i < numChildren; i++) {
    const c = children[i]!;

    // Not displayed: no room, and its size may never be measured.
    if (isTextNode(c) || c.flexItem === false || c._display === "none") {
      continue;
    }

    if (isElementText(c) && c.text && !(c.width || c.height)) {
      return false;
    }

    if (c.flexOrder !== undefined) {
      hasOrder = true;
    }

    const flexGrow = c.flexGrow;
    if (flexGrow !== undefined && flexGrow >= 0) {
      totalFlexGrow += flexGrow;
    }

    if (c[minDimension] && (c[dimension] || 0) < c[minDimension]) {
      c[dimension] = c[minDimension]!;
    }

    if (
      c[crossMinDimension] &&
      (c[crossDimension] || 0) < c[crossMinDimension]
    ) {
      c[crossDimension] = c[crossMinDimension]!;
    }

    processableChildrenIndices.push(i);
  }

  if (hasOrder) {
    processableChildrenIndices.sort((aIdx, bIdx) => {
      const a = children[aIdx] as ElementNode;
      const b = children[bIdx] as ElementNode;
      return (a.flexOrder || 0) - (b.flexOrder || 0);
    });
  }

  if (isReverse || node.direction === "rtl") {
    processableChildrenIndices.reverse();
  }

  const numProcessedChildren = processableChildrenIndices.length;
  if (numProcessedChildren === 0) {
    return false; // No layout changes if no processable children
  }

  const prop = isRow ? "x" : "y";
  const crossProp = isRow ? "y" : "x";
  const containerSize = Math.max(
    node[dimension] || 0,
    node[minDimension] || 0,
    0,
  );
  let containerCrossSize = Math.max(
    node[crossDimension] || 0,
    node[crossMinDimension] || 0,
    0,
  );
  const isWrapReverse = node.flexWrap === "wrap-reverse";
  const isWrapping = node.flexWrap === "wrap" || isWrapReverse;
  const gap = (isRow ? node.columnGap : node.rowGap) ?? node.gap ?? 0;
  const justify = node.justifyContent || "flexStart";
  const nodePadding = (node.padding as number) || 0;
  let containerUpdated = false;

  const childMainSizes = scratch(0, numProcessedChildren);
  const childMarginStarts = scratch(1, numProcessedChildren);
  const childMarginEnds = scratch(2, numProcessedChildren);
  const childTotalMainSizes = scratch(3, numProcessedChildren);
  const childCrossSizes = scratch(4, numProcessedChildren);
  const childMarginCrossStarts = scratch(5, numProcessedChildren);
  const childMarginCrossEnds = scratch(6, numProcessedChildren);

  let sumOfFlexBaseSizesWithMargins = 0;

  for (let idx = 0; idx < numProcessedChildren; idx++) {
    const c = children[processableChildrenIndices[idx]!] as ElementNode;

    let baseMainSize = c[dimension] || 0;
    // Grow from the author's size, not last pass's result, so an item can
    // give space back when its siblings get larger.
    if (c._flexSize !== undefined) {
      if (baseMainSize === c._flexSize) {
        baseMainSize = c._flexBaseSize!;
      } else {
        c._flexBaseSize = undefined;
      }
      c._flexSize = undefined;
    }
    const marginStart = (c[marginOne] as number) || 0;
    const marginEnd = (c[marginTwo] as number) || 0;

    childMainSizes[idx] = baseMainSize;
    childMarginStarts[idx] = marginStart;
    childMarginEnds[idx] = marginEnd;
    childTotalMainSizes[idx] = baseMainSize + marginStart + marginEnd;

    childCrossSizes[idx] = c[crossDimension] || 0;
    childMarginCrossStarts[idx] = (c[crossMarginOne] as number) || 0;
    childMarginCrossEnds[idx] = (c[crossMarginTwo] as number) || 0;

    sumOfFlexBaseSizesWithMargins += childTotalMainSizes[idx]!;
  }

  if (totalFlexGrow > 0 && numProcessedChildren > 1) {
    // When flex-grow is used, the container's size is considered fixed for this calculation pass,
    // unless flexBoundary is explicitly set to allow container resizing based on content.
    node.flexBoundary = node.flexBoundary || "fixed";

    // Calculate the total space occupied by gaps between items.
    const totalGapSpace =
      numProcessedChildren > 0 ? gap * (numProcessedChildren - 1) : 0;

    // Calculate the available space for flex items to grow into.
    const availableSpace =
      containerSize -
      nodePadding * 2 -
      sumOfFlexBaseSizesWithMargins -
      totalGapSpace;

    if (availableSpace > 0) {
      for (let idx = 0; idx < numProcessedChildren; idx++) {
        const c = children[processableChildrenIndices[idx]!] as ElementNode;
        const flexGrowValue = c.flexGrow;
        if (flexGrowValue !== undefined && flexGrowValue > 0) {
          const shareOfSpace = (flexGrowValue / totalFlexGrow) * availableSpace;
          const newMainSize = childMainSizes[idx]! + shareOfSpace;
          c._flexBaseSize ??= c[dimension] || 0;
          c._flexSize = newMainSize;
          c[dimension] = newMainSize;
          childMainSizes[idx] = newMainSize;
          childTotalMainSizes[idx] =
            newMainSize + childMarginStarts[idx]! + childMarginEnds[idx]!;
        }
      }
      // prevent infinite loops by only doing this once
      node._containsFlexGrow = node._containsFlexGrow ? null : true;
    } else if (node._containsFlexGrow) {
      node._containsFlexGrow = null;
    } else if (isDev) {
      // No positive space available for items to grow, or items overflow.
      // flex-grow has no effect in this case.
      console.warn(
        "No available space for flex-grow items to expand, or items overflow.",
      );
    }
  }

  // An item flex no longer resizes still holds an old pass's size.
  for (let idx = 0; idx < numProcessedChildren; idx++) {
    const c = children[processableChildrenIndices[idx]!] as ElementNode;
    if (c._flexBaseSize !== undefined && c._flexSize === undefined) {
      c[dimension] = c._flexBaseSize;
      c._flexBaseSize = undefined;
    }
  }

  const align = node.alignItems || (node.flexWrap ? "flexStart" : undefined);
  const doCrossAlign = containerCrossSize || isWrapping
    ? (
        c: ElementNode,
        idx: number,
        crossCurrentPos: number = nodePadding,
        crossSpace: number = containerCrossSize - nodePadding * 2,
      ) => {
        const alignSelf = c.alignSelf || align;
        if (!alignSelf) {
          return;
        }
        if (alignSelf === "flexStart") {
          c[crossProp] = crossCurrentPos + childMarginCrossStarts[idx]!;
        } else if (alignSelf === "center") {
          const marginStart = childMarginCrossStarts[idx]!;
          let free = crossSpace - childCrossSizes[idx]!;
          if (isWrapping) free -= marginStart + childMarginCrossEnds[idx]!;
          c[crossProp] = crossCurrentPos + free / 2 + marginStart;
        } else if (alignSelf === "flexEnd") {
          c[crossProp] =
            crossCurrentPos +
            crossSpace -
            childCrossSizes[idx]! -
            childMarginCrossEnds[idx]!;
        }
      }
    : (_c: ElementNode, _idx: number, _crossCurrentPos: number = 0) => {
        /* no-op */
      };

  if (isWrapping) {
    const crossGap = (isRow ? node.rowGap : node.columnGap) ?? node.gap ?? 0;
    const innerSize = containerSize - nodePadding * 2;
    const lineEnds = scratch(7, numProcessedChildren);
    const lineCrossSizes = scratch(8, numProcessedChildren);
    const lineMainSizes =
      justify === "flexStart" ? undefined : scratch(9, numProcessedChildren);
    let line = 0;
    let lineStart = 0;
    let lineMainSize = 0;
    let measuredCrossSize = nodePadding * 2;

    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const mainSize = childTotalMainSizes[idx]!;
      if (idx > lineStart && lineMainSize + gap + mainSize > innerSize) {
        lineEnds[line] = idx;
        if (lineMainSizes) lineMainSizes[line] = lineMainSize;
        measuredCrossSize += lineCrossSizes[line]! + crossGap;
        line++;
        lineStart = idx;
      }
      lineMainSize = idx === lineStart ? mainSize : lineMainSize + gap + mainSize;
      const crossSize =
        childCrossSizes[idx]! +
        childMarginCrossStarts[idx]! +
        childMarginCrossEnds[idx]!;
      if (crossSize > lineCrossSizes[line]!) lineCrossSizes[line] = crossSize;
    }
    lineEnds[line] = numProcessedChildren;
    if (lineMainSizes) lineMainSizes[line] = lineMainSize;
    measuredCrossSize += lineCrossSizes[line]!;

    const crossIsFixed = node.flexCrossBoundary === "fixed";
    const availableCrossSize = crossIsFixed
      ? node[crossDimension] || 0
      : Math.max(measuredCrossSize, node[crossMinDimension] || 0);
    let crossPos = isWrapReverse ? availableCrossSize - nodePadding : nodePadding;
    let idx = 0;
    for (let i = 0; i <= line; i++) {
      const crossSize = lineCrossSizes[i]!;
      if (isWrapReverse) crossPos -= crossSize;
      const end = lineEnds[i]!;
      let mainPos = nodePadding;
      let spacing = gap;
      if (lineMainSizes) {
        const free = innerSize - lineMainSizes[i]!;
        const count = end - idx;
        if (justify === "center") {
          mainPos += free / 2;
        } else if (justify === "flexEnd") {
          mainPos += free;
        } else if (justify === "spaceBetween" && count > 1) {
          spacing += Math.max(0, free) / (count - 1);
        } else if (justify === "spaceAround") {
          const extra = Math.max(0, free) / count;
          mainPos += extra / 2;
          spacing += extra;
        } else if (justify === "spaceEvenly") {
          const extra = Math.max(0, free) / (count + 1);
          mainPos += extra;
          spacing += extra;
        }
      }
      for (; idx < end; idx++) {
        const c = children[processableChildrenIndices[idx]!] as ElementNode;
        c[prop] = mainPos + childMarginStarts[idx]!;
        mainPos += childTotalMainSizes[idx]! + spacing;
        doCrossAlign(c, idx, crossPos, crossSize);
      }
      crossPos += isWrapReverse ? -crossGap : crossSize + crossGap;
    }

    if (!crossIsFixed && node[crossDimension] !== availableCrossSize) {
      node[`preFlex${crossDimension}`] = node[crossDimension];
      node[crossDimension] = availableCrossSize;
      return true;
    }
    return false;
  }

  let totalItemSize = 0;
  if (
    justify === "center" ||
    justify === "spaceBetween" ||
    justify === "spaceEvenly" ||
    justify === "spaceAround"
  ) {
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      totalItemSize += childTotalMainSizes[idx]!;
    }
  }

  if (isRow && node._calcHeight && !node.flexCrossBoundary) {
    let maxHeight = 0;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      if (childCrossSizes[idx]! > maxHeight) maxHeight = childCrossSizes[idx]!;
    }
    const newHeight = maxHeight ? maxHeight + nodePadding * 2 : node.height;
    if (newHeight !== node.height) {
      containerUpdated = true;
      node.height = containerCrossSize = newHeight;
    }
  }

  let currentPos = nodePadding;
  if (justify === "flexStart") {
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + gap;
      doCrossAlign(c, idx);
    }
    // Update container size
    if (node.flexBoundary !== "fixed") {
      let calculatedSize = currentPos - gap + nodePadding;
      const minSize = node[minDimension] || 0;
      if (calculatedSize < minSize) {
        calculatedSize = minSize;
      }
      if (calculatedSize !== (node[dimension] || 0)) {
        // store the original size for Row & Column
        node[`preFlex${dimension}`] = containerSize;
        node[dimension] = calculatedSize;
        return true;
      }
    }
  } else if (justify === "flexEnd") {
    currentPos = containerSize - nodePadding;
    for (let idx = numProcessedChildren - 1; idx >= 0; idx--) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos - childMainSizes[idx]! - childMarginEnds[idx]!;
      currentPos -= childTotalMainSizes[idx]! + gap;
      doCrossAlign(c, idx);
    }
  } else if (justify === "center") {
    currentPos =
      (containerSize -
        nodePadding * 2 -
        (totalItemSize + gap * (numProcessedChildren - 1))) /
        2 +
      nodePadding;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + gap;
      doCrossAlign(c, idx);
    }
  } else if (
    justify === "spaceBetween" ||
    justify === "spaceAround" ||
    justify === "spaceEvenly"
  ) {
    const free = Math.max(
      0,
      containerSize -
        nodePadding * 2 -
        totalItemSize -
        gap * (numProcessedChildren - 1),
    );
    let spacing = gap;
    if (justify === "spaceBetween") {
      if (numProcessedChildren > 1) spacing += free / (numProcessedChildren - 1);
    } else if (justify === "spaceAround") {
      const extra = free / numProcessedChildren;
      currentPos += extra / 2;
      spacing += extra;
    } else {
      const extra = free / (numProcessedChildren + 1);
      currentPos += extra;
      spacing += extra;
    }
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + spacing;
      doCrossAlign(c, idx);
    }
  }

  return containerUpdated;
}
