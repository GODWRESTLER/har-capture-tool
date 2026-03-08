/**
 * Capture command — record HAR, extract JSON API endpoints, normalize URLs,
 * sample schemas, and store in the registry.
 */

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unlink } from 'node:fs/promises';
import { recordHar } from '../lib/har-recorder.mjs';
import { parseHar } from '../lib/har-parser.mjs';
import { urlToPattern } from '../lib/url-patterns.mjs';
import { updateRegistry } from '../lib/registry.mjs';

/**
 * @typedef {object} CaptureOptions
 * @property {string} [registryDir='./registry']
 * @property {number} [timeout=10000]
 * @property {boolean} [keepHar=false]
 * @property {string} [cdpUrl] - CDP endpoint URL to connect to an existing Chrome instance
 */

/**
 * Capture API traffic from a URL and store in the registry.
 *
 * @param {string} url — URL to navigate to and capture
 * @param {CaptureOptions} [options]
 * @returns {Promise<{ domain: string, endpointCount: number, harPath?: string }>}
 */
export async function capture(url, options = {}) {
  const registryDir = options.registryDir || './registry';
  const timeout = options.timeout || 10000;
  const keepHar = options.keepHar || false;

  // Validate URL
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error(`Invalid URL: "${url}". Must include protocol (e.g. https://)`);
  }

  const domain = parsedUrl.hostname;
  const timestamp = Date.now();
  const harPath = join(tmpdir(), `har-capture-${timestamp}.har`);

  const cdpUrl = options.cdpUrl;

  console.log(`🔍 Capturing traffic for: ${url}${cdpUrl ? ` (CDP: ${cdpUrl})` : ''}`);

  // Step 1: Record HAR
  console.log('  📡 Recording HAR...');
  await recordHar(url, harPath, { timeout, waitUntil: 'networkidle', cdpUrl });

  // Step 2: Parse HAR to extract JSON API endpoints
  console.log('  📋 Parsing HAR for JSON API endpoints...');
  const endpoints = await parseHar(harPath);
  console.log(`  Found ${endpoints.length} JSON API endpoint(s)`);

  if (endpoints.length === 0) {
    console.log('  ⚠️  No JSON API endpoints found in captured traffic');
    if (!keepHar) await cleanup(harPath);
    return { domain, endpointCount: 0, harPath: keepHar ? harPath : undefined };
  }

  // Step 3: Show discovered patterns
  const patterns = new Set(endpoints.map((ep) => `${ep.method} ${urlToPattern(ep.url)}`));
  console.log('  🔗 Discovered patterns:');
  for (const p of patterns) {
    console.log(`     ${p}`);
  }

  // Step 4: Group by domain and update registry
  /** @type {Map<string, typeof endpoints>} */
  const byDomain = new Map();
  for (const ep of endpoints) {
    const epDomain = new URL(ep.url).hostname;
    if (!byDomain.has(epDomain)) byDomain.set(epDomain, []);
    byDomain.get(epDomain).push(ep);
  }

  let totalEndpoints = 0;
  for (const [epDomain, domainEndpoints] of byDomain) {
    console.log(`  💾 Storing ${domainEndpoints.length} endpoint(s) for ${epDomain}...`);
    const registry = await updateRegistry(epDomain, domainEndpoints, registryDir);
    totalEndpoints += registry.endpoints.length;
  }

  console.log(`✅ Capture complete! ${totalEndpoints} endpoint(s) stored in registry`);

  // Cleanup
  if (!keepHar) {
    await cleanup(harPath);
  } else {
    console.log(`  📁 HAR file kept at: ${harPath}`);
  }

  return {
    domain,
    endpointCount: totalEndpoints,
    harPath: keepHar ? harPath : undefined,
  };
}

/**
 * @param {string} path
 */
async function cleanup(path) {
  try {
    await unlink(path);
  } catch {
    // ignore cleanup errors
  }
}
