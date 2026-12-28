// POST /api/auth/start {email, lang}: wysyła 6-cyfrowy kod. Odpowiedź nie zdradza, czy konto istnieje.
import { json, sameOrigin, body, clean, clientIp, rateLimit, loginReady, issueCode, sendMail } from "./_lib/core.mjs";

const M = {
  pl: ["Kod logowania HarasCoin", "Wpisz ten kod w aplikacji HarasCoin:", "Kod jest ważny 10 minut i działa jeden raz. Nikomu go nie podawaj. Jeśli to nie Ty, zignoruj tę wiadomość.", "Aplikacja działa w trybie ćwiczeń: nie ma w niej prawdziwych pieniędzy i nigdy nie poprosimy o wpłatę."],
  en: ["HarasCoin login code", "Enter this code in the HarasCoin app:", "The code is valid for 10 minutes and works once. Do not share it with anyone. If this was not you, ignore this e-mail.", "The app runs in practice mode: there is no real money in it and we will never ask you for a payment."],
  nl: ["HarasCoin-inlogcode", "Voer deze code in de HarasCoin-app in:", "De code is 10 minuten geldig en werkt één keer. Deel hem met niemand. Was jij dit niet? Negeer dan deze e-mail.", "De app werkt in oefenmodus: er staat geen echt geld in en we vragen je nooit om een betaling."],
  zh: ["HarasCoin 登录验证码", "请在 HarasCoin 应用中输入此验证码：", "验证码 10 分钟内有效，仅可使用一次。请勿告诉任何人。如非本人操作，请忽略此邮件。", "应用处于练习模式：其中没有真实资金，我们绝不会要求您付款。"],
};

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (!loginReady()) return json({ error: "unavailable" }, 503);
  const b = await body(req), email = clean(b.email, 160).toLowerCase(), m = M[b.lang] || M.pl;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "invalid" }, 400);
  if (!(await rateLimit("ip", clientIp(req, context), 15, 3600)) || !(await rateLimit("mail", email, 5, 900))) return json({ error: "too_many" }, 429);
  const code = await issueCode(email);
  const html = `<div style="background:#0A0A0D;color:#EDEDF2;font:16px/1.6 Arial,sans-serif;padding:32px 24px"><div style="max-width:460px;margin:auto"><b style="font-size:20px">HarasCoin</b><p>${m[1]}</p><p style="font:700 34px/1 'Courier New',monospace;letter-spacing:.25em;text-align:center;background:#1A1A22;border-radius:12px;padding:20px">${code}</p><p>${m[2]}</p><p style="color:#a9a9b5;font-size:14px">${m[3]}</p></div></div>`;
  if (!(await sendMail(email, `${m[0]}: ${code}`, html))) return json({ error: "mail_failed" }, 502);
  return json({ ok: true });
};
export const config = { path: "/api/auth/start" };
