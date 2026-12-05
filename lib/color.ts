export type ColorStop = { hex: string; alpha: number };

export type ColorScale = { start: ColorStop; end: ColorStop };

export type ColorSettings = {
  verse: ColorScale;
  chapter: ColorScale;
  book: ColorScale;
};

export const DEFAULT_COLORS: ColorSettings = {
  verse: {
    start: { hex: "#e7c27a", alpha: 0.45 },
    end: { hex: "#8a4b12", alpha: 1 },
  },
  chapter: {
    start: { hex: "#9ec9e8", alpha: 0.5 },
    end: { hex: "#1d4e89", alpha: 1 },
  },
  book: {
    start: { hex: "#a8c9a0", alpha: 0.5 },
    end: { hex: "#1f5c38", alpha: 1 },
  },
};

export function parseHex(hex: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = match[1];
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
}

export function mixColor(start: ColorStop, end: ColorStop, t: number) {
  const from = parseHex(start.hex) ?? { r: 231, g: 194, b: 122 };
  const to = parseHex(end.hex) ?? { r: 138, g: 75, b: 18 };
  const amount = Math.min(1, Math.max(0, t));
  const r = Math.round(from.r + (to.r - from.r) * amount);
  const g = Math.round(from.g + (to.g - from.g) * amount);
  const b = Math.round(from.b + (to.b - from.b) * amount);
  const alpha = start.alpha + (end.alpha - start.alpha) * amount;
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

export function exposureColor(
  seconds: number,
  plays: number,
  maxPlays: number,
  scale: ColorScale,
): string | null {
  if (seconds <= 0) return null;
  let t = 0;
  if (plays >= maxPlays && maxPlays >= 1) t = 1;
  else if (maxPlays <= 1) t = plays >= 1 ? 1 : 0;
  else if (plays <= 1) t = 0;
  else t = (plays - 1) / (maxPlays - 1);
  return mixColor(scale.start, scale.end, t);
}

export function normalizeStop(value: unknown, fallback: ColorStop): ColorStop {
  if (!value || typeof value !== "object") return fallback;
  const stop = value as ColorStop;
  const hex = typeof stop.hex === "string" && parseHex(stop.hex) ? stop.hex : fallback.hex;
  const alpha = typeof stop.alpha === "number" ? Math.min(1, Math.max(0, stop.alpha)) : fallback.alpha;
  return { hex: hex.startsWith("#") ? hex : `#${hex}`, alpha };
}

export function parseColorSettings(value: unknown): ColorSettings {
  const raw = (value ?? {}) as Partial<ColorSettings>;
  return {
    verse: {
      start: normalizeStop(raw.verse?.start, DEFAULT_COLORS.verse.start),
      end: normalizeStop(raw.verse?.end, DEFAULT_COLORS.verse.end),
    },
    chapter: {
      start: normalizeStop(raw.chapter?.start, DEFAULT_COLORS.chapter.start),
      end: normalizeStop(raw.chapter?.end, DEFAULT_COLORS.chapter.end),
    },
    book: {
      start: normalizeStop(raw.book?.start, DEFAULT_COLORS.book.start),
      end: normalizeStop(raw.book?.end, DEFAULT_COLORS.book.end),
    },
  };
}
