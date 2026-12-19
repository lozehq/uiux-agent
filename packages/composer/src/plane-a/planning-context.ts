import { projectPublicContract, type GenerateUiRequest, type PublicComponentContract } from "@uiux-agent/schema";
import type { PlaneAReadOnlyCatalog } from "./planner.js";
import { resolveRequestTheme } from "../design-brief.js";

const CANDIDATE_LIMIT = 6;
const SUPPLEMENTAL_SEARCHES = 2;
type StopReason = "explicit_selection" | "no_new_candidates" | "budget_exhausted";
type SearchResult = PublicComponentContract[] | { status: "search_stopped"; reason: StopReason; hint: string };
const queryKey = (query: string): string => query.trim().replace(/\s+/g, " ").toLowerCase();

/** PLAN-owned, request-scoped context: preload public evidence and bound further discovery. */
export async function preparePlanningContext(request: GenerateUiRequest, catalog: PlaneAReadOnlyCatalog) {
  const explicit = Boolean(request.componentIds?.length);
  const tokens = resolveRequestTheme(request, catalog.getDesignTokens());
  const initial = explicit
    ? catalog.getPublicContractsByIds(request.componentIds!)
    : await catalog.searchCapabilities(request.prompt, CANDIDATE_LIMIT);
  const candidates = initial.map(projectPublicContract);
  const seen = new Set(candidates.map(candidate => candidate.id));
  const cache = new Map<string, Promise<PublicComponentContract[]>>();
  if (!explicit) cache.set(queryKey(request.prompt), Promise.resolve(candidates));
  let remaining = SUPPLEMENTAL_SEARCHES;
  let stopped: StopReason | undefined = explicit ? "explicit_selection" : undefined;

  return {
    explicit,
    maxIterations: explicit ? 3 : 6,
    searchBudget: explicit ? 0 : SUPPLEMENTAL_SEARCHES,
    candidates,
    tokens,
    async search(query: string, limit: number): Promise<SearchResult> {
      const key = queryKey(query);
      const cached = cache.get(key);
      if (cached) return (await cached).slice(0, limit);
      if (stopped || remaining <= 0) {
        return { status: "search_stopped", reason: stopped ?? "budget_exhausted", hint: "Submit the blueprint using the supplied candidates; use create for a missing region. Do not search again." };
      }
      // Reserve before awaiting: parallel calls cannot exceed the budget or duplicate a query.
      remaining -= 1;
      const pending = catalog.searchCapabilities(query.trim(), CANDIDATE_LIMIT).then(found => {
        const publicCandidates = found.map(projectPublicContract);
        const added = publicCandidates.some(candidate => !seen.has(candidate.id));
        publicCandidates.forEach(candidate => seen.add(candidate.id));
        if (!added) stopped = "no_new_candidates";
        return publicCandidates;
      });
      cache.set(key, pending);
      return (await pending).slice(0, limit);
    },
  };
}
