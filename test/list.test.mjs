import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveRegistry } from '../src/lib/registry.mjs';
import { list } from '../src/commands/list.mjs';

describe('list command', () => {
  /** @type {string} */
  let tempDir;
  /** @type {string[]} */
  let consoleLogs;

  const sampleRegistry = {
    domain: 'api.example.com',
    lastUpdated: '2026-01-01T00:00:00.000Z',
    endpoints: [
      {
        pattern: 'https://api.example.com/users/:id',
        method: 'GET',
        exampleUrls: ['https://api.example.com/users/1', 'https://api.example.com/users/2'],
        requiredHeaders: { accept: 'application/json' },
        queryParams: ['page', 'limit'],
        responseSchema: {
          type: 'object',
          properties: {
            id: { type: 'number' },
            name: { type: 'string' },
            email: { type: 'string' },
          },
        },
        lastSeen: '2026-01-01T00:00:00.000Z',
      },
      {
        pattern: 'https://api.example.com/posts',
        method: 'POST',
        exampleUrls: ['https://api.example.com/posts'],
        requiredHeaders: { 'content-type': 'application/json' },
        queryParams: [],
        responseSchema: { type: 'object', properties: { id: { type: 'number' } } },
        lastSeen: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'list-test-'));
    consoleLogs = [];
    vi.spyOn(console, 'log').mockImplementation((...args) => {
      consoleLogs.push(args.join(' '));
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('lists all domains when no domain specified', async () => {
    await saveRegistry(sampleRegistry, tempDir);
    await list(undefined, { registryDir: tempDir });

    const output = consoleLogs.join('\n');
    expect(output).toContain('api.example.com');
    expect(output).toContain('2 endpoint(s)');
    expect(output).toContain('GET, POST');
  });

  it('shows message when registry is empty', async () => {
    // tempDir exists but has no JSON files
    await list(undefined, { registryDir: tempDir });
    const output = consoleLogs.join('\n');
    expect(output).toContain('empty');
  });

  it('shows message when registry dir does not exist', async () => {
    await list(undefined, { registryDir: join(tempDir, 'nonexistent') });
    const output = consoleLogs.join('\n');
    expect(output).toContain('No registry found');
  });

  it('shows detailed info for a specific domain', async () => {
    await saveRegistry(sampleRegistry, tempDir);
    await list('api.example.com', { registryDir: tempDir });

    const output = consoleLogs.join('\n');
    expect(output).toContain('api.example.com');
    expect(output).toContain('GET https://api.example.com/users/:id');
    expect(output).toContain('POST https://api.example.com/posts');
    expect(output).toContain('page, limit');
    expect(output).toContain('accept');
    expect(output).toContain('object { id, name, email }');
  });

  it('shows example URLs', async () => {
    await saveRegistry(sampleRegistry, tempDir);
    await list('api.example.com', { registryDir: tempDir });

    const output = consoleLogs.join('\n');
    expect(output).toContain('https://api.example.com/users/1');
    expect(output).toContain('+1 more');
  });

  it('verbose mode shows schema details', async () => {
    await saveRegistry(sampleRegistry, tempDir);
    await list('api.example.com', { registryDir: tempDir, verbose: true });

    const output = consoleLogs.join('\n');
    expect(output).toContain('id: number');
    expect(output).toContain('name: string');
    expect(output).toContain('email: string');
  });

  it('verbose mode in listAll shows endpoint patterns', async () => {
    await saveRegistry(sampleRegistry, tempDir);
    await list(undefined, { registryDir: tempDir, verbose: true });

    const output = consoleLogs.join('\n');
    expect(output).toContain('GET https://api.example.com/users/:id');
  });
});
