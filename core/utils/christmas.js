'use strict';

const { AsyncLocalStorage } = require('async_hooks');
const System = require('../models/System');

const KEY = 'christmas_theme';
const GROUPS_KEY = 'christmas_groups';
const REFRESH_MS = 45 * 1000;
const NAME_RE = /omniverse|espace\s*priv|tavern/;

const als = new AsyncLocalStorage();
let flag = true;
let pinned = new Set();
const learned = new Map();

function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function refresh() {
  System.findOne({ key: KEY }).lean()
    .then((d) => { flag = d ? !!d.value : true; })
    .catch(() => {});
  System.findOne({ key: GROUPS_KEY }).lean()
    .then((d) => { pinned = new Set(Array.isArray(d && d.value) ? d.value : []); })
    .catch(() => {});
}
refresh();
const _t = setInterval(refresh, REFRESH_MS);
if (_t.unref) _t.unref();

function enter(chatId) {
  als.enterWith({ chatId: chatId || null });
}

function withChat(chatId, fn) {
  return als.run({ chatId: chatId || null }, fn);
}

function known(chatId) {
  return learned.has(chatId);
}

function learn(chatId, subject) {
  learned.set(chatId, NAME_RE.test(norm(subject)));
}

function chatAllowed(chatId) {
  if (!chatId || !String(chatId).endsWith('@g.us')) return false;
  return pinned.has(chatId) || learned.get(chatId) === true;
}

function on(chatId) {
  if (!flag) return false;
  const id = chatId || (als.getStore() || {}).chatId;
  return chatAllowed(id);
}

async function isEnabled() {
  try {
    const d = await System.findOne({ key: KEY }).lean();
    flag = d ? !!d.value : true;
  } catch (e) {}
  return flag;
}

async function setEnabled(v) {
  flag = !!v;
  await System.updateOne({ key: KEY }, { $set: { value: !!v } }, { upsert: true });
}

async function setGroup(chatId, enabled) {
  const next = new Set(pinned);
  if (enabled) next.add(chatId); else next.delete(chatId);
  pinned = next;
  if (!enabled) learned.set(chatId, false);
  await System.updateOne({ key: GROUPS_KEY }, { $set: { value: [...next] } }, { upsert: true });
}

function unbox(text) {
  if (typeof text !== 'string' || text.indexOf('┏') === -1) return text;
  return text
    .replace(/[❄️🎁 ]*┏━+┓[❄️🎁 ]*\n[ ]*┃[ ]*(.+?)[ ]*\n[❄️🎁 ]*┗━+┛[❄️🎁 ]*/g, (m, t) => (/🎄/.test(t) ? t : `🎄 ${t} 🎄`))
    .replace(/[ ]*┏━+┓[ ]*\n[ ]*┃[ ]*(.+?)[ ]*\n[ ]*┗━+┛/g, (m, t) => `🎄 ${t} 🎄`);
}

function head(text, left = '🎄', right = '❄️') {
  return on() ? `${left} *${text}* ${right}` : `*${text}*`;
}

// Buffers that already carry the festive treatment (cards, frames) - the generic image decorator skips these so nothing is
// framed twice. WeakSet: costs nothing and never keeps a buffer alive.
const _decorated = new WeakSet();
function markDecorated(buf) { try { if (buf && typeof buf === 'object') _decorated.add(buf); } catch (e) { /* ignore */ } return buf; }
function isDecorated(buf) { try { return !!buf && _decorated.has(buf); } catch (e) { return false; } }

module.exports = { unbox, markDecorated, isDecorated, on, isEnabled, setEnabled, setGroup, head, refresh, enter, withChat, known, learn, chatAllowed };
