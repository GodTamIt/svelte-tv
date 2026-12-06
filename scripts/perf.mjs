#!/usr/bin/env node
// SPDX-License-Identifier: BSD-2-Clause

import { accessSync, constants } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { svelteTV } from '../src/vite.js';

const root = fileURLToPath(new URL('../examples/perf/', import.meta.url));
const viewport = { width: 1920, height: 1080 };
const timeout = 30_000;
const textures = process.env.PERF_TEXTURES === '1';
const sampleHeap = process.env.PERF_HEAP === '1';

function resolveBrowser(bin) {
  const candidates = bin.includes(sep) ? [resolve(bin)]
    : (process.env.PATH ?? '').split(delimiter).map(dir => resolve(dir, bin));
  return candidates.find(path => {
    try {
      accessSync(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function watchArtRequests(page) {
  const stats = new Map(['grid', 'row', 'control'].map(name => [name, {
    requests: 0, finished: 0, failed: 0, urls: new Set(),
  }]));
  function artStats(request) {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname !== '/grid-art.svg' && pathname !== '/row-art.svg') return;
    if (searchParams.has('control')) return stats.get('control');
    return stats.get(pathname === '/grid-art.svg' ? 'grid' : 'row');
  }
  page.on('request', request => {
    const entry = artStats(request);
    if (!entry) return;
    entry.requests++;
    entry.urls.add(request.url());
  });
  page.on('requestfinished', request => {
    const entry = artStats(request);
    if (entry) entry.finished++;
  });
  page.on('requestfailed', request => {
    const entry = artStats(request);
    if (entry) entry.failed++;
  });
  return () => {
    if (stats.get('control').requests) throw new Error('Offscreen texture control was requested');
    if (!stats.get('grid').finished || !stats.get('row').finished) throw new Error('Expected both lists to fetch art');
    return Object.fromEntries([...stats].map(([name, { urls, ...counts }]) => [name, { ...counts, uniqueUrls: urls.size }]));
  };
}

async function startHeapSampling(page) {
  const session = await page.context().newCDPSession(page);
  const samplingInterval = 16 * 1024;
  const collected = { includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true };
  await session.send('HeapProfiler.startSampling', { samplingInterval, ...collected });
  return async () => {
    const { profile } = await session.send('HeapProfiler.stopSampling');
    await session.detach();
    const sources = new Map();
    const byNode = new Map();
    const pending = [profile.head];
    while (pending.length) {
      const node = pending.pop();
      const { functionName, url, lineNumber, columnNumber } = node.callFrame;
      const key = JSON.stringify(node.callFrame);
      if (!sources.has(key)) sources.set(key, {
        functionName, url, line: lineNumber + 1, column: columnNumber + 1, count: 0, bytes: 0,
      });
      byNode.set(node.id, sources.get(key));
      pending.push(...node.children);
    }
    let sampledBytes = 0;
    for (const { nodeId, size } of profile.samples) {
      const source = byNode.get(nodeId);
      source.count++;
      source.bytes += size;
      sampledBytes += size;
    }
    return {
      samplingInterval, ...collected, sampledCount: profile.samples.length, sampledBytes,
      topSources: [...sources.values()].filter(source => source.count).sort((a, b) => b.bytes - a.bytes).slice(0, 8),
    };
  };
}

async function measure(server) {
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const preferred = process.env.BROWSER_BIN;
  const executablePath = preferred ? resolveBrowser(preferred)
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].map(resolveBrowser).find(Boolean);
  if (preferred && !executablePath) throw new Error(`BROWSER_BIN not executable: ${preferred}`);
  const browser = await chromium.launch(executablePath ? { executablePath, args } : { channel: 'chrome', args });
  let deadline;
  try {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
    const readArt = textures ? watchArtRequests(page) : null;
    const errors = new Set();
    page.on('pageerror', error => errors.add(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.add(message.text());
    });
    page.on('requestfailed', request => errors.add(`Request failed: ${request.url()}`));
    page.on('response', response => {
      if (response.status() >= 400) errors.add(`HTTP ${response.status()}: ${response.url()}`);
    });

    const address = server.httpServer.address();
    await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: 'load', timeout });
    const stopSampling = sampleHeap ? await startHeapSampling(page) : null;
    const report = await Promise.race([
      page.evaluate(enabled => window.runPerf(enabled), textures),
      new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Performance fixture did not finish')), timeout);
      }),
    ]);
    const heapSampling = stopSampling ? await stopSampling() : null;
    if (errors.size) throw new Error([...errors].join('\n'));
    if (readArt) report.textureProbe.resources = readArt();
    return { schemaVersion: 1, browserVersion: browser.version(), args, viewport, ...report, heapSampling };
  } finally {
    clearTimeout(deadline);
    await browser.close();
  }
}

async function main() {
  const scratch = await mkdtemp(join(tmpdir(), 'svelte-tv-perf.'));
  const config = { root, configFile: false, logLevel: 'silent', build: { outDir: join(scratch, 'dist') } };
  try {
    await build({ ...config, plugins: svelteTV() });
    const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
    try {
      console.log(JSON.stringify(await measure(server), null, 2));
    } finally {
      await new Promise(resolve => server.httpServer.close(resolve));
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
