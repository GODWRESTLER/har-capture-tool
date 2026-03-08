// @ts-check

import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * @typedef {Object} RecordHarOptions
 * @property {number} [timeout] - Navigation timeout in ms (default 10000)
 * @property {'networkidle' | 'load'} [waitUntil] - Wait condition (default 'networkidle')
 */

/**
 * Navigate to a URL using Playwright and record all network traffic as a HAR file.
 *
 * @param {string} url - The URL to navigate to
 * @param {string} outputPath - File path where the HAR file will be written
 * @param {RecordHarOptions} [options] - Optional configuration
 * @returns {Promise<string>} The output path where HAR was written
 */
export async function recordHar(url, outputPath, options = {}) {
  if (!url || typeof url !== 'string') {
    throw new Error(`Invalid URL: expected a non-empty string, got ${typeof url}`);
  }

  // Validate URL format
  try {
    new URL(url);
  } catch {
    throw new Error(`Invalid URL: "${url}" is not a valid URL. Must include protocol (e.g. http:// or https://)`);
  }

  if (!outputPath || typeof outputPath !== 'string') {
    throw new Error('Invalid outputPath: expected a non-empty string');
  }

  const timeout = options.timeout ?? 10000;
  const waitUntil = options.waitUntil ?? 'networkidle';

  // Ensure output directory exists
  await mkdir(dirname(outputPath), { recursive: true });

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    throw new Error(`Failed to launch browser: ${/** @type {Error} */ (err).message}`);
  }

  let context;
  try {
    context = await browser.newContext({
      recordHar: { path: outputPath, mode: 'full' },
    });

    const page = await context.newPage();

    try {
      await page.goto(url, {
        timeout,
        waitUntil: waitUntil === 'networkidle' ? 'networkidle' : 'load',
      });
    } catch (err) {
      throw new Error(`Navigation failed for "${url}": ${/** @type {Error} */ (err).message}`);
    }

    // Close context to flush HAR to disk
    await context.close();
    context = null;
  } finally {
    // Clean up: close context if still open, then browser
    if (context) {
      try { await context.close(); } catch { /* ignore */ }
    }
    await browser.close();
  }

  return outputPath;
}
