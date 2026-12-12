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
  'upgrade', 'purse', 'coins', 'pouch', 'givecoin', 'givecoins', 'paycoin', 'sendcoin',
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

async function purse(sock, chatId, jid, marker, prefix, quoted) {
  const coins = economy.getCoins(jid);
  const cap = `👝 *${nameOf(jid)}'s Purse*\n${economy.formatCoins(coins)}`;
  try {
    const img = coinCard.renderPurse({ name: nameOf(jid), coins });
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
    const img = coinCard.renderTransfer({ from: nameOf(from), to: nameOf(to), amount, leftText: economy.formatCoins(left) });
    await sock.sendMessage(chatId, { image: img, caption: marker + cap, mentions: [to] }, quoted ? { quoted } : undefined);
  } catch (e) {
    await sock.sendMessage(chatId, { text: marker + cap, mentions: [to] }, quoted ? { quoted } : undefined);
  }
}

module.exports = { RPG_GATED, isAwakened, gateMessage, purse, give };
