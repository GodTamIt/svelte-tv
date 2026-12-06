// SPDX-License-Identifier: BSD-2-Clause

// The polyfill imports SVG eagerly, but the native SVG package has no tvOS slice.
class UnsupportedSvg {
  constructor() {
    throw new Error('The native gallery does not support SVG images');
  }
}

export {
  UnsupportedSvg as Circle, UnsupportedSvg as Ellipse, UnsupportedSvg as G,
  UnsupportedSvg as Image, UnsupportedSvg as Line, UnsupportedSvg as LinearGradient,
  UnsupportedSvg as Path, UnsupportedSvg as Polygon, UnsupportedSvg as Polyline,
  UnsupportedSvg as RadialGradient, UnsupportedSvg as Rect, UnsupportedSvg as Stop,
  UnsupportedSvg as Svg, UnsupportedSvg as Text, UnsupportedSvg as Use,
};
