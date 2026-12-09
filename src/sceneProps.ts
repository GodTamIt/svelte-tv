// SPDX-License-Identifier: Apache-2.0

import { untrack } from "svelte";

type Props = Record<string | symbol, unknown>;
type Write = (key: string, value: unknown) => void;
type Remove = (key: string) => void;

const noAttachments: Record<symbol, unknown> = {};

/**
 * A `View` or `Text`'s props on their way to its node, one at a time. A View
 * spreading its props to the node copied every prop through Svelte's rest-props
 * proxy and compared the whole copy whenever any one changed, some 65 µs a View
 * on a Google TV: a hundred retinted tiles took 7 ms. `sync()` runs in the
 * component's `$effect.pre`, reads each prop once and writes only those that
 * changed; the node is `connect`ed from the renderer when its `_sceneProps`
 * attribute is set, before it joins the scene.
 */
export class SceneProps {
  private keys: string[] = [];
  private values: unknown[] = [];
  private node: unknown = null;
  private write: Write | null = null;
  private remove: Remove | null = null;
  private previousSymbols: symbol[] | undefined;

  constructor(private readonly props: Props) {}

  /** Reads every prop, tracking it, and writes those that changed since the last read. */
  sync() {
    const props = this.props;
    // `Reflect.ownKeys` asks the rest-props proxy for its keys alone; spreading
    // or `Object.keys` also asks it for each value's descriptor.
    const own = Reflect.ownKeys(props);
    const keys = this.keys;
    const values = this.values;
    let index = 0;
    for (let i = 0; i < own.length; i++) {
      const key = own[i]!;
      if (typeof key !== "string" || key === "_sceneProps") continue;
      if (keys[index] !== key) {
        this.reshape(own);
        return;
      }
      const value = props[key];
      if (!Object.is(values[index], value)) {
        values[index] = value;
        this.put(key, value);
      }
      index++;
    }
    if (index !== keys.length) this.reshape(own);
  }

  /** The keys themselves changed: a spread gained or dropped one. */
  private reshape(own: (string | symbol)[]) {
    const before = new Map<string, unknown>();
    for (let i = 0; i < this.keys.length; i++) before.set(this.keys[i]!, this.values[i]);
    const keys: string[] = [];
    const values: unknown[] = [];
    for (const key of own) {
      if (typeof key !== "string" || key === "_sceneProps") continue;
      const value = this.props[key];
      keys.push(key);
      values.push(value);
      const had = before.has(key);
      const previous = before.get(key);
      before.delete(key);
      if (!had || !Object.is(previous, value)) this.put(key, value);
    }
    this.keys = keys;
    this.values = values;
    const remove = this.remove;
    if (remove !== null) for (const key of before.keys()) untrack(() => remove(key));
  }

  private put(key: string, value: unknown) {
    const write = this.write;
    if (write !== null) untrack(() => write(key, value));
  }

  /** Points the props at `node` and writes them all; the renderer calls it once. */
  connect(node: unknown, write: Write, remove: Remove) {
    if (this.node === node) return;
    this.node = node;
    this.write = write;
    this.remove = remove;
    const keys = this.keys;
    const values = this.values;
    untrack(() => {
      for (let i = 0; i < keys.length; i++) write(keys[i]!, values[i]);
    });
  }

  /**
   * The symbol-keyed props, Svelte attachments, for the node's own attribute
   * spread. Only their keys and values are read, so a View given none never
   * spreads again.
   */
  attachments(): Record<symbol, unknown> {
    const props = this.props;
    const symbols = Object.getOwnPropertySymbols(props);
    const previous = this.previousSymbols;
    if (previous === undefined && symbols.length === 0) return noAttachments;
    const attachments: Record<symbol, unknown> = {};
    // Svelte retains the last value for an omitted symbol. Clear it so the same
    // attachment can be added again after a spread drops the key.
    if (previous !== undefined) for (const key of previous) attachments[key] = undefined;
    this.previousSymbols = symbols.length > 0 ? symbols : undefined;
    for (const key of symbols) attachments[key] = props[key];
    return attachments;
  }
}
