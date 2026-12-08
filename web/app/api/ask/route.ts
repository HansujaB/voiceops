export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 415 });
  try {
    const result = await fetch(
      (process.env.API_URL || "http://127.0.0.1:8000") + "/ask",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: await request.text(),
        cache: "no-store",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(65000)]),
      },
    );
    return new Response(result.body, {
      status: result.status,
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
