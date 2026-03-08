/**
 * Endpoint Registry — file-based storage per domain.
 *
 * Stores discovered API endpoints in a JSON file per domain under a
 * configurable registry directory. Integrates with url-patterns and
 * schema-sampler for pattern grouping and schema generation.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { urlToPattern, groupByPattern } from './url-patterns.mjs';
import { sampleSchema, mergeSchemas } from './schema-sampler.mjs';

const DEFAULT_REGISTRY_DIR = './registry';

/**
 * @typedef {object} RegistryEndpoint
 * @property {string} pattern
 * @property {string} method
 * @property {string[]} exampleUrls
 * @property {Record<string, string>} requiredHeaders
 * @property {string[]} queryParams
 * @property {object} responseSchema
 * @property {string} lastSeen
 */

/**
 * @typedef {object} Registry
 * @property {string} domain
 * @property {string} lastUpdated
 * @property {RegistryEndpoint[]} endpoints
 */

/**
 * Load a registry file for a domain.
 * @param {string} domain
 * @param {string} [registryDir]
 * @returns {Promise<Registry | null>}
 */
export async function loadRegistry(domain, registryDir = DEFAULT_REGISTRY_DIR) {
  const filePath = join(registryDir, `${domain}.json`);
  try {
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

/**
 * Save a registry object to its domain file.
 * @param {Registry} registry
 * @param {string} [registryDir]
 * @returns {Promise<void>}
 */
export async function saveRegistry(registry, registryDir = DEFAULT_REGISTRY_DIR) {
  await mkdir(registryDir, { recursive: true });
  const filePath = join(registryDir, `${registry.domain}.json`);
  await writeFile(filePath, JSON.stringify(registry, null, 2), 'utf-8');
}

/**
 * Find common headers across a set of endpoints.
 * A header is "required" if it appears with the same value in every endpoint.
 * @param {Array<{ requestHeaders?: Record<string, string> }>} endpoints
 * @returns {Record<string, string>}
 */
function findCommonHeaders(endpoints) {
  if (endpoints.length === 0) return {};

  const filtered = endpoints.filter((ep) => ep.requestHeaders && typeof ep.requestHeaders === 'object');
  if (filtered.length === 0) return {};

  // Start with all headers from the first endpoint
  /** @type {Record<string, string>} */
  const common = { ...filtered[0].requestHeaders };

  // Intersect with remaining endpoints
  for (let i = 1; i < filtered.length; i++) {
    const headers = filtered[i].requestHeaders || {};
    for (const key of Object.keys(common)) {
      if (headers[key] !== common[key]) {
        delete common[key];
      }
    }
  }

  return common;
}

/**
 * Collect all unique query parameter names across endpoints.
 * @param {Array<{ queryParams?: Record<string, string> | string[] }>} endpoints
 * @returns {string[]}
 */
function collectQueryParams(endpoints) {
  /** @type {Set<string>} */
  const params = new Set();
  for (const ep of endpoints) {
    if (Array.isArray(ep.queryParams)) {
      for (const p of ep.queryParams) params.add(p);
    } else if (ep.queryParams && typeof ep.queryParams === 'object') {
      for (const key of Object.keys(ep.queryParams)) params.add(key);
    }
  }
  return [...params].sort();
}

/**
 * Build a merged response schema from a group of endpoints.
 * @param {Array<{ responseBody?: string | object }>} endpoints
 * @returns {object}
 */
function buildResponseSchema(endpoints) {
  /** @type {any} */
  let merged = null;
  for (const ep of endpoints) {
    if (!ep.responseBody) continue;

    let body = ep.responseBody;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        continue;
      }
    }

    const schema = sampleSchema(body);
    merged = merged ? mergeSchemas(merged, schema) : schema;
  }
  return merged || { type: 'object' };
}

/**
 * Create or update a registry for a domain based on parsed endpoints.
 *
 * @param {string} domain
 * @param {Array<{ url: string, method?: string, requestHeaders?: Record<string, string>, queryParams?: Record<string, string> | string[], responseBody?: string | object }>} parsedEndpoints
 * @param {string} [registryDir]
 * @returns {Promise<Registry>}
 */
export async function updateRegistry(domain, parsedEndpoints, registryDir = DEFAULT_REGISTRY_DIR) {
  const existing = await loadRegistry(domain, registryDir);
  const now = new Date().toISOString();

  // Group new endpoints by URL pattern
  const grouped = groupByPattern(parsedEndpoints);

  // Build new endpoint entries
  /** @type {RegistryEndpoint[]} */
  const newEntries = [];
  for (const [pattern, eps] of grouped) {
    const method = eps[0].method || 'GET';
    const exampleUrls = [...new Set(eps.map((e) => e.url))].slice(0, 3);
    const requiredHeaders = findCommonHeaders(/** @type {any[]} */ (eps));
    const queryParams = collectQueryParams(/** @type {any[]} */ (eps));
    const responseSchema = buildResponseSchema(/** @type {any[]} */ (eps));

    newEntries.push({
      pattern,
      method,
      exampleUrls,
      requiredHeaders,
      queryParams,
      responseSchema,
      lastSeen: now,
    });
  }

  // Merge with existing registry
  /** @type {RegistryEndpoint[]} */
  let mergedEndpoints;

  if (existing && existing.endpoints) {
    // Index existing endpoints by pattern+method
    /** @type {Map<string, RegistryEndpoint>} */
    const byKey = new Map();
    for (const ep of existing.endpoints) {
      byKey.set(`${ep.method}:${ep.pattern}`, ep);
    }

    // Merge new entries into existing
    for (const newEp of newEntries) {
      const key = `${newEp.method}:${newEp.pattern}`;
      const existingEp = byKey.get(key);

      if (existingEp) {
        // Merge example URLs (dedupe, cap at 3)
        const allUrls = [...new Set([...existingEp.exampleUrls, ...newEp.exampleUrls])];
        existingEp.exampleUrls = allUrls.slice(0, 3);

        // Merge query params (union)
        const allParams = new Set([...existingEp.queryParams, ...newEp.queryParams]);
        existingEp.queryParams = [...allParams].sort();

        // Merge response schemas
        existingEp.responseSchema = mergeSchemas(existingEp.responseSchema, newEp.responseSchema);

        // Update required headers (intersection with new)
        for (const key of Object.keys(existingEp.requiredHeaders)) {
          if (newEp.requiredHeaders[key] !== existingEp.requiredHeaders[key]) {
            delete existingEp.requiredHeaders[key];
          }
        }

        existingEp.lastSeen = now;
      } else {
        byKey.set(key, newEp);
      }
    }

    mergedEndpoints = [...byKey.values()];
  } else {
    mergedEndpoints = newEntries;
  }

  /** @type {Registry} */
  const registry = {
    domain,
    lastUpdated: now,
    endpoints: mergedEndpoints,
  };

  await saveRegistry(registry, registryDir);
  return registry;
}
