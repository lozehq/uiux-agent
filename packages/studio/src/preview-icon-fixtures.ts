import type { ReactPreviewFixture } from "./preview-fixtures.js";

const input: ReactPreviewFixture = {
  exportName: "Input",
  props: { label: "Email", tooltip: true, placeholder: "Enter an email address" },
};
const textarea: ReactPreviewFixture = {
  exportName: "Textarea",
  props: { label: "Notes", tooltip: true, placeholder: "Write a note", rows: 3 },
};

/** Enable only authored information-icon states in the two reviewed field components. */
export function getIconPreviewFixture(detail: { id: string; sourceId: string; slug: string }): ReactPreviewFixture | undefined {
  if (detail.sourceId !== "boardui" || detail.id !== `boardui/${detail.slug}`) return undefined;
  if (detail.slug === "input") return input;
  if (detail.slug === "textarea") return textarea;
  return undefined;
}
