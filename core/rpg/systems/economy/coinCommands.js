'use strict';
const economy = require('./economy');
const coinCard = require('./coinCard');

const sp = (p) => (/[a-z0-9]$/i.test(String(p || '')) ? `${p} ` : String(p || ''));

const RPG_GATED = new Set([
  'char', 'character', 'stats', 'kills', 'killcount', 'status', 'inventory', 'bag', 'inv', 'dismantle', 'equip', 'unequip',
  'use', 'enhance', 'blacksmith', 'repair', 'inspect', 'shop', 'buy', 'recipes', 'craft', 'brew', 'forge', 'cook', 'source',
  'mine', 'fish', 'fishing', 'cast', 'hunt', 'hunting', 'skill', 'skills', 'skilltree', 'st', 'abilities', 'allocate',
  'classes', 'evolve', 'trial', 'quest', 'solo', 'adventure', 'raid', 'dungeon', 'abyss', 'world', 'bounty', 'duel',
  'challenge', 'pvp', 'combat', 'summon', 'summons', 'summoncards', 'dragonlord', 'dglord', 'dragongod', 'rune', 'clinic',
  'heal', 'health', 'hospital', 'rank', 'adventurer', 'guild', 'listitem', 'unlistitem', 'buyitem', 'itemmarket', 'market',
  'upgrade', 'purse', 'coins', 'pouch', 'givecoin', 'givecoins', 'paycoin', 'sendcoin', 'cointrade', 'tradecoin',
  'profile', 'me', 'whois', 'cardstyle', 'setdefaultcard',
]);

function isAwakened(jid) {
  const u = economy.getUser(jid);
  return !!(u && u.core && u.core.awakened);
}

function gateMessage(prefix, registered = true) {
  if (!registered) return `🔮 *Sign up, then awaken.*\n\nThe RPG opens only to those whose Core has awakened.\n\n1. Send *${sp(prefix)}register <nickname>*\n2. Then send *${sp(prefix)}awaken*`;
  return `🔮 *Awaken first.*\n\nThe RPG opens only to those whose Core has awakened. Send *${sp(prefix)}awaken* to begin.`;
}

function nameOf(jid) {
  try { return economy.getDisplayName(jid) || 'Adventurer'; } catch (e) { return 'Adventurer'; }
}

function styleOf(jid) {
  try { const u = economy.getUser(jid); return u && u.cardStyle ? u.cardStyle : undefined; } catch (e) { return undefined; }
}

function subOf(jid) {
  try {
    const guilds = require('../guildwar/guilds'); const gn = guilds.getUserGuild(jid); if (!gn) return '';
    const m = guilds.getGuildMember(gn, jid); if (!m) return '';
    const role = { leader: 'Leader', officer: 'Officer', recruit: 'Recruit' }[m.role] || 'Member';
    return `${role} of ${String(gn).toUpperCase()}`;
  } catch (e) { return ''; }
}

function rankOf(jid) {
  try { const u = economy.getUser(jid); return u && u.adventurerRank ? String(u.adventurerRank) : ''; } catch (e) { return ''; }
}

async function purse(sock, chatId, jid, marker, prefix, quoted) {
  const coins = economy.getCoins(jid);
  const cap = `👝 *${nameOf(jid)}'s Purse*\n${economy.formatCoins(coins)}`;
  try {
    const img = coinCard.renderPurse({ name: nameOf(jid), coins, style: styleOf(jid), sub: subOf(jid), rank: rankOf(jid) });
    await sock.sendMessage(chatId, { image: img, caption: marker + cap }, quoted ? { quoted } : undefined);
  } catch (e) {
    await sock.sendMessage(chatId, { text: marker + cap }, quoted ? { quoted } : undefined);
  }
}

async function give(sock, chatId, jid, target, rawAmount, marker, prefix, quoted) {
  const send = (text) => sock.sendMessage(chatId, { text: marker + text }, quoted ? { quoted } : undefined);
  const p = sp(prefix);
  if (!target) return send(`👝 *Send coins*\n\nUsage: *${p}givecoin @user 5g 3s 2b*\nYou can also reply to them. Plain numbers count as bronze.`);
  const to = economy.resolveJid ? economy.resolveJid(target) : target;
  const from = economy.resolveJid ? economy.resolveJid(jid) : jid;
  if (to === from) return send('❌ You cannot send coins to yourself.');
  const amount = economy.parseCoins(rawAmount);
  if (!amount || amount <= 0) return send(`❌ Give an amount like *5g 3s 2b*, *3 silver*, or a plain bronze number.`);
  if (!economy.isRegistered(to)) return send('❌ That person has not signed up yet.');
  if (!isAwakened(to)) return send('❌ That person has not awakened and cannot hold RPG coins yet.');
  const have = economy.getCoins(from);
  if (have < amount) return send(`❌ *Not enough coins.*\nYou carry ${economy.formatCoins(have)}, need ${economy.formatCoins(amount)}.`);
  if (!economy.removeCoins(from, amount, 'Coin transfer')) return send('❌ Transfer failed. Nothing was taken.');
  if (!economy.addCoins(to, amount, 'Coin transfer')) {
    economy.addCoins(from, amount, 'Coin transfer refund');
    return send('❌ Transfer failed. Your coins were returned.');
  }
  const left = economy.getCoins(from);
  const cap = `📜 *${nameOf(from)}* sent *${economy.formatCoins(amount)}* to *${nameOf(to)}*.\nPurse left: ${economy.formatCoins(left)}`;
  try {
    const img = coinCard.renderTransfer({ from: nameOf(from), to: nameOf(to), amount, leftText: economy.formatCoins(left), style: styleOf(from) });
    await sock.sendMessage(chatId, { image: img, caption: marker + cap, mentions: [to] }, quoted ? { quoted } : undefined);
  } catch (e) {
    await sock.sendMessage(chatId, { text: marker + cap, mentions: [to] }, quoted ? { quoted } : undefined);
  }
}


// ---------- coin <-> zeni trades ----------
// .j cointrade @user 5s for 2000z   (I give 5 silver, you give 2000 zeni)
// .j cointrade @user 2000z for 5s   (I give 2000 zeni, you give 5 silver)
// The other player answers with: cointrade accept | decline.  Offers expire after 2 minutes.
const TRADE_TTL_MS = 2 * 60 * 1000;
const pendingTrades = new Map(); // key: chatId|toJid

function parseSide(raw) {
  const t = String(raw || '').trim().toLowerCase().replace(/,/g, '');
  const z = t.match(/^(\d+)\s*(?:z|zeni)$/);
  if (z) { const n = parseInt(z[1], 10); return n > 0 ? { kind: 'zeni', amount: n } : null; }
  const c = economy.parseCoins(t);
  return c && c > 0 ? { kind: 'coins', amount: c } : null;
}
const sideText = (sd) => (sd.kind === 'zeni' ? `${sd.amount.toLocaleString('en-US')} Zeni` : economy.formatCoins(sd.amount));
const tkey = (chatId, jid) => `${chatId}|${jid}`;

async function trade(sock, chatId, jid, target, rawArgs, marker, prefix, quoted) {
  const send = (text, extra) => sock.sendMessage(chatId, { text: marker + text, ...(extra || {}) }, quoted ? { quoted } : undefined);
  const p = sp(prefix);
  const usage = `🔁 *Coin ⇄ Zeni trade*\n\n*${p}cointrade @user 5s for 2000z* - you give 5 silver, they give 2000 Zeni\n*${p}cointrade @user 2000z for 5s* - you give 2000 Zeni, they give 5 silver\n\nThey answer with *${p}cointrade accept* or *${p}cointrade decline*. Offers expire in 2 minutes.`;
  if (!target) return send(usage);
  const to = economy.resolveJid ? economy.resolveJid(target) : target;
  const from = economy.resolveJid ? economy.resolveJid(jid) : jid;
  if (to === from) return send('❌ You cannot trade with yourself.');
  const parts = String(rawArgs || '').split(/\s+for\s+/i);
  if (parts.length !== 2) return send(usage);
  const give = parseSide(parts[0]);
  const get = parseSide(parts[1]);
  if (!give || !get || give.kind === get.kind) return send(`❌ One side must be coins and the other Zeni.\n\n${usage}`);
  if (!economy.isRegistered(to)) return send('❌ That person has not signed up yet.');
  if (!isAwakened(to)) return send('❌ That person has not awakened and cannot hold RPG coins yet.');
  const lack = (who, sd, name) => (sd.kind === 'zeni' ? economy.getBalance(who) < sd.amount : economy.getCoins(who) < sd.amount) ? `❌ *${name}* does not have ${sideText(sd)}.` : null;
  const err = lack(from, give, 'You') || lack(to, get, nameOf(to));
  if (err) return send(err);
  pendingTrades.set(tkey(chatId, to), { from, to, give, get, expires: Date.now() + TRADE_TTL_MS });
  const cap = `🔁 *${nameOf(from)}* offers *${sideText(give)}* for *${nameOf(to)}*'s *${sideText(get)}*.\n\n*${nameOf(to)}*: send *${p}cointrade accept* or *${p}cointrade decline* (2 min).`;
  try {
    const img = coinCard.renderTrade({ fromName: nameOf(from), toName: nameOf(to), give, get, done: false, footer: 'AWAITING ANSWER', sub: 'Offer expires in 2 minutes', style: styleOf(from) });
    await sock.sendMessage(chatId, { image: img, caption: marker + cap, mentions: [to] }, quoted ? { quoted } : undefined);
  } catch (e) {
    await send(cap, { mentions: [to] });
  }
}

async function tradeReply(sock, chatId, jid, action, marker, prefix, quoted) {
  const send = (text, extra) => sock.sendMessage(chatId, { text: marker + text, ...(extra || {}) }, quoted ? { quoted } : undefined);
  const me = economy.resolveJid ? economy.resolveJid(jid) : jid;
  const act = String(action || '').toLowerCase();
  if (act === 'cancel') {
    for (const [k, o] of pendingTrades) if (k.startsWith(chatId + '|') && o.from === me) { pendingTrades.delete(k); return send('🔁 Your trade offer was cancelled.'); }
    return send('❌ You have no open trade offer here.');
  }
  const key = tkey(chatId, me);
  const o = pendingTrades.get(key);
  if (!o) return send('❌ Nobody has offered you a trade here.');
  if (Date.now() > o.expires) { pendingTrades.delete(key); return send('⌛ That trade offer expired.'); }
  if (act === 'decline' || act === 'reject' || act === 'no') { pendingTrades.delete(key); return send(`🔁 *${nameOf(me)}* declined the trade.`, { mentions: [o.from] }); }
  if (act !== 'accept' && act !== 'yes') return send(`Use *${sp(prefix)}cointrade accept* or *${sp(prefix)}cointrade decline*.`);
  pendingTrades.delete(key);
  // re-check balances at the moment of the swap
  const has = (who, sd) => (sd.kind === 'zeni' ? economy.getBalance(who) >= sd.amount : economy.getCoins(who) >= sd.amount);
  if (!has(o.from, o.give)) return send(`❌ *${nameOf(o.from)}* no longer has ${sideText(o.give)}. Trade cancelled.`);
  if (!has(o.to, o.get)) return send(`❌ You no longer have ${sideText(o.get)}. Trade cancelled.`);
  const take = (who, sd) => (sd.kind === 'zeni' ? economy.removeMoney(who, sd.amount, 'Coin trade') : economy.removeCoins(who, sd.amount, 'Coin trade'));
  const put = (who, sd) => (sd.kind === 'zeni' ? economy.addMoney(who, sd.amount, 'Coin trade') : economy.addCoins(who, sd.amount, 'Coin trade'));
  const undo = [];
  const step = (fn, who, sd, back) => { if (!fn(who, sd)) return false; undo.push(back); return true; };
  const ok =
    step(take, o.from, o.give, () => put(o.from, o.give)) &&
    step(take, o.to, o.get, () => put(o.to, o.get)) &&
    step(put, o.to, o.give, () => take(o.to, o.give)) &&
    step(put, o.from, o.get, () => take(o.from, o.get));
  if (!ok) { for (const fn of undo.reverse()) { try { fn(); } catch (e) { /* best effort */ } } return send('❌ Trade failed. Everything was returned.'); }
  const cap = `✅ *Trade complete*\n*${nameOf(o.from)}* gave *${sideText(o.give)}*\n*${nameOf(o.to)}* gave *${sideText(o.get)}*`;
  try {
    const img = coinCard.renderTrade({ fromName: nameOf(o.from), toName: nameOf(o.to), give: o.give, get: o.get, done: true, footer: 'TRADE COMPLETE', sub: 'Both purses updated', style: styleOf(o.from) });
    await sock.sendMessage(chatId, { image: img, caption: marker + cap, mentions: [o.from, o.to] }, quoted ? { quoted } : undefined);
  } catch (e) {
    await send(cap, { mentions: [o.from, o.to] });
  }
}

// Registration lock (owner 2026-12-13): every RPG / economy / card / casino command needs an account.
// Open to everyone: register, the read-only handbook/guide/lore/tutorial, and bug reports.
const REG_LOCKED = new Set(["cointrade","tradecoin","char","character","stats","kills","killcount","profile","me","whois","cardstyle","setdefaultcard","combatstatus","fightstatus","cstatus","inventory","bag","inv","dismantle","equip","unequip","use","enhance","blacksmith","repair","inspect","shop","buy","recipes","craft","brew","forge","cook","source","mine","fish","fishing","cast","hunt","hunting","skill","skills","skilltree","st","abilities","allocate","classes","evolve","trial","quest","solo","adventure","join","stop","vote","raid","dungeon","abyss","world","bounty","duel","challenge","pvp","combat","summon","summons","summoncards","dragonlord","dglord","dragongod","rune","clinic","heal","health","hospital","rank","adventurer","monster","leaderboard","lb","upgrade","claim","coll","info","deck","t2deck","t2cdeck","t2coll","t2edeck","t2ecoll","buycard","eshop","sc","auction","bid","lock","mergeall","merge","cs","cg","cltr","scc","maker","burn","accept","decline","cdeck","tokens","spin","tussle","chest","event","setprice","esummon","fc","spawn","listitem","unlistitem","buyitem","itemmarket","market","purse","coins","pouch","givecoin","givecoins","paycoin","sendcoin","balance","bal","daily","deposit","withdraw","transfer","rob","rich","lottery","invest","investment","gamble","slots","dice","coinflip","blackjack","roulette","plinko","wheel","crash","cups","scratch","rps","horse","hl","mines","penalty","guess","guild","reset","core","sigils","awaken","passive","passives"]);

function registerFirstMessage(prefix) {
  return `🔒 *Register first!*\n\nCreate your account with *${sp(prefix)}register <nickname>* to use this command.`;
}

module.exports = { REG_LOCKED, registerFirstMessage, RPG_GATED, isAwakened, gateMessage, purse, give, trade, tradeReply };
