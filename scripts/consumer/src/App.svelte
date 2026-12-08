<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Row, View, useFocusManager, type ElementNode } from "svelte-tv-native";
  import { MemoryRouter, type RouteDefinition } from "svelte-tv-native/primitives/router";
  import { fade, fly } from "svelte-tv-native/transition";
  import house from "@phosphor-icons/core/regular/house.svg?vector";
  import Page from "./Page.svelte";
  import pin from "./pin.svg?vector";

  useFocusManager();
  let open = $state(false);
  let highlighted = $state(false);
  const routes: RouteDefinition[] = [{ path: "/", component: Page }];
  const lift = (node: ElementNode) => ({ duration: 200, hidden: { y: node.y + 40, alpha: 0 } });
</script>

<Row autofocus height={200}>
  <View width={300} height={200} onEnter={() => { open = !open; return true; }} />
  <view vector={house} width={24} height={24} />
  <view vector={pin} width={24} height={24} />
  {#if open}
    <view
      width={300}
      height={200}
      in:fly={{ x: 60 }}
      out:fade
      color={highlighted ? 0x606060ff : 0x202020ff}
      onFocusChanged={(focused) => { highlighted = focused; }}
      onKeyPress={(event) => event.key === "Enter"}
    />
    <text
      y={220}
      transition:lift
      onEvent={{ loaded: (node, event) => {
        if (event?.type === "text" && event.truncated) node.alpha = 0.5;
      } }}
    >Lifted</text>
  {/if}
</Row>
<MemoryRouter {routes} />
