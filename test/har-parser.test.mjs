import { describe, it, expect } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import {
  parseHar,
  STATIC_ASSET_EXTENSIONS,
  TRACKING_PATTERNS,
  CDN_PATTERNS,
  JSON_CONTENT_TYPES,
} from '../src/lib/har-parser.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = join(__dirname, 'fixtures', 'sample.har');

describe('har-parser', () => {
  describe('exported constants', () => {
    it('exports STATIC_ASSET_EXTENSIONS as an array', () => {
      expect(Array.isArray(STATIC_ASSET_EXTENSIONS)).toBe(true);
      expect(STATIC_ASSET_EXTENSIONS).toContain('.js');
      expect(STATIC_ASSET_EXTENSIONS).toContain('.css');
      expect(STATIC_ASSET_EXTENSIONS).toContain('.png');
    });

    it('exports TRACKING_PATTERNS as an array', () => {
      expect(Array.isArray(TRACKING_PATTERNS)).toBe(true);
      expect(TRACKING_PATTERNS).toContain('google-analytics');
      expect(TRACKING_PATTERNS).toContain('doubleclick');
      expect(TRACKING_PATTERNS).toContain('sentry');
    });

    it('exports CDN_PATTERNS as an array', () => {
      expect(Array.isArray(CDN_PATTERNS)).toBe(true);
      expect(CDN_PATTERNS).toContain('cdn.');
      expect(CDN_PATTERNS).toContain('static.');
      expect(CDN_PATTERNS).toContain('assets.');
    });

    it('exports JSON_CONTENT_TYPES as an array', () => {
      expect(Array.isArray(JSON_CONTENT_TYPES)).toBe(true);
      expect(JSON_CONTENT_TYPES).toContain('application/json');
      expect(JSON_CONTENT_TYPES).toContain('text/json');
    });
  });

  describe('parseHar', () => {
    it('exports parseHar as a function', () => {
      expect(typeof parseHar).toBe('function');
    });

    it('parses fixture HAR and returns only JSON API endpoints', async () => {
      const results = await parseHar(FIXTURE_PATH);

      // Should include: GET /users?page=1&limit=10, POST /users, GET /data (text/json)
      // Should exclude: .js, .css, .png (static), google-analytics, segment, sentry (tracking),
      //                 cdn.example.com, static.example.com (CDN), text/html (non-JSON)
      expect(results.length).toBe(3);
    });

    it('returns endpoint objects with correct shape', async () => {
      const results = await parseHar(FIXTURE_PATH);
      const endpoint = results[0];

      expect(endpoint).toHaveProperty('method');
      expect(endpoint).toHaveProperty('url');
      expect(endpoint).toHaveProperty('statusCode');
      expect(endpoint).toHaveProperty('requestHeaders');
      expect(endpoint).toHaveProperty('queryParams');
      expect(endpoint).toHaveProperty('responseContentType');
      expect(endpoint).toHaveProperty('responseBody');
    });

    it('extracts method and url correctly', async () => {
      const results = await parseHar(FIXTURE_PATH);

      expect(results[0].method).toBe('GET');
      expect(results[0].url).toBe('https://api.example.com/users?page=1&limit=10');
      expect(results[1].method).toBe('POST');
      expect(results[1].url).toBe('https://api.example.com/users');
    });

    it('extracts status code correctly', async () => {
      const results = await parseHar(FIXTURE_PATH);
      expect(results[0].statusCode).toBe(200);
      expect(results[1].statusCode).toBe(201);
    });

    it('extracts request headers as an object', async () => {
      const results = await parseHar(FIXTURE_PATH);
      expect(results[0].requestHeaders['Authorization']).toBe('Bearer token123');
      expect(results[0].requestHeaders['Accept']).toBe('application/json');
    });

    it('extracts query parameters', async () => {
      const results = await parseHar(FIXTURE_PATH);
      expect(results[0].queryParams).toEqual({ page: '1', limit: '10' });
      // POST /users has no query params
      expect(results[1].queryParams).toEqual({});
    });

    it('extracts response content type', async () => {
      const results = await parseHar(FIXTURE_PATH);
      expect(results[0].responseContentType).toBe('application/json');
    });

    it('extracts response body', async () => {
      const results = await parseHar(FIXTURE_PATH);
      expect(results[0].responseBody).toBe('{"users":[{"id":1,"name":"Alice"}]}');
    });

    it('includes text/json content type responses', async () => {
      const results = await parseHar(FIXTURE_PATH);
      const textJsonEntry = results.find(e => e.url === 'https://api.example.com/data');
      expect(textJsonEntry).toBeDefined();
      expect(textJsonEntry?.responseContentType).toBe('text/json');
    });

    it('excludes static asset URLs', async () => {
      const results = await parseHar(FIXTURE_PATH);
      const urls = results.map(e => e.url);
      expect(urls.every(u => !u.endsWith('.js'))).toBe(true);
      expect(urls.every(u => !u.endsWith('.css'))).toBe(true);
      expect(urls.every(u => !u.endsWith('.png'))).toBe(true);
    });

    it('excludes tracking/analytics URLs', async () => {
      const results = await parseHar(FIXTURE_PATH);
      const urls = results.map(e => e.url);
      expect(urls.every(u => !u.includes('google-analytics'))).toBe(true);
      expect(urls.every(u => !u.includes('segment'))).toBe(true);
      expect(urls.every(u => !u.includes('sentry'))).toBe(true);
    });

    it('excludes CDN URLs', async () => {
      const results = await parseHar(FIXTURE_PATH);
      const urls = results.map(e => e.url);
      expect(urls.every(u => {
        try { return !new URL(u).hostname.startsWith('cdn.'); } catch { return true; }
      })).toBe(true);
      expect(urls.every(u => {
        try { return !new URL(u).hostname.startsWith('static.'); } catch { return true; }
      })).toBe(true);
    });

    it('throws on invalid HAR (missing log.entries)', async () => {
      const tmpDir = await mkdtemp(join(tmpdir(), 'har-test-'));
      const badPath = join(tmpDir, 'bad.har');
      await writeFile(badPath, JSON.stringify({ log: {} }));

      await expect(parseHar(badPath)).rejects.toThrow('Invalid HAR');
      await rm(tmpDir, { recursive: true });
    });

    it('throws on non-existent file', async () => {
      await expect(parseHar('/nonexistent/file.har')).rejects.toThrow();
    });

    it('handles entries with missing response body gracefully', async () => {
      const tmpDir = await mkdtemp(join(tmpdir(), 'har-test-'));
      const harPath = join(tmpDir, 'no-body.har');
      await writeFile(harPath, JSON.stringify({
        log: {
          version: '1.2',
          creator: { name: 'test', version: '1.0' },
          entries: [{
            request: {
              method: 'GET',
              url: 'https://api.example.com/empty',
              headers: [],
            },
            response: {
              status: 204,
              headers: [{ name: 'Content-Type', value: 'application/json' }],
              content: { mimeType: 'application/json' },
            },
          }],
        },
      }));

      const results = await parseHar(harPath);
      expect(results.length).toBe(1);
      expect(results[0].responseBody).toBe('');
      await rm(tmpDir, { recursive: true });
    });
  });
});
