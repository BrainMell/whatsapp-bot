'use strict';
// Minimal in-memory stand-in for the mongoose models (sim only). Good enough for KV + simple collections.
const mongoose = require('mongoose');
const stores = new Map();
const col = (m) => { const n = m.modelName; if (!stores.has(n)) stores.set(n, []); return stores.get(n); };
const clone = (o) => (o === undefined ? o : JSON.parse(JSON.stringify(o)));
const getPath = (o, p) => String(p).split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
function setPath(o, p, v) { const ks = String(p).split('.'); let c = o; for (let i = 0; i < ks.length - 1; i++) { if (c[ks[i]] == null || typeof c[ks[i]] !== 'object') c[ks[i]] = {}; c = c[ks[i]]; } c[ks[ks.length - 1]] = v; }
function delPath(o, p) { const ks = String(p).split('.'); let c = o; for (let i = 0; i < ks.length - 1; i++) { if (c == null) return; c = c[ks[i]]; } if (c) delete c[ks[ks.length - 1]]; }
function matches(doc, q) {
  if (!q) return true;
  for (const [k, v] of Object.entries(q)) {
    if (k === '$or') { if (!v.some((s) => matches(doc, s))) return false; continue; }
    if (k === '$and') { if (!v.every((s) => matches(doc, s))) return false; continue; }
    const dv = getPath(doc, k);
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && Object.keys(v).some((x) => x[0] === '$')) {
      for (const [op, a] of Object.entries(v)) {
        if (op === '$in' && !a.some((x) => (Array.isArray(dv) ? dv.includes(x) : dv === x))) return false;
        if (op === '$nin' && a.some((x) => dv === x)) return false;
        if (op === '$ne' && dv === a) return false;
        if (op === '$gt' && !(dv > a)) return false; if (op === '$gte' && !(dv >= a)) return false;
        if (op === '$lt' && !(dv < a)) return false; if (op === '$lte' && !(dv <= a)) return false;
        if (op === '$exists' && ((dv !== undefined) !== !!a)) return false;
        if (op === '$regex' && !new RegExp(a, v.$options || '').test(String(dv))) return false;
      }
    } else if (Array.isArray(dv) && !Array.isArray(v)) { if (!dv.includes(v)) return false; }
    else if (JSON.stringify(dv) !== JSON.stringify(v)) return false;
  }
  return true;
}
function applyUpdate(doc, u, inserting) {
  if (!u) return;
  const hasOps = Object.keys(u).some((k) => k[0] === '$');
  if (!hasOps) { Object.assign(doc, clone(u)); return; }
  for (const [k, v] of Object.entries(u.$set || {})) setPath(doc, k, clone(v));
  if (inserting) for (const [k, v] of Object.entries(u.$setOnInsert || {})) setPath(doc, k, clone(v));
  for (const [k, v] of Object.entries(u.$inc || {})) setPath(doc, k, (Number(getPath(doc, k)) || 0) + v);
  for (const [k, v] of Object.entries(u.$unset || {})) delPath(doc, k);
  for (const [k, v] of Object.entries(u.$push || {})) { const a = getPath(doc, k) || []; if (v && v.$each) a.push(...clone(v.$each)); else a.push(clone(v)); setPath(doc, k, a); }
  for (const [k, v] of Object.entries(u.$addToSet || {})) { const a = getPath(doc, k) || []; if (!a.some((x) => JSON.stringify(x) === JSON.stringify(v))) a.push(clone(v)); setPath(doc, k, a); }
  for (const [k, v] of Object.entries(u.$pull || {})) { const a = getPath(doc, k) || []; setPath(doc, k, a.filter((x) => JSON.stringify(x) !== JSON.stringify(v))); }
}
class Q { constructor(fn) { this.fn = fn; this._sort = null; this._limit = 0; this._skip = 0; }
  lean() { return this; } select() { return this; } populate() { return this; } hint() { return this; } maxTimeMS() { return this; } session() { return this; }
  sort(s) { this._sort = s; return this; } limit(n) { this._limit = n; return this; } skip(n) { this._skip = n; return this; }
  exec() { return this.then(); }
  then(res, rej) { try { let r = this.fn(); if (Array.isArray(r)) { if (this._sort) { const [[k, d]] = Object.entries(this._sort); r = r.slice().sort((a, b) => ((getPath(a, k) > getPath(b, k)) ? 1 : -1) * (d < 0 ? -1 : 1)); } if (this._skip) r = r.slice(this._skip); if (this._limit) r = r.slice(0, this._limit); } return Promise.resolve(r).then(res, rej); } catch (e) { return Promise.reject(e).then(res, rej); } }
  catch(rej) { return this.then(undefined, rej); } }
const wrapDoc = (M, d) => { if (!d) return d; const c = clone(d); Object.defineProperty(c, 'save', { enumerable: false, value: async function () { const s = col(M); const i = s.findIndex((x) => x._id === this._id); const plain = clone(this); if (i >= 0) s[i] = plain; else s.push(plain); return this; } }); Object.defineProperty(c, 'toObject', { enumerable: false, value: function () { return clone(this); } }); Object.defineProperty(c, 'markModified', { enumerable: false, value: () => {} }); return c; };
function install() {
  const M = mongoose.Model;
  let idc = 1;
  M.find = function (q) { return new Q(() => col(this).filter((d) => matches(d, q)).map((d) => wrapDoc(this, d))); };
  M.findOne = function (q) { return new Q(() => wrapDoc(this, col(this).find((d) => matches(d, q)) || null)); };
  M.findById = function (id) { return M.findOne.call(this, { _id: id }); };
  M.countDocuments = function (q) { return new Q(() => col(this).filter((d) => matches(d, q)).length); };
  M.exists = function (q) { return new Q(() => (col(this).some((d) => matches(d, q)) ? { _id: 1 } : null)); };
  M.distinct = function (f, q) { return new Q(() => [...new Set(col(this).filter((d) => matches(d, q)).map((d) => getPath(d, f)))]); };
  M.aggregate = function () { return new Q(() => []); };
  M.findOneAndUpdate = function (q, u, o = {}) { return new Q(() => { const s = col(this); let d = s.find((x) => matches(x, q)); let ins = false; if (!d) { if (!o.upsert) return null; d = { _id: 'id' + idc++ }; for (const [k, v] of Object.entries(q || {})) if (k[0] !== '$' && (v === null || typeof v !== 'object')) setPath(d, k, v); s.push(d); ins = true; } const before = clone(d); applyUpdate(d, u, ins); return wrapDoc(this, o.new || o.returnDocument === 'after' ? d : before); }); };
  M.findByIdAndUpdate = function (id, u, o) { return M.findOneAndUpdate.call(this, { _id: id }, u, o); };
  M.updateOne = function (q, u, o = {}) { return new Q(() => { const r = M.findOneAndUpdate.call(this, q, u, { ...o, new: true }); return r.then ? r.then((x) => ({ acknowledged: true, matchedCount: x ? 1 : 0, modifiedCount: x ? 1 : 0, upsertedCount: 0 })) : r; }); };
  M.updateMany = function (q, u) { return new Q(() => { let n = 0; for (const d of col(this)) if (matches(d, q)) { applyUpdate(d, u, false); n++; } return { acknowledged: true, matchedCount: n, modifiedCount: n }; }); };
  M.replaceOne = function (q, doc, o = {}) { return M.updateOne.call(this, q, { $set: doc }, o); };
  M.deleteOne = function (q) { return new Q(() => { const s = col(this); const i = s.findIndex((d) => matches(d, q)); if (i >= 0) s.splice(i, 1); return { acknowledged: true, deletedCount: i >= 0 ? 1 : 0 }; }); };
  M.findOneAndDelete = function (q) { return new Q(() => { const s = col(this); const i = s.findIndex((d) => matches(d, q)); return i >= 0 ? s.splice(i, 1)[0] : null; }); };
  M.deleteMany = function (q) { return new Q(() => { const s = col(this); const keep = s.filter((d) => !matches(d, q)); const n = s.length - keep.length; stores.set(this.modelName, keep); return { acknowledged: true, deletedCount: n }; }); };
  M.create = async function (docs) { const arr = Array.isArray(docs) ? docs : [docs]; const out = arr.map((d) => { const c = { _id: 'id' + idc++, ...clone(d) }; col(this).push(c); return wrapDoc(this, c); }); return Array.isArray(docs) ? out : out[0]; };
  M.insertMany = async function (docs) { return M.create.call(this, docs); };
  M.bulkWrite = async function (ops) { for (const o of ops) { if (o.updateOne) await M.updateOne.call(this, o.updateOne.filter, o.updateOne.update, { upsert: o.updateOne.upsert }); if (o.deleteOne) await M.deleteOne.call(this, o.deleteOne.filter); if (o.insertOne) await M.create.call(this, o.insertOne.document); } return { ok: 1 }; };
  M.prototype.save = async function () { const m = this.constructor; const plain = clone(this.toObject ? this.toObject() : this); if (!plain._id) plain._id = 'id' + idc++; const s = col(m); const i = s.findIndex((d) => d._id === plain._id); if (i >= 0) s[i] = plain; else s.push(plain); return this; };
  M.createIndexes = async () => {}; M.ensureIndexes = async () => {}; M.syncIndexes = async () => {}; M.init = async () => {};
}
module.exports = { install, stores };
