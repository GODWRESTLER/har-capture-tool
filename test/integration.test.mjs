import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadRegistry } from '../src/lib/registry.mjs';

/**
 * Integration test — end-to-end capture and replay flow.
 *
 * Mocks the Playwright HAR recorder (to avoid needing a real browser)
 * but exercises the full pipeline: capture → parse → normalize → sample → store → replay.
 */

// Mock har-recorder to write a realistic HAR file
vi.mock('../src/lib/har-recorder.mjs', () => ({
  recordHar: vi.fn(async (url, outputPath) => {
    const { writeFile } = await import('node:fs/promises');
    const har = {
      log: {
        version: '1.2',
        creator: { name: 'test', version: '1.0' },
        entries: [
          {
            request: {
              method: 'GET',
              url: 'https://jsonplaceholder.typicode.com/posts/1',
              headers: [
                { name: 'accept', value: 'application/json' },
                { name: 'user-agent', value: 'Mozilla/5.0' },
              ],
            },
            response: {
              status: 200,
              headers: [
                { name: 'content-type', value: 'application/json; charset=utf-8' },
              ],
              content: {
                mimeType: 'application/json; charset=utf-8',
                text: JSON.stringify({
                  userId: 1,
                  id: 1,
                  title: 'Test post',
                  body: 'This is a test post body.',
                }),
              },
            },
          },
          {
            request: {
              method: 'GET',
              url: 'https://jsonplaceholder.typicode.com/posts/2',
              headers: [
                { name: 'accept', value: 'application/json' },
                { name: 'user-agent', value: 'Mozilla/5.0' },
              ],
            },
            response: {
              status: 200,
              headers: [
                { name: 'content-type', value: 'application/json; charset=utf-8' },
              ],
              content: {
                mimeType: 'application/json; charset=utf-8',
                text: JSON.stringify({
                  userId: 1,
                  id: 2,
                  title: 'Another post',
                  body: 'More content here.',
                }),
              },
            },
          },
          {
            request: {
              method: 'GET',
              url: 'https://jsonplaceholder.typicode.com/users/1',
              headers: [
                { name: 'accept', value: 'application/json' },
              ],
            },
            response: {
              status: 200,
              headers: [
                { name: 'content-type', value: 'application/json' },
              ],
              content: {
                mimeType: 'application/json',
                text: JSON.stringify({
                  id: 1,
                  name: 'Leanne Graham',
                  email: 'leanne@example.com',
                }),
              },
            },
          },
          // Static asset — should be filtered out
          {
            request: {
              method: 'GET',
              url: 'https://jsonplaceholder.typicode.com/static/app.js',
              headers: [],
            },
            response: {
              status: 200,
              headers: [{ name: 'content-type', value: 'application/javascript' }],
              content: { mimeType: 'application/javascript', text: 'var x=1;' },
            },
          },
        ],
      },
    };
    await writeFile(outputPath, JSON.stringify(har), 'utf-8');
    return outputPath;
  }),
}));

const { capture } = await import('../src/commands/capture.mjs');
const { replay } = await import('../src/commands/replay.mjs');
const { list } = await import('../src/commands/list.mjs');

describe('Integration: end-to-end capture and replay', () => {
  /** @type {string} */
  let tempDir;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'integration-test-'));
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('captures a URL, stores endpoints, then replays them', async () => {
    // Step 1: Capture
    const captureResult = await capture('https://jsonplaceholder.typicode.com', {
      registryDir: tempDir,
    });

    expect(captureResult.domain).toBe('jsonplaceholder.typicode.com');
    expect(captureResult.endpointCount).toBeGreaterThan(0);

    // Step 2: Verify registry
    const registry = await loadRegistry('jsonplaceholder.typicode.com', tempDir);
    expect(registry).not.toBeNull();
    expect(registry.domain).toBe('jsonplaceholder.typicode.com');

    // Should have two endpoint patterns: /posts/:id and /users/:id
    const patterns = registry.endpoints.map((e) => e.pattern);
    expect(patterns).toContain('https://jsonplaceholder.typicode.com/posts/:id');
    expect(patterns).toContain('https://jsonplaceholder.typicode.com/users/:id');

    // Static assets should be filtered out
    expect(patterns.every((p) => !p.includes('app.js'))).toBe(true);

    // Check schema was sampled
    const postsEp = registry.endpoints.find((e) => e.pattern.includes('posts'));
    expect(postsEp.responseSchema.type).toBe('object');
    expect(postsEp.responseSchema.properties).toHaveProperty('title');
    expect(postsEp.responseSchema.properties).toHaveProperty('body');
    expect(postsEp.responseSchema.properties.title.type).toBe('string');

    // Check URL patterns normalized IDs
    expect(postsEp.exampleUrls).toContain('https://jsonplaceholder.typicode.com/posts/1');
    expect(postsEp.exampleUrls).toContain('https://jsonplaceholder.typicode.com/posts/2');

    // Step 3: Replay
    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      text: () => Promise.resolve('{"ok":true}'),
      headers: new Map([['content-type', 'application/json']]),
    });
    vi.stubGlobal('fetch', mockFetch);

    const replayResults = await replay('jsonplaceholder.typicode.com', undefined, {
      registryDir: tempDir,
    });

    expect(replayResults.length).toBeGreaterThan(0);
    expect(replayResults.every((r) => r.status === 200)).toBe(true);
    expect(mockFetch).toHaveBeenCalled();

    // Verify fetch was called with correct URLs from registry
    const calledUrls = mockFetch.mock.calls.map((c) => c[0]);
    expect(calledUrls.some((u) => u.includes('posts'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('users'))).toBe(true);
  });

  it('list shows captured endpoints after capture', async () => {
    // Capture first
    await capture('https://jsonplaceholder.typicode.com', { registryDir: tempDir });

    // Capture console output
    const logs = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => logs.push(args.join(' ')));

    // List all
    await list(undefined, { registryDir: tempDir });
    const allOutput = logs.join('\n');
    expect(allOutput).toContain('jsonplaceholder.typicode.com');
    expect(allOutput).toContain('endpoint(s)');

    // List specific domain
    logs.length = 0;
    await list('jsonplaceholder.typicode.com', { registryDir: tempDir });
    const domainOutput = logs.join('\n');
    expect(domainOutput).toContain('posts');
    expect(domainOutput).toContain('users');

    vi.restoreAllMocks();
  });

  it('capture handles site with no JSON API endpoints gracefully', async () => {
    // Override the mock for this test to return no JSON endpoints
    const { recordHar } = await import('../src/lib/har-recorder.mjs');
    recordHar.mockImplementationOnce(async (url, outputPath) => {
      const har = {
        log: {
          entries: [
            {
              request: { method: 'GET', url: 'https://static-site.com/', headers: [] },
              response: {
                status: 200,
                headers: [{ name: 'content-type', value: 'text/html' }],
                content: { mimeType: 'text/html', text: '<html></html>' },
              },
            },
          ],
        },
      };
      await writeFile(outputPath, JSON.stringify(har), 'utf-8');
      return outputPath;
    });

    const result = await capture('https://static-site.com', { registryDir: tempDir });
    expect(result.endpointCount).toBe(0);
  });
});
