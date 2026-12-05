import { connection } from "next/server";
import { openAudio } from "@/lib/s3";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const fileset = url.searchParams.get("fileset") ?? "";
  const file = url.searchParams.get("file") ?? "";
  try {
    const audio = await openAudio(fileset, file);
    if (!audio) return new Response("Unknown audio.", { status: 404 });
    const headers = new Headers({
      "content-type": "audio/mpeg",
      "cache-control": "private, max-age=86400",
    });
    if (audio.contentLength) headers.set("content-length", String(audio.contentLength));
    return new Response(audio.stream, { headers });
  } catch {
    return new Response("Audio is unavailable.", { status: 500 });
  }
}
