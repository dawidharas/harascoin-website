// GET /api/rates: kurs EUR (NBP) i ceny krypto w PLN (CoinGecko). Gdy źródło nie działa, jego część ma wartość null.
import { json } from "./_lib/core.mjs";

const IDS = { bitcoin: "BTC", ethereum: "ETH", solana: "SOL", "usd-coin": "USDC" };
const get = async (url, headers = {}) => {
  const r = await fetch(url, { headers: { accept: "application/json", "user-agent": "harascoin.io", ...headers }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(new URL(url).host + " " + r.status);
  return r.json();
};
const pos = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

async function fx() {
  const d = await get("https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json"), r = d.rates?.[0];
  if (!pos(r?.mid)) throw new Error("nbp shape");
  return { eur: r.mid, date: r.effectiveDate };
}
async function coins() {
  const key = process.env.COINGECKO_API_KEY;
  const d = await get(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=pln&ids=${Object.keys(IDS).join(",")}&sparkline=true&price_change_percentage=24h`, key ? { "x-cg-demo-api-key": key } : {});
  const out = {};
  for (const c of d) {
    if (!IDS[c.id] || !pos(c.current_price)) continue;
    // CoinGecko podaje historię zawsze w USD: przeliczamy ją tak, by kończyła się na bieżącej cenie w PLN.
    const usd = (c.sparkline_in_7d?.price || []).filter(pos).slice(-24), k = c.current_price / usd.at(-1);
    const day = usd.map((v) => v * k);
    out[IDS[c.id]] = { price: c.current_price, chg: Number(c.price_change_percentage_24h) || 0, hist: day };
  }
  if (Object.keys(out).length !== 4) throw new Error("coingecko shape");
  return out;
}
export default async () => {
  const [f, c] = await Promise.allSettled([fx(), coins()]);
  for (const x of [f, c]) if (x.status === "rejected") console.error("rates", x.reason?.message);
  const all = f.value && c.value;
  return json({ fx: f.value || null, coins: c.value || null, time: new Date().toISOString() }, 200, {
    "cache-control": "public, max-age=60",
    "netlify-cdn-cache-control": `public, s-maxage=${all ? 300 : 60}, stale-while-revalidate=600`,
  });
};
export const config = { path: "/api/rates" };
