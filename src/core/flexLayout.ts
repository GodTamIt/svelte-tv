// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { type ElementNode } from "./elementNode.js";
import { isTextNode, isElementText } from "./utils.js";

function getArrayValue(
  val: number | number[] | undefined,
  index: number,
  defaultValue: number = 0,
): number {
  if (val === undefined) return defaultValue;
  if (typeof val === "number") return val;

  const len = val.length;
  let result;
  if (len === 2) {
    result = index % 2 === 0 ? val[0] : val[1];
  } else if (len === 3) {
    result = index === 0 ? val[0] : index === 2 ? val[2] : val[1];
  } else {
    result = val[index];
  }
  return result ?? defaultValue;
}

export default function (node: ElementNode): boolean {
  const direction = node.flexDirection || "row";
  const isRow = direction === "row" || direction === "row-reverse";
  const isReverse =
    direction === "row-reverse" || direction === "column-reverse";
  const dimension = isRow ? "width" : "height";
  const crossDimension = isRow ? "height" : "width";

  // padding order: Top, Right, Bottom, Left
  const nodePadding = node.padding;
  const paddingTop = node.paddingTop ?? getArrayValue(nodePadding, 0);
  const paddingRight = node.paddingRight ?? getArrayValue(nodePadding, 1);
  const paddingBottom = node.paddingBottom ?? getArrayValue(nodePadding, 2);
  const paddingLeft = node.paddingLeft ?? getArrayValue(nodePadding, 3);

  const paddingStart = isRow ? paddingLeft : paddingTop;
  const paddingEnd = isRow ? paddingRight : paddingBottom;
  const paddingCrossStart = isRow ? paddingTop : paddingLeft;
  const paddingCrossEnd = isRow ? paddingBottom : paddingRight;
  const nodePaddingTotal = paddingStart + paddingEnd;

  const minDimension = isRow ? "minWidth" : "minHeight";
  const crossMinDimension = isRow ? "minHeight" : "minWidth";

  const children = node.children;
  const numChildren = children.length;

  if (numChildren === 0) {
    return false;
  }

  // Optimize arrays caching
  const processableChildrenIndices: number[] = [];
  let hasOrder = false;
  let totalFlexGrow = 0;
  let totalFlexShrink = 0;

  for (let i = 0; i < numChildren; i++) {
    const c = children[i]!;

    if (isElementText(c) && c.text && !(c.width || c.height)) {
      return false; // specific text layout constraint
    }

    if (isTextNode(c) || c.flexItem === false) {
      continue;
    }

    if (c.flexOrder !== undefined) {
      hasOrder = true;
    }

    const flexGrow = c.flexGrow;
    if (flexGrow !== undefined && flexGrow > 0) {
      totalFlexGrow += flexGrow;
    }

    const flexShrink = c.flexShrink;
    if (flexShrink !== undefined && flexShrink > 0) {
      totalFlexShrink += flexShrink;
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

  // Apply reverse layout ordering
  if (isReverse || node.direction === "rtl") {
    processableChildrenIndices.reverse();
  }

  const numProcessedChildren = processableChildrenIndices.length;
  if (numProcessedChildren === 0) {
    return false;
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
  const gap = node.gap || 0;
  const justify = node.justifyContent || "flexStart";
  const align = node.alignItems || (node.flexWrap ? "flexStart" : undefined);
  let containerUpdated = false;

  // Resolve sizes matching old processed calculation
  const childMainSizes = new Float32Array(numProcessedChildren);
  const childMarginStarts = new Float32Array(numProcessedChildren);
  const childMarginEnds = new Float32Array(numProcessedChildren);
  const childTotalMainSizes = new Float32Array(numProcessedChildren);
  const childCrossSizes = new Float32Array(numProcessedChildren);
  const childMarginCrossStarts = new Float32Array(numProcessedChildren);
  const childMarginCrossEnds = new Float32Array(numProcessedChildren);

  let sumOfFlexBaseSizesWithMargins = 0;

  for (let idx = 0; idx < numProcessedChildren; idx++) {
    const c = children[processableChildrenIndices[idx]!] as ElementNode;
    const marginArray = c.margin;
    // index mappings for margins: Top: 0, Right: 1, Bottom: 2, Left: 3
    // if row: main = left/right (3/1),
    let authorSize = c[dimension] || 0;
    // Size from the author's value, not the size an earlier pass grew or
    // shrank it to, so the item follows its siblings when they change.
    if (c._flexSize !== undefined) {
      if (authorSize === c._flexSize) {
        authorSize = c._flexBaseSize!;
      } else {
        c._flexBaseSize = undefined;
      }
      c._flexSize = undefined;
    }
    const flexBasis = c.flexBasis;
    const isBasisAuto = flexBasis === undefined || flexBasis === "auto";
    const computedBasis = isBasisAuto ? authorSize : (flexBasis as number);
    const baseMainSize = isBasisAuto
      ? computedBasis
      : Math.max(computedBasis, c[minDimension] || 0);

    const marginStart = isRow
      ? c.marginLeft || getArrayValue(marginArray, 3)
      : c.marginTop || getArrayValue(marginArray, 0);
    const marginEnd = isRow
      ? c.marginRight || getArrayValue(marginArray, 1)
      : c.marginBottom || getArrayValue(marginArray, 2);
    const marginCrossStart = isRow
      ? c.marginTop || getArrayValue(marginArray, 0)
      : c.marginLeft || getArrayValue(marginArray, 3);
    const marginCrossEnd = isRow
      ? c.marginBottom || getArrayValue(marginArray, 2)
      : c.marginRight || getArrayValue(marginArray, 1);

    childMainSizes[idx] = baseMainSize;
    childMarginStarts[idx] = marginStart;
    childMarginEnds[idx] = marginEnd;
    childTotalMainSizes[idx] = baseMainSize + marginStart + marginEnd;
    childCrossSizes[idx] = c[crossDimension] || 0;
    childMarginCrossStarts[idx] = marginCrossStart;
    childMarginCrossEnds[idx] = marginCrossEnd;

    sumOfFlexBaseSizesWithMargins += childTotalMainSizes[idx]!;
  }

  if ((totalFlexGrow > 0 || totalFlexShrink > 0) && numProcessedChildren > 1) {
    node.flexBoundary = node.flexBoundary || "fixed";

    const totalGapSpace =
      numProcessedChildren > 0 ? gap * (numProcessedChildren - 1) : 0;
    const availableSpace =
      containerSize -
      nodePaddingTotal -
      sumOfFlexBaseSizesWithMargins -
      totalGapSpace;

    if (availableSpace > 0 && totalFlexGrow > 0) {
      for (let idx = 0; idx < numProcessedChildren; idx++) {
        const c = children[processableChildrenIndices[idx]!] as ElementNode;
        const flexGrowValue = c.flexGrow || 0;
        if (flexGrowValue > 0) {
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
      node._containsFlexGrow = node._containsFlexGrow ? null : true;
    } else if (availableSpace < 0 && totalFlexShrink > 0) {
      // Flex Shrink Phase
      let totalScaledShrinkFactor = 0;
      for (let idx = 0; idx < numProcessedChildren; idx++) {
        const c = children[processableChildrenIndices[idx]!] as ElementNode;
        const flexShrinkValue = c.flexShrink || 0;
        totalScaledShrinkFactor += flexShrinkValue * childMainSizes[idx]!;
      }

      if (totalScaledShrinkFactor > 0) {
        for (let idx = 0; idx < numProcessedChildren; idx++) {
          const c = children[processableChildrenIndices[idx]!] as ElementNode;
          const flexShrinkValue = c.flexShrink || 0;
          if (flexShrinkValue > 0) {
            const shrinkRatio =
              (flexShrinkValue * childMainSizes[idx]!) /
              totalScaledShrinkFactor;
            const sizeReduction = shrinkRatio * Math.abs(availableSpace);
            let newMainSize = childMainSizes[idx]! - sizeReduction;

            // Constrain by min width/height
            const minBound = c[minDimension] || 0;
            if (newMainSize < minBound) {
              newMainSize = minBound;
            }

            c._flexBaseSize ??= c[dimension] || 0;
            c._flexSize = newMainSize;
            c[dimension] = newMainSize;
            childMainSizes[idx] = newMainSize;
            childTotalMainSizes[idx] =
              newMainSize + childMarginStarts[idx]! + childMarginEnds[idx]!;
          }
        }
      }
      node._containsFlexGrow = node._containsFlexGrow ? null : true;
    } else if (node._containsFlexGrow) {
      node._containsFlexGrow = null;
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

  const doCrossAlign = containerCrossSize
    ? (
        c: ElementNode,
        idx: number,
        crossCurrentPos: number = 0,
        crossSpace: number = containerCrossSize -
          paddingCrossStart -
          paddingCrossEnd,
      ) => {
        const alignSelf = c.alignSelf || align;
        if (!alignSelf) {
          return;
        }
        if (alignSelf === "flexStart") {
          c[crossProp] = crossCurrentPos + childMarginCrossStarts[idx]!;
        } else if (alignSelf === "center") {
          c[crossProp] =
            crossCurrentPos +
            (crossSpace - childCrossSizes[idx]!) / 2 +
            childMarginCrossStarts[idx]!;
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

  if (isRow && node._calcHeight && !node.flexCrossBoundary) {
    let maxHeight = 0;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      if (childCrossSizes[idx]! > maxHeight) maxHeight = childCrossSizes[idx]!;
    }
    const newHeight = maxHeight
      ? maxHeight + paddingCrossStart + paddingCrossEnd
      : node.height;
    if (newHeight !== node.height) {
      containerUpdated = true;
      node.height = containerCrossSize = newHeight;
    }
  }

  let currentPos = paddingStart;
  if (justify === "flexStart") {
    if (isWrapping) {
      // Lines are rows in a row container, so rowGap separates them.
      const crossGap = isRow ? (node.rowGap ?? gap) : (node.columnGap ?? gap);
      const childLines = new Uint32Array(numProcessedChildren);
      const lineSizes = new Float32Array(numProcessedChildren);
      let line = 0;

      for (let idx = 0; idx < numProcessedChildren; idx++) {
        if (
          currentPos + childTotalMainSizes[idx]! > containerSize - paddingEnd &&
          currentPos > paddingStart
        ) {
          currentPos = paddingStart;
          line++;
        }
        childLines[idx] = line;
        const crossSize =
          childCrossSizes[idx]! +
          childMarginCrossStarts[idx]! +
          childMarginCrossEnds[idx]!;
        if (crossSize > lineSizes[line]!) lineSizes[line] = crossSize;
        currentPos += childTotalMainSizes[idx]! + gap;
      }

      let finalCrossSize =
        paddingCrossStart + crossGap * line + paddingCrossEnd;
      for (let i = 0; i <= line; i++) finalCrossSize += lineSizes[i]!;

      // The container fits its lines, so wrap-reverse starts the first line
      // at that fitted size, not at a cross size it is about to replace.
      let crossCurrentPos = isWrapReverse
        ? finalCrossSize - paddingCrossEnd - lineSizes[0]!
        : paddingCrossStart;
      currentPos = paddingStart;
      for (let idx = 0; idx < numProcessedChildren; idx++) {
        const c = children[processableChildrenIndices[idx]!] as ElementNode;
        line = childLines[idx]!;
        if (idx > 0 && line !== childLines[idx - 1]) {
          currentPos = paddingStart;
          crossCurrentPos += isWrapReverse
            ? -(lineSizes[line]! + crossGap)
            : lineSizes[line - 1]! + crossGap;
        }
        c[prop] = currentPos + childMarginStarts[idx]!;
        currentPos += childTotalMainSizes[idx]! + gap;
        doCrossAlign(c, idx, crossCurrentPos, lineSizes[line]!);
      }

      if (node[crossDimension] !== finalCrossSize) {
        node[`preFlex${crossDimension}`] = node[crossDimension];
        node[crossDimension] = finalCrossSize;
        containerUpdated = true;
      }
    } else {
      for (let idx = 0; idx < numProcessedChildren; idx++) {
        const c = children[processableChildrenIndices[idx]!] as ElementNode;
        c[prop] = currentPos + childMarginStarts[idx]!;
        currentPos += childTotalMainSizes[idx]! + gap;
        doCrossAlign(c, idx, paddingCrossStart);
      }
    }

    // Update container size
    if (node.flexBoundary !== "fixed" && !isWrapping) {
      let calculatedSize = currentPos - gap + paddingEnd;
      const minSize = node[minDimension] || 0;
      if (calculatedSize < minSize) {
        calculatedSize = minSize;
      }
      if (calculatedSize !== (node[dimension] || 0)) {
        node[`preFlex${dimension}`] = containerSize;
        node[dimension] = calculatedSize;
        return true;
      }
    }
  } else if (justify === "flexEnd") {
    currentPos = containerSize - paddingEnd;
    for (let idx = numProcessedChildren - 1; idx >= 0; idx--) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos - childMainSizes[idx]! - childMarginEnds[idx]!;
      currentPos -= childTotalMainSizes[idx]! + gap;
      doCrossAlign(c, idx, paddingCrossStart);
    }
  } else if (justify === "center") {
    currentPos =
      (containerSize -
        nodePaddingTotal -
        (totalItemSize + gap * (numProcessedChildren - 1))) /
        2 +
      paddingStart;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + gap;
      doCrossAlign(c, idx, paddingCrossStart);
    }
  } else if (justify === "spaceBetween") {
    const spaceBetween =
      numProcessedChildren > 1
        ? (containerSize - totalItemSize - nodePaddingTotal) /
          (numProcessedChildren - 1)
        : 0;
    currentPos = paddingStart;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + spaceBetween;
      doCrossAlign(c, idx, paddingCrossStart);
    }
  } else if (justify === "spaceAround") {
    const spaceAround =
      numProcessedChildren > 0
        ? (containerSize - totalItemSize - nodePaddingTotal) /
          numProcessedChildren
        : 0;
    currentPos = paddingStart + spaceAround / 2;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + spaceAround;
      doCrossAlign(c, idx, paddingCrossStart);
    }
  } else if (justify === "spaceEvenly") {
    const spaceEvenly =
      (containerSize - totalItemSize - nodePaddingTotal) /
      (numProcessedChildren + 1);
    currentPos = spaceEvenly + paddingStart;
    for (let idx = 0; idx < numProcessedChildren; idx++) {
      const c = children[processableChildrenIndices[idx]!] as ElementNode;
      c[prop] = currentPos + childMarginStarts[idx]!;
      currentPos += childTotalMainSizes[idx]! + spaceEvenly;
      doCrossAlign(c, idx, paddingCrossStart);
    }
  }

  return containerUpdated;
}
