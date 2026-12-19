export type ClassValue = string | false | null | undefined;

/**
 * Shared internal class-name combiner stored in the Private Vault's
 * shared-modules table to test transitive internal dependency closure.
 */
export function cn(...inputs: ClassValue[]): string {
  return inputs.filter(Boolean).join(" ");
}
