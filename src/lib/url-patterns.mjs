/**
 * URL pattern extraction and normalization.
 *
 * Replaces dynamic path segments (UUIDs, numeric IDs, hex hashes) with
 * placeholders so that URLs pointing at different resources under the same
 * API route collapse into a single pattern string.
 */

// UUID v1–v5 (8-4-4-4-12 hex, case-insensitive)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Purely numeric segment (at least one digit)
const NUMERIC_RE = /^\d+$/;

// Hex hash — 8 or more hex chars, but NOT a UUID (no dashes)
const HEX_HASH_RE = /^[0-9a-f]{8,}$/i;

/**
 * Convert a full URL string into a normalized pattern.
 *
 * - Strips query string and fragment
 * - Replaces UUID path segments   → :uuid
 * - Replaces numeric-only segments → :id
 * - Replaces hex-hash segments     → :hash
 *
 * @param {string} urlString — absolute URL (e.g. "https://api.example.com/users/123?page=1")
 * @returns {string} pattern — origin + normalized path (e.g. "https://api.example.com/users/:id")
 */
export function urlToPattern(urlString) {
  const parsed = new URL(urlString);

  // Split path into segments, normalise each, rejoin
  const segments = parsed.pathname.split('/');
  const normalised = segments.map((seg) => {
    if (seg === '') return seg; // leading/trailing empty from "/"

    if (UUID_RE.test(seg)) return ':uuid';
    if (NUMERIC_RE.test(seg)) return ':id';
    if (HEX_HASH_RE.test(seg)) return ':hash';

    return seg;
  });

  return `${parsed.origin}${normalised.join('/')}`;
}

/**
 * Group an array of endpoint objects by their URL pattern.
 *
 * Each endpoint must have at least a `.url` property (string).
 *
 * @param {Array<{ url: string, [key: string]: any }>} endpoints
 * @returns {Map<string, Array<{ url: string, [key: string]: any }>>}
 */
export function groupByPattern(endpoints) {
  /** @type {Map<string, Array<{ url: string, [key: string]: any }>>} */
  const groups = new Map();

  for (const ep of endpoints) {
    const pattern = urlToPattern(ep.url);
    if (!groups.has(pattern)) {
      groups.set(pattern, []);
    }
    groups.get(pattern).push(ep);
  }

  return groups;
}
