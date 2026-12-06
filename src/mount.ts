// SPDX-License-Identifier: BSD-2-Clause

import { mount, unmount, type Component, type MountOptions } from 'svelte';
import { Config } from './core/config.js';
import type { ElementNode } from './core/elementNode.js';
import { destroyLightningRenderer, startLightningRenderer } from './core/lightningInit.js';
import { beginSceneKeepAliveDisposal, disposeSceneKeepAlive } from './primitives/keepAlive.js';
import sceneRenderer from './renderer.js';
import { bindTasks, clearTasks } from './tasks.js';

type RendererOptions = Parameters<typeof startLightningRenderer>[0];
type Backend = ReturnType<typeof startLightningRenderer>;

let liveRoot: ElementNode | undefined;
let starting = false;

export function getRootNode(): ElementNode | undefined {
  return liveRoot;
}

export function createRenderer(options?: RendererOptions, target?: string | HTMLElement) {
  if (starting || liveRoot) throw new Error('Destroy the active scene before starting another');

  starting = true;
  let renderer: Backend;
  let stopTasks: () => void;
  const rootNode = sceneRenderer.createElement('App');
  try {
    renderer = startLightningRenderer(options ?? Config.rendererOptions ?? {}, target);
    rootNode.lng = renderer.root;
    rootNode.rendered = true;
    liveRoot = rootNode;
    try {
      stopTasks = bindTasks(renderer);
    } catch (error) {
      try { destroyLightningRenderer(renderer); } finally { liveRoot = undefined; }
      throw error;
    }
  } finally {
    starting = false;
  }

  const apps: Record<string, unknown>[] = [];
  let disposal: Promise<void> | undefined;

  function render<Props extends Record<string, any>, Exports extends Record<string, any>>(
    App: Component<Props, Exports>,
    ...[props]: {} extends Props ? [props?: Props] : [props: Props]
  ): Exports {
    if (disposal) throw new Error('Cannot render into a destroyed scene');
    const instance = mount(App, { renderer: sceneRenderer, target: rootNode, props } as MountOptions<Props, typeof sceneRenderer>);
    apps.push(instance);
    return instance;
  }

  function destroy() {
    // Let Svelte and the scene's removal queue finish before releasing the backend.
    return disposal ??= Promise.resolve().then(async () => {
      try {
        stopTasks();
        // Route outlets can remove their entries while Svelte unmounts the app.
        beginSceneKeepAliveDisposal(rootNode);
        const results = await Promise.allSettled(apps.splice(0).map(async (app) => unmount(app)));
        results.push(...await Promise.allSettled([disposeSceneKeepAlive(rootNode)]));
        for (const result of results) if (result.status === 'rejected') throw result.reason;
      } finally {
        rootNode.rendered = false;
        try {
          destroyLightningRenderer(renderer);
        } finally {
          // Unmount hooks can enqueue work even after the task queue is paused.
          clearTasks();
          liveRoot = undefined;
        }
      }
    });
  }

  return { renderer, rootNode, render, destroy };
}
