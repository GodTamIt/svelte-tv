// SPDX-License-Identifier: BSD-2-Clause

interface Renderer {
  pause(options?: { immediate?: boolean }): void;
  resume(): void;
}

type FireboltWindow = Window & {
  __firebolt?: {
    endpoint?: string;
    getTransportLayer?: () => unknown;
    mockTransportLayer?: boolean;
    transport?: unknown;
  };
  ServiceManager?: { version?: unknown };
};

export async function readyFirebolt(renderer: Renderer) {
  const { __firebolt: config, ServiceManager } = window as FireboltWindow;
  if (!/^wss?:\/\//.test(config?.endpoint ?? "") && !ServiceManager?.version &&
    !config?.getTransportLayer && !config?.transport && config?.mockTransportLayer !== true) return;

  // Without a launcher the SDK starts a simulated lifecycle instead.
  const { Lifecycle } = await import("@firebolt-js/sdk");
  const pause = () => renderer.pause({ immediate: true });
  await Promise.all([
    Lifecycle.listen("foreground", () => renderer.resume()),
    Lifecycle.listen("background", pause),
    Lifecycle.listen("suspended", pause),
    Lifecycle.listen("unloading", async () => {
      pause();
      try {
        await Lifecycle.finished();
      } catch (error) {
        console.warn("Firebolt unload failed", error);
      }
    }),
  ]);
  await Lifecycle.ready();

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat) return;
    if (["Escape", "Backspace", "GoBack", "Back"].includes(event.key) || [27, 8, 461, 10009].includes(event.keyCode)) {
      event.preventDefault();
      void Lifecycle.close(Lifecycle.CloseReason.REMOTE_BUTTON).catch((error: unknown) => {
        console.warn("Firebolt close failed", error);
      });
    }
  });
}
