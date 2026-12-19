type RegistryIdentity = { sourceId: string; slug: string; name: string; sourceUrl?: string };

const formats = ['TS-TW', 'TS-CSS', 'JS-TW', 'JS-CSS', 'TS', 'JS'] as const;

/** Verify the published registry specifier, not the translated/display title. */
export function getReactBitsVariant(record: RegistryIdentity) {
  if (record.sourceId !== 'reactbits' || record.slug !== record.name.toLowerCase() ||
      record.sourceUrl !== `https://reactbits.dev/r/${record.name}.json`) return null;
  const match = /^([A-Za-z][A-Za-z0-9]*)-(TS-TW|TS-CSS|JS-TW|JS-CSS)$/.exec(record.name)
    ?? /^(Sound[A-Za-z0-9]+)-(TS|JS)$/.exec(record.name);
  if (!match) return null;
  const family = match[1]!;
  const format = match[2] as typeof formats[number];
  const sound = format === 'JS' || format === 'TS';
  return { family, format, sound, priority: formats.indexOf(format), label: format.replace('-TW', ' · Tailwind').replace('-CSS', ' · CSS') };
}
