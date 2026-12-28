// GET /api/waitlist: lista osób ze zgodą na powiadomienie (CSV). Tylko konto OWNER_EMAIL.
import { json, store, getJSON, currentUser, isOwner } from "./_lib/core.mjs";

const cell = (v) => { const s = String(v ?? ""); return `"${(/^[=+\-@\t]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };

export default async (req) => {
  const u = await currentUser(req);
  if (!u || !isOwner(u)) return json({ error: "forbidden" }, 403);
  const { blobs } = await (await store()).list({ prefix: "users/" });
  const rows = [["email", "name", "lang", "interests", "consent_version", "consent_at"]];
  for (const b of blobs) { const x = await getJSON(b.key); if (x?.notify) rows.push([x.email, x.name, x.lang, x.notify.items.join(" "), x.notify.consent, x.notify.at]); }
  return new Response("\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="harascoin-lista.csv"', "cache-control": "no-store" } });
};
export const config = { path: "/api/waitlist" };
