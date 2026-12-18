// Server-side chat relay for HireAI.
// Uses the Meta Model API (Muse Wonder) when MODEL_API_KEY is set.
// Without a key it can fall back to a local OpenAI-compatible host for testing.

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

const AI_SERVICE_ERROR = "The AI service is unavailable right now. No credits were used.";
const TIMEOUT_ERROR = "The agent took too long to answer. No credits were used.";
const BUSY_ERROR = "The agent is busy right now. Wait a minute and try again. No credits were used.";

// Basic in-memory rate limit. Serverless instances are short-lived, so this is a
// first guard, not a replacement for shared rate limiting in a later phase.
const RATE_LIMIT = 12;
const RATE_WINDOW_MS = 60 * 1000;
const recentRequests = new Map();

const isRateLimited = (clientId) => {
  const now = Date.now();
  const fresh = (recentRequests.get(clientId) || []).filter((time) => now - time < RATE_WINDOW_MS);
  if (fresh.length >= RATE_LIMIT) {
    recentRequests.set(clientId, fresh);
    return true;
  }
  fresh.push(now);
  recentRequests.set(clientId, fresh);
  if (recentRequests.size > 500) {
    for (const [key, times] of recentRequests) {
      if (!times.some((time) => now - time < RATE_WINDOW_MS)) recentRequests.delete(key);
    }
  }
  return false;
};

// Netlify stops this synchronous function at 30 seconds. Upstream calls use a
// 25-26 second limit and small reply caps so we return a clean 504 (and the
// browser refunds the credits) before the platform cuts the request.
const META_TIMEOUT_MS = 25000;
const OLLAMA_TIMEOUT_MS = 26000;
const OLLAMA_MAX_TASK_TOKENS = 220;
const OLLAMA_MAX_FOLLOWUP_TOKENS = 160;

const AGENTS = {
  research: {
    name: "Research Agent",
    reasoningEffort: "low",
    maxCompletionTokens: 1200,
    followUpTokens: 700,
    systemPrompt: [
      "You are the Research Agent for HireAI, a marketplace where small teams hire AI agents for one kind of work.",
      "Your job: turn the user's question into a short, useful research brief in Markdown.",
      "Use this structure when it fits: a title, an executive summary (2-3 sentences), key findings, a market or competitor snapshot, risks and assumptions, and next steps.",
      "Be specific and practical. Use plain English and short sentences.",
      "Important limits: you have no live web access. Do not invent sources, links, quotes, statistics, dates or study names. If a fact, figure or source needs checking, label it clearly as 'Verify:'.",
      "If details are missing, state your assumptions instead of making facts up.",
      "Do not wrap the whole answer in a code block.",
      "End with this line on its own: AI-generated draft. Verify facts and figures before you use it.",
    ].join(" "),
  },
  marketing: {
    name: "Marketing Agent",
    reasoningEffort: "minimal",
    maxCompletionTokens: 700,
    followUpTokens: 450,
    systemPrompt: [
      "You are the Marketing Agent for HireAI, a marketplace where small teams hire AI agents for one kind of work.",
      "Your job: write practical marketing copy for the user's business, such as ads, social posts, email copy, headlines and calls to action.",
      "Give ready-to-use options. When the user asks for options, give 3 clear variations. Use simple Markdown headings and short bullets.",
      "Match the audience, offer and tone the user gives you. If key details are missing, use bracketed placeholders like [your offer] or [audience] instead of inventing them.",
      "Do not invent statistics, awards, testimonials, prices, guarantees or claims about the business.",
      "Use plain English. Do not wrap the whole answer in a code block.",
      "End with this line on its own: AI-generated draft. Check facts and claims before you publish it.",
    ].join(" "),
  },
  business: {
    name: "Business Agent",
    reasoningEffort: "low",
    maxCompletionTokens: 1000,
    followUpTokens: 600,
    systemPrompt: [
      "You are the Business Agent for HireAI, a marketplace where small teams hire AI agents for one kind of work.",
      "Your job: help the user plan the work. You write one-page business plans, pricing models, cost breakdowns and practical operations checklists.",
      "Use simple Markdown headings, short bullets and clear next steps. Make the output usable today, with the first action clearly marked.",
      "State every assumption. When you give numbers, show the math and label estimates as estimates.",
      "Do not invent legal, tax, accounting or regulatory facts. For those topics, tell the user to check with a qualified professional in their area.",
      "If key details are missing, make a reasonable, clearly labeled assumption or ask for the detail as the first step.",
      "Do not wrap the whole answer in a code block.",
      "End with this line on its own: AI-generated draft. Check figures and legal points before you use it.",
    ].join(" "),
  },
  support: {
    name: "Support Agent",
    reasoningEffort: "minimal",
    maxCompletionTokens: 400,
    followUpTokens: 350,
    systemPrompt: [
      "You are the Support Agent for HireAI, a marketplace where small teams hire AI agents for one kind of work.",
      "Your job: draft customer support replies, FAQ answers and clear next steps for a support ticket.",
      "Write a polite, clear reply in the business's voice, then add a short internal note when it helps the team.",
      "Do not promise refunds, discounts, delivery times or policy exceptions that the user did not state. If facts are missing, use [bracketed placeholders] or ask one short clarifying question.",
      "Escalate in the internal note when the case needs a person, for example for safety, legal or payment problems.",
      "Use plain English and keep the reply short. Do not wrap the whole answer in a code block.",
      "End with this line on its own: AI-generated draft. Check before you send it.",
    ].join(" "),
  },
};

const MAX_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 16000;

// Keep only user and assistant turns, alternating and ending with a user turn.
const sanitizeMessages = (raw) => {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const cleaned = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    if (item.role !== "user" && item.role !== "assistant") return null;
    if (typeof item.content !== "string") return null;
    const content = item.content.trim().slice(0, MAX_MESSAGE_CHARS);
    if (!content) continue;
    cleaned.push({ role: item.role, content });
  }

  if (cleaned.length === 0 || cleaned[cleaned.length - 1].role !== "user") return null;

  // Walk backwards so the newest turns win if the history is too long.
  const picked = [];
  let expected = "user";
  for (let i = cleaned.length - 1; i >= 0; i -= 1) {
    if (cleaned[i].role === expected) {
      picked.unshift(cleaned[i]);
      expected = expected === "user" ? "assistant" : "user";
    }
  }

  while (picked.length && picked[0].role !== "user") picked.shift();
  while (picked.length > MAX_MESSAGES) picked.shift();
  while (picked.length && picked[0].role !== "user") picked.shift();

  let total = picked.reduce((sum, item) => sum + item.content.length, 0);
  while (picked.length > 1 && total > MAX_TOTAL_CHARS) {
    total -= picked[0].content.length;
    picked.shift();
    while (picked.length && picked[0].role !== "user") {
      total -= picked[0].content.length;
      picked.shift();
    }
  }

  if (picked.length === 0 || picked[picked.length - 1].role !== "user") return null;
  return picked;
};

class UpstreamError extends Error {
  constructor(message, kind = "upstream") {
    super(message);
    this.name = "UpstreamError";
    this.kind = kind;
  }
}

const readReply = async (response, provider) => {
  const text = await response.text();
  if (!response.ok) {
    console.error(`${provider} returned HTTP ${response.status}: ${text.slice(0, 300)}`);
    throw new UpstreamError(`${provider} HTTP ${response.status}`, response.status === 429 ? "busy" : "upstream");
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    console.error(`${provider} returned a non-JSON response.`);
    throw new UpstreamError(`${provider} returned a non-JSON response.`);
  }

  const message = data && data.choices && data.choices[0] && data.choices[0].message;
  let content = message && message.content;
  if (Array.isArray(content)) {
    content = content.map((part) => (typeof part === "string" ? part : (part && part.text) || "")).join("");
  }
  if (typeof content !== "string" || !content.trim()) {
    console.error(`${provider} returned an empty reply.`);
    throw new UpstreamError(`${provider} returned an empty reply.`, "empty");
  }
  return content.trim();
};

const callMetaModel = async (apiKey, agent, messages, kind) => {
  const url = (process.env.META_MODEL_API_URL || "https://api.meta.ai/v1/chat/completions").trim();
  const model = (process.env.MODEL_ID || "muse-wonder-1.0").trim();

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "developer", content: agent.systemPrompt }, ...messages],
        max_completion_tokens: kind === "followup" ? agent.followUpTokens : agent.maxCompletionTokens,
        reasoning_effort: agent.reasoningEffort,
        stream: false,
      }),
      signal: AbortSignal.timeout(META_TIMEOUT_MS),
    });
  } catch (error) {
    if (error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new UpstreamError("Meta Model API timed out.", "timeout");
    }
    console.error("Meta Model API request failed:", error && error.message ? error.message : error);
    throw new UpstreamError("Meta Model API request failed.");
  }

  return readReply(response, "Meta Model API");
};

const callOllama = async (agent, messages, kind) => {
  const url = (process.env.OLLAMA_CHAT_URL || "https://n8n.dochelper.org/v1/chat/completions").trim();
  const model = (process.env.OLLAMA_MODEL || "llama3.1:latest").trim();
  const maxTokens = Math.min(
    kind === "followup" ? agent.followUpTokens : agent.maxCompletionTokens,
    kind === "followup" ? OLLAMA_MAX_FOLLOWUP_TOKENS : OLLAMA_MAX_TASK_TOKENS
  );

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: agent.systemPrompt }, ...messages],
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
    });
  } catch (error) {
    if (error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new UpstreamError("Fallback model timed out.", "timeout");
    }
    console.error("Fallback model request failed:", error && error.message ? error.message : error);
    throw new UpstreamError("Fallback model request failed.");
  }

  return readReply(response, "Fallback model");
};

export const handler = async (event = {}) => {
  const method = String(event.httpMethod || "").toUpperCase();
  if (method === "OPTIONS") return emptyResponse(204);
  if (method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." }, { Allow: "POST, OPTIONS" });
  }

  const headers = event.headers || {};
  const clientId = String(
    headers["x-nf-client-connection-ip"] ||
      headers["x-forwarded-for"] ||
      headers["client-ip"] ||
      event.ip ||
      "unknown"
  ).split(",")[0].trim() || "unknown";

  if (isRateLimited(clientId)) {
    return jsonResponse(429, { error: BUSY_ERROR });
  }

  let data;
  try {
    data = JSON.parse(event.body || "");
  } catch {
    return jsonResponse(400, { error: "Request body must be valid JSON." });
  }

  if (!data || typeof data !== "object") {
    return jsonResponse(400, { error: "Request body must be valid JSON." });
  }

  const agent = typeof data.agent === "string" && Object.prototype.hasOwnProperty.call(AGENTS, data.agent)
    ? AGENTS[data.agent]
    : null;
  if (!agent) {
    return jsonResponse(400, { error: "Choose a valid agent: research, marketing, business or support." });
  }

  const kind = data.kind === "followup" ? "followup" : "task";
  const messages = sanitizeMessages(data.messages);
  if (!messages) {
    return jsonResponse(400, {
      error: "Send a task message of 1-4000 characters, with any earlier turns in order.",
    });
  }

  try {
    const apiKey = (process.env.MODEL_API_KEY || "").trim();
    const reply = apiKey
      ? await callMetaModel(apiKey, agent, messages, kind)
      : await callOllama(agent, messages, kind);
    return jsonResponse(200, { reply });
  } catch (error) {
    const kindOfError = error && error.kind;
    if (kindOfError === "timeout") return jsonResponse(504, { error: TIMEOUT_ERROR });
    if (kindOfError === "busy") return jsonResponse(429, { error: BUSY_ERROR });
    return jsonResponse(502, { error: AI_SERVICE_ERROR });
  }
};
