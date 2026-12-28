// POST /api/auth/verify {email, code, name, lang, terms:true}: sprawdza kod, zakłada konto przy pierwszym logowaniu.
import { json, sameOrigin, body, clean, clientIp, rateLimit, loginReady, checkCode, login, publicUser } from "./_lib/core.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (!loginReady()) return json({ error: "unavailable" }, 503);
  const b = await body(req), email = clean(b.email, 160).toLowerCase();
  if (b.terms !== true) return json({ error: "terms" }, 400);
  if (!(await rateLimit("verify-ip", clientIp(req, context), 30, 3600)) || !(await rateLimit("verify-mail", email, 25, 3600))) return json({ error: "too_many" }, 429);
  const r = await checkCode(email, clean(b.code, 6));
  if (r !== "ok") return json({ error: r }, 400);
  const { user, cookie } = await login(email, clean(b.name, 40), ["pl", "en", "nl", "zh"].includes(b.lang) ? b.lang : "pl");
  return json({ user: publicUser(user) }, 200, { "set-cookie": cookie });
};
export const config = { path: "/api/auth/verify" };
