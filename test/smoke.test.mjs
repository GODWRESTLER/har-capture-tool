import { describe, it, expect } from 'vitest';
import { VERSION } from '../src/index.mjs';

describe('har-capture-tool smoke test', () => {
  it('should pass a basic assertion', () => {
    expect(1 + 1).toBe(2);
  });

  it('should export VERSION from index', () => {
    expect(typeof VERSION).toBe('string');
    expect(VERSION).toBe('0.0.1');
  });
});
