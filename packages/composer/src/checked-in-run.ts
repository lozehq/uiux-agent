/**
 * A tool whose input is checked in its own run(), not by the SDK.
 *
 * betaZodTool parses the model's input with the zod schema before run() is
 * called. When that parse fails, the SDK answers the model with a generic
 * error and run() never sees the call, so the submit pipeline cannot record
 * it in the trace or reply with fix hints, and the turn is spent anyway. The
 * delivery tools keep their schema for the model (the JSON Schema it reads)
 * but take the raw input, and validate it in run() with safeParse.
 */
export function checkedInRun<T extends object>(tool: T): T {
  return { ...tool, parse: (input: unknown) => input };
}
