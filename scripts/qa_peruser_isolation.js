const path = require("path");
const ap = require(path.join(__dirname, "..", "core", "utils", "audioPicker"));
const pt = require(path.join(__dirname, "..", "core", "games", "psychtests", "index.js"));

const results = [];
function t(name, ok, extra) {
  results.push((ok ? "PASS" : "FAIL") + " — " + name + (extra ? " | " + extra : ""));
}

function mockSock() {
  const s = { sent: [] };
  s.sendMessage = async (jid, content) => {
    s.sent.push({ jid, content });
    return { key: { id: "mock" + s.sent.length, fromMe: true } };
  };
  s.sendPresenceUpdate = async () => {};
  return s;
}
function mkMsg(sender) {
  return { key: { fromMe: false, participant: sender, remoteJid: "qa:iso" }, pushName: "qa" };
}

(async () => {
  const A = "15550000001@s.whatsapp.net";
  const B = "15550000002@s.whatsapp.net";
  const C = "15550000003@s.whatsapp.net";
  const chat = "qa:iso";
  const sock = mockSock();

  const lA = await ap.runAudioSearch(sock, chat, "eminem without me", mkMsg(A), { botMarker: "", owner: A });
  const lB = await ap.runAudioSearch(sock, chat, "daft punk one more time", mkMsg(B), { botMarker: "", owner: B });
  t("two owners in one chat both get lists", lA === true && lB === true);

  const pA = ap.resolveAudioPick(chat, "1", A);
  const pB = ap.resolveAudioPick(chat, "1", B);
  t("pick A comes from A list", pA.ok && /without me/i.test(pA.title || ""), pA.title);
  t("pick B comes from B list", pB.ok && /one more time/i.test(pB.title || ""), pB.title);
  t("A and B picks differ", (pA.title || "") !== (pB.title || ""));

  const ctxA = { sock, chatId: chat, sender: A, BOT_MARKER: "", name: "QA A" };
  const ctxB = { sock, chatId: chat, sender: B, BOT_MARKER: "", name: "QA B" };
  const ctxC = { sock, chatId: chat, sender: C, BOT_MARKER: "", name: "QA C" };
  await pt.command(ctxA, "mood");
  t("A test active, B untouched", pt.active(chat, A) === true && pt.active(chat, B) === false);
  await pt.command(ctxB, "sins");
  t("both tests active independently", pt.active(chat, A) === true && pt.active(chat, B) === true);
  const a1 = await pt.answer(ctxA, "3");
  t("A answer consumed by A session", a1 === true);
  t("A answering does not kill B session", pt.active(chat, A) === true && pt.active(chat, B) === true);
  const b1 = await pt.answer(ctxB, "2");
  t("B answer consumed by B session", b1 === true);
  t("B answering does not kill A session", pt.active(chat, A) === true && pt.active(chat, B) === true);
  const c1 = await pt.answer(ctxC, "1");
  t("third user with no session gets false", c1 === false);

  let fails = 0;
  for (const r of results) { console.log(r); if (r.startsWith("FAIL")) fails++; }
  console.log("=== per-user isolation: " + (results.length - fails) + "/" + results.length + " ===");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("HARNESS ERROR", e && e.message); process.exit(2); });
