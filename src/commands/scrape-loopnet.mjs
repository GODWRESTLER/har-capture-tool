/**
 * CLI command: scrape-loopnet
 *
 * Scrapes LoopNet commercial real estate listings for a given state.
 *
 * Usage:
 *   node src/cli.mjs scrape-loopnet --state FL [--max-pages 20] [--min-price 100000] [--max-price 5000000] [--cdp]
 */

import { parseArgs } from 'node:util';
import { scrapeLoopNet } from '../scrapers/loopnet.mjs';

const DEFAULT_CDP_URL = 'http://127.0.0.1:9222';

/**
 * Run the scrape-loopnet command.
 * @param {string[]} args
 */
export async function scrapeLoopnetCommand(args) {
  // Pre-process --cdp: if bare --cdp with no value, inject the default URL
  const cdpIdx = args.indexOf('--cdp');
  if (cdpIdx !== -1) {
    const next = args[cdpIdx + 1];
    if (next === undefined || next.startsWith('-')) {
      args = [...args];
      args.splice(cdpIdx + 1, 0, DEFAULT_CDP_URL);
    }
  }

  const { values } = parseArgs({
    args,
    options: {
      state: { type: 'string', default: 'FL' },
      'max-pages': { type: 'string', default: '20' },
      'min-price': { type: 'string', default: undefined },
      'max-price': { type: 'string', default: undefined },
      cdp: { type: 'string', default: DEFAULT_CDP_URL },
      output: { type: 'string', short: 'o', default: undefined },
    },
    allowPositionals: true,
  });

  const state = /** @type {string} */ (values.state);
  const maxPages = parseInt(/** @type {string} */ (values['max-pages']), 10);
  const minPrice = values['min-price'] ? parseInt(/** @type {string} */ (values['min-price']), 10) : undefined;
  const maxPrice = values['max-price'] ? parseInt(/** @type {string} */ (values['max-price']), 10) : undefined;
  const cdpUrl = /** @type {string} */ (values.cdp);
  const outputDir = values.output || undefined;

  const results = await scrapeLoopNet({
    state,
    maxPages,
    minPrice,
    maxPrice,
    cdpUrl,
    outputDir,
  });

  console.log(`\n📋 Summary: ${results.length} listings scraped`);
  if (results.length > 0) {
    const withPrice = results.filter(r => r.price !== null);
    if (withPrice.length > 0) {
      const prices = withPrice.map(r => /** @type {number} */ (r.price));
      const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      console.log(`   Price range: $${min.toLocaleString()} — $${max.toLocaleString()}`);
      console.log(`   Average: $${Math.round(avg).toLocaleString()}`);
    }
    const types = {};
    results.forEach(r => {
      const t = r.propertyType || 'Unknown';
      types[t] = (types[t] || 0) + 1;
    });
    console.log(`   Property types:`, types);
  }
}
