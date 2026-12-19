import { describe, expect, it } from "vitest";
import { inlineLocalSchemaRefs } from "../packages/composer/src/tool-schema.js";

describe("native tool schema compatibility", () => {
  it("expands the propertyNames reference rejected by the Kimi gateway without changing the source", () => {
    const schema = { type: "object", properties: { nodeId: { type: "string", minLength: 1 }, props: { type: "object", propertyNames: { $ref: "#/properties/nodeId" }, additionalProperties: {} } }, required: ["nodeId", "props"] };
    const before = JSON.stringify(schema);
    const result = inlineLocalSchemaRefs(schema);
    expect(result).toEqual({ type: "object", properties: { nodeId: { type: "string", minLength: 1 }, props: { type: "object", propertyNames: { type: "string", minLength: 1 }, additionalProperties: {} } }, required: ["nodeId", "props"] });
    expect(JSON.stringify(schema)).toBe(before);
  });

  it("resolves escaped pointers and shared definitions while retaining sibling constraints", () => {
    const result = inlineLocalSchemaRefs({ $defs: { "a/b": { type: "string", minLength: 5 } }, type: "object", properties: { a: { $ref: "#/$defs/a~1b", maxLength: 20 }, b: { $ref: "#/$defs/a~1b", minLength: 2 } } });
    expect(JSON.stringify(result)).not.toContain("$ref");
    expect(result).not.toHaveProperty("$defs");
    expect(result.properties).toEqual({ a: { type: "string", minLength: 5, maxLength: 20 }, b: { allOf: [{ type: "string", minLength: 5 }, { minLength: 2 }] } });
  });

  it.each([
    { $ref: "https://example.invalid/schema" },
    { $ref: "#/missing" },
    { $ref: "#/__proto__" },
    { $defs: { loop: { $ref: "#/$defs/loop" } }, $ref: "#/$defs/loop" },
  ])("fails closed on unsupported references", schema => {
    expect(() => inlineLocalSchemaRefs(schema)).toThrow(/schema reference/i);
  });
});
