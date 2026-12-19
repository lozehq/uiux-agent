import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Only successful file resolutions between installed vendor modules; never source or page data. */
export type VendorResolution = { path: string; namespace: string; sideEffects: boolean };
export type VendorEdges = Map<string, VendorResolution>;

class BoundedEdges extends Map<string, VendorResolution> {
  constructor(private readonly limit: number) { super(); }

  override set(key: string, value: VendorResolution): this {
    if (this.size >= this.limit && !this.has(key)) {
      const oldest = this.keys().next();
      if (!oldest.done) this.delete(oldest.value);
    }
    return super.set(key, value);
  }
}

/** One bounded graph per installed pnpm snapshot and compiler configuration, not per request. */
export class InstalledVendorGraph {
  private current?: { stamp: string; edges: VendorEdges };

  constructor(private readonly lockfile: string, private readonly limit = 8192) {}

  forBuild(settings: string): VendorEdges | undefined {
    try {
      // This is the lockfile for the installed tree, not the wanted versions in the repo.
      const s = statSync(this.lockfile, { bigint: true });
      const stamp = `${s.dev}:${s.ino}:${s.size}:${s.ctimeNs}:${s.mtimeNs}:${settings}`;
      if (this.current?.stamp !== stamp) {
        // In-flight builds keep their old map; they cannot populate the new generation.
        this.current = { stamp, edges: new BoundedEdges(this.limit) };
      }
      return this.current.edges;
    } catch {
      this.current = undefined;
      return undefined; // No identifiable installation: use esbuild's checked resolver as before.
    }
  }
}

export const installedVendorGraph = new InstalledVendorGraph(
  fileURLToPath(new URL("../../../node_modules/.pnpm/lock.yaml", import.meta.url)),
);
