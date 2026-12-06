<!-- SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0 -->
<!-- Modified for Svelte TV. -->
<script lang="ts">
  import { getContext, onDestroy, untrack, type Component } from "svelte";
  import { suspenseContext, type RegisterPending } from "./suspenseContext.js";

  let { load, props, resolved }: {
    load: () => Promise<{ default: Component<any> }>;
    props: Record<string, unknown>;
    resolved: () => Component<any> | undefined;
  } = $props();

  const initial = untrack(() => resolved());
  let Loaded = $state.raw(initial);
  let failure = $state.raw<{ error: unknown }>();
  let disposed = false;
  let done = initial ? undefined : getContext<RegisterPending | undefined>(suspenseContext)?.();

  function finish() {
    done?.();
    done = undefined;
  }

  if (!initial) {
    untrack(() => load()).then(({ default: component }) => {
      if (!disposed) Loaded = component;
    }, (error: unknown) => {
      if (!disposed) failure = { error };
    }).then(finish);
  }

  onDestroy(() => {
    disposed = true;
    finish();
  });

  function report({ error }: { error: unknown }): never { throw error; }
</script>

{#if Loaded}
  <Loaded {...props} />
{:else if failure}
  {report(failure)}
{/if}
