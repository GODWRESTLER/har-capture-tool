/**
 * List command — show registered domains and their endpoints.
 * Displays URL patterns, methods, and schema summaries.
 */

import { readdir } from 'node:fs/promises';
import { loadRegistry } from '../lib/registry.mjs';

/**
 * @typedef {object} ListOptions
 * @property {string} [registryDir='./registry']
 * @property {boolean} [verbose=false]
 */

/**
 * Summarize a schema object into a compact string.
 * @param {any} schema
 * @returns {string}
 */
function summarizeSchema(schema) {
  if (!schema) return '(none)';

  if (schema.type === 'object' && schema.properties) {
    const keys = Object.keys(schema.properties);
    if (keys.length === 0) return 'object {}';
    const preview = keys.slice(0, 5).join(', ');
    const more = keys.length > 5 ? ` +${keys.length - 5} more` : '';
    return `object { ${preview}${more} }`;
  }

  if (schema.type === 'array' && schema.items) {
    return `array<${summarizeSchema(schema.items)}>`;
  }

  return schema.type || '(unknown)';
}

/**
 * List all domains in the registry, or details for a specific domain.
 *
 * @param {string} [domain] — optional domain to show details for
 * @param {ListOptions} [options]
 * @returns {Promise<void>}
 */
export async function list(domain, options = {}) {
  const registryDir = options.registryDir || './registry';
  const verbose = options.verbose || false;

  if (domain) {
    await listDomain(domain, registryDir, verbose);
  } else {
    await listAll(registryDir, verbose);
  }
}

/**
 * List all registered domains.
 * @param {string} registryDir
 * @param {boolean} verbose
 */
async function listAll(registryDir, verbose) {
  let files;
  try {
    files = await readdir(registryDir);
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') {
      console.log('📂 No registry found. Run "har-capture capture <url>" first.');
      return;
    }
    throw err;
  }

  const jsonFiles = files.filter((f) => f.endsWith('.json'));
  if (jsonFiles.length === 0) {
    console.log('📂 Registry is empty. Run "har-capture capture <url>" first.');
    return;
  }

  console.log(`📂 Registered domains (${jsonFiles.length}):\n`);

  for (const file of jsonFiles.sort()) {
    const domainName = file.replace('.json', '');
    const registry = await loadRegistry(domainName, registryDir);
    if (!registry) continue;

    const epCount = registry.endpoints.length;
    const methods = [...new Set(registry.endpoints.map((e) => e.method))].join(', ');
    console.log(`  🌐 ${domainName} — ${epCount} endpoint(s) [${methods}]`);
    console.log(`     Last updated: ${registry.lastUpdated}`);

    if (verbose) {
      for (const ep of registry.endpoints) {
        console.log(`     ${ep.method} ${ep.pattern}`);
      }
    }

    console.log('');
  }
}

/**
 * List details for a specific domain.
 * @param {string} domain
 * @param {string} registryDir
 * @param {boolean} verbose
 */
async function listDomain(domain, registryDir, verbose) {
  const registry = await loadRegistry(domain, registryDir);
  if (!registry) {
    console.error(`❌ No registry found for domain: ${domain}`);
    process.exit(1);
  }

  console.log(`🌐 ${domain} — ${registry.endpoints.length} endpoint(s)`);
  console.log(`   Last updated: ${registry.lastUpdated}\n`);

  for (const ep of registry.endpoints) {
    console.log(`  ${ep.method} ${ep.pattern}`);

    if (ep.exampleUrls.length > 0) {
      console.log(`    Examples: ${ep.exampleUrls[0]}`);
      if (ep.exampleUrls.length > 1) {
        console.log(`              +${ep.exampleUrls.length - 1} more`);
      }
    }

    if (ep.queryParams.length > 0) {
      console.log(`    Query params: ${ep.queryParams.join(', ')}`);
    }

    if (Object.keys(ep.requiredHeaders).length > 0) {
      const headerNames = Object.keys(ep.requiredHeaders).join(', ');
      console.log(`    Required headers: ${headerNames}`);
    }

    console.log(`    Schema: ${summarizeSchema(ep.responseSchema)}`);
    console.log(`    Last seen: ${ep.lastSeen}`);

    if (verbose && ep.responseSchema?.properties) {
      console.log('    Schema details:');
      for (const [key, val] of Object.entries(ep.responseSchema.properties)) {
        console.log(`      ${key}: ${/** @type {any} */ (val).type || 'unknown'}`);
      }
    }

    console.log('');
  }
}
