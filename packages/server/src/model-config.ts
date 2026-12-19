import type { ClaudeUiComposerOptions } from "@uiux-agent/composer";

/** Provider connection/auth remain in the SDK's ANTHROPIC_* settings; this chooses only the model route. */
export function loadModelOptions(env: NodeJS.ProcessEnv = process.env): Pick<ClaudeUiComposerOptions, "model"> {
  const raw = env.UIUX_MODEL;
  if (raw === undefined) return {};
  const model = raw.trim();
  if (!model || model.length > 200 || /[\u0000-\u001f\u007f]/.test(raw)) {
    throw new Error("Invalid UIUX_MODEL: provide a nonempty model route without control characters (maximum 200 characters).");
  }
  return { model };
}
