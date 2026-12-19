import { sampleAvatar } from "./preview-radix-fixtures.js";

const avatarFiles = new Map<string, readonly string[]>([
  ["/vault/watermelon/business-management/data.ts", ["sophie", "ryan", "mina", "david", "james"]],
  ["/vault/watermelon/business-operations-dashboard/data.ts", ["lily"]],
  ["/vault/watermelon/incident-management/app-sidebar.tsx", ["stephen"]],
  ["/vault/watermelon/mail-dashboard/app-sidebar.tsx", ["shadcn"]],
  ["/vault/watermelon/payment-operations-dashboard/app-sidebar.tsx", ["vansh"]],
]);

const palettes = [
  ["d5e3ef", "29485d", "e9b98d"],
  ["e6d9f3", "563d72", "b77855"],
  ["cde9dc", "225a4b", "e5aa82"],
  ["f6dfcb", "834629", "966044"],
  ["dbe0fa", "414d89", "f0c49e"],
] as const;

export function watermelonAvatar(index: number): string {
  const [background, shirt, skin] = palettes[index % palettes.length]!;
  return sampleAvatar.replaceAll("d5e3ef", background).replaceAll("29485d", shirt).replaceAll("e9b98d", skin);
}

const oceanMark = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48">
  <rect width="48" height="48" rx="12" fill="#143b66"/>
  <circle cx="32" cy="14" r="5" fill="#ffda83"/>
  <path d="M6 26Q15 15 24 25T42 24M6 34Q15 23 24 33T42 32" fill="none" stroke="#8fe4eb" stroke-width="4" stroke-linecap="round"/>
</svg>`)}`;

/** Only adapt exact missing asset literals in the reviewed virtual modules. */
export function adaptWatermelonAssets(virtualPath: string, content: string): string {
  if (virtualPath === "/vault/watermelon/avatar-01/avatar-01.tsx") {
    return content.replaceAll('src="/ali.jpg"', `src=${JSON.stringify(watermelonAvatar(0))}`);
  }
  const names = avatarFiles.get(virtualPath);
  if (!names) return content;
  for (const [index, name] of names.entries()) {
    content = content.replaceAll(`avatar: "/avatars/${name}.jpg"`, `avatar: ${JSON.stringify(watermelonAvatar(index))}`);
  }
  if (virtualPath === "/vault/watermelon/incident-management/app-sidebar.tsx") {
    content = content.replaceAll('src="/logo.png" alt="Logo"', `src="${oceanMark}" alt="Logo"`);
  }
  return content;
}
