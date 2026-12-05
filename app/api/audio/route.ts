import { connection } from "next/server";
import { signAudio } from "@/lib/s3";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const fileset = url.searchParams.get("fileset") ?? "";
  const file = url.searchParams.get("file") ?? "";
  try {
    const signed = await signAudio(fileset, file);
    if (!signed) return Response.json({ error: "Unknown audio." }, { status: 404 });
    return Response.json({ url: signed }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "Audio is unavailable." }, { status: 500 });
  }
}
