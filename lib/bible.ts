export const TRANSLATION_IDS = ["ESV", "PDT", "HSV"] as const;

export type TranslationId = (typeof TRANSLATION_IDS)[number];

export const TRANSLATIONS: Record<
  TranslationId,
  { id: TranslationId; textId: string; fileset: string; label: string; language: string }
> = {
  ESV: { id: "ESV", textId: "ESV", fileset: "ENGESVN1DA", label: "ESV", language: "English" },
  PDT: { id: "PDT", textId: "PDT", fileset: "SPNPDTN1DA", label: "PDT", language: "Spanish" },
  HSV: { id: "HSV", textId: "HSV17", fileset: "NLDHSVN1DA", label: "HSV", language: "Dutch" },
};

export const DEFAULT_TRANSLATION_ORDER: TranslationId[] = ["ESV", "PDT", "HSV"];

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export const SLEEP_MINUTES = [15, 30, 45, 60] as const;

export type Speed = (typeof SPEEDS)[number];

export const BOOKS: { code: string; name: string; chapters: number }[] = [
  { code: "MAT", name: "Matthew", chapters: 28 },
  { code: "MRK", name: "Mark", chapters: 16 },
  { code: "LUK", name: "Luke", chapters: 24 },
  { code: "JHN", name: "John", chapters: 21 },
  { code: "ACT", name: "Acts", chapters: 28 },
  { code: "ROM", name: "Romans", chapters: 16 },
  { code: "1CO", name: "1 Corinthians", chapters: 16 },
  { code: "2CO", name: "2 Corinthians", chapters: 13 },
  { code: "GAL", name: "Galatians", chapters: 6 },
  { code: "EPH", name: "Ephesians", chapters: 6 },
  { code: "PHP", name: "Philippians", chapters: 4 },
  { code: "COL", name: "Colossians", chapters: 4 },
  { code: "1TH", name: "1 Thessalonians", chapters: 5 },
  { code: "2TH", name: "2 Thessalonians", chapters: 3 },
  { code: "1TI", name: "1 Timothy", chapters: 6 },
  { code: "2TI", name: "2 Timothy", chapters: 4 },
  { code: "TIT", name: "Titus", chapters: 3 },
  { code: "PHM", name: "Philemon", chapters: 1 },
  { code: "HEB", name: "Hebrews", chapters: 13 },
  { code: "JAS", name: "James", chapters: 5 },
  { code: "1PE", name: "1 Peter", chapters: 5 },
  { code: "2PE", name: "2 Peter", chapters: 3 },
  { code: "1JN", name: "1 John", chapters: 5 },
  { code: "2JN", name: "2 John", chapters: 1 },
  { code: "3JN", name: "3 John", chapters: 1 },
  { code: "JUD", name: "Jude", chapters: 1 },
  { code: "REV", name: "Revelation", chapters: 22 },
];

const BOOK_INDEX = new Map(BOOKS.map((book, index) => [book.code, index]));

export function bookByCode(code: string) {
  return BOOKS.find((book) => book.code === code) ?? null;
}

export function bookName(code: string) {
  return bookByCode(code)?.name ?? code;
}

export function bookOrder(code: string) {
  return BOOK_INDEX.get(code) ?? 999;
}

export type VerseRef = { book: string; chapter: number; verse: number };

export function verseKey(ref: VerseRef) {
  return `${ref.book}.${ref.chapter}.${ref.verse}`;
}

export function chapterKey(book: string, chapter: number) {
  return `${book}.${chapter}`;
}

export function parseVerseKey(key: string): VerseRef | null {
  const [book, chapter, verse] = key.split(".");
  const chapterNum = Number(chapter);
  const verseNum = Number(verse);
  if (!book || !bookByCode(book) || !Number.isInteger(chapterNum) || !Number.isInteger(verseNum)) {
    return null;
  }
  return { book, chapter: chapterNum, verse: verseNum };
}

export function compareRefs(a: VerseRef, b: VerseRef) {
  const bookDelta = bookOrder(a.book) - bookOrder(b.book);
  if (bookDelta !== 0) return bookDelta;
  if (a.chapter !== b.chapter) return a.chapter - b.chapter;
  return a.verse - b.verse;
}

export function formatRef(ref: VerseRef) {
  return `${bookName(ref.book)} ${ref.chapter}:${ref.verse}`;
}

export function isTranslationId(value: string): value is TranslationId {
  return (TRANSLATION_IDS as readonly string[]).includes(value);
}
