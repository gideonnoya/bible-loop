import { connection } from "next/server";
import { exposureFor } from "@/lib/db";
import { anonRequired, readAnonId } from "@/lib/http";

export async function GET(request: Request) {
  await connection();
  const anonId = readAnonId(request);
  if (!anonId) return anonRequired();
  const url = new URL(request.url);
  const book = url.searchParams.get("book") ?? "";
  const chapter = Number(url.searchParams.get("chapter"));
  const verse = Number(url.searchParams.get("verse"));
  if (!book || !Number.isInteger(chapter) || !Number.isInteger(verse)) {
    return Response.json({ error: "Unknown verse." }, { status: 400 });
  }
  return Response.json(await exposureFor(anonId, book, chapter, verse));
}
