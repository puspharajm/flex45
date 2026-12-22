import { attachDatabasePool } from "@neon/functions";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { Pool } from "pg";
import { isAdminRole, isUuid, isValidDate, summarizeRecord, validateRecord } from "./validation.js";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
attachDatabasePool(pool);

let remoteJwks;
const LOCAL_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173"]);

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const configured = (process.env.FLEX45_ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
  return LOCAL_ORIGINS.has(origin) || configured.includes(origin);
}

function responseHeaders(request) {
  const headers = new Headers({ "Vary": "Origin" });
  const origin = request.headers.get("origin");
  if (origin && isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Allow-Methods", "GET, PUT, PATCH, OPTIONS");
  }
  return headers;
}

function json(request, body, status = 200) {
  const headers = responseHeaders(request);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(request, message, status) {
  return json(request, { error: message }, status);
}

async function authenticate(request) {
  const authorization = request.headers.get("authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) return { response: errorResponse(request, "Unauthorized.", 401) };

  const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  if (!jwksUrl || !baseUrl) throw new Error("Managed Auth environment is not configured.");
  if (!remoteJwks) remoteJwks = createRemoteJWKSet(new URL(jwksUrl));

  let subject;
  try {
    const verified = await jwtVerify(tokenMatch[1], remoteJwks, {
      issuer: new URL(baseUrl).origin,
    });
    subject = verified.payload.sub;
  } catch {
    return { response: errorResponse(request, "Unauthorized.", 401) };
  }
  if (!isUuid(subject)) return { response: errorResponse(request, "Unauthorized.", 401) };

  const result = await pool.query(
    `SELECT u.role, u.banned, u."banExpires",
            COALESCE(c.disabled, false) AS disabled
       FROM neon_auth."user" AS u
       LEFT JOIN public.flex45_account_controls AS c ON c.user_id = u.id
      WHERE u.id = $1::uuid`,
    [subject],
  );
  const account = result.rows[0];
  if (!account) return { response: errorResponse(request, "Unauthorized.", 401) };
  const banActive = account.banned &&
    (!account.banExpires || new Date(account.banExpires).getTime() > Date.now());
  if (account.disabled || banActive) {
    return { response: errorResponse(request, "This account cannot access FLEX45.", 403) };
  }

  return { userId: subject, isAdmin: isAdminRole(account.role) };
}

async function readJson(request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return { error: "Content-Type must be application/json." };
  }
  const maximumBytes = 128 * 1024;
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    return { error: "Request body exceeds the 128 KB limit." };
  }
  try {
    const reader = request.body?.getReader();
    if (!reader) return { error: "Request body is required." };
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) {
        await reader.cancel();
        return { error: "Request body exceeds the 128 KB limit." };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { value: JSON.parse(text) };
  } catch {
    return { error: "Request body must be valid JSON." };
  }
}

async function ensureProfile(userId) {
  await pool.query(
    `INSERT INTO public.flex45_profiles (id, name)
     VALUES ($1, '')
     ON CONFLICT (id) DO NOTHING`,
    [userId],
  );
}

async function handleEntries(request, url, userId, segments) {
  await ensureProfile(userId);
  if (request.method === "GET" && segments.length === 2) {
    const date = url.searchParams.get("date");
    if (date !== null) {
      if (!isValidDate(date)) return errorResponse(request, "Date must use YYYY-MM-DD.", 400);
      const result = await pool.query(
        `SELECT log_date, data, updated_at
           FROM public.flex45_days
          WHERE profile_id = $1 AND log_date = $2::date`,
        [userId, date],
      );
      if (!result.rows[0]) return errorResponse(request, "No saved entry for that date.", 404);
      return json(request, { entry: result.rows[0] });
    }

    const result = await pool.query(
      `SELECT log_date, data, updated_at
         FROM public.flex45_days
        WHERE profile_id = $1
        ORDER BY log_date DESC
        LIMIT 100`,
      [userId],
    );
    return json(request, { entries: result.rows });
  }

  if (request.method === "PUT" && segments.length === 3) {
    const date = segments[2];
    if (!isValidDate(date)) return errorResponse(request, "Date must use YYYY-MM-DD.", 400);
    const parsed = await readJson(request);
    if (parsed.error) return errorResponse(request, parsed.error, 400);
    const validated = validateRecord(parsed.value?.record, date);
    if (validated.error) return errorResponse(request, validated.error, 400);
    const totals = summarizeRecord(validated.record);
    const result = await pool.query(
      `INSERT INTO public.flex45_days
         (profile_id, log_date, daily_score, conversations_count, leadership_score, data)
       VALUES ($1, $2::date, $3, $4, $5, $6::jsonb)
       ON CONFLICT (profile_id, log_date) DO UPDATE SET
         daily_score = EXCLUDED.daily_score,
         conversations_count = EXCLUDED.conversations_count,
         leadership_score = EXCLUDED.leadership_score,
         data = EXCLUDED.data,
         updated_at = now()
       RETURNING log_date, data, updated_at`,
      [userId, date, totals.dailyScore, totals.conversations, totals.leadershipScore, JSON.stringify(validated.record)],
    );
    return json(request, { entry: result.rows[0] });
  }

  return errorResponse(request, "Method not allowed.", 405);
}

async function adminOverview(request) {
  const [stats, accounts] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT count(*) FROM neon_auth."user")::int AS total_users,
         (SELECT count(*) FROM public.flex45_days)::int AS total_entries,
         (SELECT count(*) FROM public.flex45_days
           WHERE updated_at >= now() - interval '30 days')::int AS entries_last_30_days,
         (SELECT count(DISTINCT profile_id) FROM public.flex45_days
           WHERE updated_at >= now() - interval '30 days')::int AS active_users_last_30_days`,
    ),
    pool.query(
      `SELECT u.id, u.email, u.name, u.role, u."createdAt" AS created_at,
              COALESCE(c.disabled, false) AS disabled,
              COALESCE(d.entry_count, 0)::int AS entry_count
         FROM neon_auth."user" AS u
         LEFT JOIN public.flex45_account_controls AS c ON c.user_id = u.id
         LEFT JOIN (
           SELECT profile_id, count(*) AS entry_count
             FROM public.flex45_days
            GROUP BY profile_id
         ) AS d ON d.profile_id = u.id::text
        ORDER BY u."createdAt" DESC
        LIMIT 100`,
    ),
  ]);
  return json(request, { stats: stats.rows[0], accounts: accounts.rows });
}

async function setAccountAccess(request, userId, targetId) {
  if (!isUuid(targetId)) return errorResponse(request, "Invalid account id.", 400);
  if (targetId === userId) return errorResponse(request, "You cannot disable your own account.", 409);

  const parsed = await readJson(request);
  if (parsed.error) return errorResponse(request, parsed.error, 400);
  if (typeof parsed.value?.disabled !== "boolean") {
    return errorResponse(request, "disabled must be a boolean.", 400);
  }

  const target = await pool.query(
    `SELECT role FROM neon_auth."user" WHERE id = $1::uuid`,
    [targetId],
  );
  if (!target.rows[0]) return errorResponse(request, "Account not found.", 404);
  if (isAdminRole(target.rows[0].role)) {
    return errorResponse(request, "Admin accounts cannot be disabled from this dashboard.", 409);
  }

  const result = await pool.query(
    `INSERT INTO public.flex45_account_controls (user_id, disabled)
     VALUES ($1::uuid, $2)
     ON CONFLICT (user_id) DO UPDATE SET disabled = EXCLUDED.disabled, updated_at = now()
     RETURNING user_id, disabled`,
    [targetId, parsed.value.disabled],
  );
  return json(request, { account: result.rows[0] });
}

export default {
  async fetch(request) {
    const origin = request.headers.get("origin");
    if (!isAllowedOrigin(origin)) return errorResponse(request, "Origin not allowed.", 403);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: responseHeaders(request) });
    }

    const url = new URL(request.url);
    const segments = url.pathname.split("/").filter(Boolean);
    if (segments[0] !== "api") return errorResponse(request, "Not found.", 404);

    try {
      const auth = await authenticate(request);
      if (auth.response) return auth.response;

      if (request.method === "GET" && segments.length === 2 && segments[1] === "me") {
        return json(request, { userId: auth.userId, isAdmin: auth.isAdmin });
      }

      if (segments[1] === "entries") {
        return await handleEntries(request, url, auth.userId, segments);
      }

      if (segments[1] === "admin") {
        if (!auth.isAdmin) return errorResponse(request, "Forbidden.", 403);
        if (request.method === "GET" && segments.length === 3 && segments[2] === "overview") {
          return await adminOverview(request);
        }
        if (request.method === "PATCH" && segments.length === 4 && segments[2] === "users") {
          return await setAccountAccess(request, auth.userId, segments[3]);
        }
      }

      return errorResponse(request, "Not found.", 404);
    } catch (error) {
      console.error("FLEX45 API request failed:", error);
      return errorResponse(request, "The request could not be completed.", 500);
    }
  },
};
