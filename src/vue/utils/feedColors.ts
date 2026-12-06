/**
 * Stable tint colours for feed and category names.
 *
 * The backend hashes feed names with the same palette for articles; this copy
 * covers virtual feeds and acts as a fallback when the tree has no bg_color.
 */

const COLORMAP = [
  '#1cd7d7', '#d91111', '#1212d7', '#8e16e5', '#7b7b7b',
  '#39f110', '#0bbea6', '#ec0e0e', '#1534f2', '#b9e416',
  '#479af2', '#f36b14', '#10c7e9', '#1e8fe7', '#e22727',
];

export function colorForName(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return COLORMAP[sum % COLORMAP.length];
}

/** Translucent tint used behind feed/category names, matching article pills. */
export function tintForName(name: string): string {
  const value = Number.parseInt(colorForName(name).slice(1), 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  return `rgba(${r}, ${g}, ${b}, 0.3)`;
}

/** Prefer the backend tint, falling back to the local name hash. */
export function resolveBgColor(name: string, bgColor?: string): string {
  return bgColor && bgColor !== '' ? bgColor : tintForName(name);
}
