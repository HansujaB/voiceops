async function proxy(request: Request) {
  const url = new URL(request.url);
  if (
    request.method !== "GET" &&
    request.headers.get("origin") &&
    new URL(request.headers.get("origin")!).host !== request.headers.get("host")
  )
    return Response.json({ detail: "Origin rejected" }, { status: 403 });
  const headers = new Headers();
  for (const key of ["content-type", "cookie"])
    if (request.headers.has(key)) headers.set(key, request.headers.get(key)!);
  try {
    const response = await fetch(
      (process.env.API_URL || "http://127.0.0.1:8000") +
        url.pathname.slice(4) +
        url.search,
      {
        method: request.method,
        headers,
        body:
          request.method === "GET" ? undefined : await request.arrayBuffer(),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(90000)]),
      },
    );
    const out = new Headers({ "Cache-Control": "no-store" });
    for (const key of [
      "content-type",
      "content-disposition",
      "set-cookie",
      "retry-after",
    ])
      if (response.headers.has(key)) out.set(key, response.headers.get(key)!);
    return new Response(response.body, {
      status: response.status,
      headers: out,
    });
  } catch {
    return Response.json(
      { detail: "Service unavailable. Try again." },
      { status: 503 },
    );
  }
}
export { proxy as GET, proxy as POST, proxy as DELETE };
