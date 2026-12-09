<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import View from "../../src/View.svelte";

  let probe = $state(1);
  let extra = $state.raw<Record<string, unknown>>({ spreadProbe: "a", other: 2 });

  export function setProbe(value: number) { probe = value; }
  export function setExtra(value: Record<string, unknown>) { extra = value; }
</script>

<View id="view" width={10} height={10} {probe} steady="kept" {...extra} />
