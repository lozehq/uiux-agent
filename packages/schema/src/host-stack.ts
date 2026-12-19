import { z } from "zod";
import { ComponentFrameworkSchema, StyleSystemSchema } from "./contracts.js";

/** npm package name: optional scope, lowercase, no path segments or "..". */
export const HostPackageNameSchema = z
  .string()
  .min(1)
  .max(214)
  .regex(/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/, "Invalid npm package name.")
  .refine((name) => !name.includes(".."), { message: "Package names may not contain \"..\"." });

/**
 * Sanitized host project summary sent by the caller (V4 DISC, 0 mother source).
 * Only package names and version ranges, never business source or file paths.
 * Treated as untrusted input: every field is bounded and `.strict()`.
 */
export const HostStackSummarySchema = z
  .object({
    /** Merged dependencies + devDependencies of the host package.json. */
    dependencies: z.record(HostPackageNameSchema, z.string().max(60)).optional()
      .refine((deps) => !deps || Object.keys(deps).length <= 400, { message: "At most 400 dependencies." }),
    /** Explicit override of the detected framework. */
    framework: ComponentFrameworkSchema.optional(),
    /** Explicit override of the detected style system. */
    styleSystem: StyleSystemSchema.optional(),
    typescript: z.boolean().optional(),
  })
  .strict();
export type HostStackSummary = z.infer<typeof HostStackSummarySchema>;

/** Normalized host stack the cloud plans and synthesizes against. */
export const HostStackProfileSchema = z
  .object({
    profileVersion: z.literal("1.0"),
    framework: ComponentFrameworkSchema,
    styleSystem: StyleSystemSchema.optional(),
    metaFramework: z.enum(["next", "nuxt", "vite", "remix", "astro", "none"]),
    typescript: z.boolean(),
    /** Host-installed packages that are also on the server allowlist. */
    allowedExternalPackages: z.array(HostPackageNameSchema).max(40),
    /** How the framework was decided. */
    source: z.enum(["explicit", "dependencies", "default"]),
    evidence: z.string().max(200),
    warnings: z.array(z.string().max(200)).max(20),
  })
  .strict();
export type HostStackProfile = z.infer<typeof HostStackProfileSchema>;

/** `POST /v1/contexts/analyze` response: the profile the cloud would plan against. */
export const HostContextAnalyzeResponseSchema = z
  .object({
    profile: HostStackProfileSchema,
    /** How many host dependencies were left out because the server does not allow them. */
    ignoredDependencyCount: z.number().int().nonnegative(),
  })
  .strict();
export type HostContextAnalyzeResponse = z.infer<typeof HostContextAnalyzeResponseSchema>;
