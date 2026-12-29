'use strict';

const { TESTS, draw } = require('./banks');
const { score } = require('./scoring');
const charts = require('./charts');

const sessions = new Map();
const IDLE_MS = 20 * 60 * 1000;
const LAST_KEY = (botId, sender) => `psy_last_${botId}_${sender}`;
const LETTERS = ['a', 'b', 'c', 'd', 'e'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ALIASES = {
  sins: 'sins', sin: 'sins', virtues: 'sins', virtue: 'sins', sv: 'sins',
  politics: 'politics', political: 'politics', pol: 'politics', spectrum: 'politics', compass: 'politics',
  mood: 'mood', depression: 'mood', feelings: 'mood', checkin: 'mood',
};

function keyOf(chatId, sender) {
  return `${chatId}|${sender}`;
}

function bar(done, total) {
  const n = 12;
  const f = Math.round((done / total) * n);
  return '▰'.repeat(f) + '▱'.repeat(n - f);
}

function questionText(sess) {
  const t = TESTS[sess.kind];
  const i = sess.i;
  const total = sess.qs.length;
  const lines = [
    `${t.emoji} *${t.title}* · ${i + 1}/${total}`,
    `${bar(i, total)} ${Math.round((i / total) * 100)}%`,
    '',
    `*${sess.qs[i].text}*`,
    '',
    ...t.scale.map((s, k) => `${k + 1} · ${s}`),
    '',
    `_reply 1-5${i > 0 ? ' · back' : ''} · stop_`,
  ];
  return lines.join('\n');
}

function menuText(prefix) {
  const keys = Object.keys(TESTS);
  return [
    '🔮 *Personality Lab*',
    '',
    ...keys.map((k) => `${TESTS[k].emoji} \`${prefix} test ${k}\`\n   ${TESTS[k].blurb}`),
    '',
    `\`${prefix} test last\` shows your latest result chart.`,
    'Answer with plain numbers. It takes about two minutes.',
  ].join('\n');
}

async function dropMsg(sock, chatId, key) {
  if (!key) return;
  try { await sock.sendMessage(chatId, { delete: key }); } catch (e) { /* ignore */ }
}

async function ask(ctx, sess) {
  const { sock, chatId, BOT_MARKER } = ctx;
  try { await sock.sendPresenceUpdate('composing', chatId); } catch (e) { /* ignore */ }
  const sent = await sock.sendMessage(chatId, { text: BOT_MARKER + questionText(sess) });
  const old = sess.lastKey;
  sess.lastKey = sent && sent.key;
  await dropMsg(sock, chatId, old);
}

async function start(ctx, kind) {
  const { sock, chatId, sender, BOT_MARKER } = ctx;
  const t = TESTS[kind];
  const sess = { kind, qs: draw(kind), i: 0, answers: [], lastKey: null, name: ctx.name, touched: Date.now() };
  sessions.set(keyOf(chatId, sender), sess);
  await sock.sendMessage(chatId, { text: BOT_MARKER + `${t.emoji} *${t.title}*\n${t.intro.replace(/\*\*/g, '*')}\n\n_${sess.qs.length} questions, freshly shuffled each time. Reply with the number._` });
  await sleep(900);
  await ask(ctx, sess);
}

async function finish(ctx, sess) {
  const { sock, chatId, sender, BOT_MARKER, store, botId } = ctx;
  sessions.delete(keyOf(chatId, sender));
  await dropMsg(sock, chatId, sess.lastKey);
  const t = TESTS[sess.kind];
  const steps = {
    sins: ['😇 weighing your virtues…', '😈 counting your sins…', '🕯️ drawing the wheel…'],
    politics: ['🧭 plotting your axes…', '📍 finding your neighbours…', '🗺️ drawing the map…'],
    mood: ['🫧 reading the last two weeks…', '🌡️ balancing the dials…', '🌿 drawing the chart…'],
  }[sess.kind];
  let msg = await sock.sendMessage(chatId, { text: BOT_MARKER + steps[0] });
  const key = msg && msg.key;
  for (let s = 1; s < steps.length; s++) {
    await sleep(1100);
    try { await sock.sendMessage(chatId, { text: BOT_MARKER + steps[s], edit: key }); } catch (e) { /* ignore */ }
  }
  const data = score({ ...t, questions: sess.qs }, sess.answers);
  const name = sess.name || 'You';
  let png;
  try {
    await charts.prepare(sess.kind);
    png = charts.renderStill(sess.kind, data, name);
  } catch (e) {
    console.error('[psychtests] render failed:', e.message);
    await dropMsg(sock, chatId, key);
    await sock.sendMessage(chatId, { text: BOT_MARKER + `${t.emoji} *${data.title}*\n\n${data.text}` });
    return;
  }
  await dropMsg(sock, chatId, key);
  const caption = BOT_MARKER + `${t.emoji} *${data.title}*\n_${t.title} · ${name}_`;
  await sock.sendMessage(chatId, { image: png, mimetype: 'image/png', caption });
  try { if (store) store.set(LAST_KEY(botId, sender), { kind: sess.kind, data, name, ts: Date.now() }); } catch (e) { /* ignore */ }
  try {
    const { encode } = require('../clipEncode');
    const OW = 720;
    const OH = Math.round((OW * charts.H) / charts.W / 2) * 2;
    const mp4 = await encode(() => charts.frames(sess.kind, data, name, { w: OW, fps: 20 }), { W: OW, H: OH, FPS: 20, crf: 24, prefix: 'psy' });
    await sock.sendMessage(chatId, { video: mp4, mimetype: 'video/mp4', gifPlayback: true, caption: BOT_MARKER + '✨ your chart, live' });
  } catch (e) {
    console.error('[psychtests] clip failed:', e.message);
  }
}

async function command(ctx, arg) {
  const { sock, chatId, sender, prefix, BOT_MARKER, store, botId } = ctx;
  const a = String(arg || '').trim().toLowerCase();
  const k = keyOf(chatId, sender);
  if (!a || a === 'help' || a === 'list') {
    await sock.sendMessage(chatId, { text: BOT_MARKER + menuText(prefix) });
    return true;
  }
  if (a === 'stop' || a === 'cancel' || a === 'quit') {
    const sess = sessions.get(k);
    if (!sess) {
      await sock.sendMessage(chatId, { text: BOT_MARKER + 'you have no test running.' });
      return true;
    }
    sessions.delete(k);
    await dropMsg(sock, chatId, sess.lastKey);
    await sock.sendMessage(chatId, { text: BOT_MARKER + '🛑 test stopped. start again whenever.' });
    return true;
  }
  if (a === 'last') {
    const rec = store && store.get(LAST_KEY(botId, sender));
    if (!rec) {
      await sock.sendMessage(chatId, { text: BOT_MARKER + `no saved result yet. try \`${prefix} test\`.` });
      return true;
    }
    try {
      await charts.prepare(rec.kind);
      const png = charts.renderStill(rec.kind, rec.data, rec.name || ctx.name || 'You');
      await sock.sendMessage(chatId, { image: png, mimetype: 'image/png', caption: BOT_MARKER + `${TESTS[rec.kind].emoji} *${rec.data.title}*` });
    } catch (e) {
      await sock.sendMessage(chatId, { text: BOT_MARKER + `${rec.data.title}\n\n${rec.data.text}` });
    }
    return true;
  }
  const kind = ALIASES[a];
  if (!kind) {
    await sock.sendMessage(chatId, { text: BOT_MARKER + menuText(prefix) });
    return true;
  }
  await start(ctx, kind);
  return true;
}

async function answer(ctx, raw) {
  const { sock, chatId, sender, BOT_MARKER } = ctx;
  const k = keyOf(chatId, sender);
  const sess = sessions.get(k);
  if (!sess) return false;
  if (Date.now() - sess.touched > IDLE_MS) {
    sessions.delete(k);
    return false;
  }
  const w = String(raw || '').trim().toLowerCase();
  if (w === 'stop' || w === 'cancel') {
    sessions.delete(k);
    await dropMsg(sock, chatId, sess.lastKey);
    await sock.sendMessage(chatId, { text: BOT_MARKER + '🛑 test stopped. start again whenever.' });
    return true;
  }
  if (w === 'back') {
    if (sess.i > 0) { sess.i--; sess.answers.pop(); }
    sess.touched = Date.now();
    await ask(ctx, sess);
    return true;
  }
  let n = /^[1-5]$/.test(w) ? Number(w) : LETTERS.indexOf(w) + 1;
  if (!(n >= 1 && n <= 5)) return false;
  const t = TESTS[sess.kind];
  sess.answers[sess.i] = n;
  sess.i++;
  sess.touched = Date.now();
  if (sess.i >= sess.qs.length) {
    finish(ctx, sess).catch((e) => console.error('[psychtests] finish error:', e.message));
    return true;
  }
  await ask(ctx, sess);
  return true;
}

function active(chatId, sender) {
  return sessions.has(keyOf(chatId, sender));
}

module.exports = { command, answer, active, TESTS };
