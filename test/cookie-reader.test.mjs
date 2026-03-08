import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { readCookies, getCookieHeader, getChromeCookiePath } from '../src/lib/cookie-reader.mjs';

/**
 * Create a minimal Chrome-style cookie SQLite database for testing.
 * @param {string} dbPath
 * @param {Array<{name: string, value: string, host_key: string, path: string, expires_utc: number, is_secure: number, is_httponly: number}>} cookies
 */
function createTestCookieDb(dbPath, cookies = []) {
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE cookies (
      name TEXT NOT NULL,
      value TEXT NOT NULL,
      host_key TEXT NOT NULL,
      path TEXT NOT NULL DEFAULT '/',
      expires_utc INTEGER NOT NULL DEFAULT 0,
      is_secure INTEGER NOT NULL DEFAULT 0,
      is_httponly INTEGER NOT NULL DEFAULT 0,
      encrypted_value BLOB NOT NULL DEFAULT ''
    )
  `);

  const insert = db.prepare(`
    INSERT INTO cookies (name, value, host_key, path, expires_utc, is_secure, is_httponly)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const c of cookies) {
    insert.run(c.name, c.value, c.host_key, c.path, c.expires_utc, c.is_secure, c.is_httponly);
  }

  db.close();
}

describe('cookie-reader', () => {
  /** @type {string} */
  let tempDir;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'cookie-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('getChromeCookiePath', () => {
    it('returns a path string for default profile', () => {
      const path = getChromeCookiePath();
      expect(typeof path).toBe('string');
      expect(path).toContain('Chrome');
      expect(path).toContain('Default');
      expect(path).toContain('Cookies');
    });

    it('accepts a custom profile name', () => {
      const path = getChromeCookiePath('Profile 1');
      expect(path).toContain('Profile 1');
    });
  });

  describe('readCookies', () => {
    it('reads cookies for a bare domain', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, [
        { name: 'session', value: 'abc123', host_key: 'example.com', path: '/', expires_utc: 0, is_secure: 1, is_httponly: 1 },
        { name: 'theme', value: 'dark', host_key: 'example.com', path: '/', expires_utc: 99999, is_secure: 0, is_httponly: 0 },
      ]);

      const cookies = readCookies('example.com', { dbPath });
      expect(cookies).toHaveLength(2);
      expect(cookies[0].name).toBe('session');
      expect(cookies[0].value).toBe('abc123');
      expect(cookies[0].secure).toBe(true);
      expect(cookies[0].httpOnly).toBe(true);
      expect(cookies[1].name).toBe('theme');
      expect(cookies[1].value).toBe('dark');
    });

    it('reads cookies for a dot-prefixed domain', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, [
        { name: 'tracker', value: 'xyz', host_key: '.example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
      ]);

      const cookies = readCookies('example.com', { dbPath });
      expect(cookies).toHaveLength(1);
      expect(cookies[0].name).toBe('tracker');
      expect(cookies[0].domain).toBe('.example.com');
    });

    it('matches both bare and dot domain cookies', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, [
        { name: 'a', value: '1', host_key: 'example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
        { name: 'b', value: '2', host_key: '.example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
      ]);

      const cookies = readCookies('example.com', { dbPath });
      expect(cookies).toHaveLength(2);
    });

    it('returns empty array for unknown domain', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, [
        { name: 'a', value: '1', host_key: 'other.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
      ]);

      const cookies = readCookies('example.com', { dbPath });
      expect(cookies).toHaveLength(0);
    });

    it('throws when database file does not exist', () => {
      expect(() => readCookies('example.com', { dbPath: '/nonexistent/path/Cookies' }))
        .toThrow('Chrome cookie database not found');
    });
  });

  describe('getCookieHeader', () => {
    it('formats cookies as a header string', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, [
        { name: 'a', value: 'one', host_key: 'example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
        { name: 'b', value: 'two', host_key: 'example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
      ]);

      const header = getCookieHeader('example.com', { dbPath });
      expect(header).toBe('a=one; b=two');
    });

    it('skips cookies with empty values', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, [
        { name: 'good', value: 'val', host_key: 'example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
        { name: 'encrypted', value: '', host_key: 'example.com', path: '/', expires_utc: 0, is_secure: 0, is_httponly: 0 },
      ]);

      const header = getCookieHeader('example.com', { dbPath });
      expect(header).toBe('good=val');
    });

    it('returns empty string when no cookies found', () => {
      const dbPath = join(tempDir, 'Cookies');
      createTestCookieDb(dbPath, []);

      const header = getCookieHeader('example.com', { dbPath });
      expect(header).toBe('');
    });
  });
});
