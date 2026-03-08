import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';

/**
 * Static asset file extensions to filter out.
 * @type {readonly string[]}
 */
export const STATIC_ASSET_EXTENSIONS = [
  '.js', '.css', '.png', '.jpg', '.gif', '.svg', '.woff', '.ico', '.map',
];

/**
 * Tracking/analytics URL patterns to filter out.
 * @type {readonly string[]}
 */
export const TRACKING_PATTERNS = [
  'google-analytics', 'doubleclick', 'facebook', 'segment',
  'hotjar', 'mixpanel', 'amplitude', 'sentry', 'datadog', 'newrelic',
];

/**
 * CDN hostname prefixes to filter out.
 * @type {readonly string[]}
 */
export const CDN_PATTERNS = [
  'cdn.', 'static.', 'assets.',
];

/**
 * JSON content-type patterns to filter in.
 * @type {readonly string[]}
 */
export const JSON_CONTENT_TYPES = [
  'application/json', 'text/json',
];

/**
 * Check if a URL points to a static asset.
 * @param {string} url
 * @returns {boolean}
 */
function isStaticAsset(url) {
  const pathname = new URL(url).pathname.toLowerCase();
  return STATIC_ASSET_EXTENSIONS.some(ext => pathname.endsWith(ext));
}

/**
 * Check if a URL is a tracking/analytics endpoint.
 * @param {string} url
 * @returns {boolean}
 */
function isTrackingUrl(url) {
  const lower = url.toLowerCase();
  return TRACKING_PATTERNS.some(pattern => lower.includes(pattern));
}

/**
 * Check if a URL is served from a CDN.
 * @param {string} url
 * @returns {boolean}
 */
function isCdnUrl(url) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return CDN_PATTERNS.some(prefix => hostname.startsWith(prefix));
  } catch {
    return false;
  }
}

/**
 * Check if content-type indicates JSON.
 * @param {string} contentType
 * @returns {boolean}
 */
function isJsonContentType(contentType) {
  if (!contentType) return false;
  const lower = contentType.toLowerCase();
  return JSON_CONTENT_TYPES.some(t => lower.includes(t));
}

/**
 * Extract query parameters from a URL.
 * @param {string} url
 * @returns {Record<string, string>}
 */
function extractQueryParams(url) {
  const parsed = new URL(url);
  /** @type {Record<string, string>} */
  const params = {};
  for (const [key, value] of parsed.searchParams) {
    params[key] = value;
  }
  return params;
}

/**
 * Extract headers as a plain object from HAR header array.
 * @param {Array<{name: string, value: string}>} headers
 * @returns {Record<string, string>}
 */
function headersToObject(headers) {
  /** @type {Record<string, string>} */
  const obj = {};
  for (const { name, value } of headers) {
    // Filter out HTTP/2 pseudo-headers (e.g. :authority, :method, :path, :scheme)
    // — these can't be used with fetch()
    if (name.startsWith(':')) continue;
    obj[name] = value;
  }
  return obj;
}

/**
 * Get the content-type from a HAR response.
 * @param {{ headers: Array<{name: string, value: string}>, content?: { mimeType?: string } }} response
 * @returns {string}
 */
function getResponseContentType(response) {
  if (response.content?.mimeType) return response.content.mimeType;
  const header = response.headers.find(h => h.name.toLowerCase() === 'content-type');
  return header?.value ?? '';
}

/**
 * Parse a HAR file and extract JSON API endpoints.
 * @param {string} harFilePath - Path to a .har file
 * @returns {Promise<Array<{
 *   method: string,
 *   url: string,
 *   statusCode: number,
 *   requestHeaders: Record<string, string>,
 *   queryParams: Record<string, string>,
 *   responseContentType: string,
 *   responseBody: string
 * }>>}
 */
export async function parseHar(harFilePath) {
  const raw = await readFile(harFilePath, 'utf-8');
  const har = JSON.parse(raw);

  const entries = har?.log?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('Invalid HAR: missing log.entries array');
  }

  /** @type {Array<{method: string, url: string, statusCode: number, requestHeaders: Record<string, string>, queryParams: Record<string, string>, responseContentType: string, responseBody: string}>} */
  const results = [];

  for (const entry of entries) {
    const { request, response } = entry;
    if (!request || !response) continue;

    const url = request.url;

    // Filter out static assets, tracking, and CDN URLs
    if (isStaticAsset(url)) continue;
    if (isTrackingUrl(url)) continue;
    if (isCdnUrl(url)) continue;

    // Only include JSON responses
    const contentType = getResponseContentType(response);
    if (!isJsonContentType(contentType)) continue;

    results.push({
      method: request.method,
      url,
      statusCode: response.status,
      requestHeaders: headersToObject(request.headers || []),
      queryParams: extractQueryParams(url),
      responseContentType: contentType,
      responseBody: response.content?.text ?? '',
    });
  }

  return results;
}
