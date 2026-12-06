// SPDX-License-Identifier: BSD-2-Clause

const noAttachments: Record<symbol, unknown> = {};

export function createScenePropsForwarder() {
  let previous: symbol[] | undefined;

  return (props: Record<string, unknown>) => {
    const scene: Record<string | symbol, unknown> = { ...props };
    const keys = Object.getOwnPropertySymbols(scene);
    if (!previous && keys.length === 0) return { scene, attachments: noAttachments };

    const attachments: Record<symbol, unknown> = {};
    // Svelte retains the last value for an omitted symbol. Clear it so the same
    // attachment can be added again after a spread drops the key.
    if (previous) for (const key of previous) attachments[key] = undefined;
    previous = keys.length > 0 ? keys : undefined;
    for (const key of keys) {
      attachments[key] = scene[key];
      delete scene[key];
    }

    return { scene, attachments };
  };
}
