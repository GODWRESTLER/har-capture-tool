import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveRegistry } from '../src/lib/registry.mjs';
import { replay } from '../src/commands/replay.mjs';

describe('replay command', () => {
  /** @type {string} */
  let tempDir;

  const sampleRegistry = {
    domain: 'api.example.com',
    lastUpdated: '2026-01-01T00:00:00.000Z',
    endpoints: [
      {
        pattern: 'https://api.example.com/users/:id',
        method: 'GET',
        exampleUrls: ['https://api.example.com/users/1'],
        requiredHeaders: { accept: 'application/json' },
        queryParams: [],
        responseSchema: { type: 'object' },
        lastSeen: '2026-01-01T00:00:00.000Z',
      },
      {
        pattern: 'https://api.example.com/posts/:id',
        method: 'GET',
        exampleUrls: ['https://api.example.com/posts/42'],
        requiredHeaders: {},
        queryParams: [],
        responseSchema: { type: 'object' },
        lastSeen: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'replay-test-'));
    await saveRegistry(sampleRegistry, tempDir);

    // Mock fetch
    const mockFetch = vi.fn().mockResolvedValue({
      status: 200,
      text: () => Promise.resolve('{"ok":true}'),
      headers: new Map([['content-type', 'application/json']]),
    });
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('replays all endpoints for a domain', async () => {
    const results = await replay('api.example.com', undefined, { registryDir: tempDir });
    expect(results).toHaveLength(2);
    expect(results[0].status).toBe(200);
    expect(results[1].status).toBe(200);
  });

  it('replays filtered endpoints', async () => {
    const results = await replay('api.example.com', 'users', { registryDir: tempDir });
    expect(results).toHaveLength(1);
    expect(results[0].url).toContain('users');
  });

  it('returns results with timing info', async () => {
    const results = await replay('api.example.com', undefined, { registryDir: tempDir });
    for (const r of results) {
      expect(typeof r.durationMs).toBe('number');
      expect(typeof r.status).toBe('number');
      expect(typeof r.method).toBe('string');
    }
  });

  it('throws for unknown domain', async () => {
    await expect(replay('unknown.com', undefined, { registryDir: tempDir }))
      .rejects.toThrow('No registry found');
  });
});
