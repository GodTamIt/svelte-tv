<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts" generics="T">
  import { tick, untrack } from 'svelte';
  import { focusPath } from '../core/focusManager.js';
  import type { KeyHandler } from '../core/focusKeyTypes.js';
  import { scheduleTask } from '../tasks.js';
  import Row from '../navigation/Row.svelte';
  import Column from '../navigation/Column.svelte';
  import type { NavigableElement } from '../navigation/types.js';
  import type { LazyProps } from './lazyTypes.js';

  let { vertical = false, each, children, upCount, buffer, delay = 0, sync, eagerLoad, noRefocus,
    ref, onRight, onDown, selected, ...props }: LazyProps<T> & { vertical?: boolean } = $props();
  let count = $state.raw(untrack(() => sync ? upCount : 0));
  let ahead = $derived(buffer ?? (props.scroll === 'center' ? Math.ceil(upCount / 2) + 1 : props.scroll === 'none' ? 2 : upCount + 1));
  let length = $derived(each ? each.length : 0);
  let items = $derived(each ? each.slice(0, Math.max(count, (selected ?? 0) + ahead)) : []);
  let view: NavigableElement;
  let navTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    const limit = length;
    const initial = Math.min(upCount, limit);
    const eager = eagerLoad;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelPreload: (() => void) | undefined;
    function preload() {
      if (count < initial) {
        count++;
        timer = setTimeout(preload, 16);
      } else if (eager && count < limit) {
        count++;
        cancelPreload = scheduleTask(preload);
      }
    }
    untrack(preload);
    return () => {
      cancelPreload?.();
      clearTimeout(timer);
      clearTimeout(navTimer);
      navTimer = undefined;
    };
  });

  $effect(() => {
    const limit = length;
    const shouldRefocus = !noRefocus;
    untrack(() => {
      if (shouldRefocus && view && focusPath().includes(view)) {
        view.selected = Math.min(view.selected, Math.max(0, limit - 1));
        view.setFocus();
      }
    });
  });

  const grow: KeyHandler = function (event, target, node, key) {
    const handler = vertical ? onDown : onRight;
    if (handler?.call(this, event, target, node, key) === true) return true;
    const current = Math.max(count, items.length);
    if (current >= length || (node.selected ?? 0) < node.children.length - Math.max(ahead, 2)) return;
    function bump() {
      count = Math.min(Math.max(count, items.length) + 1, length);
    }
    if (!delay) bump();
    else {
      if (navTimer !== undefined) {
        clearTimeout(navTimer);
        bump();
      }
      navTimer = setTimeout(() => { navTimer = undefined; bump(); }, delay);
    }
  };

  function attach(node: Parameters<NonNullable<LazyProps<T>['ref']>>[0]) {
    view = node as NavigableElement;
    Object.assign(view, {
      lazyScrollToIndex(index: number, options?: { noFocus?: boolean }) {
        count = Math.max(count, index + ahead);
        void tick().then(() => view.scrollToIndex(index, options));
      },
    });
    ref?.(node);
  }
</script>

{#snippet content()}
  {#each items as item, index (index)}
    {@render children(item, index)}
  {/each}
{/snippet}

{#if vertical}
  <Column {...props} {selected} ref={attach} onDown={grow} children={content} />
{:else}
  <Row {...props} {selected} ref={attach} onRight={grow} children={content} />
{/if}
