import { describe, it, expect } from 'vitest';
import { sampleSchema, mergeSchemas } from '../src/lib/schema-sampler.mjs';

describe('sampleSchema', () => {
  describe('primitives', () => {
    it('identifies strings', () => {
      expect(sampleSchema('hello')).toEqual({ type: 'string' });
    });

    it('identifies numbers', () => {
      expect(sampleSchema(42)).toEqual({ type: 'number' });
    });

    it('identifies floats', () => {
      expect(sampleSchema(3.14)).toEqual({ type: 'number' });
    });

    it('identifies booleans (true)', () => {
      expect(sampleSchema(true)).toEqual({ type: 'boolean' });
    });

    it('identifies booleans (false)', () => {
      expect(sampleSchema(false)).toEqual({ type: 'boolean' });
    });

    it('identifies null', () => {
      expect(sampleSchema(null)).toEqual({ type: 'null' });
    });

    it('identifies undefined as null', () => {
      expect(sampleSchema(undefined)).toEqual({ type: 'null' });
    });
  });

  describe('objects', () => {
    it('samples a flat object', () => {
      const result = sampleSchema({ name: 'Alice', age: 30 });
      expect(result).toEqual({
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'number' },
        },
      });
    });

    it('samples an empty object', () => {
      expect(sampleSchema({})).toEqual({ type: 'object', properties: {} });
    });

    it('does not store actual string values', () => {
      const result = sampleSchema({ secret: 'my-api-key-12345' });
      expect(result.properties.secret).toEqual({ type: 'string' });
      expect(JSON.stringify(result)).not.toContain('my-api-key-12345');
    });

    it('samples nested objects', () => {
      const result = sampleSchema({
        user: { name: 'Bob', address: { city: 'NYC', zip: 10001 } },
      });
      expect(result).toEqual({
        type: 'object',
        properties: {
          user: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              address: {
                type: 'object',
                properties: {
                  city: { type: 'string' },
                  zip: { type: 'number' },
                },
              },
            },
          },
        },
      });
    });
  });

  describe('arrays', () => {
    it('samples an array of strings', () => {
      expect(sampleSchema(['a', 'b', 'c'])).toEqual({
        type: 'array',
        items: { type: 'string' },
      });
    });

    it('samples an array of objects', () => {
      const result = sampleSchema([{ id: 1, name: 'x' }]);
      expect(result).toEqual({
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'number' },
            name: { type: 'string' },
          },
        },
      });
    });

    it('samples an empty array (no items)', () => {
      expect(sampleSchema([])).toEqual({ type: 'array' });
    });

    it('samples nested arrays', () => {
      const result = sampleSchema([[1, 2], [3, 4]]);
      expect(result).toEqual({
        type: 'array',
        items: { type: 'array', items: { type: 'number' } },
      });
    });
  });

  describe('depth limiting', () => {
    it('stops recursing at depth 5', () => {
      // Build a 7-level deep nested object
      const deep = { a: { b: { c: { d: { e: { f: { g: 'deep' } } } } } } };
      const result = sampleSchema(deep);

      // Depth 0: outer object { a: ... }
      // Depth 1: a's value { b: ... }
      // Depth 2: b's value { c: ... }
      // Depth 3: c's value { d: ... }
      // Depth 4: d's value { e: ... } — last level with expanded properties
      // Depth 5: e's value { f: ... } — hits MAX_DEPTH, returns { type: 'object' } only
      const atDepth4 = result.properties.a.properties.b.properties.c.properties.d;
      expect(atDepth4.type).toBe('object');
      expect(atDepth4.properties.e).toBeDefined();
      // e is at depth 5 — should be { type: 'object' } without properties
      expect(atDepth4.properties.e).toEqual({ type: 'object' });
      expect(atDepth4.properties.e.properties).toBeUndefined();
    });

    it('stops recursing arrays at depth 5', () => {
      const deep = [[[[[['innermost']]]]]];
      const result = sampleSchema(deep);
      // depth 0: array -> items at depth 1
      // depth 1: array -> items at depth 2
      // depth 2: array -> items at depth 3
      // depth 3: array -> items at depth 4
      // depth 4: array -> items at depth 5 (MAX_DEPTH, no items)
      const atDepth4 = result.items.items.items.items;
      expect(atDepth4.type).toBe('array');
      expect(atDepth4.items).toEqual({ type: 'array' });
      expect(atDepth4.items.items).toBeUndefined();
    });
  });

  describe('complex / realistic responses', () => {
    it('samples a typical API response', () => {
      const apiResponse = {
        data: [
          { id: 1, name: 'Item 1', tags: ['a'], meta: { created: '2024-01-01' } },
        ],
        pagination: { page: 1, total: 100, hasNext: true },
      };
      const result = sampleSchema(apiResponse);
      expect(result.type).toBe('object');
      expect(result.properties.data.type).toBe('array');
      expect(result.properties.data.items.type).toBe('object');
      expect(result.properties.data.items.properties.id.type).toBe('number');
      expect(result.properties.data.items.properties.tags.type).toBe('array');
      expect(result.properties.data.items.properties.tags.items.type).toBe('string');
      expect(result.properties.data.items.properties.meta.type).toBe('object');
      expect(result.properties.pagination.properties.hasNext.type).toBe('boolean');
    });

    it('does not store any actual values in the schema', () => {
      const body = {
        token: 'secret-token-xyz',
        count: 42,
        active: true,
        items: ['sensitive-data'],
      };
      const schema = sampleSchema(body);
      const str = JSON.stringify(schema);
      expect(str).not.toContain('secret-token-xyz');
      expect(str).not.toContain('42');
      expect(str).not.toContain('sensitive-data');
    });
  });
});

describe('mergeSchemas', () => {
  it('returns schema2 when schema1 is null', () => {
    const s = { type: 'string' };
    expect(mergeSchemas(null, s)).toEqual(s);
  });

  it('returns schema1 when schema2 is null', () => {
    const s = { type: 'number' };
    expect(mergeSchemas(s, null)).toEqual(s);
  });

  it('returns schema1 when types differ', () => {
    const s1 = { type: 'string' };
    const s2 = { type: 'number' };
    expect(mergeSchemas(s1, s2)).toEqual(s1);
  });

  it('merges object schemas with union of properties', () => {
    const s1 = sampleSchema({ id: 1, name: 'a' });
    const s2 = sampleSchema({ id: 2, email: 'b@c.com' });
    const merged = mergeSchemas(s1, s2);
    expect(merged.type).toBe('object');
    expect(merged.properties.id).toEqual({ type: 'number' });
    expect(merged.properties.name).toEqual({ type: 'string' });
    expect(merged.properties.email).toEqual({ type: 'string' });
  });

  it('recursively merges nested object properties', () => {
    const s1 = sampleSchema({ user: { name: 'a' } });
    const s2 = sampleSchema({ user: { age: 30 } });
    const merged = mergeSchemas(s1, s2);
    expect(merged.properties.user.properties.name).toEqual({ type: 'string' });
    expect(merged.properties.user.properties.age).toEqual({ type: 'number' });
  });

  it('merges array schemas with items', () => {
    const s1 = sampleSchema([{ id: 1 }]);
    const s2 = sampleSchema([{ id: 2, name: 'x' }]);
    const merged = mergeSchemas(s1, s2);
    expect(merged.type).toBe('array');
    expect(merged.items.properties.id).toEqual({ type: 'number' });
    expect(merged.items.properties.name).toEqual({ type: 'string' });
  });

  it('handles merging array with items and without items', () => {
    const s1 = { type: 'array', items: { type: 'string' } };
    const s2 = { type: 'array' };
    expect(mergeSchemas(s1, s2)).toEqual({ type: 'array', items: { type: 'string' } });
    expect(mergeSchemas(s2, s1)).toEqual({ type: 'array', items: { type: 'string' } });
  });

  it('merges primitive schemas of same type', () => {
    expect(mergeSchemas({ type: 'string' }, { type: 'string' })).toEqual({ type: 'string' });
    expect(mergeSchemas({ type: 'number' }, { type: 'number' })).toEqual({ type: 'number' });
  });
});
