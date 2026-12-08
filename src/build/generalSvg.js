// SPDX-License-Identifier: Apache-2.0

import { closeSync, openSync, readSync, statSync } from "node:fs";
import { parseXml } from "@rgrove/parse-xml";
import svgpath from "svgpath";
import { paint, transform } from "./vectorSvg.js";

const svgNamespace = "http://www.w3.org/2000/svg";
const xlinkNamespace = "http://www.w3.org/1999/xlink";
const tags = new Set(`svg g defs title desc metadata symbol use path rect circle ellipse line polygon polyline
  image text tspan textPath linearGradient radialGradient stop pattern clipPath mask marker filter
  feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting
  feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR
  feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting
  feSpotLight feTile feTurbulence style`.split(/\s+/));
const styles = new Set(`alignment-baseline baseline-shift clip-path clip-rule color color-interpolation-filters
  direction display dominant-baseline fill fill-opacity fill-rule filter flood-color flood-opacity
  font-family font-size font-size-adjust font-stretch font-style font-variant font-weight image-rendering
  letter-spacing lighting-color marker-end marker-mid marker-start mask mask-type opacity overflow paint-order
  shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap
  stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor text-decoration text-rendering
  visibility word-spacing writing-mode`.split(/\s+/));
const attributes = new Set(`id class role version style xml:space xml:lang viewBox preserveAspectRatio
  x y width height cx cy r rx ry x1 x2 y1 y2 d points transform
  fx fy offset gradientUnits gradientTransform spreadMethod patternUnits patternContentUnits
  patternTransform clipPathUnits maskUnits maskContentUnits markerUnits markerWidth markerHeight refX refY orient
  filterUnits primitiveUnits in in2 result type values mode operator k1 k2 k3 k4 order kernelMatrix divisor bias
  targetX targetY edgeMode kernelUnitLength preserveAlpha surfaceScale diffuseConstant specularConstant
  specularExponent scale xChannelSelector yChannelSelector azimuth elevation dx dy stdDeviation tableValues slope
  intercept amplitude exponent radius z pointsAtX pointsAtY pointsAtZ limitingConeAngle baseFrequency numOctaves
  seed stitchTiles rotate textLength lengthAdjust startOffset`.split(/\s+/));
const fragment = /^#[^#\s"'()<>%\\]+$/;
const refTags = new Set(["use", "textPath", "linearGradient", "radialGradient", "pattern", "filter", "feImage"]);
const paintProperties = new Set(["fill", "stroke", "color", "stop-color", "flood-color", "lighting-color"]);
const paintFunctions = /\b(?:rgb|rgba|hsl|hsla)\([^()]*\)/gi;
const filterFunctions = new Set(["blur", "brightness", "contrast", "drop-shadow", "grayscale", "hue-rotate", "invert", "opacity", "saturate", "sepia"]);
const viewBoxNumber = "[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?";
const viewBoxPattern = new RegExp(`^${viewBoxNumber}(?:(?:\\s*,\\s*|\\s+)${viewBoxNumber}){3}$`);
const focalRadius = new RegExp(`^(${viewBoxNumber})(?:%|px)?$`);
const selectorPart = "(?:[a-zA-Z_][\\w-]*|\\*)?(?:[.#][a-zA-Z_][\\w-]*)+|(?:[a-zA-Z_][\\w-]*|\\*)";
const selector = new RegExp(`^(?:${selectorPart})(?:(?:\\s*[>+]\\s*|\\s+)(?:${selectorPart}))*$`);

function assert(condition, reason) {
  if (!condition) throw new Error(reason);
}

function escapeXml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function canonicalColor(value) {
  value = value.toLowerCase();
  if (value === "currentcolor") return "currentColor";
  if (["none", "transparent", "inherit"].includes(value)) return value;
  const { fill, alpha } = paint(value);
  const component = (n, digits) => n.toString(16).padStart(digits, "0");
  return `#${component(fill, 6)}${alpha === 1 ? "" : component(Math.round(alpha * 255), 2)}`;
}

function styleValue(name, value, reference) {
  assert(styles.has(name), `unsupported CSS property ${name}`);
  assert(value && !/[\\{}@]/.test(value), `unsupported ${name} value ${JSON.stringify(value)}`);
  const url = /^url\(\s*(['"]?)([^'"()]+?)\1\s*\)/i;
  const local = (href) => {
    assert(fragment.test(href), `${name}: expected a same-document url(#id), got ${JSON.stringify(href)}`);
    reference(href, name);
    return `url(${href})`;
  };
  if (paintProperties.has(name)) {
    const match = url.exec(value);
    if (!match) {
      if (value === "unset" && ["fill", "stroke", "color"].includes(name)) return "inherit";
      if (value === "initial" || value === "unset") {
        return name === "stroke" ? "none" : name === "lighting-color" ? "white" : "black";
      }
      const color = canonicalColor(value);
      return name === "color" && color === "currentColor" ? "inherit" : color;
    }
    assert(name === "fill" || name === "stroke", `unsupported ${name} paint server`);
    const fallback = value.slice(match[0].length).trim();
    return local(match[2]) + (fallback ? ` ${canonicalColor(fallback)}` : "");
  }
  if (["clip-path", "mask", "marker-end", "marker-mid", "marker-start"].includes(name)) {
    const match = url.exec(value);
    if (match && match[0].length === value.length) return local(match[2]);
    assert(/^(?:none|inherit)$/.test(value), `unsupported ${name} value ${value}`);
    return value;
  }
  if (name === "filter") {
    const urls = /url\(\s*(['"]?)([^'"()]+?)\1\s*\)/gi;
    value = value.replace(paintFunctions, canonicalColor).replace(urls, (_, quote, href) => local(href));
    const cleaned = value.replace(urls, "none ").replace(/([\w-]+)\(([^()]*)\)/gi, (_, operation, args) => {
      assert(filterFunctions.has(operation) && /^[-+#.%\da-z\s]*$/i.test(args), `unsupported filter function ${operation}()`);
      return "none ";
    }).trim();
    assert(/^(?:none|inherit)(?:\s+none)*$/.test(cleaned), `unsupported filter value ${value}`);
    return value;
  }
  assert(!/[()]/.test(value) && !/^(?:initial|unset|revert(?:-layer)?)$/i.test(value), `unsupported ${name} value ${JSON.stringify(value)}`);
  if (name === "fill-rule" || name === "clip-rule") assert(/^(?:nonzero|evenodd|inherit)$/.test(value), `unsupported ${name} value ${value}`);
  return value;
}

function css(value) {
  value = value.replace(/\/\*[\s\S]*?\*\//g, "");
  assert(!/[\\@]/.test(value), "CSS escapes and at-rules are not supported");
  return value.trim();
}

function declarations(value, reference) {
  const result = [];
  for (const declaration of value.split(";")) {
    if (!declaration.trim()) continue;
    const match = /^\s*([\w-]+)\s*:\s*(.+?)\s*$/s.exec(declaration);
    assert(match && !match[2].includes("!"), `unsupported CSS declaration ${JSON.stringify(declaration)}`);
    const name = match[1].toLowerCase();
    result.push(`${name}:${styleValue(name, match[2], reference)}`);
  }
  return result.join(";");
}

function stylesheet(value, reference) {
  value = css(value);
  const rules = [];
  while (value) {
    const match = /^([^{}]+)\{([^{}]*)\}/.exec(value);
    assert(match, "invalid CSS rule");
    for (const part of match[1].split(",")) {
      assert(selector.test(part.trim()), `unsupported CSS selector ${JSON.stringify(part.trim())}`);
    }
    rules.push(`${match[1]}{${declarations(match[2], reference)}}`);
    value = value.slice(match[0].length).trim();
  }
  return rules.join("\n");
}

function imageUri(value, normalizeEmbedded) {
  const match = /^data:image\/(png|jpeg|svg\+xml)(?:;charset=utf-8)?(;base64)?,([\s\S]+)$/i.exec(value);
  assert(match, "expected a static embedded PNG, JPEG or SVG data image; external images are not supported");
  const type = match[1].toLowerCase();
  if (type === "svg+xml" && !match[2]) {
    return `data:image/svg+xml;base64,${Buffer.from(normalizeEmbedded(decodeURIComponent(match[3]))).toString("base64")}`;
  }
  const encoded = match[3].replace(/\s/g, "");
  const data = Buffer.from(encoded, "base64");
  assert(match[2] && data.length && encoded.replace(/=+$/, "") === data.toString("base64").replace(/=+$/, ""), "invalid base64 image data");
  if (type === "svg+xml") {
    return `data:image/svg+xml;base64,${Buffer.from(normalizeEmbedded(data.toString("utf8"))).toString("base64")}`;
  }
  if (type === "png") {
    assert(data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), "invalid PNG image");
    let end = false;
    for (let i = 8; i + 12 <= data.length;) {
      const length = data.readUInt32BE(i);
      const chunk = data.toString("ascii", i + 4, i + 8);
      assert(chunk !== "acTL", "animated PNG images are not supported");
      i += length + 12;
      assert(i <= data.length, "truncated PNG chunk");
      if (chunk === "IEND") { end = true; break; }
    }
    assert(end, "invalid PNG image: missing IEND");
  } else {
    assert(data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff, "invalid JPEG image");
  }
  return `data:image/${type};base64,${data.toString("base64")}`;
}

function prepareSvg(source, options, normalizeEmbedded, white) {
  const document = parseXml(source, { preserveDocumentType: true });
  const { root } = document;
  assert(root?.name === "svg", "expected an <svg> root");
  const ids = new Set();
  const references = [];
  let text = false;
  const leaf = (node) => {
    assert(node.type !== "pi", `processing instruction <?${node.name}?> is not supported`);
    assert(node.type !== "doctype", "DOCTYPE is not supported");
    return node.type === "text" ? escapeXml(node.text) : "";
  };
  for (const node of document.children) if (node !== root) leaf(node);

  const visit = (node) => {
    const { name, children } = node;
    try {
      assert(tags.has(name), `unsupported element <${name}>`);
      const attrs = { ...node.attributes };
      const reference = (href, from) => references.push([href, `<${name}> ${from}`]);
      if (attrs.id) {
        assert(!ids.has(`#${attrs.id}`), `duplicate id ${JSON.stringify(attrs.id)}`);
        ids.add(`#${attrs.id}`);
      }
      for (const [key, value] of Object.entries(attrs)) {
        if (key === "xmlns" || key === "xmlns:xlink") {
          assert(value === (key === "xmlns" ? svgNamespace : xlinkNamespace), `unsupported ${key} namespace ${JSON.stringify(value)}`);
        } else if (key.startsWith("xmlns:") || /^(aria|data)-/.test(key)) {
          continue;
        } else if (key === "href" || key === "xlink:href") {
          const href = value.trim();
          if (name === "image" || (name === "feImage" && /^data:/i.test(href))) {
            attrs[key] = imageUri(href, normalizeEmbedded);
          } else {
            assert(refTags.has(name) && fragment.test(href), `${key}: expected a same-document #id reference, got ${JSON.stringify(href)}`);
            reference(href, key);
            attrs[key] = href;
          }
        } else if (styles.has(key)) {
          attrs[key] = styleValue(key, value.trim(), reference);
        } else if (key === "style") {
          attrs[key] = declarations(css(value), reference);
        } else if (key === "viewBox") {
          const box = value.trim().split(/[\s,]+/).map(Number);
          assert(viewBoxPattern.test(value.trim()) && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0, "viewBox must have a finite origin and positive width and height");
        } else if (key === "preserveAspectRatio") {
          assert(/^(?:defer\s+)?(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?:\s+(?:meet|slice))?$/.test(value.trim()), `unsupported preserveAspectRatio ${JSON.stringify(value)}`);
        } else if (name === "radialGradient" && key === "fr") {
          const radius = focalRadius.exec(value.trim());
          assert(radius && Number(radius[1]) === 0, "nonzero radial-gradient focal radius (fr) is not supported");
          delete attrs.fr;
        } else if (key === "transform" || key === "gradientTransform" || key === "patternTransform") {
          attrs[key] = value === "none" ? "" : transform(value);
        } else if (key === "d") {
          const path = svgpath(value);
          assert(!path.err, `invalid path data: ${path.err}`);
          path.iterate(([op, ...pts]) => {
            assert(!/^r$/i.test(op) && pts.every(Number.isFinite), `invalid path command ${op}`);
          });
        } else {
          assert(attributes.has(key), `unsupported attribute ${key}`);
        }
      }
      if (attrs.href !== undefined) delete attrs["xlink:href"];
      if (name === "text" && node.text.trim()) text = true;
      let cssText;
      if (name === "style") {
        assert(attrs.type === undefined || attrs.type === "text/css", `unsupported style type ${attrs.type}`);
        assert(children.every(child => child.type === "text"), "expected only CSS text in <style>");
        cssText = escapeXml(stylesheet(node.text, reference));
      }
      if (node === root) {
        attrs.xmlns ??= svgNamespace;
        if (white) {
          // Presentation attributes sit below both inline styles and selector declarations.
          attrs.fill ??= "white";
          attrs.color ??= "white";
        }
      }
      const pairs = Object.entries(attrs).map(([key, value]) => ` ${key}="${escapeXml(value)}"`).join("");
      const content = cssText ?? children.map(child => child.type === "element" ? visit(child) : leaf(child)).join("");
      return `<${name}${pairs}>${content}</${name}>`;
    } catch (error) {
      throw new Error(`<${name}>: ${error.message}`, { cause: error });
    }
  };
  const svg = visit(root);
  for (const [id, from] of references) assert(ids.has(id), `${from}: missing reference ${id}`);
  if (text) {
    assert(options.fontFiles?.length, "SVG text requires explicit local vectorAssets({ fontFiles })");
    for (const file of options.fontFiles) {
      assert(statSync(file).isFile(), `SVG font is not a local file: ${file}`);
      const header = Buffer.alloc(4);
      const fd = openSync(file, "r");
      try {
        assert(readSync(fd, header, 0, header.length, 0) === header.length && (
          header.readUInt32BE() === 0x00010000 || /^(?:OTTO|ttcf|true|wOF2)$/.test(header.toString("ascii"))
        ), `SVG font must be a TrueType, OpenType, or WOFF2 file: ${file}`);
      } finally {
        closeSync(fd);
      }
    }
  }
  return { svg, text };
}

/**
 * @param {string} source
 * @param {string} [file]
 * @param {import("../vite.js").VectorAssetsOptions} [options]
 * @returns {Promise<Pick<import("../vector.js").SvgVectorData, "viewBox" | "svg">>}
 */
export async function normalizeGeneralSvg(source, file = "SVG", options = {}) {
  try {
    const { Resvg } = await import("@resvg/resvg-js");
    const normalize = (raw, depth = 0) => {
      assert(depth <= 8, "too many nested SVG data images");
      const input = prepareSvg(raw, options, nested => normalize(nested, depth + 1).svg, depth === 0);
      const font = { loadSystemFonts: false };
      if (input.text) Object.assign(font, { fontFiles: options.fontFiles, defaultFontFamily: options.defaultFontFamily });
      const parsed = new Resvg(input.svg, { font, logLevel: "off" });
      assert(!parsed.imagesToResolve().length, "external images are not supported");
      const svg = parsed.toString();
      const { width: w, height: h } = parseXml(svg).root.attributes;
      const width = Number(w), height = Number(h);
      assert(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0, "SVG intrinsic size must be finite and positive");
      return { viewBox: [0, 0, width, height], svg };
    };
    return normalize(source);
  } catch (error) {
    throw new Error(`${file}: ${error.message}`, { cause: error });
  }
}
