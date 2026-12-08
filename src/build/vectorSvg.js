// SPDX-License-Identifier: Apache-2.0

import { parseXml } from "@rgrove/parse-xml";
import colorNames from "color-name";
import svgpath from "svgpath";

// Keep the build-time encoder usable from Node without importing TypeScript.
const opcodes = { M: 0, L: 1, Q: 2, C: 3, Z: 4 };
const number = "[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?";
const scalar = new RegExp(`^(${number})(%|px|deg|grad|rad|turn)?$`);
const transforms = new Map([
  ["matrix", [6]], ["translate", [1, 2]], ["scale", [1, 2]],
  ["rotate", [1, 3]], ["skewX", [1]], ["skewY", [1]],
]);
const geometry = new Map([
  ["path", ["d"]], ["rect", ["x", "y", "width", "height", "rx", "ry"]],
  ["circle", ["cx", "cy", "r"]], ["ellipse", ["cx", "cy", "rx", "ry"]],
  ["line", ["x1", "y1", "x2", "y2"]], ["polygon", ["points"]], ["polyline", ["points"]],
]);
const paintProperties = new Set(["fill", "fill-rule", "fill-opacity", "opacity"]);
const svgNamespace = "http://www.w3.org/2000/svg";
const tint = { fill: null, alpha: 1 };

function fail(reason) {
  throw new Error(reason);
}

function numbers(value, name, compact = false) {
  const token = new RegExp(number, "y");
  const separator = /(?:\s*,\s*|\s+)/y;
  const result = [];
  value = value.trim();
  while (token.lastIndex < value.length) {
    const match = token.exec(value);
    const n = Number(match?.[0]);
    if (!Number.isFinite(n)) fail(`${name}: expected finite numbers, got ${JSON.stringify(value)}`);
    result.push(n);
    if (token.lastIndex === value.length) break;
    separator.lastIndex = token.lastIndex;
    if (separator.test(value) && separator.lastIndex < value.length) token.lastIndex = separator.lastIndex;
    else if (!compact || !/[+\-.]/.test(value[token.lastIndex])) fail(`${name}: invalid number list ${JSON.stringify(value)}`);
  }
  return result;
}

function valueWithUnit(value, name, units) {
  const match = scalar.exec(value.trim());
  if (!match || !Number.isFinite(Number(match[1])) || !units.includes(match[2] ?? "")) {
    fail(`${name}: unsupported value ${JSON.stringify(value)}`);
  }
  return [Number(match[1]), match[2] ?? ""];
}

function length(value, name, nonnegative = false) {
  if (value === undefined) return 0;
  const [n] = valueWithUnit(value, name, ["", "px"]);
  if (nonnegative && n < 0) fail(`${name}: negative lengths are not valid`);
  return n;
}

export function transform(value) {
  const commands = [];
  value = value.trim();
  while (value) {
    const match = /^([A-Za-z]+)\s*\(([^()]*)\)/.exec(value);
    const counts = transforms.get(match?.[1]);
    if (!counts) fail(`transform: unsupported SVG transform ${JSON.stringify(value)}`);
    const args = numbers(match[2], `transform ${match[1]}`);
    if (!counts.includes(args.length)) fail(`transform ${match[1]}: expected ${counts.join(" or ")} arguments`);
    commands.push(`${match[1]}(${args.join(" ")})`);
    value = value.slice(match[0].length).trimStart();
    if (value.startsWith(",")) {
      value = value.slice(1).trimStart();
      if (!value) fail("transform: trailing comma");
    }
  }
  return commands.join(" ");
}

function clamp(n) {
  return Math.min(1, Math.max(0, n));
}

function alpha(value, name) {
  const [n, unit] = valueWithUnit(value, name, ["", "%"]);
  return clamp(unit === "%" ? n / 100 : n);
}

function rgb(r, g, b) {
  return (r << 16) | (g << 8) | b;
}

function functionalColor(value, invalid) {
  const match = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(value);
  if (!match) invalid();
  const [, name, body] = match;
  const legacy = body.includes(",");
  const parts = body.split(legacy ? "," : "/").map(part => part.trim());
  const channels = legacy ? parts.slice(0, 3) : parts[0].split(/\s+/);
  const a = legacy ? parts[3] : parts[1];
  if (channels.length !== 3 || parts.length > (legacy ? 4 : 2)) invalid();
  const opacity = a === undefined ? 1 : alpha(a, "fill alpha");
  if (name.startsWith("rgb")) {
    const components = channels.map(channel => valueWithUnit(channel, "fill RGB channel", ["", "%"]));
    if (legacy && components.some(([, unit]) => unit !== components[0][1])) invalid();
    return { fill: rgb(...components.map(([n, unit]) => Math.round(255 * clamp(n / (unit === "%" ? 100 : 255))))), alpha: opacity };
  }
  const [angle, unit] = valueWithUnit(channels[0], "fill hue", ["", "deg", "grad", "rad", "turn"]);
  const [s] = valueWithUnit(channels[1], "fill saturation", ["%"]);
  const [l] = valueWithUnit(channels[2], "fill lightness", ["%"]);
  const period = { "": 360, deg: 360, grad: 400, rad: 2 * Math.PI, turn: 1 }[unit];
  const hue = ((angle % period) / period + 1) % 1;
  const lightness = clamp(l / 100);
  const chroma = clamp(s / 100) * Math.min(lightness, 1 - lightness);
  const component = (n) => {
    const k = (n + hue * 12) % 12;
    return Math.round(255 * (lightness - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return { fill: rgb(component(0), component(8), component(4)), alpha: opacity };
}

export function paint(value) {
  if (value === "currentcolor") return tint;
  if (value === "none" || value === "transparent") return null;
  if (Object.hasOwn(colorNames, value)) return { fill: rgb(...colorNames[value]), alpha: 1 };
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(value)) {
    let hex = value.slice(1);
    if (hex.length < 5) hex = hex.replace(/./g, digit => digit + digit);
    return { fill: parseInt(hex.slice(0, 6), 16), alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1 };
  }
  return functionalColor(value, () => fail(`fill: expected a flat color, currentColor or none; got ${JSON.stringify(value)}`));
}

function computed(value, inherited, initial, parse, inherits = true) {
  value = value?.trim().toLowerCase();
  if (value === "inherit") return inherited;
  if (value === "initial") return initial;
  if (value === undefined || value === "unset") return inherits ? inherited : initial;
  return parse(value);
}

function styleProperties(value = "") {
  const styles = [];
  for (const declaration of value.split(";")) {
    if (!declaration.trim()) continue;
    const match = /^\s*([\w-]+)\s*:\s*([^!:{}]+?)\s*$/.exec(declaration);
    if (!match || !match[2].trim()) fail(`style: unsupported declaration ${JSON.stringify(declaration.trim())}`);
    const property = match[1].toLowerCase();
    if (!paintProperties.has(property)) fail(`style: unsupported CSS property ${property}`);
    styles.push([property, match[2]]);
  }
  return styles;
}

function shape(name, attrs) {
  const get = (key) => length(attrs[key], key, true);
  const position = (key) => length(attrs[key], key);
  switch (name) {
    case "path": return attrs.d ?? "";
    case "line": return `M${position("x1")} ${position("y1")}L${position("x2")} ${position("y2")}`;
    case "polygon":
    case "polyline": {
      const points = numbers(attrs.points ?? "", "points", true);
      if (points.length % 2) fail("points: expected pairs of coordinates");
      return points.length ? `M${points.join(" ")}${name === "polygon" ? "Z" : ""}` : "";
    }
    case "circle":
    case "ellipse": {
      const x = position("cx"), y = position("cy");
      const rx = name === "circle" ? get("r") : get(attrs.rx === undefined ? "ry" : "rx");
      const ry = name === "circle" || attrs.ry === undefined ? rx : get("ry");
      if (!rx || !ry) return "";
      return `M${x + rx} ${y}A${rx} ${ry} 0 1 0 ${x - rx} ${y}A${rx} ${ry} 0 1 0 ${x + rx} ${y}Z`;
    }
    case "rect": {
      const x = position("x"), y = position("y"), w = get("width"), h = get("height");
      const rawX = get("rx"), rawY = get("ry");
      const rx = Math.min(attrs.rx === undefined ? rawY : rawX, w / 2);
      const ry = Math.min(attrs.ry === undefined ? rawX : rawY, h / 2);
      if (!w || !h) return "";
      const r = x + w, b = y + h;
      if (!rx || !ry) return `M${x} ${y}H${r}V${b}H${x}Z`;
      const arc = `A${rx} ${ry} 0 0 1 `;
      return `M${x + rx} ${y}H${r - rx}${arc}${r} ${y + ry}V${b - ry}${arc}${r - rx} ${b}H${x + rx}${arc}${x} ${b - ry}V${y + ry}${arc}${x + rx} ${y}Z`;
    }
  }
}

function commands(d, transformList) {
  const path = svgpath(d);
  if (path.err) fail(`invalid path data: ${path.err}`);
  path.iterate(([op, ...coords]) => {
    if (!coords.every(Number.isFinite)) fail("path coordinates must be finite");
    if (op === "R" || op === "r") fail(`unsupported path command ${op}`);
  });
  const result = [];
  path.abs().unshort().unarc().iterate(([op, ...coords], _, x, y) => {
    if (op === "H") return [["L", coords[0], y]];
    if (op === "V") return [["L", x, coords[0]]];
  }).transform(transformList).iterate(([op, ...coords]) => {
    if (!coords.every(Number.isFinite)) fail("path coordinates must be finite after transforms and curve expansion");
    result.push(opcodes[op], ...coords);
  });
  return result;
}

function checkNodes(nodes, allowText = false) {
  for (const node of nodes) {
    if (node.type === "pi") fail(`processing instruction <?${node.name}?> is not supported`);
    if (node.type === "doctype") fail("DOCTYPE is not supported");
    if (node.type === "text" && !allowText && node.text.trim()) fail("unexpected text content");
  }
}

function visit(node, parent, paths, root = false) {
  const { name, attributes: attrs, children } = node;
  const container = root || name === "g";
  const descriptive = name === "title" || name === "desc";
  const shapeAttributes = geometry.get(name);
  try {
    if (!container && !descriptive && !shapeAttributes) fail("unsupported element");
    for (const key of Object.keys(attrs)) {
      if (key === "xmlns") {
        if (attrs[key] !== svgNamespace) fail(`unsupported SVG namespace ${JSON.stringify(attrs[key])}`);
      } else if (key.startsWith("xmlns:") || key === "id" || key === "role" || /^(aria|data)-/.test(key)) {
        continue;
      } else if (!descriptive && (paintProperties.has(key) || key === "transform" || key === "style" || shapeAttributes?.includes(key))) {
        continue;
      } else if (root && ["viewBox", "preserveAspectRatio", "width", "height", "version"].includes(key)) {
        continue;
      } else {
        fail(`unsupported attribute ${key}`);
      }
    }
    checkNodes(children, descriptive);
    const elements = children.filter(child => child.type === "element");
    if (!container) {
      const unsupported = elements.find(child => descriptive || (child.name !== "title" && child.name !== "desc"));
      if (unsupported) fail(`unsupported child <${unsupported.name}>`);
    }
    if (descriptive) return;

    const style = styleProperties(attrs.style);
    const property = (name, inherited, initial, parse, inherits = true) => {
      const compute = (value) => computed(value, inherited, initial, parse, inherits);
      let value = compute(attrs[name]);
      for (const [key, next] of style) if (key === name) value = compute(next);
      return value;
    };
    const state = {
      fill: property("fill", parent.fill, { fill: 0, alpha: 1 }, paint),
      rule: property("fill-rule", parent.rule, "nonzero", value => {
        if (value !== "nonzero" && value !== "evenodd") fail(`fill-rule: unsupported value ${JSON.stringify(value)}`);
        return value;
      }),
      fillOpacity: property("fill-opacity", parent.fillOpacity, 1, value => alpha(value, "fill-opacity")),
      opacity: property("opacity", parent.opacity, 1, value => alpha(value, "opacity"), false),
      transform: [parent.transform, transform(attrs.transform ?? "")].filter(Boolean).join(" "),
    };

    const start = paths.length;
    if (shapeAttributes) {
      const path = commands(shape(name, attrs), state.transform);
      const opacity = state.fillOpacity * (state.fill?.alpha ?? 0);
      if (path.length && opacity) paths.push({ commands: path, rule: state.rule, opacity, fill: state.fill.fill });
    }
    for (const child of elements) visit(child, state, paths);
    if (state.opacity === 0) paths.length = start;
    else if (state.opacity !== 1 && paths.length > start) {
      // Applying opacity before source-over is not equivalent to fading the composed group.
      if (paths.length > start + 1) fail("group opacity with multiple painted paths requires group compositing");
      paths[start].opacity *= state.opacity;
    }
  } catch (error) {
    throw new Error(`<${name}>: ${error.message}`, { cause: error });
  }
}

/** @param {string} svg @param {string} [file] @returns {import("../vector.js").PathVectorData} */
export function normalizeVector(svg, file = "SVG") {
  try {
    const document = parseXml(svg, { preserveDocumentType: true });
    checkNodes(document.children);
    const root = document.root;
    if (root?.name !== "svg") fail(`expected an <svg> root, got ${root ? `<${root.name}>` : "no element"}`);
    const { viewBox: rawBox = "", preserveAspectRatio, width, height } = root.attributes;
    const viewBox = numbers(rawBox, "viewBox");
    if (viewBox.length !== 4 || viewBox[2] <= 0 || viewBox[3] <= 0 ||
        !Number.isFinite(viewBox[0] + viewBox[2]) || !Number.isFinite(viewBox[1] + viewBox[3])) {
      fail("viewBox must have a finite origin and positive width and height");
    }
    if (preserveAspectRatio !== undefined && !/^xMidYMid(?:\s+meet)?$/.test(preserveAspectRatio.trim())) {
      fail(`unsupported preserveAspectRatio ${JSON.stringify(preserveAspectRatio)}; expected xMidYMid meet`);
    }
    const viewportWidth = length(width, "width", true);
    const viewportHeight = length(height, "height", true);
    if ((width !== undefined && !viewportWidth) || (height !== undefined && !viewportHeight)) {
      fail("the SVG viewport must have positive width and height");
    }
    if (viewportWidth && viewportHeight && viewportWidth / viewportHeight !== viewBox[2] / viewBox[3]) {
      fail("root viewport and viewBox have different aspect ratios");
    }
    const paths = [];
    visit(root, { fill: tint, rule: "nonzero", fillOpacity: 1, opacity: 1, transform: "" }, paths, true);
    return { viewBox, paths };
  } catch (error) {
    throw new Error(`${file}: ${error.message}`, { cause: error });
  }
}
