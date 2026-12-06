// SPDX-License-Identifier: BSD-2-Clause

import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInContext, type Context } from "node:vm";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build, createServer } from "vite";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { legacyProps } from "../../src/legacy/plugin.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string, options: { runScripts: "outside-only" }) => {
    getInternalVMContext(): Context;
    window: Window;
  };
};

type Fixture = {
  mountApp(): { replaceProps(): void };
  mountDeepState(array: boolean): { increment(): void };
  mountLegacyClass(): void;
  flushSync(fn?: () => void): void;
};

describe("legacyProps", () => {
  let code: string;
  let dom: InstanceType<typeof JSDOM>;

  beforeAll(async () => {
    const result = await build({
      configFile: false,
      logLevel: "error",
      publicDir: false,
      plugins: [legacyProps(), svelte({ configFile: false, compilerOptions: { hmr: false } })],
      build: {
        write: false,
        lib: {
          entry: fileURLToPath(new URL("./fixtures/entry.js", import.meta.url)),
          name: "LegacyFixture",
          formats: ["iife"],
        },
      },
    });
    const [bundle] = Array.isArray(result) ? result : [result];
    if (!bundle || !("output" in bundle)) throw new Error("Missing fixture bundle");
    const entry = bundle.output.find((item) => item.type === "chunk" && item.isEntry);
    if (!entry || entry.type !== "chunk") throw new Error("Missing fixture bundle entry");
    code = entry.code;
  });

  function loadFixture({ proxy = false } = {}) {
    dom = new JSDOM("", { runScripts: "outside-only" });
    const browser = dom.getInternalVMContext();
    // jsdom itself needs the host's Proxy; only the application realm lacks it.
    if (!proxy) runInContext("delete globalThis.Proxy;", browser);
    const fixture = runInContext(`${code}\nLegacyFixture;`, browser) as Fixture;
    expect(runInContext("'Proxy' in globalThis", browser)).toBe(proxy);
    return fixture;
  }

  afterEach(() => dom?.window.close());

  it("forwards live rest props from a replaced raw object and preserves spread precedence", () => {
    const fixture = loadFixture();
    const app = fixture.mountApp();
    const { document } = dom.window;
    const child = document.querySelector("#child")!;
    expect(child.textContent).toBe("before / from last spread / explicit / missing");
    expect(document.querySelector("#rest-keys")!.textContent).toBe("first,label,optional,winner");

    fixture.flushSync(() => app.replaceProps());
    expect(document.querySelector("#child")).toBe(child);
    expect(child.textContent).toBe("after / from last spread / explicit / present");
  });

  it("forwards a component binding through a spread", () => {
    const fixture = loadFixture();
    fixture.mountApp();
    const { document } = dom.window;
    const count = document.querySelector("#parent-count")!;
    expect(count.textContent).toBe("0");

    fixture.flushSync(() => document.querySelector("button")!.click());
    expect(count.textContent).toBe("1");
  });

  it.each([false, true])("rejects deep state without Proxy (array: %s)", (array) => {
    const fixture = loadFixture();
    expect(() => fixture.mountDeepState(array)).toThrow(
      /Deep state requires Proxy; use \$state\.raw and replace the value instead/,
    );
  });

  it("rejects the Svelte 4 component class API without Proxy", () => {
    const fixture = loadFixture();
    expect(() => fixture.mountLegacyClass()).toThrow(/component class API is unsupported; use mount\(\)/);
  });

  it.each([false, true])("preserves native deep reactivity with Proxy (array: %s)", (array) => {
    const fixture = loadFixture({ proxy: true });
    const app = fixture.mountDeepState(array);
    const output = dom.window.document.querySelector("#deep-state")!;
    expect(output.textContent).toBe("1");

    fixture.flushSync(() => app.increment());
    expect(output.textContent).toBe("2");
  });
});

it("does not patch client runtime imports in Vite SSR transforms", async () => {
  const server = await createServer({
    configFile: false,
    plugins: [legacyProps()],
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
  });
  try {
    const runtime = new URL("./proxy.js", import.meta.resolve("svelte/internal/client"));
    const result = await server.environments.ssr.transformRequest(`/@fs${fileURLToPath(runtime)}`);
    expect(result?.code).toContain("new Proxy");
    expect(result?.code).not.toContain("Deep state requires Proxy");
  } finally {
    await server.close();
  }
});
