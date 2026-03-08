import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadRegistry, saveRegistry, updateRegistry } from '../src/lib/registry.mjs';

describe('registry', () => {
  /** @type {string} */
  let tempDir;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'registry-test-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('loadRegistry', () => {
    it('returns null for non-existent domain', async () => {
      const result = await loadRegistry('nonexistent.com', tempDir);
      expect(result).toBeNull();
    });

    it('loads a saved registry', async () => {
      const registry = {
        domain: 'example.com',
        lastUpdated: '2026-01-01T00:00:00.000Z',
        endpoints: [],
      };
      await saveRegistry(registry, tempDir);

      const loaded = await loadRegistry('example.com', tempDir);
      expect(loaded).toEqual(registry);
    });
  });

  describe('saveRegistry', () => {
    it('creates the registry directory if needed', async () => {
      const nestedDir = join(tempDir, 'sub', 'dir');
      const registry = {
        domain: 'test.com',
        lastUpdated: '2026-01-01T00:00:00.000Z',
        endpoints: [],
      };
      await saveRegistry(registry, nestedDir);

      const content = await readFile(join(nestedDir, 'test.com.json'), 'utf-8');
      expect(JSON.parse(content)).toEqual(registry);
    });

    it('writes well-formatted JSON', async () => {
      const registry = {
        domain: 'api.example.com',
        lastUpdated: '2026-01-01T00:00:00.000Z',
        endpoints: [
          {
            pattern: 'https://api.example.com/users/:id',
            method: 'GET',
            exampleUrls: ['https://api.example.com/users/1'],
            requiredHeaders: { 'accept': 'application/json' },
            queryParams: ['page'],
            responseSchema: { type: 'object' },
            lastSeen: '2026-01-01T00:00:00.000Z',
          },
        ],
      };
      await saveRegistry(registry, tempDir);

      const raw = await readFile(join(tempDir, 'api.example.com.json'), 'utf-8');
      // Should be pretty-printed (indented)
      expect(raw).toContain('\n');
      expect(raw).toContain('  ');
    });
  });

  describe('updateRegistry', () => {
    it('creates a new registry from parsed endpoints', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/users/1',
          method: 'GET',
          requestHeaders: { 'accept': 'application/json', 'authorization': 'Bearer tok' },
          queryParams: { page: '1' },
          responseBody: JSON.stringify({ id: 1, name: 'Alice' }),
        },
        {
          url: 'https://api.example.com/users/2',
          method: 'GET',
          requestHeaders: { 'accept': 'application/json', 'authorization': 'Bearer tok' },
          queryParams: { page: '2' },
          responseBody: JSON.stringify({ id: 2, name: 'Bob', email: 'bob@test.com' }),
        },
      ];

      const registry = await updateRegistry('api.example.com', endpoints, tempDir);

      expect(registry.domain).toBe('api.example.com');
      expect(registry.lastUpdated).toBeTruthy();
      expect(registry.endpoints).toHaveLength(1);

      const ep = registry.endpoints[0];
      expect(ep.pattern).toBe('https://api.example.com/users/:id');
      expect(ep.method).toBe('GET');
      expect(ep.exampleUrls).toHaveLength(2);
      expect(ep.exampleUrls).toContain('https://api.example.com/users/1');
      expect(ep.exampleUrls).toContain('https://api.example.com/users/2');
      expect(ep.requiredHeaders).toEqual({
        'accept': 'application/json',
        'authorization': 'Bearer tok',
      });
      expect(ep.queryParams).toEqual(['page']);
      expect(ep.responseSchema.type).toBe('object');
      expect(ep.responseSchema.properties.id.type).toBe('number');
      expect(ep.responseSchema.properties.name.type).toBe('string');
      // Merged from second endpoint
      expect(ep.responseSchema.properties.email.type).toBe('string');
      expect(ep.lastSeen).toBeTruthy();
    });

    it('caps exampleUrls at 3', async () => {
      const endpoints = [
        { url: 'https://api.example.com/items/1', method: 'GET', responseBody: '{}' },
        { url: 'https://api.example.com/items/2', method: 'GET', responseBody: '{}' },
        { url: 'https://api.example.com/items/3', method: 'GET', responseBody: '{}' },
        { url: 'https://api.example.com/items/4', method: 'GET', responseBody: '{}' },
        { url: 'https://api.example.com/items/5', method: 'GET', responseBody: '{}' },
      ];

      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      expect(registry.endpoints[0].exampleUrls).toHaveLength(3);
    });

    it('merges with existing registry', async () => {
      // First update
      const first = [
        {
          url: 'https://api.example.com/users/1',
          method: 'GET',
          requestHeaders: { 'accept': 'application/json' },
          queryParams: { page: '1' },
          responseBody: JSON.stringify({ id: 1, name: 'Alice' }),
        },
      ];
      await updateRegistry('api.example.com', first, tempDir);

      // Second update with new data
      const second = [
        {
          url: 'https://api.example.com/users/2',
          method: 'GET',
          requestHeaders: { 'accept': 'application/json' },
          queryParams: { limit: '10' },
          responseBody: JSON.stringify({ id: 2, name: 'Bob', role: 'admin' }),
        },
      ];
      const registry = await updateRegistry('api.example.com', second, tempDir);

      expect(registry.endpoints).toHaveLength(1);
      const ep = registry.endpoints[0];

      // Example URLs merged (both kept, capped at 3)
      expect(ep.exampleUrls).toContain('https://api.example.com/users/1');
      expect(ep.exampleUrls).toContain('https://api.example.com/users/2');

      // Query params merged (union)
      expect(ep.queryParams).toContain('page');
      expect(ep.queryParams).toContain('limit');

      // Schema merged (union of properties)
      expect(ep.responseSchema.properties.name.type).toBe('string');
      expect(ep.responseSchema.properties.role.type).toBe('string');
    });

    it('adds new endpoints alongside existing ones during merge', async () => {
      const first = [
        {
          url: 'https://api.example.com/users/1',
          method: 'GET',
          responseBody: JSON.stringify({ id: 1 }),
        },
      ];
      await updateRegistry('api.example.com', first, tempDir);

      const second = [
        {
          url: 'https://api.example.com/posts/42',
          method: 'GET',
          responseBody: JSON.stringify({ title: 'Hello' }),
        },
      ];
      const registry = await updateRegistry('api.example.com', second, tempDir);

      expect(registry.endpoints).toHaveLength(2);
      const patterns = registry.endpoints.map((e) => e.pattern);
      expect(patterns).toContain('https://api.example.com/users/:id');
      expect(patterns).toContain('https://api.example.com/posts/:id');
    });

    it('persists to disk', async () => {
      const endpoints = [
        {
          url: 'https://test.com/api/data',
          method: 'POST',
          responseBody: JSON.stringify({ ok: true }),
        },
      ];
      await updateRegistry('test.com', endpoints, tempDir);

      const loaded = await loadRegistry('test.com', tempDir);
      expect(loaded).not.toBeNull();
      expect(loaded?.domain).toBe('test.com');
      expect(loaded?.endpoints).toHaveLength(1);
      expect(loaded?.endpoints[0].method).toBe('POST');
    });

    it('handles endpoints with no requestHeaders', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/health',
          method: 'GET',
          responseBody: JSON.stringify({ status: 'ok' }),
        },
      ];
      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      expect(registry.endpoints[0].requiredHeaders).toEqual({});
    });

    it('handles endpoints with no responseBody', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/ping',
          method: 'GET',
        },
      ];
      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      expect(registry.endpoints[0].responseSchema).toEqual({ type: 'object' });
    });

    it('handles already-parsed responseBody objects', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/data',
          method: 'GET',
          responseBody: { count: 42, items: ['a', 'b'] },
        },
      ];
      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      const schema = registry.endpoints[0].responseSchema;
      expect(schema.type).toBe('object');
      expect(schema.properties.count.type).toBe('number');
      expect(schema.properties.items.type).toBe('array');
    });

    it('defaults method to GET when not specified', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/foo',
          responseBody: '{}',
        },
      ];
      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      expect(registry.endpoints[0].method).toBe('GET');
    });

    it('handles queryParams as array', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/search',
          method: 'GET',
          queryParams: ['q', 'page'],
          responseBody: '{}',
        },
      ];
      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      expect(registry.endpoints[0].queryParams).toEqual(['page', 'q']);
    });

    it('has all required fields on endpoint entries', async () => {
      const endpoints = [
        {
          url: 'https://api.example.com/v1/items/123',
          method: 'PUT',
          requestHeaders: { 'content-type': 'application/json' },
          queryParams: { verbose: 'true' },
          responseBody: JSON.stringify({ updated: true }),
        },
      ];
      const registry = await updateRegistry('api.example.com', endpoints, tempDir);
      const ep = registry.endpoints[0];

      expect(ep).toHaveProperty('pattern');
      expect(ep).toHaveProperty('method');
      expect(ep).toHaveProperty('exampleUrls');
      expect(ep).toHaveProperty('requiredHeaders');
      expect(ep).toHaveProperty('queryParams');
      expect(ep).toHaveProperty('responseSchema');
      expect(ep).toHaveProperty('lastSeen');

      expect(typeof ep.pattern).toBe('string');
      expect(typeof ep.method).toBe('string');
      expect(Array.isArray(ep.exampleUrls)).toBe(true);
      expect(typeof ep.requiredHeaders).toBe('object');
      expect(Array.isArray(ep.queryParams)).toBe(true);
      expect(typeof ep.responseSchema).toBe('object');
      expect(typeof ep.lastSeen).toBe('string');
    });
  });
});
