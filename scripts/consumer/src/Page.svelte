<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { Text } from "sveltetv";
  import type { RouteProps } from "sveltetv/primitives/router";

  let { location }: RouteProps = $props();
</script>

<Text y={400} text={location.pathname} />
