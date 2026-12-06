import { connection } from "next/server";
import { parseConfiguration } from "@/lib/configuration";
import { insertFinish, listLoops, loopStats, saveLoop, setLoopFavorite, touchLastListened } from "@/lib/db";
import { anonRequired, readAnonId } from "@/lib/http";
import type { VerseRef } from "@/lib/bible";

export async function GET(request: Request) {
  await connection();
  const anonId = readAnonId(request);
  if (!anonId) return anonRequired();
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  if (key) return Response.json(await loopStats(anonId, key));
  return Response.json(await listLoops(anonId));
}

export async function POST(request: Request) {
  await connection();
  const anonId = readAnonId(request);
  if (!anonId) return anonRequired();
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    configuration?: unknown;
    name?: string;
    favorite?: boolean;
    verse?: VerseRef | null;
  } | null;
  const configuration = parseConfiguration(body?.configuration);
  if (!body?.action || !configuration) return Response.json({ error: "Invalid loop." }, { status: 400 });
  if (body.action === "finish") {
    await insertFinish(anonId, configuration);
    return Response.json({ ok: true });
  }
  if (body.action === "last") {
    const verse = body.verse && body.verse.book ? body.verse : null;
    await touchLastListened(anonId, configuration, verse);
    return Response.json({ ok: true });
  }
  if (body.action === "save") {
    const name = body.name?.trim() ?? "";
    if (!name || name.length > 80) return Response.json({ error: "A name is required." }, { status: 400 });
    const saved = await saveLoop(anonId, name, configuration, Boolean(body.favorite));
    return Response.json(saved);
  }
  if (body.action === "favorite") {
    const favorite = Boolean(body.favorite);
    const name = body.name?.trim() ?? "";
    if (favorite && (!name || name.length > 80)) return Response.json({ error: "A name is required." }, { status: 400 });
    const saved = await setLoopFavorite(anonId, name, configuration, favorite);
    return Response.json(saved);
  }
  return Response.json({ error: "Invalid loop." }, { status: 400 });
}
