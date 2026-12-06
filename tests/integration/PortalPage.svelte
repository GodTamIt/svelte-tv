<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { View } from "sveltetv";
  import { Portal } from "sveltetv/primitives";
  import type { RouteProps } from "sveltetv/primitives/router";

  let { location }: RouteProps = $props();
</script>

<View id={location.pathname} autofocus width={100} height={100} />
<Portal>
  <View id="overlay" width={300} height={300} />
</Portal>
