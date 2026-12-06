// SPDX-License-Identifier: BSD-2-Clause

export function observeFocus(read: () => void) {
  return $effect.root(() => {
    $effect(read);
  });
}
