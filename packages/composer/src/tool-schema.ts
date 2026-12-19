type Schema = Record<string, unknown>;
const SINGLE = new Set(["additionalProperties", "unevaluatedProperties", "propertyNames", "items", "contains", "not", "if", "then", "else", "additionalItems", "unevaluatedItems", "contentSchema"]);
const ARRAY = new Set(["allOf", "anyOf", "oneOf", "prefixItems"]);
const MAP = new Set(["properties", "patternProperties", "dependentSchemas"]);
const ANNOTATIONS = new Set(["description", "title", "default", "examples"]);
const isObject = (value: unknown): value is Schema => Boolean(value && typeof value === "object" && !Array.isArray(value));

/** Inline only local JSON Schema references for providers that reject $ref. No external I/O or relaxed validation. */
export function inlineLocalSchemaRefs(root: Schema): Schema {
  let visited = 0;
  const fail = (): never => { throw new Error("Unsupported, cyclic or missing tool schema reference."); };
  const resolve = (ref: string): unknown => {
    if (ref === "#") return root;
    if (!ref.startsWith("#/")) return fail();
    let current: unknown = root;
    for (const encoded of ref.slice(2).split("/")) {
      const key = encoded.replaceAll("~1", "/").replaceAll("~0", "~");
      if ((!isObject(current) && !Array.isArray(current)) || !Object.hasOwn(current, key)) return fail();
      current = (current as Schema)[key];
    }
    return current;
  };
  const walk = (value: unknown, refs: Set<string>, depth: number): unknown => {
    if (++visited > 4096 || depth > 64) return fail();
    if (Array.isArray(value)) return value.map(item => walk(item, refs, depth + 1));
    if (!isObject(value)) return value;
    let inherited: Schema | undefined;
    if (typeof value.$ref === "string") {
      if (refs.has(value.$ref)) return fail();
      const expanded = walk(resolve(value.$ref), new Set([...refs, value.$ref]), depth + 1);
      if (!isObject(expanded)) return fail();
      inherited = expanded;
    }
    const fields: Array<[string, unknown]> = [];
    for (const [key, child] of Object.entries(value)) {
      if (["$ref", "$defs", "definitions", "$schema"].includes(key)) continue;
      if (MAP.has(key) && isObject(child)) fields.push([key, Object.fromEntries(Object.entries(child).map(([name, schema]) => [name, walk(schema, refs, depth + 1)]))]);
      else if (SINGLE.has(key) || ARRAY.has(key)) fields.push([key, walk(child, refs, depth + 1)]);
      else fields.push([key, child]);
    }
    const own = Object.fromEntries(fields);
    if (!inherited) return own;
    // Colliding validation keywords mean conjunction, not an overwrite that could weaken a constraint.
    if (Object.keys(own).some(key => Object.hasOwn(inherited, key) && !ANNOTATIONS.has(key))) return { allOf: [inherited, own] };
    return { ...inherited, ...own };
  };
  return walk(root, new Set(), 0) as Schema;
}
