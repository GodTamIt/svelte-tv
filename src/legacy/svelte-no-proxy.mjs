// SPDX-License-Identifier: BSD-2-Clause

import { readFileSync } from 'node:fs';

const version = '5.60.2';
const name = 'svelte-tv:no-proxy';

const runtime = {
    '/src/internal/client/reactivity/props.js': {
        rest_props: `
    const rest = Object.create(null);
    for (const key of Reflect.ownKeys(props)) {
        if (!exclude.has(key)) {
            Object.defineProperty(rest, key, {
                enumerable: true,
                get: () => props[key]
            });
        }
    }
    return Object.preventExtensions(rest);`,
        spread_props: `
    const descriptors = new Map();
    for (const part of props) {
        // Discover the shape without subscribing the component that creates the spread.
        const object = is_function(part) ? untrack(part) : part;
        if (typeof object !== 'object' || object === null) continue;
        for (const key of Reflect.ownKeys(object)) {
            if (key !== STATE_SYMBOL && key !== LEGACY_PROPS) {
                descriptors.set(key, get_descriptor(object, key));
            }
        }
    }

    const spread = Object.create(null);
    for (const [key, initial] of descriptors) {
        const find = () => {
            for (let i = props.length - 1; i >= 0; i--) {
                const part = props[i];
                const object = is_function(part) ? part() : part;
                if (typeof object === 'object' && object !== null && get_descriptor(object, key)) {
                    return object;
                }
            }
            throw new Error('[${name}] Spread prop disappeared: ' + String(key));
        };

        Object.defineProperty(spread, key, {
            enumerable: initial.enumerable,
            get: () => find()[key],
            set: initial.set && ((value) => {
                const object = find();
                const setter = get_descriptor(object, key).set;
                if (!setter) throw new Error('[${name}] Spread prop setter disappeared: ' + String(key));
                setter.call(object, value);
            })
        });
    }
    return Object.preventExtensions(spread);`,
        legacy_rest_props: `
    throw new Error('[${name}] Svelte 4 $$props and $$restProps are unsupported; use $props().');`
    },
    '/src/internal/client/proxy.js': {
        proxy: `
    if (typeof value !== 'object' || value === null || STATE_SYMBOL in value || COMPONENT_SYMBOL in value) {
        return value;
    }
    const prototype = get_prototype_of(value);
    if (prototype !== object_prototype && prototype !== array_prototype) return value;
    throw new Error('[${name}] Deep state requires Proxy; use $state.raw and replace the value instead.');`,
        inspectable_array: `
    throw new Error('[${name}] Deep array inspection requires Proxy.');`
    },
    '/src/legacy/legacy-client.js': {
        'Svelte4Component.constructor': `
    throw new Error('[${name}] The Svelte 4 component class API is unsupported; use mount().');`
    }
};

/** @returns {import('vite').Plugin} */
export function svelteNoProxy() {
    const packages = new Map();

    return {
        name,
        enforce: 'pre',
        config() {
            return { optimizeDeps: { exclude: ['svelte'] } };
        },
        transform(code, id, options) {
            if (options?.ssr) return;

            const file = id.split('?')[0].replaceAll('\\', '/');
            const suffix = Object.keys(runtime).find((path) => file.endsWith(path));
            if (!suffix) return;

            const root = file.slice(0, -suffix.length);
            if (!packages.has(root)) {
                try {
                    packages.set(root, JSON.parse(readFileSync(`${root}/package.json`, 'utf8')));
                } catch (error) {
                    if (error.code !== 'ENOENT') throw error;
                    packages.set(root, null);
                }
            }
            const pkg = packages.get(root);
            if (pkg?.name !== 'svelte') return;
            if (pkg.version !== version) {
                this.error(`Expected Svelte ${version}, got ${pkg.version}; review the legacy runtime patch.`);
            }

            const replacements = new Map(Object.entries(runtime[suffix]));
            const edits = [];
            const replace = (key, body) => {
                if (!replacements.has(key)) return;
                edits.push({ start: body.start + 1, text: `\nif (typeof Proxy !== 'function') {${replacements.get(key)}\n}\n` });
                replacements.delete(key);
            };
            for (const statement of this.parse(code).body) {
                const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
                if (node?.type === 'FunctionDeclaration') {
                    replace(node.id.name, node.body);
                } else if (node?.type === 'ClassDeclaration') {
                    for (const method of node.body.body) {
                        if (method.kind === 'constructor') {
                            replace(`${node.id.name}.constructor`, method.value.body);
                        }
                    }
                }
            }
            if (replacements.size) {
                this.error(`Cannot patch ${suffix}: missing ${[...replacements.keys()].join(', ')}.`);
            }
            for (const { start, text } of edits.sort((a, b) => b.start - a.start)) {
                code = code.slice(0, start) + text + code.slice(start);
            }
            return { code, map: null };
        }
    };
}
