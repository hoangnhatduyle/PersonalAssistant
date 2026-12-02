/** Company / school logos shown on recommender cards, matched from the free-text affiliation. */
const LOGOS: ReadonlyArray<{ pattern: RegExp; src: string; name: string }> = [
  { pattern: /siemens/i, src: "/logos/siemens.png", name: "Siemens" },
  { pattern: /first\s*solar/i, src: "/logos/first-solar.png", name: "First Solar" },
  { pattern: /nysus/i, src: "/logos/nysus.gif", name: "Nysus Solutions" },
  { pattern: /university of cincinnati|\buc\b/i, src: "/logos/uc.png", name: "University of Cincinnati" },
];

export type RecommenderLogo = { src: string; name: string };

export function getRecommenderLogo(affiliation: string | null | undefined): RecommenderLogo | null {
  if (!affiliation) return null;
  const match = LOGOS.find((logo) => logo.pattern.test(affiliation));
  return match ? { src: match.src, name: match.name } : null;
}
