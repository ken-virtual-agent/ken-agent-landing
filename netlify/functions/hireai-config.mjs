// Public backend config for the HireAI board and account pages.
// Returns only the Supabase project URL and the public (publishable/anon) key.
// The service role key is never returned here.

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

const jsonResponse = (statusCode, body, extraHeaders = {}) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...CORS_HEADERS,
    ...extraHeaders,
  },
  body: JSON.stringify(body),
});

const emptyResponse = (statusCode) => ({
  statusCode,
  headers: { "Cache-Control": "no-store", ...CORS_HEADERS },
  body: "",
});

export const handler = async (event = {}) => {
  const method = String(event.httpMethod || "").toUpperCase();
  if (method === "OPTIONS") return emptyResponse(204);
  if (method !== "GET") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "GET, OPTIONS" });
  }

  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anonKey = (process.env.SUPABASE_ANON_KEY || "").trim();
  if (!url || !anonKey) {
    return jsonResponse(503, { error: "The account backend is not connected yet." });
  }

  return jsonResponse(200, { url, anonKey });
};
