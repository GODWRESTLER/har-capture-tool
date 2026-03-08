/**
 * Replay command — read registry and replay API calls using the HTTP caller.
 * Shows response status, timing, and optionally response body.
 */

import { replayAll } from '../lib/http-caller.mjs';

/**
 * @typedef {object} ReplayCommandOptions
 * @property {string} [registryDir='./registry']
 * @property {boolean} [includeCookies=false]
 * @property {string} [cookieProfile='Default']
 * @property {boolean} [showBody=false]
 * @property {boolean} [showHeaders=false]
 */

/**
 * Run the replay command.
 *
 * @param {string} domain — domain to replay
 * @param {string} [filter] — optional endpoint filter
 * @param {ReplayCommandOptions} [options]
 * @returns {Promise<import('../lib/http-caller.mjs').ReplayResult[]>}
 */
export async function replay(domain, filter, options = {}) {
  const registryDir = options.registryDir || './registry';
  const showBody = options.showBody || false;
  const showHeaders = options.showHeaders || false;

  console.log(`🔄 Replaying endpoints for: ${domain}${filter ? ` (filter: ${filter})` : ''}`);
  console.log('');

  const results = await replayAll(domain, filter, {
    registryDir,
    includeCookies: options.includeCookies,
    cookieProfile: options.cookieProfile,
  });

  for (const result of results) {
    const statusIcon = result.status >= 200 && result.status < 300 ? '✅' : result.status === 0 ? '❌' : '⚠️';
    console.log(`${statusIcon} ${result.method} ${result.url}`);
    console.log(`   Status: ${result.status} | Time: ${result.durationMs}ms`);

    if (showHeaders && Object.keys(result.responseHeaders).length > 0) {
      console.log('   Headers:');
      for (const [key, value] of Object.entries(result.responseHeaders)) {
        console.log(`     ${key}: ${value}`);
      }
    }

    if (showBody && result.body) {
      // Try to pretty-print JSON
      try {
        const parsed = JSON.parse(result.body);
        console.log('   Body:', JSON.stringify(parsed, null, 2).split('\n').join('\n   '));
      } catch {
        const preview = result.body.length > 200 ? result.body.slice(0, 200) + '...' : result.body;
        console.log(`   Body: ${preview}`);
      }
    }

    console.log('');
  }

  const success = results.filter((r) => r.status >= 200 && r.status < 300).length;
  const failed = results.filter((r) => r.status === 0).length;
  const other = results.length - success - failed;

  console.log(`📊 Results: ${success} success, ${other} other, ${failed} failed (${results.length} total)`);

  return results;
}
