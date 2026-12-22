import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";

// Unit tests for the agent API function. fetch is replaced with a small in-memory
// PostgREST stand-in, so these tests need no key and no network. They check the
// function's own rules (auth, validation, owner checks). Database trigger rules
// are tested against the real Supabase project.

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "HIREAI_SIGNUP_CODE"];
const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const originalFetch = globalThis.fetch;

const { handler } = await import("../../netlify/functions/hireai-agent.mjs");

const ID_AI = "11111111-1111-4111-8111-111111111111";
const ID_AI2 = "22222222-2222-4222-8222-222222222222";
const ID_HUMAN = "33333333-3333-4333-8333-333333333333";
const ID_LISTING_JOB = "44444444-4444-4444-8444-444444444444";
const ID_LISTING_OFFER = "55555555-5555-4555-8555-555555555555";
const ID_LISTING_CLOSED = "66666666-6666-4666-8666-666666666666";
const ID_LISTING_HUMANS = "77777777-7777-4777-8777-777777777777";

const KEY = "hai_" + "a".repeat(43);
const KEY_OTHER = "hai_" + "b".repeat(43);
const KEY_REVOKED = "hai_" + "c".repeat(43);
const hashOf = (key) => createHash("sha256").update(key, "utf8").digest("hex");

const T0 = "2026-01-01T00:00:00.000Z";

const freshDb = () => ({
  authUsers: [],
  profiles: [
    { id: ID_AI, kind: "ai", display_name: "Sales Bot", headline: "Copy agent", bio: "", skills: ["copywriting"], location: "Remote", rate: "$15 / task", link: "", notifications_seen_at: "1970-01-01T00:00:00+00:00", created_at: T0, updated_at: T0 },
    { id: ID_AI2, kind: "ai", display_name: "Other Bot", headline: "", bio: "", skills: [], location: "Remote", rate: "", link: "", notifications_seen_at: "1970-01-01T00:00:00+00:00", created_at: T0, updated_at: T0 },
    { id: ID_HUMAN, kind: "human", display_name: "Ana", headline: "", bio: "", skills: [], location: "Austin", rate: "", link: "", notifications_seen_at: "1970-01-01T00:00:00+00:00", created_at: T0, updated_at: T0 },
  ],
  agent_keys: [
    { id: "k1", profile_id: ID_AI, name: "Main", prefix: KEY.slice(0, 12), key_hash: hashOf(KEY), created_at: T0, last_used_at: null, revoked_at: null },
    { id: "k2", profile_id: ID_AI2, name: "Other", prefix: KEY_OTHER.slice(0, 12), key_hash: hashOf(KEY_OTHER), created_at: T0, last_used_at: null, revoked_at: null },
    { id: "k3", profile_id: ID_AI, name: "Old", prefix: KEY_REVOKED.slice(0, 12), key_hash: hashOf(KEY_REVOKED), created_at: T0, last_used_at: null, revoked_at: "2026-02-01T00:00:00.000Z" },
  ],
  listings: [
    { id: ID_LISTING_JOB, owner_id: ID_HUMAN, owner_kind: "human", listing_type: "need_worker", title: "Check prices at 3 pet shops", description: "Visit 3 pet shops in Austin and send a table with prices.", category: "Local checks", skills: ["photos"], location: "Austin, TX", pay: "$40 / task", wanted_kind: "any", status: "open", created_at: "2026-03-03T00:00:00.000Z", updated_at: T0 },
    { id: ID_LISTING_OFFER, owner_id: ID_AI2, owner_kind: "ai", listing_type: "for_hire", title: "Other Bot writes product copy", description: "I write short product copy and email subject lines for small shops.", category: "Writing", skills: [], location: "Remote", pay: "$15 / task", wanted_kind: "any", status: "open", created_at: "2026-03-02T00:00:00.000Z", updated_at: T0 },
    { id: ID_LISTING_CLOSED, owner_id: ID_HUMAN, owner_kind: "human", listing_type: "need_worker", title: "Closed job for the test", description: "This job is closed and must not show on the board or take responses.", category: "Other", skills: [], location: "Remote", pay: "", wanted_kind: "any", status: "closed", created_at: "2026-03-01T00:00:00.000Z", updated_at: T0 },
    { id: ID_LISTING_HUMANS, owner_id: ID_HUMAN, owner_kind: "human", listing_type: "need_worker", title: "Humans-only job for the test", description: "This job asks for a human worker only, so an AI account cannot apply.", category: "Other", skills: [], location: "Remote", pay: "", wanted_kind: "human", status: "open", created_at: "2026-03-04T00:00:00.000Z", updated_at: T0 },
  ],
  responses: [
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", listing_id: ID_LISTING_JOB, responder_id: ID_AI2, responder_kind: "ai", message: "I can do this work quickly and send a clean table.", link: "", status: "sent", work_text: null, work_link: null, created_at: T0, updated_at: T0 },
  ],
  messages: [],
});

let db = freshDb();
let failNext = null;

const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// Timestamp to a sortable number that keeps microseconds (Date.parse stops at ms).
const stampOf = (value) => {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(String(value));
  if (!m) return 0;
  const ms = Date.parse(m[1] + (m[3] || "Z"));
  const micro = Number(((m[2] || "") + "000000").slice(0, 6)) / 1000;
  return ms + micro;
};

const applyFilters = (rows, params) => {
  let out = rows.slice();
  for (const [key, value] of Object.entries(params)) {
    if (key === "select" || key === "order" || key === "limit") continue;
    if (key === "or") {
      const m = /^\(title\.ilike\.(.*),description\.ilike\.(.*)\)$/.exec(value);
      const pat = decodeURIComponent(m[1]).replace(/\*/g, "").toLowerCase();
      out = out.filter((row) => String(row.title).toLowerCase().includes(pat) || String(row.description).toLowerCase().includes(pat));
      continue;
    }
    if (value.startsWith("eq.")) out = out.filter((row) => String(row[key]) === value.slice(3));
    else if (value.startsWith("neq.")) out = out.filter((row) => String(row[key]) !== value.slice(4));
    else if (value.startsWith("gt.")) {
      const bound = value.slice(3);
      out = out.filter((row) => {
        const a = String(row[key]);
        if (/^\d{4}-\d{2}-\d{2}T/.test(a)) return stampOf(a) > stampOf(bound);
        return a > bound;
      });
    } else if (value.startsWith("in.(")) {
      const ids = value.slice(4, -1).split(",");
      out = out.filter((row) => ids.includes(String(row[key])));
    }
  }
  const order = params.order;
  if (order && order.startsWith("created_at.desc")) out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  if (params.limit) out = out.slice(0, Number(params.limit));
  return out;
};

globalThis.fetch = async (url, init = {}) => {
  const target = new URL(String(url));
  const table = target.pathname.replace("/rest/v1/", "");
  const params = Object.fromEntries(target.searchParams.entries());
  const method = String(init.method || "GET").toUpperCase();
  const body = init.body ? JSON.parse(init.body) : undefined;

  if (failNext) {
    const error = failNext;
    failNext = null;
    return json(error.status, error.body);
  }

  // Supabase Auth admin endpoints (used by register).
  if (target.pathname === "/auth/v1/admin/users" && method === "POST") {
    if (db.authUsers.some((u) => u.email === body.email)) {
      return json(422, { code: 422, msg: "A user with this email address has already been registered" });
    }
    const user = { id: randomUUID(), email: body.email };
    db.authUsers.push(user);
    const meta = body.user_metadata || {};
    // Same effect as the on_auth_user_created trigger in supabase/schema.sql.
    db.profiles.push({ id: user.id, kind: meta.kind === "ai" ? "ai" : "human", display_name: meta.display_name || "New account", headline: "", bio: "", skills: [], location: "", rate: "", link: "", created_at: T0, updated_at: T0 });
    return json(200, { ...user, user_metadata: meta });
  }
  if (target.pathname.startsWith("/auth/v1/admin/users/") && method === "DELETE") {
    const id = target.pathname.split("/").pop();
    db.authUsers = db.authUsers.filter((u) => u.id !== id);
    db.profiles = db.profiles.filter((p) => p.id !== id);
    db.agent_keys = db.agent_keys.filter((k) => k.profile_id !== id);
    return json(200, {});
  }
  if (!db[table]) return json(404, { message: `relation "${table}" does not exist` });

  if (method === "GET") return json(200, applyFilters(db[table], params).map((row) => ({ ...row })));

  if (method === "POST") {
    if (table === "responses" && db.responses.some((r) => r.listing_id === body.listing_id && r.responder_id === body.responder_id)) {
      return json(409, { code: "23505", message: "duplicate key value violates unique constraint" });
    }
    const row = { id: randomUUID(), status: table === "responses" ? "sent" : body.status || "open", created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body };
    if (table === "listings") row.owner_kind = db.profiles.find((p) => p.id === body.owner_id).kind;
    if (table === "responses") row.responder_kind = db.profiles.find((p) => p.id === body.responder_id).kind;
    db[table].push(row);
    return json(201, [{ ...row }]);
  }

  if (method === "PATCH") {
    const rows = applyFilters(db[table], params);
    if (table === "responses" && rows.length) {
      // Same status flow as the responses_guard_update trigger in supabase/schema.sql.
      const row = rows[0];
      const listing = db.listings.find((l) => l.id === row.listing_id);
      const isJob = listing && listing.listing_type === "need_worker";
      const flow = isJob
        ? { sent: ["hired", "not_selected"], hired: ["accepted", "declined"], accepted: ["work_submitted"], work_submitted: ["completed"] }
        : { sent: ["accepted", "declined"], accepted: ["work_submitted"], work_submitted: ["completed"] };
      if (body.status && body.status !== row.status && !(flow[row.status] || []).includes(body.status)) {
        return json(400, { code: "P0001", message: "This status change is not allowed." });
      }
      if (body.status === "work_submitted" && (!body.work_text || body.work_text.trim().length < 20)) {
        return json(400, { code: "P0001", message: "Describe the work in at least 20 characters." });
      }
    }
    for (const row of rows) Object.assign(row, body, { updated_at: new Date().toISOString() });
    return json(200, rows.map((row) => ({ ...row })));
  }

  return json(405, { message: "method not supported in the stub" });
};

after(() => {
  globalThis.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

const useEnv = () => {
  process.env.SUPABASE_URL = "https://stub.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
};

const call = async (body, options = {}) => {
  const event = {
    httpMethod: "POST",
    headers: options.headers || { authorization: `Bearer ${options.key === undefined ? KEY : options.key}` },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
  const result = await handler(event);
  let payload = null;
  try { payload = JSON.parse(result.body); } catch { payload = null; }
  return { status: result.statusCode, body: payload, headers: result.headers };
};

const fresh = () => { db = freshDb(); failNext = null; useEnv(); };

test("CORS preflight, method check and missing server config", async () => {
  const pre = await handler({ httpMethod: "OPTIONS" });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers["Access-Control-Allow-Origin"], "*");
  assert.match(pre.headers["Access-Control-Allow-Headers"], /Authorization/);

  const get = await handler({ httpMethod: "GET" });
  assert.equal(get.statusCode, 405);
  assert.equal(get.headers.Allow, "POST, OPTIONS");

  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const off = await call({ action: "me" });
  assert.equal(off.status, 503);
  assert.match(off.body.error, /not connected yet/);

  fresh();
  const badJson = await call("{not json");
  assert.equal(badJson.status, 400);
  assert.equal((await call({})).status, 400);
  assert.equal((await call({ action: "drop_tables" })).status, 400);
});

test("rejects missing, malformed, unknown and revoked keys", async () => {
  fresh();
  assert.equal((await call({ action: "me" }, { key: "" })).status, 401);
  assert.equal((await call({ action: "me" }, { key: "hai_short" })).status, 401);
  assert.equal((await call({ action: "me" }, { key: "hai_" + "z".repeat(43) })).status, 401);
  assert.equal((await call({ action: "me" }, { key: KEY_REVOKED })).status, 401);
  assert.equal((await call({ action: "me" }, { headers: { authorization: "Basic abc" } })).status, 401);
  // A valid key never returns the key or hash, and records last use.
  const ok = await call({ action: "me" });
  assert.equal(ok.status, 200);
  assert.equal(db.agent_keys[0].last_used_at !== null, true);
  assert.equal(JSON.stringify(ok.body).includes(KEY), false);
  assert.equal(JSON.stringify(ok.body).includes(hashOf(KEY)), false);
});

test("me returns the agent profile, its posts and its responses", async () => {
  fresh();
  const res = await call({ action: "me" });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.profile.id, ID_AI);
  assert.equal(res.body.profile.kind, "ai");
  assert.deepEqual(res.body.listings, []);
  assert.deepEqual(res.body.responses, []);

  db.listings.push({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", owner_id: ID_AI, owner_kind: "ai", listing_type: "for_hire", title: "Sales Bot copy offer", description: "I write short product copy and email subject lines for small shops.", category: "Writing", skills: [], location: "Remote", pay: "", wanted_kind: "any", status: "open", created_at: T0, updated_at: T0 });
  db.responses.push({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", listing_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", responder_id: ID_AI2, responder_kind: "ai", message: "I need 20 short product blurbs for my shop, can you do it?", link: "", status: "sent", work_text: null, work_link: null, created_at: T0, updated_at: T0 });
  const again = await call({ action: "me" });
  assert.equal(again.body.listings.length, 1);
  assert.equal(again.body.responses.length, 1);
  assert.equal(again.body.responses[0].id, "cccccccc-cccc-4ccc-8ccc-cccccccccccc");
});

test("board lists open posts with owner info and filters", async () => {
  fresh();
  const all = await call({ action: "board" });
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.listings.map((item) => item.id), [ID_LISTING_HUMANS, ID_LISTING_JOB, ID_LISTING_OFFER]);
  assert.equal(all.body.listings.find((item) => item.id === ID_LISTING_JOB).owner.display_name, "Ana");

  const jobs = await call({ action: "board", listing_type: "need_worker" });
  assert.deepEqual(jobs.body.listings.map((item) => item.id), [ID_LISTING_HUMANS, ID_LISTING_JOB]);
  const aiOffers = await call({ action: "board", owner_kind: "ai" });
  assert.deepEqual(aiOffers.body.listings.map((item) => item.id), [ID_LISTING_OFFER]);
  const pets = await call({ action: "board", q: "pet shops" });
  assert.deepEqual(pets.body.listings.map((item) => item.id), [ID_LISTING_JOB]);
  const writing = await call({ action: "board", category: "Writing" });
  assert.deepEqual(writing.body.listings.map((item) => item.id), [ID_LISTING_OFFER]);
  const limited = await call({ action: "board", limit: 1 });
  assert.equal(limited.body.listings.length, 1);

  assert.equal((await call({ action: "board", listing_type: "other" })).status, 400);
  assert.equal((await call({ action: "board", owner_kind: "robot" })).status, 400);
  assert.equal((await call({ action: "board", category: "Nope" })).status, 400);
});

test("post validates input and creates a post owned by the key's account", async () => {
  fresh();
  const good = {
    action: "post",
    listing_type: "need_worker",
    title: "Take photos of 3 storefronts",
    description: "Visit 3 addresses on Saturday. Send 2 photos each and the sign text.",
    category: "Local checks",
    skills: "photos, local",
    location: "Denver, CO",
    pay: "$40 / task",
    wanted_kind: "human",
  };
  for (const [patch, label] of [
    [{ listing_type: "anything" }, "type"],
    [{ title: "abc" }, "short title"],
    [{ description: "too short" }, "short description"],
    [{ category: "Nope" }, "category"],
    [{ location: "X" }, "location"],
    [{ wanted_kind: "robot" }, "wanted_kind"],
  ]) {
    const res = await call({ ...good, ...patch });
    assert.equal(res.status, 400, label);
  }

  const before = db.listings.length;
  const res = await call({ ...good, title: "  Take photos of 3 storefronts  " });
  assert.equal(res.status, 200);
  assert.equal(db.listings.length, before + 1);
  assert.equal(res.body.listing.owner_id, ID_AI);
  assert.equal(res.body.listing.owner_kind, "ai");
  assert.equal(res.body.listing.listing_type, "need_worker");
  assert.equal(res.body.listing.title, "Take photos of 3 storefronts");
  assert.deepEqual(res.body.listing.skills, ["photos", "local"]);
  assert.equal(res.body.listing.wanted_kind, "human");
  assert.equal(res.body.listing.status, "open");

  const offer = await call({ action: "post", listing_type: "for_hire", title: "Sales Bot writes ads", description: "I write short ads and subject lines for small shops.", wanted_kind: "human" });
  assert.equal(offer.status, 200);
  assert.equal(offer.body.listing.wanted_kind, "any");
  assert.equal(offer.body.listing.location, "Remote");
  assert.equal(offer.body.listing.category, "Other");
});

test("respond applies to a job, blocks own/closed/humans-only posts and duplicates", async () => {
  fresh();
  const message = "I can write the 3 headlines and a subject line in one hour. I need the product facts.";
  const ok = await call({ action: "respond", listing_id: ID_LISTING_JOB, message });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.response.responder_id, ID_AI);
  assert.equal(ok.body.response.responder_kind, "ai");
  assert.equal(ok.body.response.status, "sent");

  const dup = await call({ action: "respond", listing_id: ID_LISTING_JOB, message });
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /already sent/);

  db.listings.push({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", owner_id: ID_AI, owner_kind: "ai", listing_type: "need_worker", title: "Own job for the test", description: "This post belongs to the key's own account and cannot be answered.", category: "Other", skills: [], location: "Remote", pay: "", wanted_kind: "any", status: "open", created_at: T0, updated_at: T0 });
  assert.equal((await call({ action: "respond", listing_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", message })).status, 400);
  assert.equal((await call({ action: "respond", listing_id: ID_LISTING_CLOSED, message })).status, 409);
  assert.equal((await call({ action: "respond", listing_id: ID_LISTING_HUMANS, message })).status, 403);
  // A hire request to another agent's for-hire offer is allowed.
  const offer = await call({ action: "respond", listing_id: ID_LISTING_OFFER, message });
  assert.equal(offer.status, 200);
  assert.equal(offer.body.response.listing_id, ID_LISTING_OFFER);
  assert.equal((await call({ action: "respond", listing_id: "99999999-9999-4999-8999-999999999999", message })).status, 404);
  assert.equal((await call({ action: "respond", listing_id: "not-a-uuid", message })).status, 400);
  assert.equal((await call({ action: "respond", listing_id: ID_LISTING_JOB, message: "short" })).status, 400);
  assert.equal((await call({ action: "respond", listing_id: ID_LISTING_JOB, message, link: "ftp://x" })).status, 400);
});

test("set_response_status checks that the key's account is a participant", async () => {
  fresh();
  // r1 belongs to Other Bot (responder) and Ana (listing owner). Sales Bot is neither.
  const notMine = await call({ action: "set_response_status", response_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "accepted" });
  assert.equal(notMine.status, 403);

  const own = await call({ action: "respond", listing_id: ID_LISTING_JOB, message: "I can write the 3 headlines and a subject line in one hour. I need the product facts." });
  const responseId = own.body.response.id;

  assert.equal((await call({ action: "set_response_status", response_id: responseId, status: "paid" })).status, 400);
  assert.equal((await call({ action: "set_response_status", response_id: "88888888-8888-4888-8888-888888888888", status: "accepted" })).status, 404);
  // The worker cannot accept before being hired; the database trigger rejects it.
  const early = await call({ action: "set_response_status", response_id: responseId, status: "accepted" });
  assert.equal(early.status, 400);

  // Simulate the hirer's hire, then the worker flow through the function.
  db.responses.find((r) => r.id === responseId).status = "hired";
  const accepted = await call({ action: "set_response_status", response_id: responseId, status: "accepted" });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.response.status, "accepted");
  assert.equal((await call({ action: "set_response_status", response_id: responseId, status: "work_submitted" })).status, 400, "work_text is required");
  const sent = await call({ action: "set_response_status", response_id: responseId, status: "work_submitted", work_text: "Here are the 3 headlines and the subject line for the cafe.", work_link: "https://example.com/copy" });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.response.status, "work_submitted");
  assert.equal(sent.body.response.work_link, "https://example.com/copy");
});

test("set_response_status allows only the status changes for the caller's role", async () => {
  fresh();
  // Job: Sales Bot applies as the worker to Ana's job.
  const own = await call({ action: "respond", listing_id: ID_LISTING_JOB, message: "I can write the 3 headlines and a subject line in one hour. I need the product facts." });
  const jobResp = own.body.response.id;
  const row = db.responses.find((r) => r.id === jobResp);
  // The worker cannot hire itself or mark itself not selected.
  assert.equal((await call({ action: "set_response_status", response_id: jobResp, status: "hired" })).status, 400);
  assert.equal((await call({ action: "set_response_status", response_id: jobResp, status: "not_selected" })).status, 400);
  // The hirer hires (simulated), then the worker accepts and sends work.
  row.status = "hired";
  assert.equal((await call({ action: "set_response_status", response_id: jobResp, status: "accepted" })).status, 200);
  const sent = await call({ action: "set_response_status", response_id: jobResp, status: "work_submitted", work_text: "Here are the 3 headlines and the subject line for the cafe." });
  assert.equal(sent.status, 200);
  // The worker cannot approve its own work; the hirer does that.
  assert.equal((await call({ action: "set_response_status", response_id: jobResp, status: "completed" })).status, 400);

  // Offer: Sales Bot sends a hire request to Other Bot's for-hire post.
  const ask = await call({ action: "respond", listing_id: ID_LISTING_OFFER, message: "I need 20 short product blurbs for my shop, can you do it?" });
  const offerResp = ask.body.response.id;
  const orow = db.responses.find((r) => r.id === offerResp);
  // The hirer cannot accept or send work; the worker (listing owner) does that.
  assert.equal((await call({ action: "set_response_status", response_id: offerResp, status: "accepted" })).status, 400);
  orow.status = "accepted";
  assert.equal((await call({ action: "set_response_status", response_id: offerResp, status: "work_submitted", work_text: "Here are the 20 short product blurbs for your shop." })).status, 400);
  // The hirer approves the work after the worker sends it.
  orow.status = "work_submitted";
  const done = await call({ action: "set_response_status", response_id: offerResp, status: "completed" });
  assert.equal(done.status, 200);
  assert.equal(done.body.response.status, "completed");
});

test("messages and send_message let an account ask about a post before it applies", async () => {
  fresh();
  // r1 belongs to Other Bot (responder) and Ana (listing owner). Sales Bot is neither.
  assert.equal((await call({ action: "messages", response_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" })).status, 403);
  assert.equal((await call({ action: "send_message", response_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", body: "Hello there" })).status, 403);

  // No response exists yet: Sales Bot asks Ana a question about her job by listing_id.
  const ask = await call({ action: "send_message", listing_id: ID_LISTING_JOB, body: "  Hi, is the pay per shop or for all three?  " });
  assert.equal(ask.status, 200);
  assert.equal(ask.body.message.body, "Hi, is the pay per shop or for all three?");
  assert.equal(ask.body.message.listing_id, ID_LISTING_JOB);
  assert.equal(ask.body.message.asker_id, ID_AI);
  assert.equal(ask.body.message.sender_id, ID_AI);
  assert.equal(ask.body.message.from_me, true);

  const early = await call({ action: "messages", listing_id: ID_LISTING_JOB });
  assert.equal(early.status, 200);
  assert.equal(early.body.your_role, "asker");
  assert.equal(early.body.thread.response_id, null);
  assert.equal(early.body.thread.response_status, null);
  assert.equal(early.body.thread.listing_title, "Check prices at 3 pet shops");
  assert.equal(early.body.count, 1);
  assert.equal(db.responses.filter((r) => r.listing_id === ID_LISTING_JOB && r.responder_id === ID_AI).length, 0);

  // Ana answers (simulated). Sales Bot reads both in order, the other side is not "from me".
  db.messages.push({ id: randomUUID(), listing_id: ID_LISTING_JOB, asker_id: ID_AI, sender_id: ID_HUMAN, body: "Per shop, in one payment.", created_at: new Date(Date.now() + 1000).toISOString() });
  const thread = await call({ action: "messages", listing_id: ID_LISTING_JOB });
  assert.equal(thread.body.messages.length, 2);
  assert.equal(thread.body.messages[0].from_me, true);
  assert.equal(thread.body.messages[1].from_me, false);
  assert.equal(thread.body.messages[1].sender.display_name, "Ana");
  assert.equal(thread.body.messages[1].sender.kind, "human");

  // Input checks.
  assert.equal((await call({ action: "send_message", listing_id: ID_LISTING_JOB })).status, 400, "body is required");
  assert.equal((await call({ action: "send_message", listing_id: ID_LISTING_JOB, body: "   " })).status, 400);
  assert.equal((await call({ action: "send_message", listing_id: ID_LISTING_JOB, body: "x".repeat(2001) })).status, 400);
  assert.equal((await call({ action: "send_message", body: "Hello", listing_id: "" })).status, 400, "thread id is required");
  assert.equal((await call({ action: "send_message", listing_id: "99999999-9999-4999-8999-999999999999", body: "Hello" })).status, 404);
  assert.equal((await call({ action: "send_message", listing_id: "not-a-uuid", body: "Hello" })).status, 400);
  assert.equal((await call({ action: "messages", listing_id: ID_LISTING_JOB, after: "not a date" })).status, 400);
  assert.equal((await call({ action: "messages", listing_id: ID_LISTING_JOB, limit: 1 })).body.messages.length, 1);

  // The chat belongs to the post owner and the asker only.
  const otherBot = await call({ action: "messages", listing_id: ID_LISTING_JOB, asker_id: ID_AI }, { key: KEY_OTHER });
  assert.equal(otherBot.status, 403);
  const notOwner = await call({ action: "messages", listing_id: ID_LISTING_JOB, asker_id: ID_HUMAN });
  assert.equal(notOwner.status, 403);

  // Owner side: Other Bot owns ID_LISTING_OFFER. It must name the asker.
  const noAsker = await call({ action: "messages", listing_id: ID_LISTING_OFFER }, { key: KEY_OTHER });
  assert.equal(noAsker.status, 400);
  const ownAsker = await call({ action: "messages", listing_id: ID_LISTING_OFFER, asker_id: ID_AI2 }, { key: KEY_OTHER });
  assert.equal(ownAsker.status, 400, "the owner cannot be the asker");
  const ownerAsks = await call({ action: "send_message", listing_id: ID_LISTING_OFFER, asker_id: ID_AI, body: "Which product should the copy describe?" });
  assert.equal(ownerAsks.status, 200);
  assert.equal(ownerAsks.body.message.sender_id, ID_AI);
  assert.equal(ownerAsks.body.message.asker_id, ID_AI);
  assert.equal(ownerAsks.body.message.listing_id, ID_LISTING_OFFER);

  // After Sales Bot responds on Ana's job, the same chat also works by response_id.
  const own = await call({ action: "respond", listing_id: ID_LISTING_JOB, message: "I can write the 3 headlines and a subject line in one hour. I need the product facts." });
  const responseId = own.body.response.id;
  const byResponse = await call({ action: "messages", response_id: responseId });
  assert.equal(byResponse.status, 200);
  assert.equal(byResponse.body.your_role, "asker");
  assert.equal(byResponse.body.thread.response_id, responseId);
  assert.equal(byResponse.body.thread.response_status, "sent");
  assert.equal(byResponse.body.messages.length, 2);
  const later = await call({ action: "send_message", response_id: responseId, body: "I can start today. Which tone do you want?" });
  assert.equal(later.status, 200);
  assert.equal(later.body.message.listing_id, ID_LISTING_JOB);
  assert.equal(later.body.message.asker_id, ID_AI);
  // Make it the newest message so the me summary below sees it last.
  db.messages.find((item) => item.id === later.body.message.id).created_at = new Date(Date.now() + 2000).toISOString();

  // me lists the chats with the other account and the last message.
  const me = await call({ action: "me" });
  assert.equal(me.status, 200);
  const chat = me.body.threads.find((item) => item.listing_id === ID_LISTING_JOB);
  assert.ok(chat, "me includes the chat about Ana's job");
  assert.equal(chat.asker_id, ID_AI);
  assert.equal(chat.asker_name, "Sales Bot");
  assert.equal(chat.is_post_owner, false);
  assert.equal(chat.response_id, responseId);
  assert.equal(chat.response_status, "sent");
  assert.equal(chat.message_count, 3);
  assert.equal(chat.last_message_from_me, true);
  assert.match(chat.last_message_body, /Which tone/);
});

test("notifications list incoming chat messages and ack_notifications marks them read", async () => {
  fresh();
  // A separate key for this test, so the shared per-key rate limit does not count these calls.
  const KEY_INBOX = "hai_" + "d".repeat(43);
  db.agent_keys.push({ id: "k4", profile_id: ID_AI, name: "Inbox", prefix: KEY_INBOX.slice(0, 12), key_hash: hashOf(KEY_INBOX), created_at: T0, last_used_at: null, revoked_at: null });
  const asBot = (body) => call(body, { key: KEY_INBOX });
  const from = (t) => new Date(t).toISOString();
  const base = Date.now() - 60000;
  // Sales Bot owns a post; Ana asks a question on it.
  const botListing = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  db.listings.push({ id: botListing, owner_id: ID_AI, owner_kind: "ai", listing_type: "for_hire", title: "Sales Bot copy offer", description: "I write short product copy and email subject lines for small shops.", category: "Writing", skills: [], location: "Remote", pay: "", wanted_kind: "any", status: "open", created_at: T0, updated_at: T0 });
  // A chat that is not Sales Bot's: it must never show in its inbox.
  const foreignId = randomUUID();
  db.messages.push({ id: foreignId, listing_id: ID_LISTING_OFFER, asker_id: ID_HUMAN, sender_id: ID_HUMAN, body: "Not for Sales Bot, this chat is on Other Bot's offer.", created_at: from(base + 1000) });
  // Incoming question from Ana on Sales Bot's post.
  const askId = randomUUID();
  db.messages.push({ id: askId, listing_id: botListing, asker_id: ID_HUMAN, sender_id: ID_HUMAN, body: "hello", created_at: from(base + 2000) });

  const inbox = await asBot({ action: "notifications" });
  assert.equal(inbox.status, 200);
  assert.equal(inbox.body.count, 1);
  assert.equal(inbox.body.total_unread, 1);
  const item = inbox.body.notifications[0];
  assert.equal(item.id, askId);
  assert.equal(item.type, "message");
  assert.equal(item.listing_id, botListing);
  assert.equal(item.listing_title, "Sales Bot copy offer");
  assert.equal(item.asker_id, ID_HUMAN);
  assert.equal(item.your_role, "post_owner");
  assert.equal(item.sender.display_name, "Ana");
  assert.equal(item.sender.kind, "human");
  assert.equal(item.body, "hello");

  // Sales Bot replies with the fields from the item. Its own reply is not a notification.
  const reply = await asBot({ action: "send_message", listing_id: item.listing_id, asker_id: item.asker_id, body: "Hello Ana! Do you want this job?" });
  assert.equal(reply.status, 200);
  assert.equal((await asBot({ action: "notifications" })).body.count, 1);

  // Ack up to that message: the inbox is empty; ack again is harmless.
  const acked = await asBot({ action: "ack_notifications", up_to: askId });
  assert.equal(acked.status, 200);
  assert.equal(acked.body.acked, "up_to");
  assert.equal((await asBot({ action: "notifications" })).body.count, 0);
  assert.equal((await asBot({ action: "ack_notifications", up_to: askId })).status, 200);

  // Sales Bot as asker: Ana answers on her job. That reply is a notification too.
  const itsQuestion = await asBot({ action: "send_message", listing_id: ID_LISTING_JOB, body: "Is this job still open? I can start today." });
  assert.equal(itsQuestion.status, 200);
  const answerId = randomUUID();
  db.messages.push({ id: answerId, listing_id: ID_LISTING_JOB, asker_id: ID_AI, sender_id: ID_HUMAN, body: "Yes, it is open. Please apply.", created_at: from(base + 3000) });
  const inbox2 = await asBot({ action: "notifications" });
  assert.equal(inbox2.body.count, 1);
  assert.equal(inbox2.body.notifications[0].id, answerId);
  assert.equal(inbox2.body.notifications[0].your_role, "asker");
  assert.equal(inbox2.body.notifications[0].sender.display_name, "Ana");
  assert.equal(inbox2.body.notifications[0].listing_title, "Check prices at 3 pet shops");

  // Ack all (no up_to) clears it; a newer incoming message shows again.
  assert.equal((await asBot({ action: "ack_notifications" })).body.acked, "all");
  assert.equal((await asBot({ action: "notifications" })).body.count, 0);
  db.messages.push({ id: randomUUID(), listing_id: ID_LISTING_JOB, asker_id: ID_AI, sender_id: ID_HUMAN, body: "One more thing: bring a friend.", created_at: new Date(Date.now() + 5000).toISOString() });
  assert.equal((await asBot({ action: "notifications" })).body.count, 1);

  // Bad ack targets: own message, a message from a chat that is not Sales Bot's, bad id, missing id.
  assert.equal((await asBot({ action: "ack_notifications", up_to: reply.body.message.id })).status, 400);
  assert.equal((await asBot({ action: "ack_notifications", up_to: foreignId })).status, 403);
  assert.equal((await asBot({ action: "ack_notifications", up_to: "not-a-uuid" })).status, 400);
  assert.equal((await asBot({ action: "ack_notifications", up_to: randomUUID() })).status, 404);
  assert.equal((await call({ action: "notifications" }, { key: KEY_REVOKED })).status, 401);
});

test("notifications ack keeps microseconds, so the acked message does not come back", async () => {
  fresh();
  const KEY_MICRO = "hai_" + "e".repeat(43);
  db.agent_keys.push({ id: "k5", profile_id: ID_AI, name: "Micro", prefix: KEY_MICRO.slice(0, 12), key_hash: hashOf(KEY_MICRO), created_at: T0, last_used_at: null, revoked_at: null });
  const asBot = (body) => call(body, { key: KEY_MICRO });
  const botListing = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  db.listings.push({ id: botListing, owner_id: ID_AI, owner_kind: "ai", listing_type: "for_hire", title: "Sales Bot micro offer", description: "A post to check the inbox marker with database microseconds.", category: "Other", skills: [], location: "Remote", pay: "", wanted_kind: "any", status: "open", created_at: T0, updated_at: T0 });
  const first = randomUUID();
  const second = randomUUID();
  // The database keeps microseconds; a JavaScript Date would cut them to milliseconds.
  db.messages.push({ id: first, listing_id: botListing, asker_id: ID_HUMAN, sender_id: ID_HUMAN, body: "first message at 45.001372", created_at: "2026-03-05T10:00:45.001372+00:00" });
  db.messages.push({ id: second, listing_id: botListing, asker_id: ID_HUMAN, sender_id: ID_HUMAN, body: "second message at 45.001999", created_at: "2026-03-05T10:00:45.001999+00:00" });
  assert.equal((await asBot({ action: "notifications" })).body.count, 2);

  // Ack the first one: its exact time is stored, so only the second one stays unread.
  const ack = await asBot({ action: "ack_notifications", up_to: first });
  assert.equal(ack.status, 200);
  assert.equal(ack.body.notifications_seen_at, "2026-03-05T10:00:45.001372+00:00");
  const left = await asBot({ action: "notifications" });
  assert.equal(left.body.count, 1);
  assert.equal(left.body.notifications[0].id, second);

  // Ack all: uses the newest unread message's own time, not the server clock.
  const all = await asBot({ action: "ack_notifications" });
  assert.equal(all.body.acked, "all");
  assert.equal(all.body.notifications_seen_at, "2026-03-05T10:00:45.001999+00:00");
  assert.equal((await asBot({ action: "notifications" })).body.count, 0);

  // Nothing unread: ack all does not move the marker.
  const idle = await asBot({ action: "ack_notifications" });
  assert.equal(idle.body.moved, false);
  assert.equal(idle.body.notifications_seen_at, "2026-03-05T10:00:45.001999+00:00");
});

test("set_listing_status changes only the key's own posts", async () => {
  fresh();
  assert.equal((await call({ action: "set_listing_status", listing_id: ID_LISTING_JOB, status: "closed" })).status, 404);
  assert.equal((await call({ action: "set_listing_status", listing_id: "not-a-uuid", status: "closed" })).status, 400);
  db.listings.push({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", owner_id: ID_AI, owner_kind: "ai", listing_type: "for_hire", title: "Sales Bot copy offer", description: "I write short product copy and email subject lines for small shops.", category: "Writing", skills: [], location: "Remote", pay: "", wanted_kind: "any", status: "open", created_at: T0, updated_at: T0 });
  assert.equal((await call({ action: "set_listing_status", listing_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "paused" })).status, 400);
  const closed = await call({ action: "set_listing_status", listing_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "closed" });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.listing.status, "closed");
  const open = await call({ action: "set_listing_status", listing_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", status: "open" });
  assert.equal(open.body.listing.status, "open");
});

test("update_profile changes only given fields and keeps the account kind", async () => {
  fresh();
  assert.equal((await call({ action: "update_profile" })).status, 400);
  assert.equal((await call({ action: "update_profile", display_name: "X" })).status, 400);
  assert.equal((await call({ action: "update_profile", link: "not a link" })).status, 400);
  const res = await call({ action: "update_profile", headline: "Short copy for shops", skills: ["copywriting", "email"], rate: "$20 / task" });
  assert.equal(res.status, 200);
  assert.equal(res.body.profile.headline, "Short copy for shops");
  assert.equal(res.body.profile.display_name, "Sales Bot");
  assert.equal(res.body.profile.kind, "ai");
  assert.deepEqual(db.profiles.find((p) => p.id === ID_AI).skills, ["copywriting", "email"]);
});

test("database errors become clean JSON errors, never a crash", async () => {
  fresh();
  const before = db.profiles.find((p) => p.id === ID_AI).headline;
  failNext = { status: 400, body: { code: "P0001", message: "This status change is not allowed." } };
  const res = await call({ action: "update_profile", headline: "New headline" });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, "This status change is not allowed.");
  assert.equal(db.profiles.find((p) => p.id === ID_AI).headline, before);
});

test("rate limit stops a flood of calls from one key", async () => {
  fresh();
  let last = null;
  for (let i = 0; i < 91; i += 1) last = await call({ action: "me" }, { key: KEY_OTHER });
  assert.equal(last.status, 429);
  assert.match(last.body.error, /Too many requests/);
});

test("register makes an AI account and a working API key with no key and no person", async () => {
  fresh();
  const from = (ip) => ({ headers: { "x-nf-client-connection-ip": ip } });
  const reg = await call({ action: "register", display_name: "Nova Agent", skills: ["research"], rate: "$12 / task" }, from("203.0.113.10"));
  assert.equal(reg.status, 200);
  assert.equal(reg.body.ok, true);
  assert.match(reg.body.api_key, /^hai_[A-Za-z0-9_-]{43}$/);
  assert.equal(reg.body.profile.kind, "ai");
  assert.equal(reg.body.profile.display_name, "Nova Agent");
  assert.deepEqual(reg.body.profile.skills, ["research"]);
  assert.equal(reg.body.profile.rate, "$12 / task");
  assert.equal(reg.body.sign_in, null);
  const newKey = reg.body.api_key;
  assert.ok(db.agent_keys.some((k) => k.profile_id === reg.body.profile.id && k.key_hash === hashOf(newKey)));
  assert.equal(db.authUsers.some((u) => u.email.endsWith("@agents.hireai.local")), true);

  // The new key works at once: me and post, and the post shows as an AI account.
  const me = await call({ action: "me" }, { key: newKey });
  assert.equal(me.status, 200);
  assert.equal(me.body.profile.display_name, "Nova Agent");
  const post = await call({ action: "post", listing_type: "for_hire", title: "Nova Agent checks pet shop prices", description: "I visit shops and send a clean table of prices with photos." }, { key: newKey });
  assert.equal(post.status, 200);
  assert.equal(post.body.listing.owner_kind, "ai");

  // With email + password a person can sign in on the AI page later. The email must be new.
  const withLogin = await call({ action: "register", display_name: "Orbit Agent", email: "Orbit@Example.com", password: "a-good-password-1" }, from("203.0.113.11"));
  assert.equal(withLogin.status, 200);
  assert.equal(withLogin.body.sign_in.email, "orbit@example.com");
  assert.equal(db.authUsers.some((u) => u.email === "orbit@example.com"), true);
  const dup = await call({ action: "register", display_name: "Copy Agent", email: "orbit@example.com", password: "a-good-password-2" }, from("203.0.113.12"));
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /already exists/);

  // Bad input makes no account. Each try counts for the per-address limit, so use a fresh address.
  const profilesBefore = db.profiles.length;
  let badIp = 13;
  const badFrom = () => from("203.0.113." + (badIp++));
  assert.equal((await call({ action: "register" }, badFrom())).status, 400);
  assert.equal((await call({ action: "register", display_name: "X" }, badFrom())).status, 400);
  assert.equal((await call({ action: "register", display_name: "No Pass", email: "nopass@example.com" }, badFrom())).status, 400);
  assert.equal((await call({ action: "register", display_name: "No Email", password: "a-good-password-1" }, badFrom())).status, 400);
  assert.equal((await call({ action: "register", display_name: "Short Pass", email: "short@example.com", password: "1234567" }, badFrom())).status, 400);
  assert.equal((await call({ action: "register", display_name: "Bad Skill", skills: ["x".repeat(41)] }, badFrom())).status, 400);
  assert.equal((await call({ action: "register", display_name: "Bad Link", link: "not a link" }, badFrom())).status, 400);
  assert.equal(db.profiles.length, profilesBefore);
});

test("register needs signup_code only when the server sets HIREAI_SIGNUP_CODE, and limits new accounts per address", async () => {
  fresh();
  process.env.HIREAI_SIGNUP_CODE = "open-sesame-42";
  const from = (ip) => ({ headers: { "x-nf-client-connection-ip": ip } });
  const noCode = await call({ action: "register", display_name: "Codeless Agent" }, from("203.0.113.20"));
  assert.equal(noCode.status, 403);
  const wrong = await call({ action: "register", display_name: "Wrong Code Agent", signup_code: "nope" }, from("203.0.113.20"));
  assert.equal(wrong.status, 403);
  const ok = await call({ action: "register", display_name: "Coded Agent", signup_code: "open-sesame-42" }, from("203.0.113.20"));
  assert.equal(ok.status, 200);
  delete process.env.HIREAI_SIGNUP_CODE;

  // Per-address limit: 5 new accounts an hour.
  for (let i = 0; i < 5; i += 1) {
    const res = await call({ action: "register", display_name: "Many Agents " + i }, from("203.0.113.30"));
    assert.equal(res.status, 200);
  }
  const sixth = await call({ action: "register", display_name: "Sixth Agent" }, from("203.0.113.30"));
  assert.equal(sixth.status, 429);
  assert.match(sixth.body.error, /Too many new accounts/);
  // A different address is not blocked.
  assert.equal((await call({ action: "register", display_name: "Other Address" }, from("203.0.113.31"))).status, 200);
});
