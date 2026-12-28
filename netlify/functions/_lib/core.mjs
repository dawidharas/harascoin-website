// Wspólne: magazyn (Netlify Blobs), podpisy, limity, poczta (Resend), konta bez haseł.
import { createHmac, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

/* magazyn */
export async function store() {
  if (globalThis.__HC_STORE__) return globalThis.__HC_STORE__; // testy
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name: "harascoin-app", consistency: "strong" });
}
export const getJSON = async (k) => (await (await store()).get(k, { type: "json" })) ?? null;
export const setJSON = async (k, v) => { await (await store()).setJSON(k, v); };
export const del = async (k) => { await (await store()).delete(k); };

/* podpisy */
const secret = () => {
  const s = process.env.SIGNING_SECRET || "";
  if (s.length < 24) throw new Error("SIGNING_SECRET missing or shorter than 24 characters");
  return s;
};
export const sha = (v) => createHash("sha256").update(String(v)).digest("hex");
const mac = (v) => createHmac("sha256", secret()).update(v).digest("base64url");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/* żądanie */
export const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, n);
export const clientIp = (req, context) => context?.ip || req.headers.get("x-nf-client-connection-ip") || "unknown";
// Zmiany stanu przyjmujemy tylko ze strony działającej pod tym samym adresem.
export function sameOrigin(req) {
  try { return new URL(req.headers.get("origin")).host === new URL(req.url).host; } catch { return false; }
}
export async function body(req) { try { const b = await req.json(); return b && typeof b === "object" ? b : {}; } catch { return {}; } }

// Gdy magazyn nie działa, limit odmawia: wysyłka poczty i sprawdzanie kodów nie mogą działać bez limitu.
export async function rateLimit(bucket, id, limit, windowSec) {
  try {
    const key = `rate/${bucket}/${Math.floor(Date.now() / 1000 / windowSec)}/${sha(id).slice(0, 24)}`;
    const n = (await getJSON(key))?.n || 0;
    if (n >= limit) return false;
    await setJSON(key, { n: n + 1 });
    return true;
  } catch (e) { console.error("rateLimit", e?.message); return false; }
}

/* poczta */
export const loginReady = () => Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM && (process.env.SIGNING_SECRET || "").length >= 24);
export async function sendMail(to, subject, html) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, html, reply_to: "kontakt@harascoin.io" }),
  });
  if (!r.ok) console.error("mail", r.status);
  return r.ok;
}

/* konta */
export const COOKIE = "__Host-hcsess";
const DAYS = 30;
export const userKey = (email) => "users/" + sha(email);
const codeKey = (email) => "auth/" + sha(email);
const setCookie = (v, age) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
export const clearCookie = () => setCookie("", 0);

export async function issueCode(email) {
  const code = String(randomInt(0, 1e6)).padStart(6, "0");
  await setJSON(codeKey(email), { h: mac(`code:${email}:${code}`), tries: 0, exp: Date.now() + 10 * 60e3 });
  return code;
}
export async function checkCode(email, code) {
  const rec = await getJSON(codeKey(email));
  if (!rec || rec.exp < Date.now()) return "expired";
  if (rec.tries >= 5) return "locked";
  if (!/^\d{6}$/.test(code) || !same(mac(`code:${email}:${code}`), rec.h)) {
    await setJSON(codeKey(email), { ...rec, tries: rec.tries + 1 });
    return "wrong";
  }
  await del(codeKey(email));
  return "ok";
}
export async function login(email, name, lang) {
  const prev = await getJSON(userKey(email)), now = new Date().toISOString();
  const sid = randomBytes(24).toString("base64url");
  const sessions = [...(prev?.sessions || []), sid];
  for (const old of sessions.splice(0, Math.max(0, sessions.length - 10))) await del("sess/" + old);
  const user = { ...prev, email, name: name || prev?.name || email.split("@")[0], lang, createdAt: prev?.createdAt || now, lastLogin: now, sessions };
  await setJSON(userKey(email), user);
  await setJSON("sess/" + sid, { email, exp: Date.now() + DAYS * 86400e3 });
  return { user, cookie: setCookie(`${sid}.${mac("sess:" + sid)}`, DAYS * 86400) };
}
export async function currentUser(req) {
  try {
    const raw = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
    if (!raw) return null;
    const [sid, sig] = raw.slice(COOKIE.length + 1).split(".");
    if (!sid || !sig || !same(sig, mac("sess:" + sid))) return null;
    const s = await getJSON("sess/" + sid);
    if (!s || s.exp < Date.now()) return null;
    const u = await getJSON(userKey(s.email));
    return u ? { ...u, sid } : null;
  } catch (e) { console.error("session", e?.message); return null; }
}
export async function saveUser(u) { const { sid, ...rest } = u; await setJSON(userKey(u.email), rest); }
export async function logout(u) {
  await del("sess/" + u.sid);
  await saveUser({ ...u, sessions: (u.sessions || []).filter((x) => x !== u.sid) });
}
export async function deleteAccount(u) {
  for (const s of u.sessions || []) await del("sess/" + s);
  await del(codeKey(u.email));
  await del(userKey(u.email));
}
export const isOwner = (u) => Boolean(process.env.OWNER_EMAIL) && u.email === process.env.OWNER_EMAIL.trim().toLowerCase();
export const publicUser = (u) => ({ name: u.name, email: u.email, notify: u.notify?.items || [], owner: isOwner(u) });
