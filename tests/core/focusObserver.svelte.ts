// SPDX-License-Identifier: Apache-2.0

export function observeFocus(read: () => void) {
  return $effect.root(() => {
    $effect(read);
  });
}
