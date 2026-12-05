import { connection } from "next/server";
import { TRANSLATION_IDS } from "@/lib/bible";
import { readTextObject } from "@/lib/s3";
import { chapterExists, chapterVerseNumbers } from "@/lib/timings";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const book = url.searchParams.get("book") ?? "";
  const chapter = Number(url.searchParams.get("chapter"));
  if (!chapterExists(book, chapter)) {
    return Response.json({ error: "Unknown chapter." }, { status: 404 });
  }
  const loaded = await Promise.all(
    TRANSLATION_IDS.map(async (translation) => {
      try {
        return [translation, await readTextObject(translation, book, chapter)] as const;
      } catch {
        return [translation, null] as const;
      }
    }),
  );
  const numbers = new Set(chapterVerseNumbers(book, chapter));
  for (const [, file] of loaded) {
    for (const verse of file?.verses ?? []) numbers.add(verse.verse);
  }
  const verses = [...numbers].sort((a, b) => a - b).map((verse) => {
    const texts: Record<string, string> = {};
    for (const [translation, file] of loaded) {
      const match = file?.verses.find((item) => item.verse === verse);
      if (match?.text) texts[translation] = match.text;
    }
    return { verse, texts };
  });
  return Response.json(
    { book, chapter, verses },
    { headers: { "cache-control": "public, max-age=86400" } },
  );
}
