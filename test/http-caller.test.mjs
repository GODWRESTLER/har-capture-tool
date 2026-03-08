import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveRegistry } from '../src/lib/registry.mjs';
import { findEndpoints, replayEndpoint, replayAll } from '../src/lib/http-caller.mjs';

describe('http-caller', () => {
  /** @type {string} */
  let tempDir;

  /** @type {import('../src/lib/registry.mjs').Registry} */
  const sampleRegistry = {
    domain: 'api.example.com',
    lastUpdated: '2026-01-01T00:00:00.000Z',
    endpoints: [
      {
        pattern: 'https://api.example.com/users/:id',
        method: 'GET',
        exampleUrls: ['https://api.example.com/users/1'],
        requiredHeaders: { 'accept': 'application/json' },
        queryParams: ['page'],
        responseSchema: { type: 'object', properties: { id: { type: 'number' } } },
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
      {
        pattern: 'https://api.example.com/users',
        method: 'POST',
        exampleUrls: ['https://api.example.com/users'],
        requiredHeaders: { 'content-type': 'application/json' },
        queryParams: [],
        responseSchema: { type: 'object' },
        lastSeen: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'http-caller-test-'));
    await saveRegistry(sampleRegistry, tempDir);
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('findEndpoints', () => {
    it('finds all endpoints for a domain', async () => {
      const eps = await findEndpoints('api.example.com', undefined, tempDir);
      expect(eps).toHaveLength(3);
    });

    it('filters by endpoint pattern', async () => {
      const eps = await findEndpoints('api.example.com', 'users', tempDir);
      expect(eps).toHaveLength(2); // /users/:id and /users
    });

    it('filters by specific path', async () => {
      const eps = await findEndpoints('api.example.com', 'posts', tempDir);
      expect(eps).toHaveLength(1);
      expect(eps[0].pattern).toContain('posts');
    });

    it('throws for unknown domain', async () => {
      await expect(findEndpoints('unknown.com', undefined, tempDir))
        .rejects.toThrow('No registry found');
    });

    it('throws when filter matches nothing', async () => {
      await expect(findEndpoints('api.example.com', 'nonexistent', tempDir))
        .rejects.toThrow('No endpoints matching');
    });
  });

  describe('replayEndpoint', () => {
    it('replays a GET endpoint and returns result', async () => {
      // Mock fetch to avoid real HTTP calls
      const mockFetch = vi.fn().mockResolvedValue({
        status: 200,
        text: () => Promise.resolve('{"id":1}'),
        headers: new Map([['content-type', 'application/json']]),
      });
      vi.stubGlobal('fetch', mockFetch);

      const ep = sampleRegistry.endpoints[0];
      const result = await replayEndpoint(ep);

      expect(result.url).toBe('https://api.example.com/users/1');
      expect(result.method).toBe('GET');
      expect(result.status).toBe(200);
      expect(result.body).toBe('{"id":1}');
      expect(typeof result.durationMs).toBe('number');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/users/1',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({ accept: 'application/json' }),
        })
      );

      vi.unstubAllGlobals();
    });

    it('includes extra headers', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        status: 200,
        text: () => Promise.resolve('ok'),
        headers: new Map(),
      });
      vi.stubGlobal('fetch', mockFetch);

      const ep = sampleRegistry.endpoints[0];
      await replayEndpoint(ep, { extraHeaders: { 'X-Custom': 'test' } });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({ 'X-Custom': 'test' }),
        })
      );

      vi.unstubAllGlobals();
    });

    it('sends body for POST requests', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        status: 201,
        text: () => Promise.resolve('{"id":99}'),
        headers: new Map(),
      });
      vi.stubGlobal('fetch', mockFetch);

      const ep = sampleRegistry.endpoints[2]; // POST /users
      await replayEndpoint(ep, { body: '{"name":"Alice"}' });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'POST',
          body: '{"name":"Alice"}',
        })
      );

      vi.unstubAllGlobals();
    });

    it('throws when endpoint has no example URLs', async () => {
      const ep = { ...sampleRegistry.endpoints[0], exampleUrls: [] };
      await expect(replayEndpoint(ep)).rejects.toThrow('no example URLs');
    });
  });

  describe('replayAll', () => {
    it('replays all matching endpoints', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        status: 200,
        text: () => Promise.resolve('{}'),
        headers: new Map(),
      });
      vi.stubGlobal('fetch', mockFetch);

      const results = await replayAll('api.example.com', 'users', { registryDir: tempDir });
      expect(results).toHaveLength(2);
      expect(results[0].status).toBe(200);
      expect(results[1].status).toBe(200);

      vi.unstubAllGlobals();
    });

    it('handles individual endpoint failures gracefully', async () => {
      const mockFetch = vi.fn()
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          status: 200,
          text: () => Promise.resolve('ok'),
          headers: new Map(),
        });
      vi.stubGlobal('fetch', mockFetch);

      const results = await replayAll('api.example.com', 'users', { registryDir: tempDir });
      expect(results).toHaveLength(2);
      expect(results[0].status).toBe(0);
      expect(results[0].body).toContain('Network error');
      expect(results[1].status).toBe(200);

      vi.unstubAllGlobals();
    });
  });
});
