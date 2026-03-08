/**
 * Chrome Cookie Reader — reads cookies from Chrome's SQLite cookie database.
 *
 * Supports macOS and Linux Chrome profile paths. Exports cookies for a
 * given domain in a format usable by HTTP requests (Cookie header string).
 *
 * Note: Chrome encrypts cookie values on macOS (Keychain) and Linux (GNOME keyring).
 * This module reads the raw value column. When Chrome uses encrypted_value,
 * the plain `value` field will be empty. For full cookie access, consider
 * using Playwright's browser context instead.
 */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, platform } from 'node:os';
import Database from 'better-sqlite3';

/**
 * @typedef {object} Cookie
 * @property {string} name
 * @property {string} value
 * @property {string} domain
 * @property {string} path
 * @property {number} expires
 * @property {boolean} secure
 * @property {boolean} httpOnly
 */

/**
 * Get the default Chrome cookie database path for the current platform.
 * @param {string} [profile='Default'] — Chrome profile name
 * @returns {string}
 */
export function getChromeCookiePath(profile = 'Default') {
  const home = homedir();
  const os = platform();

  if (os === 'darwin') {
    return join(home, 'Library', 'Application Support', 'Google', 'Chrome', profile, 'Cookies');
  }

  if (os === 'linux') {
    return join(home, '.config', 'google-chrome', profile, 'Cookies');
  }

  throw new Error(`Unsupported platform: ${os}. Only macOS and Linux are supported.`);
}

/**
 * List available Chrome profiles by scanning the Chrome user data directory.
 * @returns {string[]} Array of profile directory names that have a Cookies file
 */
export function listChromeProfiles() {
  const home = homedir();
  const os = platform();
  let baseDir;

  if (os === 'darwin') {
    baseDir = join(home, 'Library', 'Application Support', 'Google', 'Chrome');
  } else if (os === 'linux') {
    baseDir = join(home, '.config', 'google-chrome');
  } else {
    return [];
  }

  if (!existsSync(baseDir)) return [];

  const entries = readdirSync(baseDir);
  const profiles = [];

  for (const entry of entries) {
    const full = join(baseDir, entry);
    try {
      if (statSync(full).isDirectory()) {
        const cookiePath = join(full, 'Cookies');
        if (existsSync(cookiePath)) {
          profiles.push(entry);
        }
      }
    } catch {
      // skip inaccessible directories
    }
  }

  return profiles;
}

/**
 * Read cookies from Chrome's SQLite database for a given domain.
 *
 * @param {string} domain — domain to read cookies for (e.g. "example.com")
 * @param {object} [options]
 * @param {string} [options.profile='Default'] — Chrome profile name
 * @param {string} [options.dbPath] — override database path entirely
 * @returns {Cookie[]}
 */
export function readCookies(domain, options = {}) {
  const dbPath = options.dbPath || getChromeCookiePath(options.profile || 'Default');

  if (!existsSync(dbPath)) {
    throw new Error(`Chrome cookie database not found at: ${dbPath}`);
  }

  const db = new Database(dbPath, { readonly: true, fileMustExist: true });

  try {
    // Chrome stores cookies with a leading dot for domain-wide cookies
    // We match both ".example.com" and "example.com"
    const stmt = db.prepare(`
      SELECT name, value, host_key as domain, path,
             expires_utc as expires, is_secure as secure,
             is_httponly as httpOnly
      FROM cookies
      WHERE host_key = ? OR host_key = ?
      ORDER BY name
    `);

    const dotDomain = domain.startsWith('.') ? domain : `.${domain}`;
    const bareDomain = domain.startsWith('.') ? domain.slice(1) : domain;
    const rows = stmt.all(dotDomain, bareDomain);

    return rows.map((row) => ({
      name: row.name,
      value: row.value || '',
      domain: row.domain,
      path: row.path,
      expires: Number(row.expires),
      secure: Boolean(row.secure),
      httpOnly: Boolean(row.httpOnly),
    }));
  } finally {
    db.close();
  }
}

/**
 * Read cookies and format as a Cookie header string.
 *
 * @param {string} domain
 * @param {object} [options]
 * @param {string} [options.profile]
 * @param {string} [options.dbPath]
 * @returns {string} — Cookie header value (e.g. "name1=val1; name2=val2")
 */
export function getCookieHeader(domain, options = {}) {
  const cookies = readCookies(domain, options);
  return cookies
    .filter((c) => c.value) // skip cookies with empty values (encrypted)
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}
