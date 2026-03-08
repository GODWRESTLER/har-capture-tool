import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadRegistry } from '../src/lib/registry.mjs';

// We test the capture command by mocking har-recorder since Playwright may not be available
vi.mock('../src/lib/har-recorder.mjs', () => ({
  recordHar: vi.fn(async (url, outputPath) => {
    // Write a mock HAR file
    const { writeFile } = await import('node:fs/promises');
    const har = {
      log: {
        entries: [
          {
            request: {
              method: 'GET',
              url: 'https://api.test.com/users/1',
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
                text: JSON.stringify({ id: 1, name: 'Alice' }),
              },
            },
          },
          {
            request: {
              method: 'GET',
              url: 'https://api.test.com/users/2',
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
                text: JSON.stringify({ id: 2, name: 'Bob' }),
              },
            },
          },
          {
            request: {
              method: 'GET',
              url: 'https://api.test.com/static/main.js',
              headers: [],
            },
            response: {
              status: 200,
              headers: [
                { name: 'content-type', value: 'application/javascript' },
              ],
              content: {
                mimeType: 'application/javascript',
                text: 'console.log("hi")',
              },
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

describe('capture command', () => {
  /** @type {string} */
  let tempDir;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'capture-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('captures URL and stores endpoints in registry', async () => {
    const result = await capture('https://test.com', {
      registryDir: tempDir,
      timeout: 5000,
    });

    expect(result.domain).toBe('test.com');
    expect(result.endpointCount).toBeGreaterThan(0);

    // Check registry was created for api.test.com (the API domain)
    const registry = await loadRegistry('api.test.com', tempDir);
    expect(registry).not.toBeNull();
    expect(registry.endpoints.length).toBeGreaterThan(0);
    expect(registry.endpoints[0].pattern).toContain('users');
  });

  it('filters out static assets', async () => {
    const result = await capture('https://test.com', { registryDir: tempDir });

    const registry = await loadRegistry('api.test.com', tempDir);
    // Should only have the JSON API endpoints, not main.js
    const patterns = registry.endpoints.map((e) => e.pattern);
    expect(patterns.every((p) => !p.includes('main.js'))).toBe(true);
  });

  it('throws on invalid URL', async () => {
    await expect(capture('not-a-url', { registryDir: tempDir }))
      .rejects.toThrow('Invalid URL');
  });

  it('cleans up HAR file by default', async () => {
    const result = await capture('https://test.com', { registryDir: tempDir });
    expect(result.harPath).toBeUndefined();
  });

  it('keeps HAR file when requested', async () => {
    const result = await capture('https://test.com', {
      registryDir: tempDir,
      keepHar: true,
    });
    expect(result.harPath).toBeTruthy();
  });
});
