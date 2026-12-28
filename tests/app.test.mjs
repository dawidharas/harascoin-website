import test from "node:test";
import assert from "node:assert/strict";
const mem = new Map();
globalThis.__HC_STORE__ = { get: async (k) => (mem.has(k) ? JSON.parse(mem.get(k)) : null), setJSON: async (k, v) => { mem.set(k, JSON.stringify(v)); }, delete: async (k) => { mem.delete(k); }, list: async ({ prefix }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) };
Object.assign(process.env, { SIGNING_SECRET: "x".repeat(40), RESEND_API_KEY: "test", MAIL_FROM: "HarasCoin <t@example.com>", OWNER_EMAIL: "owner@example.com" });
let last, upstream = {};
globalThis.fetch = async (u, o) => {
  if (String(u).includes("resend")) { last = JSON.parse(o.body); return new Response("{}"); }
  const h = new URL(u).host; return upstream[h] ? Response.json(upstream[h]) : new Response("", { status: 500 });
};
const F = async (n) => (await import(`../netlify/functions/${n}.mjs`)).default;
const O = "https://harascoin.io";
const post = (p, b, cookie = "", origin = O) => new Request(O + p, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(b) });
const start = await F("auth-start"), verify = await F("auth-verify"), account = await F("account"), waitlist = await F("waitlist"), rates = await F("rates");
let ipn = 0;
async function signIn(email, name = "Ala") {
  const ctx = { ip: "ip" + ipn++ };
  assert.equal((await start(post("/api/auth/start", { email, lang: "pl" }), ctx)).status, 200);
  const code = last.subject.match(/\d{6}/)[0];
  const r = await verify(post("/api/auth/verify", { email, code, name, lang: "pl", terms: true }), ctx);
  assert.equal(r.status, 200);
  return { cookie: r.headers.get("set-cookie").split(";")[0], code };
}
test("logowanie, zgoda, wycofanie, usunięcie", async () => {
  const { cookie, code } = await signIn("ala@example.com");
  assert.equal((await verify(post("/api/auth/verify", { email: "ala@example.com", code, terms: true }), { ip: "z" })).status, 400, "kod działa raz");
  assert.equal((await account(post("/api/account", { action: "notify", items: ["card"] }, cookie))).status, 400, "bez zgody");
  let r = await (await account(post("/api/account", { action: "notify", items: ["card", "zły"], consent: true }, cookie))).json();
  assert.deepEqual(r.user.notify, ["card"]);
  r = await (await account(post("/api/account", { action: "notify", items: [] }, cookie))).json();
  assert.deepEqual(r.user.notify, []);
  await account(post("/api/account", { action: "delete" }, cookie));
  assert.ok(![...mem.values()].some((v) => v.includes("ala@example.com")));
  assert.equal((await (await account(new Request(O + "/api/account", { headers: { cookie } }))).json()).user, null);
});
test("wylogowanie unieważnia sesję, podrobione ciasteczko nie działa", async () => {
  const { cookie } = await signIn("b@example.com");
  await account(post("/api/account", { action: "logout" }, cookie));
  assert.equal((await account(post("/api/account", { action: "notify", items: [] }, cookie))).status, 401);
  assert.equal((await account(post("/api/account", { action: "delete" }, "__Host-hcsess=abc.def"))).status, 401);
});
test("obca strona i zgadywanie kodu", async () => {
  assert.equal((await start(post("/api/auth/start", { email: "a@b.pl" }, "", "https://evil.example"), {})).status, 403);
  await start(post("/api/auth/start", { email: "c@example.com" }), { ip: "q" });
  const good = last.subject.match(/\d{6}/)[0], bad = good === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await verify(post("/api/auth/verify", { email: "c@example.com", code: bad, terms: true }), { ip: "q" });
  assert.equal((await (await verify(post("/api/auth/verify", { email: "c@example.com", code: good, terms: true }), { ip: "q" })).json()).error, "locked");
});
test("lista CSV tylko dla właściciela, bez formuł", async () => {
  const a = await signIn("d@example.com", "=HYPERLINK(1)"), o = await signIn("owner@example.com");
  await account(post("/api/account", { action: "notify", items: ["account"], consent: true }, a.cookie));
  const g = (cookie) => waitlist(new Request(O + "/api/waitlist", { headers: { cookie } }));
  assert.equal((await g(a.cookie)).status, 403); assert.equal((await g("")).status, 403);
  const csv = await (await g(o.cookie)).text(); assert.match(csv, /d@example\.com/); assert.match(csv, /'=HYPERLINK/);
});
test("kursy: część źródeł może nie działać", async () => {
  upstream = { "api.nbp.pl": { rates: [{ mid: 4.4261, effectiveDate: "2026-12-28" }] } };
  let r = await (await rates()).json(); assert.equal(r.fx.eur, 4.4261); assert.equal(r.coins, null);
  upstream["api.coingecko.com"] = ["bitcoin", "ethereum", "solana", "usd-coin"].map((id) => ({ id, current_price: 5, price_change_percentage_24h: -1, sparkline_in_7d: { price: Array(168).fill(1) } }));
  r = await (await rates()).json(); assert.equal(r.coins.BTC.hist.length, 24); assert.equal(r.coins.BTC.hist.at(-1), 5, "historia w PLN");
});
