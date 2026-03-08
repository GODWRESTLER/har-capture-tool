/**
 * HTTP Caller — replay API calls with stored endpoint configs.
 *
 * Looks up endpoint configs from the registry and replays HTTP calls
 * using fetch() with captured URL patterns, headers, and cookies.
 */

import { loadRegistry } from './registry.mjs';
import { getCookieHeader } from './cookie-reader.mjs';

/**
 * @typedef {object} ReplayResult
 * @property {string} url — The URL that was called
 * @property {string} method
 * @property {number} status — HTTP response status code
 * @property {Record<string, string>} responseHeaders
 * @property {string} body — Response body text
 * @property {number} durationMs — Round-trip time in milliseconds
 */

/**
 * @typedef {object} ReplayOptions
 * @property {string} [registryDir='./registry'] — Registry directory
 * @property {boolean} [includeCookies=false] — Include Chrome cookies
 * @property {string} [cookieProfile='Default'] — Chrome profile for cookies
 * @property {string} [cookieDbPath] — Override cookie database path
 * @property {Record<string, string>} [extraHeaders] — Additional headers to include
 * @property {string} [body] — Request body for POST/PUT/PATCH
 */

/**
 * Find endpoints in the registry matching a domain and optional pattern filter.
 *
 * @param {string} domain
 * @param {string} [endpointFilter] — substring to match against endpoint pattern
 * @param {string} [registryDir]
 * @returns {Promise<import('./registry.mjs').RegistryEndpoint[]>}
 */
export async function findEndpoints(domain, endpointFilter, registryDir = './registry') {
  const registry = await loadRegistry(domain, registryDir);
  if (!registry) {
    throw new Error(`No registry found for domain: ${domain}`);
  }

  let endpoints = registry.endpoints;

  if (endpointFilter) {
    endpoints = endpoints.filter((ep) =>
      ep.pattern.includes(endpointFilter) || ep.exampleUrls.some((u) => u.includes(endpointFilter))
    );
  }

  if (endpoints.length === 0) {
    throw new Error(
      endpointFilter
        ? `No endpoints matching "${endpointFilter}" found for domain: ${domain}`
        : `No endpoints found for domain: ${domain}`
    );
  }

  return endpoints;
}

/**
 * Replay a single endpoint using its first example URL.
 *
 * @param {import('./registry.mjs').RegistryEndpoint} endpoint
 * @param {ReplayOptions} [options]
 * @returns {Promise<ReplayResult>}
 */
export async function replayEndpoint(endpoint, options = {}) {
  const url = endpoint.exampleUrls[0];
  if (!url) {
    throw new Error(`Endpoint ${endpoint.pattern} has no example URLs to replay`);
  }

  const method = endpoint.method || 'GET';

  // Build headers — filter out HTTP/2 pseudo-headers (start with ':')
  /** @type {Record<string, string>} */
  const headers = {};
  for (const [key, value] of Object.entries(endpoint.requiredHeaders || {})) {
    if (!key.startsWith(':')) headers[key] = value;
  }

  // Add cookies if requested
  if (options.includeCookies) {
    try {
      const domain = new URL(url).hostname;
      const cookieHeader = getCookieHeader(domain, {
        profile: options.cookieProfile,
        dbPath: options.cookieDbPath,
      });
      if (cookieHeader) {
        headers['Cookie'] = cookieHeader;
      }
    } catch {
      // Cookie reading may fail — proceed without cookies
    }
  }

  // Add extra headers
  if (options.extraHeaders) {
    Object.assign(headers, options.extraHeaders);
  }

  /** @type {RequestInit} */
  const fetchOptions = { method, headers };

  // Add body for methods that support it
  if (options.body && ['POST', 'PUT', 'PATCH'].includes(method)) {
    fetchOptions.body = options.body;
  }

  const start = performance.now();
  const response = await fetch(url, fetchOptions);
  const durationMs = Math.round(performance.now() - start);

  const body = await response.text();

  /** @type {Record<string, string>} */
  const responseHeaders = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  return {
    url,
    method,
    status: response.status,
    responseHeaders,
    body,
    durationMs,
  };
}

/**
 * Replay all matching endpoints for a domain.
 *
 * @param {string} domain
 * @param {string} [endpointFilter]
 * @param {ReplayOptions} [options]
 * @returns {Promise<ReplayResult[]>}
 */
export async function replayAll(domain, endpointFilter, options = {}) {
  const endpoints = await findEndpoints(domain, endpointFilter, options.registryDir);
  const results = [];

  for (const ep of endpoints) {
    try {
      const result = await replayEndpoint(ep, options);
      results.push(result);
    } catch (err) {
      results.push({
        url: ep.exampleUrls[0] || ep.pattern,
        method: ep.method,
        status: 0,
        responseHeaders: {},
        body: `Error: ${/** @type {Error} */ (err).message}`,
        durationMs: 0,
      });
    }
  }

  return results;
}
