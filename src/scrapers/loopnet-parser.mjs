/**
 * LoopNet HTML parsing utilities.
 *
 * Extracts structured data from LoopNet search result placards.
 */

/**
 * Parse a price string like "$3,000,000" or "$1.2M" into a number.
 * @param {string} raw
 * @returns {number|null}
 */
export function parsePrice(raw) {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.,MKBmkb]/g, '');
  if (!cleaned) return null;

  const upper = cleaned.toUpperCase();
  const multipliers = { K: 1_000, M: 1_000_000, B: 1_000_000_000 };
  for (const [suffix, mult] of Object.entries(multipliers)) {
    if (upper.endsWith(suffix)) {
      const num = parseFloat(upper.replace(suffix, '').replace(/,/g, ''));
      return isNaN(num) ? null : num * mult;
    }
  }
  const num = parseFloat(cleaned.replace(/,/g, ''));
  return isNaN(num) ? null : num;
}

/**
 * Parse a square footage string like "69,600 SF" into a number.
 * @param {string} raw
 * @returns {number|null}
 */
export function parseSqft(raw) {
  if (!raw) return null;
  const match = raw.match(/([\d,]+(?:\.\d+)?)\s*(?:SF|sq\s*ft)/i);
  if (!match) return null;
  const num = parseFloat(match[1].replace(/,/g, ''));
  return isNaN(num) ? null : num;
}

/**
 * Parse a cap rate string like "6.5% Cap Rate" into a number.
 * @param {string} raw
 * @returns {number|null}
 */
export function parseCapRate(raw) {
  if (!raw) return null;
  const match = raw.match(/([\d.]+)\s*%/);
  if (!match) return null;
  const num = parseFloat(match[1]);
  return isNaN(num) ? null : num;
}

/**
 * Parse an acreage string like "1.60 AC" or "0.5 Acres" into a number.
 * @param {string} raw
 * @returns {number|null}
 */
export function parseAcres(raw) {
  if (!raw) return null;
  const match = raw.match(/([\d,.]+)\s*(?:AC|Acres?)/i);
  if (!match) return null;
  const num = parseFloat(match[1].replace(/,/g, ''));
  return isNaN(num) ? null : num;
}

/**
 * Parse city, state, zip from a string like "San Diego, CA 92101".
 * @param {string} raw
 * @returns {{ city: string|null, state: string|null, zip: string|null }}
 */
export function parseCityStateZip(raw) {
  if (!raw) return { city: null, state: null, zip: null };
  // Pattern: "City Name, ST 12345" or "City Name, ST"
  const match = raw.match(/^(.+?),\s*([A-Z]{2})\s*(\d{5}(?:-\d{4})?)?$/);
  if (match) {
    return {
      city: match[1].trim(),
      state: match[2],
      zip: match[3] || null,
    };
  }
  return { city: raw.trim(), state: null, zip: null };
}

/**
 * Extract listing ID from a LoopNet URL.
 * @param {string} url
 * @returns {string|null}
 */
export function extractListingId(url) {
  if (!url) return null;
  const match = url.match(/\/(\d+)\/?$/);
  return match ? match[1] : null;
}

/**
 * Determine if a property type string is commercial (not land/residential).
 * @param {string|null} type
 * @returns {boolean}
 */
export function isCommercialType(type) {
  if (!type) return true; // if unknown, include it
  const lower = type.toLowerCase();
  const excluded = ['land', 'residential', 'house', 'condo', 'single family', 'townhouse', 'mobile home'];
  return !excluded.some(ex => lower.includes(ex));
}

/**
 * Try to detect property type from text snippets.
 * @param {string} text
 * @returns {string|null}
 */
export function detectPropertyType(text) {
  if (!text) return null;
  const lower = text.toLowerCase();
  const types = [
    'Office', 'Retail', 'Industrial', 'Multifamily', 'Multi-Family',
    'Hospitality', 'Hotel', 'Motel', 'Mixed-Use', 'Mixed Use',
    'Flex', 'Medical', 'Restaurant', 'Warehouse', 'Self Storage',
    'Shopping Center', 'Net Lease', 'Special Purpose',
    'Land', 'Residential', 'House', 'Condo',
  ];
  for (const t of types) {
    if (lower.includes(t.toLowerCase())) return t;
  }
  return null;
}

/**
 * Parse all data from extracted text snippets of a listing card.
 * @param {{ texts: string[], url: string|null, imageUrl: string|null, propertyType: string|null }} raw
 * @returns {import('./loopnet.mjs').LoopNetListing|null}
 */
export function parseListingCard(raw) {
  const { texts, url, imageUrl, propertyType: rawType } = raw;
  if (!url || !url.includes('/Listing/')) return null;

  const listingId = extractListingId(url);
  let price = null;
  let priceDisplay = null;
  let sqft = null;
  let capRate = null;
  let acres = null;
  let address = null;
  let city = null;
  let state = null;
  let zip = null;
  let detectedType = rawType || null;
  let description = null;

  for (const text of texts) {
    if (!text || !text.trim()) continue;
    const trimmed = text.trim();

    // Price
    if (price === null && /^\$/.test(trimmed)) {
      price = parsePrice(trimmed);
      priceDisplay = trimmed;
      continue;
    }

    // Sqft
    if (sqft === null && /SF|sq\s*ft/i.test(trimmed)) {
      sqft = parseSqft(trimmed);
      if (sqft !== null) continue;
    }

    // Cap rate
    if (capRate === null && /cap\s*rate/i.test(trimmed)) {
      capRate = parseCapRate(trimmed);
      if (capRate !== null) continue;
    }

    // Acres
    if (acres === null && /AC|Acres?/i.test(trimmed)) {
      acres = parseAcres(trimmed);
      if (acres !== null) continue;
    }

    // City, State Zip
    if (city === null && /,\s*[A-Z]{2}\s*\d{5}/.test(trimmed)) {
      const parsed = parseCityStateZip(trimmed);
      city = parsed.city;
      state = parsed.state;
      zip = parsed.zip;
      continue;
    }
    if (city === null && /,\s*[A-Z]{2}\s*$/.test(trimmed)) {
      const parsed = parseCityStateZip(trimmed);
      city = parsed.city;
      state = parsed.state;
      zip = parsed.zip;
      continue;
    }

    // Property type detection
    if (!detectedType) {
      const dt = detectPropertyType(trimmed);
      if (dt) { detectedType = dt; continue; }
    }

    // Address (heuristic: starts with a number, short, no dollar sign)
    if (address === null && /^\d+\s/.test(trimmed) && trimmed.length < 80 && !trimmed.includes('$')) {
      address = trimmed;
      continue;
    }

    // Description (longer text that isn't a data point)
    if (!description && trimmed.length > 30 && !trimmed.includes('$') && !/SF|AC|Cap Rate/i.test(trimmed)) {
      description = trimmed;
    }
  }

  return {
    listingId,
    url: url.startsWith('/') ? `https://www.loopnet.com${url}` : url,
    address,
    city,
    state,
    zip,
    price,
    priceDisplay,
    sqft,
    propertyType: detectedType,
    capRate,
    acres,
    description,
    imageUrl,
    scrapedAt: new Date().toISOString(),
  };
}
