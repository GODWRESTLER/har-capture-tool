/**
 * LoopNet Commercial Real Estate Scraper
 *
 * Connects to Chrome via CDP and scrapes LoopNet search results.
 * Extracts listing data from server-rendered HTML placards.
 *
 * @module loopnet
 */

import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseListingCard, isCommercialType } from './loopnet-parser.mjs';

/**
 * @typedef {Object} LoopNetListing
 * @property {string|null} listingId
 * @property {string} url
 * @property {string|null} address
 * @property {string|null} city
 * @property {string|null} state
 * @property {string|null} zip
 * @property {number|null} price
 * @property {string|null} priceDisplay
 * @property {number|null} sqft
 * @property {string|null} propertyType
 * @property {number|null} capRate
 * @property {number|null} acres
 * @property {string|null} description
 * @property {string|null} imageUrl
 * @property {string} scrapedAt
 */

/**
 * @typedef {Object} ScrapeOptions
 * @property {string} state - Two-letter state code (e.g., "FL")
 * @property {string[]} [propertyTypes] - Filter by property types
 * @property {number} [minPrice] - Minimum price filter
 * @property {number} [maxPrice] - Maximum price filter
 * @property {string} [cdpUrl] - CDP URL (default: http://127.0.0.1:9222)
 * @property {number} [maxPages] - Max pages to scrape (default: 20)
 * @property {string} [outputDir] - Output directory
 */

const DEFAULT_CDP_URL = 'http://127.0.0.1:9222';
const DEFAULT_MAX_PAGES = 20;
const DEFAULT_OUTPUT_DIR = join(process.env.HOME || '~', 'har-capture-tool', 'scrapers', 'output');
const PAGE_DELAY_MS = 2500; // Delay between pages for rate limiting

/**
 * Build a LoopNet search URL for a given state.
 * @param {string} stateCode
 * @returns {string}
 */
export function buildSearchUrl(stateCode) {
  return `https://www.loopnet.com/search/commercial-real-estate/${stateCode.toUpperCase()}/for-sale/`;
}

/**
 * Extract listings from the current page DOM.
 * @param {import('playwright').Page} page
 * @returns {Promise<LoopNetListing[]>}
 */
async function extractListingsFromPage(page) {
  const rawCards = await page.evaluate(() => {
    // LoopNet uses <article> elements or placard divs for listing cards
    const cards = document.querySelectorAll('article, [class*="placard"], .placard-pseudo-link');
    const results = [];

    for (const card of cards) {
      // Find the listing link
      const link = card.querySelector('a[href*="/Listing/"]');
      if (!link) continue;

      const url = link.getAttribute('href') || '';
      if (!url.includes('/Listing/')) continue;

      // Get image
      const img = card.querySelector('img');
      const imageUrl = img ? (img.getAttribute('src') || img.getAttribute('data-src') || null) : null;

      // Get property type from badge/pill
      const typeBadge = card.querySelector('[class*="property-type"], [class*="type"], .subtitle, .tag');
      const propertyType = typeBadge ? typeBadge.textContent?.trim() || null : null;

      // Gather all text data points
      const texts = [];
      // Title / header
      const header = card.querySelector('h4, h3, h2, [class*="title"], [class*="header"]');
      if (header) texts.push(header.textContent?.trim() || '');

      // Address line
      const addressEl = card.querySelector('[class*="address"], [class*="street"]');
      if (addressEl) texts.push(addressEl.textContent?.trim() || '');

      // Location line
      const locationEl = card.querySelector('[class*="city"], [class*="location"]');
      if (locationEl) texts.push(locationEl.textContent?.trim() || '');

      // Data points (price, SF, cap rate, etc.)
      const dataPoints = card.querySelectorAll(
        '.data-points-2col li, .data-point, [class*="data-point"], [class*="price"], [class*="detail"]'
      );
      for (const dp of dataPoints) {
        const t = dp.textContent?.trim();
        if (t) texts.push(t);
      }

      // Also grab all list items and spans as fallback
      const listItems = card.querySelectorAll('li, span');
      for (const li of listItems) {
        const t = li.textContent?.trim();
        if (t && t.length < 100 && !texts.includes(t)) texts.push(t);
      }

      results.push({ url, imageUrl, propertyType, texts });
    }

    return results;
  });

  // Parse each raw card into structured data
  const listings = [];
  for (const raw of rawCards) {
    const parsed = parseListingCard(raw);
    if (parsed && isCommercialType(parsed.propertyType)) {
      listings.push(parsed);
    }
  }
  return listings;
}

/**
 * Check if there's a next page button and click it.
 * @param {import('playwright').Page} page
 * @returns {Promise<boolean>} true if navigated to next page
 */
async function goToNextPage(page) {
  const nextButton = await page.$(
    'a.caret-right-large, a[class*="next"], [aria-label="Next"], button[aria-label="Next"], a[title="Next"]'
  );

  if (!nextButton) return false;

  // Check if the button is disabled or hidden
  const isDisabled = await nextButton.evaluate(el => {
    const style = window.getComputedStyle(el);
    return (
      el.hasAttribute('disabled') ||
      el.classList.contains('disabled') ||
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.pointerEvents === 'none'
    );
  });

  if (isDisabled) return false;

  try {
    await Promise.all([
      page.waitForLoadState('load', { timeout: 30000 }),
      nextButton.click(),
    ]);
    // Wait for content to settle
    await page.waitForTimeout(1500);
    return true;
  } catch (err) {
    console.warn(`⚠ Failed to navigate to next page: ${err.message}`);
    return false;
  }
}

/**
 * Apply price filters to listings.
 * @param {LoopNetListing[]} listings
 * @param {number} [minPrice]
 * @param {number} [maxPrice]
 * @returns {LoopNetListing[]}
 */
function applyPriceFilter(listings, minPrice, maxPrice) {
  return listings.filter(l => {
    if (l.price === null) return true; // keep listings with unknown price
    if (minPrice !== undefined && l.price < minPrice) return false;
    if (maxPrice !== undefined && l.price > maxPrice) return false;
    return true;
  });
}

/**
 * Convert listings to CSV string.
 * @param {LoopNetListing[]} listings
 * @returns {string}
 */
export function toCSV(listings) {
  const headers = [
    'listingId', 'url', 'address', 'city', 'state', 'zip',
    'price', 'sqft', 'propertyType', 'capRate', 'acres', 'description',
  ];
  const escape = (val) => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = listings.map(l =>
    headers.map(h => escape(l[h])).join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

/**
 * Delay execution for ms milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Deduplicate listings by listingId or URL.
 * @param {LoopNetListing[]} listings
 * @returns {LoopNetListing[]}
 */
function deduplicateListings(listings) {
  const seen = new Set();
  return listings.filter(l => {
    const key = l.listingId || l.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Main scraper entry point.
 * @param {ScrapeOptions} options
 * @returns {Promise<LoopNetListing[]>}
 */
export async function scrapeLoopNet(options) {
  const {
    state,
    minPrice,
    maxPrice,
    cdpUrl = DEFAULT_CDP_URL,
    maxPages = DEFAULT_MAX_PAGES,
    outputDir = DEFAULT_OUTPUT_DIR,
  } = options;

  if (!state || state.length !== 2) {
    throw new Error('State must be a 2-letter code (e.g., "FL")');
  }

  console.log(`\n🏢 LoopNet Scraper — ${state.toUpperCase()}`);
  console.log(`   CDP: ${cdpUrl}`);
  console.log(`   Max pages: ${maxPages}`);
  if (minPrice) console.log(`   Min price: $${minPrice.toLocaleString()}`);
  if (maxPrice) console.log(`   Max price: $${maxPrice.toLocaleString()}`);
  console.log('');

  // Connect to Chrome via CDP
  console.log('🔌 Connecting to Chrome via CDP...');
  const browser = await chromium.connectOverCDP(cdpUrl);
  const context = browser.contexts()[0] || await browser.newContext();
  const page = await context.newPage();

  let allListings = [];

  try {
    const searchUrl = buildSearchUrl(state);
    console.log(`🔍 Navigating to: ${searchUrl}`);
    await page.goto(searchUrl, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(2000); // Let content render

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      console.log(`\n📄 Page ${pageNum}/${maxPages}`);

      const listings = await extractListingsFromPage(page);
      console.log(`   Found ${listings.length} listings on this page`);

      if (listings.length === 0 && pageNum === 1) {
        console.warn('⚠ No listings found on first page. The page structure may have changed.');
        // Take a debug screenshot
        try {
          const debugPath = join(outputDir, `loopnet-debug-${Date.now()}.png`);
          mkdirSync(outputDir, { recursive: true });
          await page.screenshot({ path: debugPath, fullPage: false });
          console.log(`   Debug screenshot saved: ${debugPath}`);
        } catch { /* ignore screenshot errors */ }
      }

      allListings.push(...listings);
      console.log(`   Total so far: ${allListings.length}`);

      // Check if there's a next page
      if (pageNum < maxPages) {
        const hasNext = await goToNextPage(page);
        if (!hasNext) {
          console.log('\n✅ No more pages available.');
          break;
        }
        // Rate limiting delay
        await delay(PAGE_DELAY_MS);
      }
    }

    // Deduplicate
    allListings = deduplicateListings(allListings);
    console.log(`\n📊 Total unique listings: ${allListings.length}`);

    // Apply price filter
    if (minPrice || maxPrice) {
      allListings = applyPriceFilter(allListings, minPrice, maxPrice);
      console.log(`   After price filter: ${allListings.length}`);
    }

    // Save results
    mkdirSync(outputDir, { recursive: true });
    const dateStr = new Date().toISOString().split('T')[0];
    const baseName = `loopnet-${state.toUpperCase()}-${dateStr}`;

    const jsonPath = join(outputDir, `${baseName}.json`);
    writeFileSync(jsonPath, JSON.stringify(allListings, null, 2));
    console.log(`\n💾 JSON saved: ${jsonPath}`);

    const csvPath = join(outputDir, `${baseName}.csv`);
    writeFileSync(csvPath, toCSV(allListings));
    console.log(`💾 CSV saved: ${csvPath}`);

    console.log(`\n🎉 Scraping complete! ${allListings.length} commercial listings from ${state.toUpperCase()}`);

  } catch (err) {
    console.error(`\n❌ Scraping error: ${err.message}`);
    throw err;
  } finally {
    // Close the page but NOT the browser
    try { await page.close(); } catch { /* ignore */ }
    try { browser.disconnect(); } catch { /* ignore */ }
    console.log('🔌 Disconnected from Chrome (browser left running)');
  }

  return allListings;
}
