import { describe, expect, it } from "vitest";
import { modelRequestPolicy } from "../packages/composer/src/model-request-policy.js";

describe("model-specific request policy", () => {
  it.each(["kimi-k3", "auto/kimi-k3.1-pro", "auto/kimi-k3.1-pro-highspeed", "group/auto-kimi-k3-1-pro"])("uses the supported low effort for %s without disabling its mandatory thinking", model => {
    const policy = modelRequestPolicy(model);
    expect(policy.params).toEqual({ reasoning_effort: "low", output_config: { effort: "low" }, max_tokens: 12288, thread: false });
    expect(policy.params).not.toHaveProperty("thinking");
    expect(policy.forceFinalNudge).toBe(false);
  });

  it("keeps the existing adaptive/medium policy for other models", () => {
    const policy = modelRequestPolicy("claude-opus-5-5");
    expect(policy.params).toEqual({ thinking: { type: "adaptive" }, output_config: { effort: "medium" } });
    expect(policy.forceFinalNudge).toBe(true);
  });
});
