// SPDX-License-Identifier: BSD-2-Clause

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, resolve } from 'node:path';
import { transformAsync, types } from '@babel/core';
import presetEnv from '@babel/preset-env';
import { parse } from 'acorn';
import { minify } from 'terser';
import { build } from 'vite';

const legacyChunk = /-legacy[.-]/;

// Rolldown can turn Unicode regexp literals into constructors. Babel only
// lowers literals, so restore them before either legacy Babel pass.
async function restoreUnicodeRegex(code, sourceType, sourceMaps = false) {
  let changed = false;
  const result = await transformAsync(code, {
    babelrc: false,
    configFile: false,
    sourceType,
    sourceMaps,
    plugins: [() => ({
      visitor: {
        NewExpression(path) {
          const { callee, arguments: args } = path.node;
          if (!types.isIdentifier(callee, { name: 'RegExp' }) || path.scope.getBinding('RegExp')) return;
          const [pattern, flags] = args;
          if (args.length !== 2 || !types.isStringLiteral(pattern) || !types.isStringLiteral(flags) || !flags.value.includes('u')) return;
          let regex;
          try {
            regex = new RegExp(pattern.value, flags.value);
          } catch {
            return;
          }
          path.replaceWith(types.regExpLiteral(regex.source, regex.flags));
          changed = true;
        },
      },
    })],
  });
  if (changed && result?.code) {
    return { code: result.code, map: result.map ? JSON.stringify(result.map) : undefined };
  }
}

// Target ES5 syntax independently of the TV's built-ins (supplied by core-js).
async function asES5(source, preserveTypeof = false) {
  const result = await transformAsync(source, {
    babelrc: false,
    configFile: false,
    browserslistConfigFile: false,
    sourceType: 'script',
    targets: { ie: '11' },
    presets: [[presetEnv, {
      modules: false,
      exclude: preserveTypeof ? ['transform-typeof-symbol'] : [],
    }]],
  });
  if (!result?.code) throw new Error('Babel did not produce a classic script');
  const { code } = await minify(result.code, { ecma: 5, mangle: false });
  if (!code) throw new Error('Terser did not produce a classic script');
  parse(code, { ecmaVersion: 5, sourceType: 'script' });
  return code;
}

async function classicPolyfills() {
  // Chrome 38 starts with native symbols, but core-js replaces them. Keep its
  // feature tests from locking Babel's typeof helper onto native symbols.
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      write: false,
      target: 'es2015',
      minify: false,
      rolldownOptions: {
        input: createRequire(import.meta.url).resolve('core-js/stable'),
        output: { format: 'iife' },
      },
    },
  });
  const bundle = Array.isArray(result) ? result[0] : result;
  const script = 'output' in bundle && bundle.output.length === 1 && bundle.output[0];
  if (!script || script.type !== 'chunk' || script.imports.length || script.dynamicImports.length) {
    throw new Error('Expected a single self-contained core-js script');
  }
  return asES5(`(function () {\n${script.code}\n})();`, true);
}

function* htmlScripts(node, namespace) {
  if (node.tagName === 'script' && node.namespaceURI === namespace) yield node;
  for (const child of node.childNodes ?? []) yield* htmlScripts(child, namespace);
}

async function classicHTML(html, index, entry, fileName) {
  const { parse: parseHTML, html: { NS } } = await import('parse5');
  const errors = [];
  const document = parseHTML(html, {
    sourceCodeLocationInfo: true,
    onParseError: (error) => errors.push(error),
  });
  const scripts = [...htmlScripts(document, NS.HTML)];
  const attr = (script, name) => script.attrs.find((attr) => attr.name === name)?.value;
  const modules = scripts.filter((script) => attr(script, 'type')?.trim().toLowerCase() === 'module');
  const [script] = modules;
  if (modules.length !== 1 || attr(script, 'src') !== entry ||
      scripts.filter((script) => attr(script, 'src') === entry).length !== 1) {
    throw new Error(`Expected exactly one module script with src="${entry}" and no other module scripts in ${index}`);
  }
  const location = script.sourceCodeLocation;
  if (!location?.endTag || script.childNodes.some((child) => child.value.trim()) ||
      errors.some(({ startOffset }) => startOffset >= location.startOffset && startOffset < location.endOffset)) {
    throw new Error(`Expected a valid, closed, empty module script with src="${entry}" in ${index}`);
  }

  return `${html.slice(0, location.startOffset)}<script defer src="./${fileName}"></script>${html.slice(location.endOffset)}`;
}

/** Packaged TV pages have a file: origin and must not load module scripts. */
export function classicPage({ index, entry, fileName }) {
  if (!isAbsolute(index)) throw new Error('classicPage index must be an absolute path');
  if (!entry || /^[\/\\]|[:?#\\]/.test(entry)) throw new Error('classicPage entry must be a relative file path');
  if (!/^[\w.-]+\.js$/.test(fileName)) throw new Error('classicPage fileName must be a plain .js filename');

  return {
    name: 'svelte-tv:classic-page',
    apply: 'build',
    enforce: 'post',
    config: () => ({
      build: {
        target: 'es2015',
        minify: false,
        lib: {
          entry: resolve(dirname(index), entry),
          name: 'SvelteTVApp',
          formats: ['iife'],
          fileName: () => fileName,
        },
        rolldownOptions: { output: { codeSplitting: false } },
      },
    }),
    async generateBundle(output, bundle) {
      if (output.sourcemap) this.error('classicPage does not support sourcemaps');
      this.addWatchFile(index);
      const files = Object.values(bundle).filter((file) => file.type === 'chunk');
      const script = files[0];
      if (files.length !== 1 || script.fileName !== fileName || script.imports.length || script.dynamicImports.length) {
        this.error(`Expected a single self-contained ${fileName}`);
      }

      const html = await classicHTML(await readFile(index, 'utf8'), index, entry, fileName);
      const app = await restoreUnicodeRegex(script.code, 'script');
      const polyfills = await classicPolyfills();
      script.code = `${polyfills}\n${await asES5(app?.code ?? script.code)}`;
      this.emitFile({ type: 'asset', fileName: 'index.html', source: html });
    },
  };
}

export function legacyES5() {
  return {
    name: 'svelte-tv:legacy-es5',
    apply: 'build',
    enforce: 'post',
    renderChunk: {
      order: 'pre',
      async handler(code, chunk) {
        if (!legacyChunk.test(chunk.fileName)) return;

        return restoreUnicodeRegex(code, 'module', !!this.environment.config.build.sourcemap);
      },
    },
    async generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk' || !legacyChunk.test(file.fileName)) continue;
        // Vite's independently bundled polyfills still target ES2015.
        try {
          parse(file.code, { ecmaVersion: 5, sourceType: 'script' });
        } catch {
          file.code = await asES5(file.code, file.name === 'polyfills');
        }
      }
    },
  };
}
