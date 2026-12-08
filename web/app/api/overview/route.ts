export async function GET(request: Request) {
  const query = new URL(request.url).search;
  try {
    const result = await fetch(
      (process.env.API_URL || "http://127.0.0.1:8000") + "/overview" + query,
      { cache: "no-store", signal: AbortSignal.timeout(5000) },
    );
    return Response.json(await result.json(), { status: result.status });
  } catch {
    return Response.json({ error: "Ledger unavailable" }, { status: 503 });
  }
}
