<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Marquee } from "../../src/primitives/index.js";

  let marquee = $state(false);
  export function focus(on: boolean) { marquee = on; }
</script>

<Marquee id="marquee" width={100} height={20} {marquee} delay={900}
  textProps={{ text: "A title far too long to fit in a hundred pixels", fontSize: 20 }} />
