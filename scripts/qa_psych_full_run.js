const path = require("path");
const pt = require(path.join(__dirname, "..", "core", "games", "psychtests", "index.js"));
const system = require(path.join(__dirname, "..", "core", "utils", "system"));

function mockSock() {
  const s = { sent: [] };
  s.sendMessage = async (jid, content) => { s.sent.push({ jid, content }); return { key: { id: "m" + s.sent.length, fromMe: true } }; };
  s.sendPresenceUpdate = async () => {};
  return s;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const out = [];
  const t = (n, ok, x) => out.push((ok ? "PASS" : "FAIL") + " - " + n + (x ? " | " + x : ""));
  const chat = "qa:psy2";
  const sock = mockSock();
  const ctx = (sender, name) => ({ sock, chatId: chat, sender, prefix: ".", BOT_MARKER: "", name, store: system, botId: "Goten" });
  const A = "15550000031@s.whatsapp.net", B = "15550000032@s.whatsapp.net";
  const qOf = (e) => (e && e.content && typeof e.content.text === "string" && /1 · /.test(e.content.text)) ? (e.content.text.match(/\*([^*]+)\*/g) || []).join("") : null;

  const moodSequences = [];
  for (const [kind, user, tag] of [["sins", A, "A"], ["politics", A, "A"], ["mood", A, "A"], ["mood", B, "B"]]) {
    const mark = sock.sent.length;
    await pt.command(ctx(user, "QA"), kind);
    for (let i = 0; i < 30 && pt.active(chat, user); i++) { await pt.answer(ctx(user, "QA"), String((i % 5) + 1)); await sleep(1150); }
    let img = null, vid = null;
    for (let i = 0; i < 90 && !(img && vid); i++) { await sleep(2000); img = sock.sent.slice(mark).find((x) => x.content && x.content.image); vid = sock.sent.slice(mark).find((x) => x.content && x.content.video); }
    t(tag + "/" + kind + ": full run finishes + chart image", !!img && Buffer.isBuffer(img.content.image) && img.content.image.length > 30000, img ? (img.content.image.length / 1024).toFixed(0) + "KB" : "missing");
    t(tag + "/" + kind + ": animated clip", !!vid && Buffer.isBuffer(vid.content.video) && vid.content.video.length > 10000, vid ? (vid.content.video.length / 1024).toFixed(0) + "KB" : "missing");
    if (kind === "mood") moodSequences.push(sock.sent.slice(mark).map(qOf).filter(Boolean).join("|"));
  }

  t("mood questions differ between runs", moodSequences.length === 2 && moodSequences[0].length > 0 && moodSequences[0] !== moodSequences[1], "len1=" + moodSequences[0].length + " len2=" + moodSequences[1].length);

  const before = sock.sent.filter((x) => x.content && x.content.image).length;
  await pt.command(ctx(A, "QA"), "last");
  let after = before;
  for (let i = 0; i < 30; i++) { await sleep(2000); after = sock.sent.filter((x) => x.content && x.content.image).length; if (after > before) break; }
  t("test last re-renders the chart", after > before, after + " imgs");

  let fails = 0;
  for (const r of out) { console.log(r); if (r.startsWith("FAIL")) fails++; }
  console.log("=== psych full runs: " + (out.length - fails) + "/" + out.length + " ===");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e && e.message); process.exit(2); });
