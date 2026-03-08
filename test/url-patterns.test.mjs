import { describe, it, expect } from 'vitest';
import { urlToPattern, groupByPattern } from '../src/lib/url-patterns.mjs';

describe('urlToPattern', () => {
  // --- UUID replacement ---
  it('replaces a UUID v4 segment with :uuid', () => {
    const url = 'https://api.example.com/users/550e8400-e29b-41d4-a716-446655440000/profile';
    expect(urlToPattern(url)).toBe('https://api.example.com/users/:uuid/profile');
  });

  it('replaces multiple UUIDs in the same path', () => {
    const url = 'https://api.example.com/orgs/550e8400-e29b-41d4-a716-446655440000/teams/6ba7b810-9dad-11d1-80b4-00c04fd430c8';
    expect(urlToPattern(url)).toBe('https://api.example.com/orgs/:uuid/teams/:uuid');
  });

  it('handles uppercase UUID', () => {
    const url = 'https://api.example.com/items/550E8400-E29B-41D4-A716-446655440000';
    expect(urlToPattern(url)).toBe('https://api.example.com/items/:uuid');
  });

  // --- Numeric ID replacement ---
  it('replaces a numeric-only segment with :id', () => {
    const url = 'https://api.example.com/posts/42';
    expect(urlToPattern(url)).toBe('https://api.example.com/posts/:id');
  });

  it('replaces multiple numeric segments', () => {
    const url = 'https://api.example.com/posts/42/comments/99';
    expect(urlToPattern(url)).toBe('https://api.example.com/posts/:id/comments/:id');
  });

  it('does not replace segments that mix digits and letters', () => {
    const url = 'https://api.example.com/v2/items';
    expect(urlToPattern(url)).toBe('https://api.example.com/v2/items');
  });

  // --- Hex hash replacement ---
  it('replaces an 8-char hex hash with :hash', () => {
    const url = 'https://cdn.example.com/assets/deadbeef/main.js';
    expect(urlToPattern(url)).toBe('https://cdn.example.com/assets/:hash/main.js');
  });

  it('replaces a long hex hash (SHA-256) with :hash', () => {
    const url = 'https://api.example.com/builds/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2';
    expect(urlToPattern(url)).toBe('https://api.example.com/builds/:hash');
  });

  it('replaces uppercase hex hash with :hash', () => {
    const url = 'https://api.example.com/commits/DEADBEEF01';
    expect(urlToPattern(url)).toBe('https://api.example.com/commits/:hash');
  });

  it('does not treat 7-char hex as a hash (too short)', () => {
    const url = 'https://api.example.com/short/abcdef1';
    // 7 chars — below threshold, left as-is
    expect(urlToPattern(url)).toBe('https://api.example.com/short/abcdef1');
  });

  // --- Query string stripping ---
  it('strips query string from the pattern', () => {
    const url = 'https://api.example.com/search?q=hello&page=2';
    expect(urlToPattern(url)).toBe('https://api.example.com/search');
  });

  it('strips query string while still normalising path', () => {
    const url = 'https://api.example.com/users/123?include=posts';
    expect(urlToPattern(url)).toBe('https://api.example.com/users/:id');
  });

  // --- Fragment stripping ---
  it('strips fragment', () => {
    const url = 'https://api.example.com/docs#section-3';
    expect(urlToPattern(url)).toBe('https://api.example.com/docs');
  });

  // --- Mixed paths ---
  it('handles a path with UUID, numeric, and hash segments', () => {
    const url = 'https://api.example.com/orgs/550e8400-e29b-41d4-a716-446655440000/repos/42/commits/a1b2c3d4e5f6a7b8';
    expect(urlToPattern(url)).toBe('https://api.example.com/orgs/:uuid/repos/:id/commits/:hash');
  });

  // --- Edge cases ---
  it('handles root path', () => {
    const url = 'https://api.example.com/';
    expect(urlToPattern(url)).toBe('https://api.example.com/');
  });

  it('handles path with no dynamic segments', () => {
    const url = 'https://api.example.com/v1/health';
    expect(urlToPattern(url)).toBe('https://api.example.com/v1/health');
  });

  it('preserves port in origin', () => {
    const url = 'http://localhost:3000/api/users/99';
    expect(urlToPattern(url)).toBe('http://localhost:3000/api/users/:id');
  });

  it('handles trailing slash', () => {
    const url = 'https://api.example.com/users/123/';
    expect(urlToPattern(url)).toBe('https://api.example.com/users/:id/');
  });

  // UUID takes priority over hash (UUIDs are also valid hex with dashes)
  it('prefers :uuid over :hash for UUID-shaped segments', () => {
    const url = 'https://api.example.com/items/550e8400-e29b-41d4-a716-446655440000';
    expect(urlToPattern(url)).toBe('https://api.example.com/items/:uuid');
  });
});

describe('groupByPattern', () => {
  it('groups endpoints sharing the same pattern', () => {
    const endpoints = [
      { url: 'https://api.example.com/users/1', method: 'GET' },
      { url: 'https://api.example.com/users/2', method: 'GET' },
      { url: 'https://api.example.com/users/3', method: 'GET' },
      { url: 'https://api.example.com/posts/10', method: 'GET' },
    ];

    const groups = groupByPattern(endpoints);

    expect(groups.size).toBe(2);
    expect(groups.get('https://api.example.com/users/:id')).toHaveLength(3);
    expect(groups.get('https://api.example.com/posts/:id')).toHaveLength(1);
  });

  it('groups endpoints with UUIDs under the same pattern', () => {
    const endpoints = [
      { url: 'https://api.example.com/items/550e8400-e29b-41d4-a716-446655440000' },
      { url: 'https://api.example.com/items/6ba7b810-9dad-11d1-80b4-00c04fd430c8' },
    ];

    const groups = groupByPattern(endpoints);
    expect(groups.size).toBe(1);
    expect(groups.get('https://api.example.com/items/:uuid')).toHaveLength(2);
  });

  it('keeps different patterns separate', () => {
    const endpoints = [
      { url: 'https://api.example.com/users/1' },
      { url: 'https://api.example.com/users/1/posts/5' },
    ];

    const groups = groupByPattern(endpoints);
    expect(groups.size).toBe(2);
  });

  it('returns empty map for empty input', () => {
    const groups = groupByPattern([]);
    expect(groups.size).toBe(0);
  });

  it('preserves original endpoint objects in grouped arrays', () => {
    const ep = { url: 'https://api.example.com/users/42', method: 'POST', statusCode: 201 };
    const groups = groupByPattern([ep]);

    const grouped = groups.get('https://api.example.com/users/:id');
    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toBe(ep); // same reference
  });

  it('strips query strings when grouping', () => {
    const endpoints = [
      { url: 'https://api.example.com/search?q=foo' },
      { url: 'https://api.example.com/search?q=bar&page=2' },
    ];

    const groups = groupByPattern(endpoints);
    expect(groups.size).toBe(1);
    expect(groups.get('https://api.example.com/search')).toHaveLength(2);
  });
});
