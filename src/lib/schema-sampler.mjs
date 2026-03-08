/**
 * Schema Sampler — generates JSON schema samples from API response bodies.
 * Captures the shape (types, keys) without storing actual values.
 */

const MAX_DEPTH = 5;

/**
 * Sample a JSON body into a schema object describing its shape.
 * @param {unknown} jsonBody - The parsed JSON response body
 * @param {number} [depth=0] - Current recursion depth
 * @returns {{ type: string, properties?: Record<string, any>, items?: any }}
 */
export function sampleSchema(jsonBody, depth = 0) {
  if (jsonBody === null || jsonBody === undefined) {
    return { type: 'null' };
  }

  if (Array.isArray(jsonBody)) {
    /** @type {{ type: 'array', items?: any }} */
    const schema = { type: 'array' };
    if (jsonBody.length > 0 && depth < MAX_DEPTH) {
      schema.items = sampleSchema(jsonBody[0], depth + 1);
    }
    return schema;
  }

  if (typeof jsonBody === 'object') {
    if (depth >= MAX_DEPTH) {
      return { type: 'object' };
    }
    /** @type {{ type: 'object', properties: Record<string, any> }} */
    const schema = { type: 'object', properties: {} };
    for (const key of Object.keys(jsonBody)) {
      schema.properties[key] = sampleSchema(jsonBody[key], depth + 1);
    }
    return schema;
  }

  if (typeof jsonBody === 'string') {
    return { type: 'string' };
  }

  if (typeof jsonBody === 'number') {
    return { type: 'number' };
  }

  if (typeof jsonBody === 'boolean') {
    return { type: 'boolean' };
  }

  return { type: 'null' };
}

/**
 * Merge two schemas, keeping the union of properties.
 * @param {any} schema1
 * @param {any} schema2
 * @returns {any} Merged schema
 */
export function mergeSchemas(schema1, schema2) {
  if (!schema1) return schema2;
  if (!schema2) return schema1;

  // Different types — can't merge meaningfully, return first
  if (schema1.type !== schema2.type) {
    return schema1;
  }

  if (schema1.type === 'object') {
    /** @type {Record<string, any>} */
    const mergedProps = { ...(schema1.properties || {}) };
    const s2Props = schema2.properties || {};
    for (const key of Object.keys(s2Props)) {
      if (mergedProps[key]) {
        mergedProps[key] = mergeSchemas(mergedProps[key], s2Props[key]);
      } else {
        mergedProps[key] = s2Props[key];
      }
    }
    return { type: 'object', properties: mergedProps };
  }

  if (schema1.type === 'array') {
    /** @type {{ type: 'array', items?: any }} */
    const merged = { type: 'array' };
    if (schema1.items && schema2.items) {
      merged.items = mergeSchemas(schema1.items, schema2.items);
    } else if (schema1.items) {
      merged.items = schema1.items;
    } else if (schema2.items) {
      merged.items = schema2.items;
    }
    return merged;
  }

  // Primitives with same type — just return the type
  return { type: schema1.type };
}
