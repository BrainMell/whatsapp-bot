'use strict';

const MAX = 3000;
const TTL = 72 * 3600 * 1000;
const fs = require('fs');
const path = require('path');
const store = new Map();
const FILE = path.resolve(process.cwd(), 'temp', 'viewonce-cache.json');
let dirty = false;
let saveTimer = null;

const replacer = (k, v) => {
  if (v && v.type === 'Buffer' && Array.isArray(v.data)) return { __b64: Buffer.from(v.data).toString('base64') };
  if (v instanceof Uint8Array) return { __b64: Buffer.from(v).toString('base64') };
  return v;
};
const reviver = (k, v) => (v && typeof v === 'object' && typeof v.__b64 === 'string' ? Buffer.from(v.__b64, 'base64') : v);

function save() {
  if (!dirty) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify([...store.entries()], replacer));
    fs.renameSync(tmp, FILE);
  } catch (e) { /* best effort */ }
}

function load() {
  try {
    if (!fs.existsSync(FILE)) return;
    const arr = JSON.parse(fs.readFileSync(FILE, 'utf8'), reviver);
    const now = Date.now();
    for (const [k, v] of arr) if (v && now - v.at < TTL) store.set(k, v);
  } catch (e) { /* ignore corrupt cache */ }
}

load();
saveTimer = setInterval(save, 20000);
if (saveTimer.unref) saveTimer.unref();
process.on('exit', save);

const WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
const SHELLS = ['ephemeralMessage', 'documentWithCaptionMessage', 'editedMessage', 'botInvokeMessage', 'associatedChildMessage'];
const MEDIA = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };

function unwrap(msg) {
  let cur = msg;
  let wrapped = false;
  for (let i = 0; i < 8 && cur; i++) {
    let next = null;
    for (const k of WRAPPERS) if (cur[k] && cur[k].message) { next = cur[k].message; wrapped = true; break; }
    if (!next) for (const k of SHELLS) if (cur[k] && cur[k].message) { next = cur[k].message; break; }
    if (!next) break;
    cur = next;
  }
  return { inner: cur, wrapped };
}

function flagged(obj, depth) {
  if (!obj || typeof obj !== 'object' || depth > 5) return false;
  if (obj.viewOnce === true) return true;
  for (const k of Object.keys(obj)) {
    if (k === 'contextInfo' || k === 'mediaKey' || k === 'jpegThumbnail') continue;
    const v = obj[k];
    if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array) && flagged(v, depth + 1)) return true;
  }
  return false;
}

function textOf(inner) {
  if (!inner) return '';
  if (typeof inner.conversation === 'string') return inner.conversation;
  const ext = inner.extendedTextMessage;
  if (ext && typeof ext.text === 'string') return ext.text;
  for (const k of Object.keys(inner)) {
    const v = inner[k];
    if (v && typeof v === 'object' && typeof v.text === 'string') return v.text;
  }
  return '';
}

function analyze(message) {
  if (!message || typeof message !== 'object') return null;
  const { inner, wrapped } = unwrap(message);
  if (!inner) return null;
  const isVO = wrapped || flagged(inner, 0);
  if (!isVO) return null;
  for (const k of Object.keys(MEDIA)) {
    if (inner[k]) return { kind: MEDIA[k], media: inner[k], mentions: (inner[k].contextInfo && inner[k].contextInfo.mentionedJid) || [] };
  }
  const text = textOf(inner).trim();
  if (text) {
    const ext = inner.extendedTextMessage;
    const mentions = (ext && ext.contextInfo && ext.contextInfo.mentionedJid) || [];
    return { kind: 'text', text, mentions };
  }
  return { kind: 'unknown', keys: Object.keys(inner) };
}

function note(m) {
  try {
    if (!m || !m.key || !m.key.id || !m.message) return;
    const a = analyze(m.message);
    if (!a) return;
    const now = Date.now();
    store.set(m.key.id, {
      at: now,
      ts: Number((m.messageTimestamp && (m.messageTimestamp.low !== undefined ? m.messageTimestamp.low : m.messageTimestamp)) || 0) * 1000 || now,
      chatId: m.key.remoteJid,
      sender: m.key.participant || m.key.remoteJid,
      pushName: m.pushName || null,
      analysis: a,
    });
    dirty = true;
    if (store.size > MAX) {
      for (const [k, v] of store) {
        if (now - v.at > TTL || store.size > MAX) store.delete(k);
        if (store.size <= MAX * 0.9) break;
      }
    }
  } catch (e) { /* ignore */ }
}

function get(id) {
  const v = store.get(id);
  if (!v) return null;
  if (Date.now() - v.at > TTL) { store.delete(id); return null; }
  return v;
}

function fromQuoted(quotedContent) {
  const a = analyze(quotedContent);
  return a && a.kind !== 'unknown' ? a : null;
}

module.exports = { note, get, analyze, fromQuoted };
