<!-- SPDX-License-Identifier: BSD-2-Clause -->
<script lang="ts">
  import { navigableForwardFocus } from "../../src/navigation/utils/handleNavigation.js";

  const props = { skipFocus: false };
</script>

<view width={200} height={100} autofocus forwardFocus={navigableForwardFocus}>
  <view skipFocus clipping center width={40} height={20} />
  <text skipFocus>Not focusable</text>
  <view id="target" skipFocus={false} clipping={[1, 2, 3, 4]} />
  <node skipFocus {...props} />
</view>
