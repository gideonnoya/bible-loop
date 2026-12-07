import { connection } from "next/server";
import { currentActor, deviceRequired } from "@/lib/actor";
import { DEFAULT_APP_COLOR, DEFAULT_COLORS, PAPER, parseColorSettings, parseHex } from "@/lib/color";
import { readSettings, writeSettings } from "@/lib/db";

function normalizeHex(value: string) {
  const parsed = parseHex(value);
  if (!parsed) return null;
  const raw = value.trim().toLowerCase();
  return raw.startsWith("#") ? raw : `#${raw}`;
}

function defaults() {
  return { saved: false, appColor: DEFAULT_APP_COLOR, paperColor: PAPER, colors: DEFAULT_COLORS };
}

export async function GET() {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  const row = await readSettings(actor);
  if (!row) return Response.json(defaults());
  const appColor = normalizeHex(row.appColor) ?? DEFAULT_APP_COLOR;
  const paperColor = normalizeHex(row.paperColor) ?? PAPER;
  return Response.json({ saved: true, appColor, paperColor, colors: parseColorSettings(row.colors) });
}

export async function POST(request: Request) {
  await connection();
  const actor = await currentActor();
  if (!actor) return deviceRequired();
  const body = (await request.json().catch(() => null)) as {
    appColor?: unknown;
    paperColor?: unknown;
    colors?: unknown;
  } | null;
  const appColor = typeof body?.appColor === "string" ? normalizeHex(body.appColor) : null;
  const paperColor = typeof body?.paperColor === "string" ? normalizeHex(body.paperColor) : null;
  if (!appColor || !paperColor) return Response.json({ error: "Invalid settings." }, { status: 400 });
  const colors = parseColorSettings(body?.colors);
  const saved = await writeSettings(actor, appColor, paperColor, colors);
  if (!saved) return Response.json(defaults());
  return Response.json({ saved: true, appColor, paperColor, colors });
}
