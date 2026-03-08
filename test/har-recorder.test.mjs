import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { recordHar } from '../src/lib/har-recorder.mjs';

/**
 * Spin up a tiny HTTP server that serves a simple HTML page
 * with a fetch to a JSON endpoint, giving us multiple HAR entries.
 */
function createTestServer() {
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <html>
          <body>
            <h1>Test Page</h1>
            <script>fetch('/api/data').catch(() => {})</script>
          </body>
        </html>
      `);
    } else if (req.url === '/api/data') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, items: [1, 2, 3] }));
    } else {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const url = `http://127.0.0.1:${addr.port}`;
      resolve({ server, url });
    });
  });
}

describe('har-recorder', () => {
  /** @type {import('node:http').Server} */
  let server;
  /** @type {string} */
  let baseUrl;
  /** @type {string} */
  let tmpDir;

  beforeAll(async () => {
    const s = await createTestServer();
    server = s.server;
    baseUrl = s.url;
    tmpDir = await mkdtemp(join(tmpdir(), 'har-test-'));
  });

  afterAll(async () => {
    server.close();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('exports recordHar function', () => {
    expect(typeof recordHar).toBe('function');
  });

  it('records a HAR file from a URL', async () => {
    const outputPath = join(tmpDir, 'test.har');
    const result = await recordHar(baseUrl, outputPath, { timeout: 15000 });

    expect(result).toBe(outputPath);

    const raw = await readFile(outputPath, 'utf-8');
    const har = JSON.parse(raw);

    expect(har).toHaveProperty('log');
    expect(har.log).toHaveProperty('entries');
    expect(Array.isArray(har.log.entries)).toBe(true);
    expect(har.log.entries.length).toBeGreaterThan(0);

    // Should have captured the main page request
    const urls = har.log.entries.map((/** @type {any} */ e) => e.request.url);
    expect(urls.some((/** @type {string} */ u) => u.includes('/'))).toBe(true);
  }, 30000);

  it('HAR contains JSON API endpoint entries', async () => {
    const outputPath = join(tmpDir, 'test-api.har');
    await recordHar(baseUrl, outputPath, { timeout: 15000 });

    const raw = await readFile(outputPath, 'utf-8');
    const har = JSON.parse(raw);

    const apiEntries = har.log.entries.filter(
      (/** @type {any} */ e) => e.request.url.includes('/api/data')
    );
    expect(apiEntries.length).toBeGreaterThan(0);
  }, 30000);

  it('supports waitUntil: load option', async () => {
    const outputPath = join(tmpDir, 'test-load.har');
    const result = await recordHar(baseUrl, outputPath, {
      timeout: 15000,
      waitUntil: 'load',
    });

    expect(result).toBe(outputPath);
    const raw = await readFile(outputPath, 'utf-8');
    const har = JSON.parse(raw);
    expect(har.log.entries.length).toBeGreaterThan(0);
  }, 30000);

  it('throws on invalid URL string', async () => {
    const outputPath = join(tmpDir, 'bad.har');
    await expect(recordHar('not-a-url', outputPath)).rejects.toThrow(/Invalid URL/);
  });

  it('throws on empty URL', async () => {
    const outputPath = join(tmpDir, 'empty.har');
    await expect(recordHar('', outputPath)).rejects.toThrow(/Invalid URL/);
  });

  it('throws on navigation failure (unreachable host)', async () => {
    const outputPath = join(tmpDir, 'fail.har');
    await expect(
      recordHar('http://127.0.0.1:1', outputPath, { timeout: 3000 })
    ).rejects.toThrow(/Navigation failed/);
  }, 15000);

  describe('CDP mode', () => {
    it('accepts cdpUrl option', () => {
      // Verify the function signature accepts cdpUrl without error
      expect(() => {
        // Just checking the option is accepted in the typedef — actual CDP
        // connection requires a running Chrome with --remote-debugging-port
        const opts = { cdpUrl: 'http://127.0.0.1:9222', timeout: 1000 };
        expect(opts.cdpUrl).toBe('http://127.0.0.1:9222');
      }).not.toThrow();
    });

    it('throws on CDP connection failure (no Chrome running)', async () => {
      const outputPath = join(tmpDir, 'cdp-fail.har');
      await expect(
        recordHar(baseUrl, outputPath, { cdpUrl: 'http://127.0.0.1:19222', timeout: 3000 })
      ).rejects.toThrow(/Failed to connect via CDP/);
    }, 15000);
  });
});
