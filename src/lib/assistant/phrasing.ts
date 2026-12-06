/**
 * Arthur's written lines come from a pool of templates, one picked per item.
 * Nothing here calls a model, so a line costs nothing.
 */

export type PhraseValues = Record<string, string | number>;

/** A small, stable string hash (FNV-1a). Only used to spread picks, not for security. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function fillTemplate(template: string, values: PhraseValues): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/**
 * One template out of the pool, with the values plugged in. The pick depends on
 * `seed` (the thing being talked about plus the day), so the same item reads the
 * same on every render but differently from other items and from one day to the next.
 */
export function pickPhrase(templates: readonly string[], seed: string, values: PhraseValues): string {
  if (templates.length === 0) return "";
  return fillTemplate(templates[hashOf(seed) % templates.length], values);
}

/** "1 day" or "3 days". */
export function pluralDays(count: number): string {
  return count === 1 ? "1 day" : `${count} days`;
}
