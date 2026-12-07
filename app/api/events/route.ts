import { connection } from "next/server";
import { currentActor, deviceRequired } from "@/lib/actor";
import { isTranslationId } from "@/lib/bible";
import { parseConfiguration } from "@/lib/configuration";
import { insertEvents, type PlaybackEventInput } from "@/lib/db";

export async function POST(request: Request) {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  const body = (await request.json().catch(() => null)) as { events?: unknown[] } | null;
  if (!body?.events || !Array.isArray(body.events) || body.events.length === 0 || body.events.length > 40) {
    return Response.json({ error: "Invalid events." }, { status: 400 });
  }
  const events: PlaybackEventInput[] = [];
  for (const item of body.events) {
    if (!item || typeof item !== "object") return Response.json({ error: "Invalid events." }, { status: 400 });
    const event = item as PlaybackEventInput;
    const configuration = parseConfiguration(event.configuration);
    if (!configuration) return Response.json({ error: "Invalid events." }, { status: 400 });
    if (!isTranslationId(event.translation)) return Response.json({ error: "Invalid events." }, { status: 400 });
    if (!Number.isInteger(event.chapter) || !Number.isInteger(event.verse)) {
      return Response.json({ error: "Invalid events." }, { status: 400 });
    }
    const heardSeconds = Number(event.heardSeconds);
    const verseDuration = Number(event.verseDuration);
    if (!Number.isFinite(heardSeconds) || !Number.isFinite(verseDuration) || verseDuration <= 0) {
      return Response.json({ error: "Invalid events." }, { status: 400 });
    }
    events.push({
      book: String(event.book),
      chapter: event.chapter,
      verse: event.verse,
      translation: event.translation,
      configuration,
      heardSeconds: Math.min(heardSeconds, verseDuration, 600),
      verseDuration: Math.min(verseDuration, 600),
      completed: Boolean(event.completed),
    });
  }
  await insertEvents(actor, events);
  return Response.json({ ok: true });
}
