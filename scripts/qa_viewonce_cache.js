const path = require("path");
const CacheMod = "/home/ubuntu/whatsapp-bot/core/utils/viewOnceCache.js";

function mkMedia(kind, extra) {
  const inner = { [kind + "Message"]: Object.assign({ viewOnce: true, url: "https://mmg.example/" + kind + ".bin", mimetype: "image/jpeg" }, extra || {}) };
  return { message: { viewOnceMessage: { message: inner } } };
}
function mkMsg(id, content) {
  return { key: { id, remoteJid: "qa:vo@g.us", participant: "15550000009@s.whatsapp.net", fromMe: false }, message: content, pushName: "QA", messageTimestamp: { low: Math.floor(Date.now() / 1000) } };
}

(async () => {
  const out = [];
  const t = (n, ok, x) => out.push((ok ? "PASS" : "FAIL") + " - " + n + (x ? " | " + x : ""));
  let vc = require(CacheMod);

  const ids = {};
  for (const kind of ["image", "video", "audio"]) {
    const id = "VOQ-" + kind;
    ids[kind] = id;
    const a = vc.analyze(mkMedia(kind).message);
    t("analyze detects view-once " + kind, a && a.kind === kind, a && a.kind);
    vc.note(mkMsg(id, mkMedia(kind).message));
    const got = vc.get(id);
    t("cache roundtrip " + kind, !!got && got.analysis.kind === kind);
  }
  const plain = mkMsg("VOQ-plain", { conversation: "just a normal text" });
  vc.note(plain);
  t("non-view-once NOT cached", vc.get("VOQ-plain") === null);
  t("analyze rejects non-view-once", vc.analyze(plain.message) === null);

  await new Promise((r) => setTimeout(r, 21500));
  delete require.cache[require.resolve(CacheMod)];
  vc = require(CacheMod);
  const persisted = vc.get(ids.image) && vc.get(ids.video) && vc.get(ids.audio);
  t("cache survives restart (load restores)", !!persisted);

  let fails = 0;
  for (const r of out) { console.log(r); if (r.startsWith("FAIL")) fails++; }
  console.log("=== view-once cache: " + (out.length - fails) + "/" + out.length + " ===");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("ERR", e.message); process.exit(2); });
