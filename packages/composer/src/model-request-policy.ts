export function isKimi3Model(model: string): boolean {
  return /(?:^|[/_-])kimi-k3(?:[.\/-]|$)/i.test(model);
}

/** Provider request policy for PLAN/SYNTH. No transport, credentials or orchestration lives here. */
export function modelRequestPolicy(model: string) {
  // Kimi 3 always thinks; its native efforts are low/high/max (default max), not medium.
  // Keep native and Messages effort aligned. Kimi's max_tokens includes reasoning, so bound
  // each turn; larger pages can use separate draft writes instead of spending 64k on one turn.
  // https://platform.kimi.ai/docs/api/chat
  if (isKimi3Model(model)) {
    return {
      params: { reasoning_effort: "low", output_config: { effort: "low" }, max_tokens: 12288, thread: false },
      forceFinalNudge: false,
    } as const;
  }
  return {
    params: { thinking: { type: "adaptive" }, output_config: { effort: "medium" } },
    forceFinalNudge: true,
  } as const;
}
