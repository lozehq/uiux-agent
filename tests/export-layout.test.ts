import { describe, expect, it } from "vitest";
import type { PrivateBundleClosure } from "@uiux-agent/core";
import { buildExportLayout } from "../packages/composer/src/export/export-layout.js";
import type { HostPreparedComponent } from "../packages/composer/src/plane-b/host-runtime.js";

function component(componentId: string, entryFile: string, files: string[]): HostPreparedComponent {
  return { componentId, name: componentId, kind: "react", framework: "react-tsx", entryFile, exports: [], files, license: "MIT" } as HostPreparedComponent;
}

function vault(id: string, files: Record<string, string>) {
  return { id, entryFile: Object.keys(files)[0]!, sourceFiles: Object.entries(files).map(([relativePath, content]) => ({ relativePath, content })) };
}

describe("export layout", () => {
  it("lays out two components of one library that carry the same library file", () => {
    const closure = {
      components: [
        vault("lib/cta", { "components/cta/cta.tsx": 'import { Button } from "../button/button";\nimport { cn } from "../../lib/utils";\nexport const Cta = () => null;\n', "components/button/button.tsx": "export const Button = () => null;\n", "lib/utils.ts": "export const cn = (...a: string[]) => a.join(' ');\n" }),
        vault("lib/footer", { "components/footer/footer.tsx": 'import { Button } from "../button/button";\nexport const Footer = () => null;\n', "components/button/button.tsx": "export const Button = () => null;\n" }),
      ],
      sharedModules: [],
    } as unknown as PrivateBundleClosure;
    const layout = buildExportLayout(
      [
        component("lib/cta", "components/cta/cta.tsx", ["components/cta/cta.tsx", "components/button/button.tsx", "lib/utils.ts"]),
        component("lib/footer", "components/footer/footer.tsx", ["components/footer/footer.tsx", "components/button/button.tsx"]),
      ],
      closure,
    );
    const paths = layout.files.map((file) => file.path).sort();
    expect(paths).toEqual([
      "uiux-export/components/lib-cta/components/button/button.tsx",
      "uiux-export/components/lib-cta/components/cta/cta.tsx",
      "uiux-export/components/lib-cta/lib/utils.ts",
      "uiux-export/components/lib-footer/button/button.tsx",
      "uiux-export/components/lib-footer/footer/footer.tsx",
    ]);
    const cta = layout.files.find((file) => file.path.endsWith("cta/cta.tsx"))!;
    expect(cta.contents).toContain('from "../button/button"');
    expect(cta.contents).toContain('from "../../lib/utils"');
    const footer = layout.files.find((file) => file.path.endsWith("footer/footer.tsx"))!;
    expect(footer.contents).toContain('from "../button/button"');
    expect(layout.components.get("lib-footer" as string)).toBeUndefined();
    expect(layout.components.get("lib/footer")!.entryPath).toBe("uiux-export/components/lib-footer/footer/footer.tsx");
  });

  it("still refuses a file the component's own vault does not hold", () => {
    const closure = {
      components: [vault("a", { "a.tsx": "export const A = () => null;\n" }), vault("b", { "b.tsx": "export const B = () => null;\n" })],
      sharedModules: [],
    } as unknown as PrivateBundleClosure;
    expect(() => buildExportLayout([component("a", "a.tsx", ["a.tsx", "b.tsx"]), component("b", "b.tsx", ["b.tsx"])], closure)).toThrow(/another component/);
  });
});
