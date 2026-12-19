/**
 * Offline records for the seven reviewed registry tables. Their original
 * fetching effects, pagination, filters and selection state remain local.
 */
const tablePaths = new Set(
  [477, 479, 480, 482, 483, 484, 485].map(
    n => `/vault/originui/comp-${n}/comp-${n}.tsx`,
  ),
);

const people = [
  ["Alex Morgan", "Seattle", "🇺🇸", "Engineering", "Developer"],
  ["Bella Chen", "Toronto", "🇨🇦", "Design", "Designer"],
  ["Chris Patel", "London", "🇬🇧", "Operations", "Analyst"],
  ["Dana Park", "Seoul", "🇰🇷", "Marketing", "Manager"],
  ["Elliot Green", "Dublin", "🇮🇪", "Engineering", "Developer"],
  ["Fatima Noor", "Dubai", "🇦🇪", "Finance", "Accountant"],
  ["Gabriel Silva", "Lisbon", "🇵🇹", "Design", "Designer"],
  ["Hana Sato", "Tokyo", "🇯🇵", "Engineering", "Developer"],
  ["Iris Wong", "Singapore", "🇸🇬", "Marketing", "Manager"],
  ["Jonas Weber", "Berlin", "🇩🇪", "Operations", "Analyst"],
  ["Kai Wilson", "Sydney", "🇦🇺", "Finance", "Accountant"],
  ["Lina Martin", "Paris", "🇫🇷", "Engineering", "Developer"],
  ["Maya Ellis", "Boston", "🇺🇸", "Design", "Researcher"],
  ["Noah Baker", "Vancouver", "🇨🇦", "Operations", "Manager"],
  ["Olivia Costa", "Madrid", "🇪🇸", "Marketing", "Analyst"],
  ["Peter Lee", "Auckland", "🇳🇿", "Finance", "Accountant"],
  ["Quinn Taylor", "Chicago", "🇺🇸", "Engineering", "Developer"],
  ["Rina Tan", "Taipei", "🇹🇼", "Design", "Designer"],
  ["Sam Clarke", "Manchester", "🇬🇧", "Operations", "Manager"],
  ["Tara Singh", "Mumbai", "🇮🇳", "Engineering", "Developer"],
  ["Uma Rossi", "Rome", "🇮🇹", "Finance", "Analyst"],
  ["Victor Chan", "Hong Kong", "🇭🇰", "Marketing", "Manager"],
  ["Wendy Scott", "Melbourne", "🇦🇺", "Design", "Researcher"],
  ["Yuki Mori", "Osaka", "🇯🇵", "Engineering", "Developer"],
] as const;

const records = people.map(([name, location, flag, department, role], index) => ({
  id: `preview-user-${index + 1}`,
  name,
  email: `${name.toLowerCase().replaceAll(" ", ".")}@example.com`,
  location,
  flag,
  department,
  role,
  status: ["Active", "Inactive", "Pending"][index % 3],
  balance: Number((1250.75 + index * 317.42).toFixed(2)),
  joinDate: `202${2 + index % 3}-${String(index % 12 + 1).padStart(2, "0")}-15`,
  lastActive: `2025-06-${String(index % 27 + 1).padStart(2, "0")}`,
  performance: index % 2 === 0 ? "Excellent" : "Good",
  note: index % 2 === 0 ? "Prefers email updates" : "Available for project reviews",
}));

const originalRequest = `const res = await fetch(
        "https://raw.githubusercontent.com/origin-space/origin-images/refs/heads/main/users-01_fertyx.json",
      );
      const data = await res.json();`;

const localRecords = `const data = ${JSON.stringify(records)};`;

export function adaptOriginTableData(virtualPath: string, content: string): string {
  if (!tablePaths.has(virtualPath)) return content;
  const request = content.includes("\r\n")
    ? originalRequest.replaceAll("\n", "\r\n")
    : originalRequest;
  const start = content.indexOf(request);
  if (start === -1 || start !== content.lastIndexOf(request)) return content;
  return content.slice(0, start) + localRecords + content.slice(start + request.length);
}

export function needsOriginTableScroll(id: string): boolean {
  const slug = id.split("/")[1];
  return tablePaths.has(`/vault/${id}/${slug}.tsx`);
}

export function originTablePreviewCss(id: string): string {
  if (!needsOriginTableScroll(id)) return "";
  // Allow the native overflow-auto table wrapper to shrink inside the flex stage.
  // Keep the authored column widths and horizontal scrolling intact.
  const layout = `/* OriginUI table preview */
    #root > div {
      min-width: 0;
      max-width: 100%;
      width: 100%;
    }
  `;
  if (id !== "originui/comp-485") return layout;
  return layout + `
    #root > div > div:first-child > div:has([data-slot=dropdown-menu-trigger]),
    #root > div > div:first-child > div:last-child,
    #root > div > div:has(> div > nav) {
      min-width: 0;
      max-width: 100%;
      flex-wrap: wrap;
    }
    #root > div > div:first-child > div > div:has(> input[aria-label="Filter by name or email"]) {
      min-width: 0;
      max-width: 100%;
      flex: 1 1 15rem;
    }
    #root input[aria-label="Filter by name or email"] {
      min-width: 0;
      width: 100%;
    }
    @media (max-width: 639px) {
      #root > div > div:has(> div > nav) {
        gap: 0.75rem;
      }
    }
  `;
}
