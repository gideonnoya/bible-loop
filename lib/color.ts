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

export const PAPER = "#f3eee4";

type Rgba = { r: number; g: number; b: number; a: number };

export function parseCssColor(value: string): Rgba | null {
  const hex = parseHex(value);
  if (hex) return { ...hex, a: 1 };
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(value);
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
}

export function mixCss(from: string, to: string, t: number) {
  const start = parseCssColor(from) ?? { r: 243, g: 238, b: 228, a: 1 };
  const end = parseCssColor(to) ?? { r: 243, g: 238, b: 228, a: 1 };
  const amount = Math.min(1, Math.max(0, t));
  const channel = (left: number, right: number) => Math.round(left + (right - left) * amount);
  const alpha = start.a + (end.a - start.a) * amount;
  return `rgba(${channel(start.r, end.r)}, ${channel(start.g, end.g)}, ${channel(start.b, end.b)}, ${alpha.toFixed(3)})`;
}

/** Paint a verse color on the page so a shared edge is opaque. A translucent overlap reads as a darker line. */
export function compositeOnPaper(color: string | null, paper: string = PAPER): string {
  const page = parseCssColor(paper) ?? parseCssColor(PAPER) ?? { r: 243, g: 238, b: 228, a: 1 };
  const parsed = color ? parseCssColor(color) : null;
  if (!parsed) return `rgb(${page.r}, ${page.g}, ${page.b})`;
  const alpha = Math.min(1, Math.max(0, parsed.a));
  const channel = (ink: number, sheet: number) => Math.round(ink * alpha + sheet * (1 - alpha));
  return `rgb(${channel(parsed.r, page.r)}, ${channel(parsed.g, page.g)}, ${channel(parsed.b, page.b)})`;
}

function colorLuminance(color: string) {
  const parsed = parseCssColor(color);
  if (!parsed) return 0;
  return 0.2126 * parsed.r + 0.7152 * parsed.g + 0.0722 * parsed.b;
}

/** The shared edge is the lighter of the two verse colors, so the join is not a darker third color. */
export function verseJoin(own: string | null, neighbor: string | null, paper: string = PAPER) {
  const left = compositeOnPaper(own, paper);
  const right = compositeOnPaper(neighbor, paper);
  const leftLum = colorLuminance(left);
  const rightLum = colorLuminance(right);
  if (leftLum === rightLum) return left <= right ? left : right;
  return leftLum > rightLum ? left : right;
}

export const INK = "#211c16";
export const LIGHT_INK = "#fffcf8";
export const DEFAULT_APP_COLOR = "#6d4c2f";

function linearChannel(value: number) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(color: string) {
  const parsed = parseCssColor(compositeOnPaper(color));
  if (!parsed) return 0;
  return 0.2126 * linearChannel(parsed.r) + 0.7152 * linearChannel(parsed.g) + 0.0722 * linearChannel(parsed.b);
}

export function contrastRatio(foreground: string, background: string) {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function atLeastContrast(color: string, toward: string, background: string) {
  if (contrastRatio(color, background) >= 4.5) return color;
  for (let amount = 0.12; amount <= 1; amount += 0.04) {
    const mixed = mixCss(color, toward, amount);
    if (contrastRatio(mixed, background) >= 4.5) return mixed;
  }
  return toward;
}

export function readableOn(background: string | null, paper: string = PAPER) {
  const surface = compositeOnPaper(background, paper);
  const dark = atLeastContrast(INK, "#000000", surface);
  const light = atLeastContrast(LIGHT_INK, "#ffffff", surface);
  const ink = contrastRatio(dark, surface) >= contrastRatio(light, surface) ? dark : light;
  let muted = ink;
  for (let amount = 0.62; amount <= 1; amount += 0.04) {
    const mixed = mixCss(surface, ink, amount);
    if (contrastRatio(mixed, surface) >= 4.5) {
      muted = mixed;
      break;
    }
  }
  return { ink, muted };
}

function rgbToHsl(r: number, g: number, b: number) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue = max === red
    ? (green - blue) / delta + (green < blue ? 6 : 0)
    : max === green
      ? (blue - red) / delta + 2
      : (red - green) / delta + 4;
  return { h: hue / 6, s: saturation, l: lightness };
}

function hslToHex(h: number, s: number, l: number) {
  const hue = ((h % 1) + 1) % 1;
  if (s === 0) {
    const gray = Math.round(l * 255);
    return `#${[gray, gray, gray].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (amount: number) => {
    const t = ((amount % 1) + 1) % 1;
    const value = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    return Math.round(value * 255);
  };
  return `#${[channel(hue + 1 / 3), channel(hue), channel(hue - 1 / 3)].map((item) => item.toString(16).padStart(2, "0")).join("")}`;
}

/** Shift a chosen color until it can be read on every surface, keeping its hue. */
export function readableAccent(color: string, surfaces: string[]) {
  const start = parseHex(color) ? color : DEFAULT_APP_COLOR;
  const score = (candidate: string) => Math.min(...surfaces.map((surface) => contrastRatio(candidate, surface)));
  if (score(start) >= 4.5) return start;
  const rgb = parseHex(start) ?? { r: 109, g: 76, b: 47 };
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  let best = start;
  let bestScore = score(start);
  for (const direction of [-1, 1]) {
    for (let step = 1; step <= 48; step += 1) {
      const next = hslToHex(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + direction * step * 0.02)));
      const nextScore = score(next);
      if (nextScore > bestScore) {
        best = next;
        bestScore = nextScore;
      }
      if (nextScore >= 4.5) return next;
    }
  }
  return best;
}

export function applyAppColor(hex: string, paperHex: string = PAPER) {
  if (typeof document === "undefined") return;
  const color = parseHex(hex) ? hex : DEFAULT_APP_COLOR;
  const paper = parseHex(paperHex) ? paperHex : PAPER;
  const accent = readableAccent(color, [paper]);
  const tone = readableOn(null, paper);
  const root = document.documentElement;
  root.style.setProperty("--paper", paper);
  root.style.setProperty("--ink", tone.ink);
  root.style.setProperty("--muted", tone.muted);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--on-accent", readableOn(accent, paper).ink);
  root.style.setProperty("--player", mixCss(mixCss(paper, "#fffcf8", 0.4), accent, 0.08));
  root.style.setProperty("--line", mixCss(paper, accent, 0.38));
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
