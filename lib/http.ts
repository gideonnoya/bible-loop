const ANON_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function readAnonId(request: Request) {
  const url = new URL(request.url);
  const id = request.headers.get("x-anon-id") || url.searchParams.get("anonId");
  if (!id || !ANON_ID.test(id)) return null;
  return id;
}

export function anonRequired() {
  return Response.json({ error: "Missing anonymous id." }, { status: 400 });
}
