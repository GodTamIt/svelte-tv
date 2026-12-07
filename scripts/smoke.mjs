#!/usr/bin/env node
// SPDX-License-Identifier: BSD-2-Clause

import { accessSync, constants } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { delimiter, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, errors as playwrightErrors } from "playwright-core";

const modes = ["browser", "dom", "android", "firebolt", "tizen", "webos"];
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const viewport = { width: 1920, height: 1080 };
const timeout = 15_000;
const mimeTypes = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
};

async function artifacts(names) {
  const unknown = names.filter(name => !modes.includes(name));
  if (unknown.length) {
    throw new Error(`Unknown smoke mode: ${unknown.join(", ")}. Choose from ${modes.join(", ")}.`);
  }

  const targets = new Map();
  const missing = [];
  for (const name of new Set(names)) {
    const variable = `SMOKE_${name.toUpperCase()}_ARTIFACT`;
    const dir = process.env[variable] ? resolve(process.env[variable]) : join(dist, name);
    const entry = join(dir, "index.html");
    const info = await stat(entry).catch(error => {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    });
    if (!info?.isFile()) missing.push(`${name}: ${entry} (build this mode or set ${variable})`);
    targets.set(name, { dir, entry, packaged: name === "tizen" || name === "webos" });
  }
  if (missing.length) throw new Error(`Missing smoke artifacts:\n  ${missing.join("\n  ")}`);
  return targets;
}

async function serve(targets) {
  const server = createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, "http://127.0.0.1");
      if (pathname === "/favicon.ico") {
        response.writeHead(204).end();
        return;
      }
      const [, name, ...parts] = decodeURIComponent(pathname).split("/");
      const target = targets.get(name);
      if (!target || target.packaged) {
        response.writeHead(404).end();
        return;
      }
      const file = resolve(target.dir, parts.join("/"));
      if (!file.startsWith(target.dir.endsWith(sep) ? target.dir : target.dir + sep)) {
        response.writeHead(404).end();
        return;
      }
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": mimeTypes[extname(file)] ?? "application/octet-stream" });
      response.end(body);
    } catch (error) {
      const status = ["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code) ? 404 : 500;
      response.writeHead(status).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server;
}

async function launchBrowser() {
  const args = ["--use-angle=swiftshader"];
  // Chromium normally blocks the packaged page's file-to-file font requests.
  const systemChrome = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  const preferred = process.env.BROWSER_BIN;
  const candidates = preferred ? [preferred] : [...systemChrome, undefined];
  const failures = [];
  for (const bin of candidates) {
    const executablePath = bin && resolveBrowser(bin);
    if (bin && !executablePath) {
      if (preferred) failures.push(`BROWSER_BIN not executable: ${bin}`);
      continue;
    }
    try {
      return await chromium.launch({ executablePath, args });
    } catch (error) {
      failures.push(`${executablePath ?? "Playwright Chromium"}: ${error.message}`);
    }
  }
  throw new Error(`Cannot launch Chromium; set BROWSER_BIN or run npx playwright-core install chromium.\n${failures.join("\n")}`);
}

function resolveBrowser(bin) {
  const candidates = bin.includes(sep) ? [resolve(bin)]
    : (process.env.PATH ?? "").split(delimiter).map(dir => resolve(dir, bin));
  return candidates.find(path => {
    try {
      accessSync(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

// Sample flat interiors, not glyph edges or a changing image hash. Coordinates match App.svelte at 1×.
const probes = {
  print: [110, 200],
  firstCard: [110, 860],
  secondCard: [694, 860],
  notesMarker: [511, 381],
};
const clip = { x: 110, y: 200, width: 585, height: 661 };

async function paintedColors(page, stage, expected, checkErrors) {
  const deadline = performance.now() + timeout;
  const samples = Object.keys(expected).map(key => [key, probes[key][0] - clip.x, probes[key][1] - clip.y]);
  let actual;
  do {
    checkErrors();
    const png = await page.screenshot({ clip, timeout: Math.max(1, deadline - performance.now()) }).catch(error => {
      if (!(error instanceof playwrightErrors.TimeoutError)) throw error;
    });
    if (!png) break;
    actual = await page.evaluate(async ({ png, samples }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return Object.fromEntries(samples.map(([name, x, y]) => {
        const rgb = [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
        return [name, rgb.map(channel => channel.toString(16).padStart(2, "0")).join("")];
      }));
    }, { png: png.toString("base64"), samples });
    if (Object.keys(expected).every(key => expected[key] === actual[key])) return;
  } while (performance.now() < deadline);
  throw new Error(`${stage}: expected ${JSON.stringify(expected)}, painted ${actual ? JSON.stringify(actual) : "no frame captured"}`);
}

async function smoke(browser, url, packaged, webgl) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = new Set();
  page.on("pageerror", error => errors.add(`page error: ${error.stack ?? error.message}`));
  page.on("console", message => {
    if (message.type() !== "error") return;
    const { url, lineNumber, columnNumber } = message.location();
    errors.add(`console error: ${message.text()}${url ? ` (${url}:${lineNumber + 1}:${columnNumber + 1})` : ""}`);
  });
  page.on("requestfailed", request => errors.add(`request failed: ${request.url()} (${request.failure()?.errorText})`));
  page.on("response", response => {
    if (response.status() >= 400) errors.add(`HTTP ${response.status()}: ${response.url()}`);
  });
  const checkErrors = () => {
    if (errors.size) throw new Error([...errors].join("\n  "));
  };

  try {
    if (packaged) await page.addInitScript(() => { window.Proxy = undefined; });
    await page.goto(url, { waitUntil: "load", timeout });
    await paintedColors(page, "initial Sun court and autofocus", {
      print: "e9ae87", firstCard: "f4f5f1", secondCard: "171a1e",
    }, checkErrors);
    await page.keyboard.press("ArrowRight");
    await paintedColors(page, "ArrowRight to Sea bath", {
      print: "b8d5cf", firstCard: "171a1e", secondCard: "f4f5f1", notesMarker: "b8d5cf",
    }, checkErrors);
    const notesButton = page.getByRole("button", { name: "Field notes: Sea bath" });
    await notesButton.waitFor({ state: "attached", timeout });
    await page.keyboard.down("Enter");
    await page.getByRole("button", { name: "Close field notes" }).waitFor({ state: "attached", timeout });
    await notesButton.waitFor({ state: "hidden", timeout });
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await paintedColors(page, "Enter opens Sea bath field notes once", {
      print: "b8d5cf", secondCard: "f4f5f1", notesMarker: "07080b",
    }, checkErrors);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Escape");
    await paintedColors(page, "Back closes field notes on the same plate", {
      print: "b8d5cf", firstCard: "171a1e", secondCard: "f4f5f1", notesMarker: "b8d5cf",
    }, checkErrors);
    await notesButton.waitFor({ state: "attached", timeout });
    if (webgl) {
      const reloaded = page.waitForEvent("load", { timeout });
      await page.evaluate(() => {
        const canvas = document.querySelector("canvas");
        const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl") ?? canvas.getContext("experimental-webgl");
        gl.getExtension("WEBGL_lose_context").loseContext();
      });
      await reloaded;
      await paintedColors(page, "lost WebGL context reloads the gallery", {
        print: "e9ae87", firstCard: "f4f5f1", secondCard: "171a1e",
      }, checkErrors);
    }
    checkErrors();
  } catch (error) {
    checkErrors();
    throw error;
  } finally {
    await page.close();
  }
}

async function main() {
  const names = process.argv.slice(2);
  const targets = await artifacts(names.length ? names : modes);
  const server = [...targets.values()].some(target => !target.packaged) ? await serve(targets) : null;
  try {
    const browser = await launchBrowser();
    try {
      for (const [name, { entry, packaged }] of targets) {
        const url = packaged ? pathToFileURL(entry).href : `http://127.0.0.1:${server.address().port}/${name}/index.html`;
        try {
          await smoke(browser, url, packaged, name !== "dom");
          console.log(`PASS ${name} (${packaged ? "file://, no Proxy" : "localhost"})`);
        } catch (error) {
          console.error(`FAIL ${name} (${url}): ${error.message}`);
          process.exitCode = 1;
        }
      }
    } finally {
      await browser.close();
    }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
