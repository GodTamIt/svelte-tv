# General SVG CPU raster backend

`src/vector-raster.ts` renders canonical, self-contained static SVG at an exact
RGBA pixel size. `resvg-js` canonicalizes authored SVGs at build time; it
resolves `<use>` and outlines text using explicitly supplied fonts. The
runtime keeps the canonical SVG's intrinsic viewport and places it in an
outer nonuniform device viewport. The returned bytes are already
premultiplied; do not premultiply again. Embedded SVG and raster images can
be rendered, but the runtime has no URL resolver or fetch path. This is the
resvg static subset, not a browser SVG engine (for example, no scripting,
animation, `foreignObject`, or external `<use>`).

The Vite vector asset plugin loads the compressed factory only when a module
imports it. Decompression is build-time only; there is no runtime sidecar,
data URL fetch, Wasm module, `eval`, or system font lookup. The factory's heap
and bindgen object table are created on the first render. Classic bundles
still have to parse the generated functions at startup. Large, filtered SVGs
can take many frames to render; target-size texture reuse and aggressive
limits are important on TVs.

## Rebuild or check the pinned payload

The standard framework dev install provides Terser 5.51.4 and Acorn 8.19.0
from `package-lock.json`. The checked artifact was generated using Node
24.22.3 (zlib 1.4). From the framework root:

```sh
tools=$(mktemp -d /tmp/sveltetv-vector-raster-tools.XXXXXX)
npm install --prefix "$tools" --no-audit --no-fund binaryen@132.0.0 @resvg/resvg-wasm@2.6.2
node scripts/vector-raster/generate.mjs "$tools" --check
# Omit --check only to replace the artifact.
```

The generator checks the WASM SHA-256 and Binaryen version, translates with
`wasm2js -Oz --deterministic`, wraps the output as a lazy factory, checks ES5
syntax, and writes `src/vendor/vector-raster/factory.mjs.gz`. The factory is
4,714,718 JS bytes, or 1,290,034 bytes checked in as gzip. The gzip SHA-256
is `799424eaa1151770060d2345d519e51f2487477f20a74912f6203549a12f9511`.
A WASM or Binaryen upgrade requires reviewing the exported and imported ABI,
heap-growth wrapper, notices, and native parity before replacing the payload.

## Verify the adapter and the classic build

Use an explicit DejaVu Sans font file (not system font discovery inside
resvg) and a Chrome binary supported by the installed Playwright:

```sh
node scripts/vector-raster/verify.mjs /path/to/DejaVuSans.ttf /path/to/chrome
```

The probe compares premultiplied bytes with native resvg in Node and in the
framework's ES5 `file://` build. It covers strokes, gradients, patterned
clips, masks, blur, embedded images, outlined Unicode text, `<use>`, exact
nonuniform sizing, and heap growth. It removes WebAssembly, TextEncoder,
TextDecoder, FinalizationRegistry, and fetch before loading the adapter and
checks that a classic build without a general SVG reference has no raster
payload. This does not replace a run on actual Chrome 38 or NativeScript.

The generated factory and adapted binding retain their upstream MPL terms.
See `LICENSES/resvg-wasm-NOTICES.txt` for corresponding source and attribution
requirements; include the notices when distributing application builds with
the backend.
