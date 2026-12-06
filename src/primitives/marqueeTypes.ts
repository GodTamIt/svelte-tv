// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import type { NewOmit, TextProps } from "../core/intrinsicTypes.js";
import type { ViewProps } from "../elements.js";

export interface MarqueeAnimationProps {
  delay?: number;
  speed?: number;
  scrollGap?: number;
  easing?: string;
}

export interface MarqueeControlProps {
  marquee: boolean;
}

export interface MarqueeTextProps extends TextProps, MarqueeControlProps, MarqueeAnimationProps {
  clipWidth: number;
}

export interface MarqueeProps extends NewOmit<ViewProps, "children">, MarqueeControlProps, MarqueeAnimationProps {
  textProps?: TextProps;
  children?: TextProps["children"];
}
