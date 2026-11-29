'use strict';
// 🧪 Simulated WhatsApp: boots the REAL engine with a mock baileys socket + no database.
//   const sim = await require('./wa_sim').boot({ prefix: '.j', botId: 'Joker' });
//   const out = await sim.say({ chat, from, text });   // -> { texts:[], media:[{kind,file,caption}], reacts:[], raw:[] }
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const { EventEmitter } = require('events');
const ROOT = path.resolve(__dirname, '..', '..');
process.chdir(ROOT);
process.env.WA_SIM_NO_COOLDOWN = '1'; // sim only: skip the 5s per-user command cooldown
process.env.GO_IMAGE_SERVICE_URL = process.env.GO_IMAGE_SERVICE_URL || 'http://127.0.0.1:1';
delete process.env.MONGO_URI;
process.env.GROQ_API_KEYS = process.env.GROQ_API_KEYS || 'gsk_sim_dummy_key'; // engine boot needs >=1 key (LLM calls just fail)

const state = { log: [], seq: 0, outDir: null, groups: new Map(), sock: null };

// ---- module hooks: no DB, mock baileys socket -------------------------------------------------------
const origLoad = Module._load;
function mockSockFactory() {
  const ev = new EventEmitter(); ev.setMaxListeners(0);
  let procHandler = null;
  const evx = { on: (e, f) => ev.on(e, f), off: (e, f) => ev.off(e, f), removeAllListeners: (e) => ev.removeAllListeners(e), emit: (e, d) => { ev.emit(e, d); if (procHandler) procHandler({ [e]: d }); }, process: (h) => { procHandler = h; }, buffer() {}, flush() {}, createBufferedFunction: (f) => f, isBuffering: () => false };
  const rec = (kind, chatId, content, opts) => {
    const entry = { seq: ++state.seq, kind, chatId, t: Date.now() };
    if (content && typeof content === 'object') {
      for (const k of ['image', 'video', 'sticker', 'audio', 'document']) {
        if (content[k]) {
          const buf = Buffer.isBuffer(content[k]) ? content[k] : content[k] && content[k].url && fs.existsSync(content[k].url) ? fs.readFileSync(content[k].url) : null;
          const ext = { image: /^\x89PNG/.test(buf ? buf.slice(0, 4).toString('latin1') : '') ? 'png' : 'jpg', video: 'mp4', sticker: 'webp', audio: 'ogg', document: 'bin' }[k];
          const file = buf && state.outDir ? path.join(state.outDir, `${String(entry.seq).padStart(4, '0')}_${k}.${ext}`) : null;
          if (file) fs.writeFileSync(file, buf);
          entry.media = { kind: k, file, bytes: buf ? buf.length : 0, gif: !!content.gifPlayback };
          entry.caption = content.caption || '';
        }
      }
      if (typeof content.text === 'string') entry.text = content.text;
      if (content.react) entry.react = content.react.text;
      if (content.poll) entry.poll = content.poll;
      if (content.delete) entry.deleted = true;
      if (content.edit) entry.edit = true;
      if (content.buttons || content.sections || content.listType || content.templateButtons) entry.interactive = true;
    }
    state.log.push(entry); return entry;
  };
  const sock = {
    ev: evx, type: 'mock',
    user: { id: '2340000000001:1@s.whatsapp.net', lid: '999999999999:1@lid', name: 'Joker' },
    authState: { creds: { me: { id: '2340000000001:1@s.whatsapp.net', name: 'Joker' }, registered: true }, keys: { get: async () => ({}), set: async () => {} } },
    ws: Object.assign(new EventEmitter(), { readyState: 1, isOpen: true, close() {}, on() {} }),
    sendMessage: async (chatId, content, opts) => { rec('send', chatId, content, opts); return { key: { remoteJid: chatId, fromMe: true, id: 'SIM' + state.seq }, message: content }; },
    relayMessage: async (chatId, message, opts) => { rec('relay', chatId, null, opts); state.log[state.log.length - 1].relayKeys = Object.keys(message || {}); return (opts && opts.messageId) || 'SIM'; },
    groupMetadata: async (jid) => { const g = state.groups.get(jid); if (g) return g; return { id: jid, subject: 'Sim Group', owner: undefined, participants: [], size: 0 }; },
    groupFetchAllParticipating: async () => Object.fromEntries([...state.groups.entries()]),
    onWhatsApp: async (...j) => j.flat().map((x) => ({ jid: x, exists: true })),
    profilePictureUrl: async () => { throw new Error('no pfp'); },
    fetchStatus: async () => [], updateMediaMessage: async (m) => m, waUploadToServer: async () => ({ mediaUrl: 'https://x/y', directPath: '/y', handle: 'h' }),
    sendPresenceUpdate: async () => {}, presenceSubscribe: async () => {}, readMessages: async () => {}, sendReceipt: async () => {},
    groupParticipantsUpdate: async (g, p, a) => { rec('groupParticipantsUpdate', g, { text: `${a} ${p.join(',')}` }); return p.map((x) => ({ status: '200', jid: x })); },
    groupUpdateSubject: async () => {}, groupUpdateDescription: async () => {}, groupSettingUpdate: async () => {}, updateBlockStatus: async () => {},
    logout: async () => {}, end: () => {}, query: async () => ({}), getBusinessProfile: async () => null, fetchBlocklist: async () => [],
  };
  state.sock = sock;
  // anything else the engine pokes at: harmless async no-op
  return new Proxy(sock, { get: (t, p) => (p in t ? t[p] : (typeof p === 'string' && !/^(then|toJSON|inspect|constructor)$/.test(p) ? async () => undefined : undefined)) });
}
Module._load = function (request, parent, isMain) {
  if (request === '@whiskeysockets/baileys') {
    const real = origLoad.apply(this, arguments);
    const wrapped = Object.create(real);
    const f = function makeWASocket() { const s = mockSockFactory(); setImmediate(() => s.ev.emit('connection.update', { connection: 'open' })); return s; };
    Object.defineProperty(wrapped, 'default', { value: f });
    Object.defineProperty(wrapped, 'makeWASocket', { value: f });
    Object.defineProperty(wrapped, 'useMultiFileAuthState', { value: async () => ({ state: { creds: { me: { id: '2340000000001:1@s.whatsapp.net', name: 'Joker' }, registered: true, noiseKey: {}, signedIdentityKey: {}, signedPreKey: {}, registrationId: 1, advSecretKey: 'x', processedHistoryMessages: [], nextPreKeyId: 1, firstUnuploadedPreKeyId: 1, accountSyncCounter: 0, accountSettings: {} }, keys: {} }, saveCreds: async () => {} }) });
    Object.defineProperty(wrapped, 'fetchLatestBaileysVersion', { value: async () => ({ version: [2, 3000, 1], isLatest: true }) });
    Object.defineProperty(wrapped, 'makeCacheableSignalKeyStore', { value: (k) => k });
    return wrapped;
  }
  const resolved = (() => { try { return Module._resolveFilename(request, parent); } catch (e) { return ''; } })();
  if (resolved === path.join(ROOT, 'db.js')) return async () => {};
  return origLoad.apply(this, arguments);
};

function seedPlayer(economy, jid, over = {}) {
  const base = {
    userId: jid, wallet: 250000, bank: 50000, registered: true, nickname: over.nickname || jid.split('@')[0],
    stats: {}, progression: { level: 30, xp: 0, statPoints: 10, skillPoints: 5 }, adventurerRank: 'C', inventory: {},
  };
  economy.economyData.set(jid, { ...base, ...over, progression: { ...base.progression, ...(over.progression || {}) } });
}

async function boot(opts = {}) {
  const prefix = opts.prefix || '.j', botId = opts.botId || 'Joker';
  state.outDir = opts.outDir || fs.mkdtempSync(path.join(os.tmpdir(), 'wasim-'));
  fs.mkdirSync(state.outDir, { recursive: true });
  try { require('mongoose').set('bufferCommands', false); require('./memdb').install(); } catch (e) { console.error('[sim] memdb', e); }
  const inst = fs.mkdtempSync(path.join(os.tmpdir(), `inst-${botId}-`));
  fs.writeFileSync(path.join(inst, 'botConfig.json'), JSON.stringify({ botId, botName: botId, prefix, siblings: [], enabled: true, currency: { symbol: 'Ꞩ', name: 'Zeni' } }));
  fs.mkdirSync(path.join(inst, 'auth'), { recursive: true });
  const { BotConfig } = require(path.join(ROOT, 'botConfig'));
  const cfg = new BotConfig(inst);
  const engine = require(path.join(ROOT, 'core/engine'));
  const economy = require(path.join(ROOT, 'core/rpg/systems/economy/economy'));
  global.WA_INSTANCE_DIR = inst;
  engine.startBot(cfg).catch((e) => console.error('[sim] startBot failed', e));
  const t0 = Date.now();
  while (!state.sock && Date.now() - t0 < 60000) await new Promise((r) => setTimeout(r, 200));
  if (!state.sock) throw new Error('sim: socket never created');
  await new Promise((r) => setTimeout(r, opts.settleMs || 3000));
  const sim = {
    state, engine, economy, prefix, cfg, asBot: (fn) => require(path.join(ROOT, 'botConfig')).storage.run(cfg, fn), outDir: state.outDir, seedPlayer: (jid, o) => seedPlayer(economy, jid, o),
    group(jid, subject, members, admins = []) {
      try { const sys = require(path.join(ROOT, 'core/utils/system')); const cur = state.enabledGcs || (state.enabledGcs = []); if (!cur.includes(jid)) cur.push(jid); sys.set('_shared_enabled_gcs', cur.slice()); } catch (e) { /* persisted so the 30s gate refresh keeps it */ }
      try { if (global.sharedEnabledGcs) global.sharedEnabledGcs.add(jid); } catch (e) { /* master GC gate: sim group must be enabled or the bot ignores it */ }
      state.groups.set(jid, { id: jid, subject, owner: admins[0], size: members.length, creation: 1700000000, desc: 'sim', announce: false, restrict: false,
        participants: members.map((j) => ({ id: j, admin: admins.includes(j) ? 'admin' : null })) });
    },
    /** send one message through the real upsert handler; resolves when the bot has been quiet for `quietMs` */
    async say({ chat, from, text, name, quoted, mentions, quietMs = 900, maxMs = 25000, image }) {
      const start = state.log.length;
      const isGroup = chat.endsWith('@g.us');
      const msg = { key: { remoteJid: chat, fromMe: false, id: 'IN' + (++state.seq), ...(isGroup ? { participant: from } : {}) }, pushName: name || from.split('@')[0], messageTimestamp: Math.floor(Date.now() / 1000),
        message: image ? { imageMessage: { caption: text, mimetype: 'image/png' } } : (quoted || mentions ? { extendedTextMessage: { text, contextInfo: { ...(quoted ? { stanzaId: quoted.id || 'Q1', participant: quoted.from, quotedMessage: quoted.message || { conversation: 'quoted' } } : {}), ...(mentions ? { mentionedJid: mentions } : {}) } } } : { conversation: text }) };
      state.sock.ev.emit('messages.upsert', { messages: [msg], type: 'notify' });
      const t0 = Date.now(); let last = Date.now(); let n = state.log.length;
      while (Date.now() - t0 < maxMs) {
        await new Promise((r) => setTimeout(r, 120));
        if (state.log.length !== n) { n = state.log.length; last = Date.now(); }
        else if (Date.now() - last > quietMs && n > start) break;
        else if (Date.now() - t0 > 3500 && n === start) break;
      }
      const raw = state.log.slice(start);
      return { texts: raw.filter((e) => e.text).map((e) => e.text), media: raw.filter((e) => e.media).map((e) => ({ ...e.media, caption: e.caption })), reacts: raw.filter((e) => e.react).map((e) => e.react), raw, ms: Date.now() - t0 };
    },
  };
  return sim;
}
module.exports = { boot, state };
