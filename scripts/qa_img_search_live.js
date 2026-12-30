const path = require("path");
const gs = require(path.join(__dirname, "..", "core", "utils", "goImageService")).getShared();
const axios = require("axios");

function sig(list) { return JSON.stringify(list.slice(0, 6).map((u) => u.url || u)); }
const imgs = (r) => (r && r.images) || [];
function rel(list, words) {
  const hay = list.slice(0, 8).map((u) => JSON.stringify(u)).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w.toLowerCase()));
}

(async () => {
  const results = [];
  const t = (name, ok, extra) => results.push((ok ? "PASS" : "FAIL") + " — " + name + (extra ? " | " + extra : ""));

  const k1r = await gs.searchPinterest("kaguya shinomiya", 12);
  const k1 = imgs(k1r);
  const k2r = await gs.searchPinterest("kaguya shinomiya", 12);
  const k2 = imgs(k2r);
  t("kaguya run1 returns images", Array.isArray(k1) && k1.length > 0, "n=" + (k1 || []).length + " host0=" + ((k1[0] && (k1[0].url || k1[0])) || "?").slice(0, 70));
  t("kaguya run2 returns images", Array.isArray(k2) && k2.length > 0, "n=" + (k2 || []).length);
  t("kaguya two sets differ (shuffle)", sig(k1 || []) !== sig(k2 || []));
  t("kaguya relevance (echo or anilist-gated)", rel(k1 || [], ["kaguya"]) || String((k1[0] && (k1[0].url || k1[0])) || "").includes("anilist.co"));

  const er = await gs.searchPinterest("eiffel tower", 10);
  const e = imgs(er);
  t("eiffel tower returns images", Array.isArray(e) && e.length > 0, "n=" + (e || []).length);
  t("eiffel relevance", rel(e || [], ["eiffel"]));

  const aotr = await gs.searchPinterest("attack on titan", 10);
  const aot = imgs(aotr);
  t("attack on titan returns images", Array.isArray(aot) && aot.length > 0, "n=" + (aot || []).length);
  t("aot relevance", rel(aot || [], ["attack", "titan"]) || rel(aot || [], ["shingeki"]));

  const obsr = await gs.searchPinterest("ye ziyun tales of demons and gods", 10);
  const obs = imgs(obsr);
  t("obscure query relevant or honest-empty", Array.isArray(obs) && (obs.length === 0 || rel(obs, ["ziyun"]) || String((obs[0] && (obs[0].url || obs[0])) || "").includes("anilist.co")), "n=" + (obs || []).length);

  const gr = await gs.searchPinterest("goku", 15);
  const g = imgs(gr);
  let alive = 0;
  for (const item of (g || []).slice(0, 10)) {
    const u = item.url || item;
    try { const r = await axios.head(u, { timeout: 6000, maxRedirects: 3 }); if (r.status < 400 && (r.headers["content-type"] || "").startsWith("image/")) alive++; } catch (_e2) { try { const r2 = await axios.get(u, { timeout: 6000, responseType: "arraybuffer", maxRedirects: 3 }); if (r2.status < 400) alive++; } catch (_e3) {} }
    if (alive >= 5) break;
  }
  t("img 5 goku: at least 5 sendable images", (g || []).length >= 5 && alive >= 5, "returned=" + (g || []).length + " alive=" + alive);

  let fails = 0;
  for (const r of results) { console.log(r); if (r.startsWith("FAIL")) fails++; }
  console.log("=== img search live: " + (results.length - fails) + "/" + results.length + " ===");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e && e.message); process.exit(2); });
