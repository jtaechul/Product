var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
import { DurableObject } from "cloudflare:workers";

// ../js/scoring.js
var CATEGORIES = [
  { key: "ones", label: "1", face: 1 },
  { key: "twos", label: "2", face: 2 },
  { key: "threes", label: "3", face: 3 },
  { key: "fours", label: "4", face: 4 },
  { key: "fives", label: "5", face: 5 },
  { key: "sixes", label: "6", face: 6 },
  { key: "choice", label: "\uCD08\uC774\uC2A4" },
  { key: "fourKind", label: "\uD3EC\uCE74\uB4DC" },
  { key: "fullHouse", label: "\uD480\uD558\uC6B0\uC2A4" },
  { key: "smallStraight", label: "\uC2A4\uBAB0 \uC2A4\uD2B8\uB808\uC774\uD2B8" },
  { key: "largeStraight", label: "\uB77C\uC9C0 \uC2A4\uD2B8\uB808\uC774\uD2B8" },
  { key: "yacht", label: "\uC57C\uCD94" }
];
var UPPER_KEYS = CATEGORIES.filter((c) => c.face).map((c) => c.key);
var UPPER_BONUS_AT = 63;
var UPPER_BONUS = 35;
var MAX_SCORE = 345;
var CAT_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));
function isValidDice(dice) {
  return Array.isArray(dice) && dice.length === 5 && dice.every((v) => Number.isInteger(v) && v >= 1 && v <= 6);
}
__name(isValidDice, "isValidDice");
function faceCounts(dice) {
  const n = [0, 0, 0, 0, 0, 0, 0];
  for (const v of dice) n[v]++;
  return n;
}
__name(faceCounts, "faceCounts");
var sum = /* @__PURE__ */ __name((dice) => dice.reduce((a, b) => a + b, 0), "sum");
function hasRun(n, from, len) {
  for (let f = from; f < from + len; f++) if (!n[f]) return false;
  return true;
}
__name(hasRun, "hasRun");
function scoreFor(key, dice) {
  const cat = CAT_MAP[key];
  if (!cat) throw new Error(`unknown category: ${key}`);
  if (!isValidDice(dice)) throw new Error("invalid dice");
  const n = faceCounts(dice);
  if (cat.face) return n[cat.face] * cat.face;
  switch (key) {
    case "choice":
      return sum(dice);
    case "fourKind":
      return n.some((c) => c >= 4) ? sum(dice) : 0;
    case "fullHouse":
      return n.includes(3) && n.includes(2) ? 25 : 0;
    case "smallStraight":
      return hasRun(n, 1, 4) || hasRun(n, 2, 4) || hasRun(n, 3, 4) ? 30 : 0;
    case "largeStraight":
      return hasRun(n, 1, 5) || hasRun(n, 2, 5) ? 40 : 0;
    case "yacht":
      return n.some((c) => c === 5) ? 50 : 0;
  }
  return 0;
}
__name(scoreFor, "scoreFor");
function totals(card) {
  let upper = 0, lower = 0, filled = 0;
  for (const c of CATEGORIES) {
    if (!(c.key in card)) continue;
    filled++;
    if (c.face) upper += card[c.key];
    else lower += card[c.key];
  }
  const bonus = upper >= UPPER_BONUS_AT ? UPPER_BONUS : 0;
  return { upper, lower, bonus, total: upper + lower + bonus, filled };
}
__name(totals, "totals");
function scoreMoves(moves) {
  if (!Array.isArray(moves) || moves.length > CATEGORIES.length) throw new Error("invalid moves");
  const card = {};
  for (const m of moves) {
    if (!m || !CAT_MAP[m.c] || m.c in card) throw new Error("invalid move");
    card[m.c] = scoreFor(m.c, m.d);
  }
  return { card, ...totals(card) };
}
__name(scoreMoves, "scoreMoves");

// worker.js
var DAILY_LIMIT = 3;
var END_AT = Date.parse("2027-01-01T00:00:00+09:00");
var TICKET_TTL = 10 * 60 * 1e3;
var TOP_N = 30;
var kstDay = /* @__PURE__ */ __name((t) => new Date(t + 9 * 3600 * 1e3).toISOString().slice(0, 10), "kstDay");
function cleanName(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  return s.length >= 1 && s.length <= 10 ? s : null;
}
__name(cleanName, "cleanName");
var Board = class extends DurableObject {
  static {
    __name(this, "Board");
  }
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tickets(
      token TEXT PRIMARY KEY, name TEXT, day TEXT, issued INTEGER, used INTEGER DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scores(
      name TEXT PRIMARY KEY, score INTEGER, filled INTEGER, bonus INTEGER, ts INTEGER)`);
  }
  usedToday(name, now) {
    return this.sql.exec("SELECT COUNT(*) AS n FROM tickets WHERE name=? AND day=?", name, kstDay(now)).one().n;
  }
  quota(name) {
    const now = Date.now();
    if (now >= END_AT) return { closed: true, remaining: 0, limit: DAILY_LIMIT };
    return { closed: false, remaining: Math.max(0, DAILY_LIMIT - this.usedToday(name, now)), limit: DAILY_LIMIT };
  }
  start(name) {
    const q = this.quota(name);
    if (q.closed || q.remaining <= 0) return { ...q, token: null };
    const now = Date.now();
    const token = crypto.randomUUID();
    this.sql.exec("INSERT INTO tickets(token,name,day,issued) VALUES(?,?,?,?)", token, name, kstDay(now), now);
    return { ...q, remaining: q.remaining - 1, token };
  }
  submit(token, name, moves) {
    const now = Date.now();
    const t = this.sql.exec("SELECT * FROM tickets WHERE token=?", token).toArray()[0];
    if (!t || t.name !== name) return { error: "bad_ticket" };
    if (t.used) return { error: "already_submitted" };
    if (now - t.issued > TICKET_TTL) return { error: "expired" };
    let r;
    try {
      r = scoreMoves(moves);
    } catch {
      return { error: "bad_moves" };
    }
    if (r.total > MAX_SCORE) return { error: "bad_moves" };
    this.sql.exec("UPDATE tickets SET used=1 WHERE token=?", token);
    const prev = this.sql.exec("SELECT score FROM scores WHERE name=?", name).toArray()[0];
    const improved = !prev || r.total > prev.score;
    if (improved) {
      this.sql.exec(
        `INSERT INTO scores(name,score,filled,bonus,ts) VALUES(?,?,?,?,?)
        ON CONFLICT(name) DO UPDATE SET score=excluded.score, filled=excluded.filled, bonus=excluded.bonus, ts=excluded.ts`,
        name,
        r.total,
        r.filled,
        r.bonus ? 1 : 0,
        now
      );
    }
    const mine = this.sql.exec("SELECT score, ts FROM scores WHERE name=?", name).one();
    const rank = 1 + this.sql.exec(
      "SELECT COUNT(*) AS n FROM scores WHERE score>? OR (score=? AND ts<?)",
      mine.score,
      mine.score,
      mine.ts
    ).one().n;
    return { score: r.total, best: mine.score, improved, rank };
  }
  top() {
    const rows = this.sql.exec("SELECT name, score, filled, bonus, ts FROM scores ORDER BY score DESC, ts ASC LIMIT ?", TOP_N).toArray();
    return { rows, closed: Date.now() >= END_AT, endAt: END_AT };
  }
};
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
var json = /* @__PURE__ */ __name((body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS }
}), "json");
var worker_default = {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    const board = env.BOARD.get(env.BOARD.idFromName("main"));
    try {
      if (req.method === "GET" && url.pathname === "/api/top") return json(await board.top());
      if (req.method === "GET" && url.pathname === "/api/quota") {
        const name = cleanName(url.searchParams.get("name"));
        return name ? json(await board.quota(name)) : json({ error: "bad_name" }, 400);
      }
      if (req.method === "POST" && (url.pathname === "/api/start" || url.pathname === "/api/submit")) {
        const body = await req.json().catch(() => null);
        const name = cleanName(body?.name);
        if (!name) return json({ error: "bad_name" }, 400);
        if (url.pathname === "/api/start") return json(await board.start(name));
        if (typeof body.token !== "string") return json({ error: "bad_ticket" }, 400);
        const r = await board.submit(body.token, name, body.moves);
        return json(r, r.error ? 400 : 200);
      }
      return json({ error: "not_found" }, 404);
    } catch (e) {
      return json({ error: "server", message: String(e?.message || e) }, 500);
    }
  }
};

// ../../../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-Hlwvg9/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-Hlwvg9/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Board,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  cleanName,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
