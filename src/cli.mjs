#!/usr/bin/env node

/**
 * HAR Capture Tool — CLI entry point.
 *
 * Commands:
 *   capture <url>            — Record HAR, extract endpoints, store in registry
 *   replay <domain> [filter] — Replay stored API calls
 *   list [domain]            — List registered domains and endpoints
 */

import { parseArgs } from 'node:util';
import { capture } from './commands/capture.mjs';
import { replay } from './commands/replay.mjs';
import { list } from './commands/list.mjs';
import { scrapeLoopnetCommand } from './commands/scrape-loopnet.mjs';

const USAGE = `
har-capture-tool — Capture, analyze, and replay HTTP API traffic

Usage:
  har-capture capture <url> [options]     Record and analyze a URL
  har-capture replay <domain> [filter]    Replay stored API calls
  har-capture list [domain]               List registered endpoints
  har-capture scrape-loopnet [options]    Scrape LoopNet commercial listings

Capture options:
  --output, -o <dir>       Registry output directory (default: ./registry)
  --timeout, -t <ms>       Navigation timeout in ms (default: 10000)
  --keep-har               Keep the HAR file after processing
  --cdp [url]              Connect via CDP to running Chrome (default: http://127.0.0.1:9222)

Replay options:
  --output, -o <dir>       Registry directory (default: ./registry)
  --cookies                Include Chrome cookies in requests
  --profile <name>         Chrome profile for cookies (default: Default)
  --show-body              Print response body
  --show-headers           Print response headers

Scrape-loopnet options:
  --state <code>           Two-letter state code (default: FL)
  --max-pages <n>          Max pages to scrape (default: 20)
  --min-price <n>          Minimum listing price
  --max-price <n>          Maximum listing price
  --cdp [url]              CDP URL (default: http://127.0.0.1:9222)
  --output, -o <dir>       Output directory

List options:
  --output, -o <dir>       Registry directory (default: ./registry)
  --verbose, -v            Show detailed endpoint info

General:
  --help, -h               Show this help message
`.trim();

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }

  const command = args[0];
  const rest = args.slice(1);

  try {
    switch (command) {
      case 'capture':
        await runCapture(rest);
        break;
      case 'replay':
        await runReplay(rest);
        break;
      case 'list':
        await runList(rest);
        break;
      case 'scrape-loopnet':
        await scrapeLoopnetCommand(rest);
        break;
      default:
        console.error(`Unknown command: ${command}`);
        console.log(USAGE);
        process.exit(1);
    }
  } catch (err) {
    console.error(`Error: ${/** @type {Error} */ (err).message}`);
    process.exit(1);
  }
}

/**
 * Run the capture command.
 * @param {string[]} args
 */
async function runCapture(args) {
  // Pre-process --cdp: if bare --cdp with no value, inject the default URL
  // so parseArgs (type:'string') doesn't throw on missing argument
  const DEFAULT_CDP_URL = 'http://127.0.0.1:9222';
  const cdpIdx = args.indexOf('--cdp');
  if (cdpIdx !== -1) {
    const next = args[cdpIdx + 1];
    // If --cdp is last arg or next arg looks like a flag, inject default
    if (next === undefined || next.startsWith('-')) {
      args = [...args];
      args.splice(cdpIdx + 1, 0, DEFAULT_CDP_URL);
    }
  }

  const { values, positionals } = parseArgs({
    args,
    options: {
      output: { type: 'string', short: 'o', default: './registry' },
      timeout: { type: 'string', short: 't', default: '10000' },
      'keep-har': { type: 'boolean', default: false },
      cdp: { type: 'string', default: undefined },
    },
    allowPositionals: true,
  });

  const url = positionals[0];
  if (!url) {
    console.error('Error: URL is required. Usage: har-capture capture <url>');
    process.exit(1);
  }

  await capture(url, {
    registryDir: /** @type {string} */ (values.output),
    timeout: parseInt(/** @type {string} */ (values.timeout), 10),
    keepHar: /** @type {boolean} */ (values['keep-har']),
    cdpUrl: /** @type {string | undefined} */ (values.cdp),
  });
}

/**
 * Run the replay command.
 * @param {string[]} args
 */
async function runReplay(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      output: { type: 'string', short: 'o', default: './registry' },
      cookies: { type: 'boolean', default: false },
      profile: { type: 'string', default: 'Default' },
      'show-body': { type: 'boolean', default: false },
      'show-headers': { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });

  const domain = positionals[0];
  if (!domain) {
    console.error('Error: Domain is required. Usage: har-capture replay <domain> [filter]');
    process.exit(1);
  }

  const filter = positionals[1];

  await replay(domain, filter, {
    registryDir: /** @type {string} */ (values.output),
    includeCookies: /** @type {boolean} */ (values.cookies),
    cookieProfile: /** @type {string} */ (values.profile),
    showBody: /** @type {boolean} */ (values['show-body']),
    showHeaders: /** @type {boolean} */ (values['show-headers']),
  });
}

/**
 * Run the list command.
 * @param {string[]} args
 */
async function runList(args) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      output: { type: 'string', short: 'o', default: './registry' },
      verbose: { type: 'boolean', short: 'v', default: false },
    },
    allowPositionals: true,
  });

  const domain = positionals[0];

  await list(domain, {
    registryDir: /** @type {string} */ (values.output),
    verbose: /** @type {boolean} */ (values.verbose),
  });
}

main();
