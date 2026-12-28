// GET /api/account: kto jest zalogowany. POST {action: "logout" | "delete" | "notify", items, consent}
import { json, sameOrigin, body, loginReady, currentUser, clearCookie, logout, deleteAccount, saveUser, publicUser } from "./_lib/core.mjs";

const ITEMS = ["account", "card", "crypto"];
const CONSENT_VERSION = "2026-12-28";

export default async (req) => {
  const user = await currentUser(req);
  if (req.method === "GET") return json({ ready: loginReady(), user: user && publicUser(user) });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (!user) return json({ error: "login" }, 401, { "set-cookie": clearCookie() });
  const b = await body(req);
  if (b.action === "logout") { await logout(user); return json({ user: null }, 200, { "set-cookie": clearCookie() }); }
  if (b.action === "delete") { await deleteAccount(user); return json({ user: null }, 200, { "set-cookie": clearCookie() }); }
  if (b.action === "notify") {
    const items = ITEMS.filter((x) => Array.isArray(b.items) && b.items.includes(x));
    if (items.length && b.consent !== true) return json({ error: "consent" }, 400);
    if (items.length) user.notify = { items, consent: CONSENT_VERSION, at: new Date().toISOString() };
    else delete user.notify; // odznaczenie wszystkiego = wycofanie zgody
    await saveUser(user);
    return json({ user: publicUser(user) });
  }
  return json({ error: "action" }, 400);
};
export const config = { path: "/api/account" };
