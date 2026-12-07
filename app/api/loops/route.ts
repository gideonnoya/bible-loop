import { connection } from "next/server";
import { currentActor, deviceRequired } from "@/lib/actor";
import type { VerseRef } from "@/lib/bible";
import { parseConfiguration } from "@/lib/configuration";
import { insertFinish, listLoops, loopStats, saveLoop, setLoopFavorite, touchLastListened } from "@/lib/db";

export async function GET(request: Request) {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  if (key) return Response.json(await loopStats(actor, key));
  return Response.json(await listLoops(actor));
}

export async function POST(request: Request) {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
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
    await insertFinish(actor, configuration);
    return Response.json({ ok: true });
  }
  if (body.action === "last") {
    const verse = body.verse && body.verse.book ? body.verse : null;
    await touchLastListened(actor, configuration, verse);
    return Response.json({ ok: true });
  }
  if (body.action === "save") {
    const name = body.name?.trim() ?? "";
    if (!name || name.length > 80) return Response.json({ error: "A name is required." }, { status: 400 });
    const saved = await saveLoop(actor, name, configuration, Boolean(body.favorite));
    return Response.json(saved);
  }
  if (body.action === "favorite") {
    const favorite = Boolean(body.favorite);
    const name = body.name?.trim() ?? "";
    if (favorite && (!name || name.length > 80)) return Response.json({ error: "A name is required." }, { status: 400 });
    const saved = await setLoopFavorite(actor, name, configuration, favorite);
    return Response.json(saved);
  }
  return Response.json({ error: "Invalid loop." }, { status: 400 });
}
