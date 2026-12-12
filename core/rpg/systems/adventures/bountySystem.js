// ═══════════════════════════════════════════════════════════════════════════
//  BOUNTY SYSTEM (Phase 6 - PvP Bounty)
// ═══════════════════════════════════════════════════════════════════════════
//
// Players place Zeni bounties on other players. Bounty hunters track via PvP.
// Adds risk to hoarding wealth - wealthy players become targets.
//
// Rules:
//   - Min bounty: 100K Zeni, Max: 50M Zeni
//   - Target must be level 20+
//   - Max 3 active bounties per target (prevents pile-on)
//   - 24h cooldown between placements by same user
//   - 7-day expiry with Zeni refund to placer
//   - Hunter fee: 5% of bounty goes to hunter's guild treasury
//   - Failed hunt: hunter pays 10% of bounty as penalty
//   - Targets with bounties cannot use the bank (forces wallet carry = risk)
//   - Anti-abuse: can't bounty yourself, can't bounty alt accounts
//     (alt detection by phone number - same as multi-account detection)

const Bounty = require('../../../models/Bounty');
const botConfig = require('../../../../botConfig');
const P = () => botConfig.getPrefix();
const mongoose = require('mongoose');

// ─── CONSTANTS ────────────────────────────────────────────────────────────
const MIN_BOUNTY = 5000; // 💡 Rebalanced 2026-08-17: 100K excluded most players; 5K is ~1 D-rank day.
const MAX_BOUNTY = 5000000; // 💡 Rebalanced 2026-08-17: 50M = 10% of community cap per single bounty. 5M cap.
const MAX_ACTIVE_PER_TARGET = 3;
const PLACER_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24h
const BOUNTY_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const HUNTER_FEE_PCT = 0.05; // 5% to hunter's guild treasury
const FAILED_HUNT_PENALTY_PCT = 0.10; // 10% of bounty

// ─── GENERATE BOUNTY ID ───────────────────────────────────────────────────
function generateBountyId() {
  // 💡 Short readable ID: "B-3F7A" instead of "bounty_1699999999999_a1b2c3d4"
  return 'B-' + Math.random().toString(36).slice(2, 6).toUpperCase();
}

// ─── PLACE BOUNTY ─────────────────────────────────────────────────────────
const _placing = new Set(); // 2026-10-31 hammer: per-placer in-flight lock (concurrent calls both passed the cooldown check)
async function placeBounty(placerJid, targetJid, amount, placerLevel, targetLevel, placerPhone) {
  // 2026-10-31 hammer: coerce to a whole number - 5000.5 / '5000' / Infinity used to slip through and store a float amount.
  amount = Math.floor(Number(amount));
  if (!placerJid || !targetJid) {
    return { success: false, message: '❌ Invalid target.' };
  }
  if (_placing.has(placerJid)) {
    return { success: false, message: '❌ Your previous bounty is still being placed.' };
  }
  _placing.add(placerJid);
  try {
    return await _placeBountyInner(placerJid, targetJid, amount, placerLevel, targetLevel, placerPhone);
  } finally {
    _placing.delete(placerJid);
  }
}
async function _placeBountyInner(placerJid, targetJid, amount, placerLevel, targetLevel, placerPhone) {
  // Validation
  if (placerJid === targetJid) {
    return { success: false, message: '❌ You cannot place a bounty on yourself.' };
  }
  if (!Number.isFinite(amount) || amount < MIN_BOUNTY) {
    return { success: false, message: `❌ Minimum bounty is ${require('../economy/economy').formatCoins(MIN_BOUNTY)}.` };
  }
  if (amount > MAX_BOUNTY) {
    return { success: false, message: `❌ Maximum bounty is ${require('../economy/economy').formatCoins(MAX_BOUNTY)}.` };
  }
  if (!(Number(targetLevel) >= 20)) {
    return { success: false, message: `❌ Target must be at least level 20. (They are L${targetLevel})` };
  }

  // Check placer cooldown - any bounty placed in last 24h
  const recentBounty = await Bounty.findOne({
    placerJid,
    placedAt: { $gte: new Date(Date.now() - PLACER_COOLDOWN_MS) },
  }).sort({ placedAt: -1 });
  if (recentBounty) {
    const remaining = Math.ceil((PLACER_COOLDOWN_MS - (Date.now() - new Date(recentBounty.placedAt).getTime())) / 3600000);
    return { success: false, message: `❌ You placed a bounty recently. Try again in ${remaining}h.` };
  }

  // Check max active bounties on target
  const activeOnTarget = await Bounty.countDocuments({ targetJid, status: 'active' });
  if (activeOnTarget >= MAX_ACTIVE_PER_TARGET) {
    return { success: false, message: `❌ That target already has ${MAX_ACTIVE_PER_TARGET} active bounties. Wait for one to be claimed or expire.` };
  }

  // Check placer has funds
  const economy = require('../economy/economy');
  const placerWallet = economy.getCoins(placerJid);
  if (placerWallet < amount) {
    return { success: false, message: `❌ You need ${economy.formatCoins(amount)} (have ${economy.formatCoins(placerWallet)}).` };
  }

  // Deduct from placer
  if (!economy.removeCoins(placerJid, amount, `Bounty placed on ${targetJid}`)) {
    return { success: false, message: '❌ Could not deduct the bounty amount from your wallet.' };
  }

  // Create bounty
  const bounty = new Bounty({
    bountyId: generateBountyId(),
    targetJid,
    placerJid,
    amount,
    placedAt: new Date(),
    expiresAt: new Date(Date.now() + BOUNTY_EXPIRY_MS),
    status: 'active',
  });
  try {
    await bounty.save();
  } catch (e) {
    // 2026-10-31 hammer: save failed after the coins were taken - refund instead of silently destroying it.
    economy.addCoins(placerJid, amount, `Bounty placement failed (refund)`);
    return { success: false, message: '❌ Failed to record the bounty. Your coins were refunded.' };
  }

  return {
    success: true,
    bounty,
    message: `💰 *BOUNTY PLACED*\n\nTarget: @${economy.getDisplayName(targetJid)}\nAmount: ${economy.formatCoins(amount)}\nExpires: ${new Date(bounty.expiresAt).toLocaleDateString()}\n\n_Hunters can claim with \`${P()} bounty claim @target\`_`,
  };
}

// ─── GET ACTIVE BOUNTIES ON A TARGET ──────────────────────────────────────
async function getBountiesOnTarget(targetJid) {
  return await Bounty.find({ targetJid, status: 'active' }).sort({ amount: -1 });
}

// ─── GET TOP BOUNTIES (leaderboard) ───────────────────────────────────────
async function getTopBounties(limit = 10) {
  // Aggregate active bounties by target, sum amounts
  const pipeline = [
    { $match: { status: 'active' } },
    { $group: {
      _id: '$targetJid',
      totalBounty: { $sum: '$amount' },
      count: { $sum: 1 },
    }},
    { $sort: { totalBounty: -1 } },
    { $limit: limit },
  ];
  return await Bounty.aggregate(pipeline);
}

// ─── CLAIM BOUNTY (called after PvP win) ──────────────────────────────────
// Awards the bounty to the hunter, deducts hunter fee to guild treasury.
async function claimBounty(hunterJid, targetJid) {
  if (!hunterJid || hunterJid === targetJid) {
    return { success: false, claimed: false, message: '❌ You cannot claim a bounty on yourself.' };
  }
  const bounties = await Bounty.find({ targetJid, status: 'active' }).sort({ amount: -1 });
  if (bounties.length === 0) {
    return { success: false, claimed: false, message: '❌ No active bounties on that target.' };
  }

  const economy = require('../economy/economy');
  const guilds = require('../guildwar/guilds');
  const guildPerks = require('../guildwar/guildPerks');
  let totalClaimed = 0;
  let totalFee = 0;
  let totalTax = 0;
  const claimedBounties = [];

  for (const bounty of bounties) {
    // 💡 AUDIT FIX 2026-11-01: claim each bounty atomically FIRST. The old
    // find→pay→save let two tenants (or two chats) settle the same bounty
    // concurrently — both paid hunterPayout for one bounty.
    const __claim = await Bounty.findOneAndUpdate(
      { _id: bounty._id, status: 'active' },
      { $set: { status: 'claimed', claimedByJid: hunterJid, claimedAt: new Date() } },
      { new: true }
    ).catch(() => null);
    if (!__claim) continue; // another tenant/chat just claimed it
    const economyTax = Math.floor(bounty.amount * 0.10);
    const afterTax = bounty.amount - economyTax;
    const fee = Math.floor(afterTax * HUNTER_FEE_PCT);
    const hunterPayout = afterTax - fee;
    if (!economy.addCoins(hunterJid, hunterPayout, `Bounty claim (10% tax + ${HUNTER_FEE_PCT*100}% fee): ${bounty.bountyId}`)) {
      // 2026-10-31 hammer: payout failed (unregistered hunter) - put the bounty back instead of burning it.
      await Bounty.updateOne({ _id: bounty._id }, { $set: { status: 'active' } });
      continue;
    }
    // Fee to hunter's guild treasury if they have one
    const hunterGuild = guilds.getUserGuild(hunterJid);
    if (hunterGuild && fee > 0) {
      guilds.addGuildBalance(hunterGuild, fee);
      guilds.syncGuild(hunterGuild);
    }
    totalClaimed += hunterPayout;
    totalFee += fee;
    totalTax += economyTax;
    claimedBounties.push(__claim);
  }

  if (claimedBounties.length === 0) {
    return { success: false, claimed: false, message: '❌ No active bounties on that target.' };
  }

  if (claimedBounties.length === 0) {
    return { success: false, claimed: false, message: '❌ No active bounties on that target.' };
  }
  // Award guild XP + war points for the claim
  try {
    guildPerks.awardGuildXp(hunterJid, 20, `Bounty claim: ${targetJid}`);
  } catch (e) {}

  return {
    success: true,
    claimed: true,
    totalClaimed,
    totalFee,
    totalTax,
    claimedBounties,
    message: `💰 *BOUNTY CLAIMED!*\n\nYou defeated @${economy.getDisplayName(targetJid)} and collected ${economy.formatCoins(totalClaimed)}!\nEconomy tax (10%): ${economy.formatCoins(totalTax)} evaporated.\nHunter fee (${HUNTER_FEE_PCT*100}%): ${economy.formatCoins(totalFee)} to your guild treasury.\nBounties claimed: ${claimedBounties.length}`,
  };
}

// ─── FAILED HUNT PENALTY (called after PvP loss when hunting) ─────────────
// Hunter pays 10% of total active bounty as penalty.
// 💡 AUDIT FIX 2026-08-01: also increment `defendersWon` on each active
// bounty. If the target defeats 3 challengers, the bounty is auto-
// terminated (status='defended', no refund to placer). This gives the
// target a path to clear the bounty by winning duels, not just waiting
// 7 days. Placer forfeits the Zeni - they chose to place the bounty.
const DEFENDERS_WIN_THRESHOLD = 3;
async function failedHuntPenalty(hunterJid, targetJid) {
  const bounties = await Bounty.find({ targetJid, status: 'active' });
  if (bounties.length === 0) {
    return { success: false, penaltyPaid: 0 };
  }
  const totalBounty = bounties.reduce((s, b) => s + b.amount, 0);
  const penalty = Math.floor(totalBounty * FAILED_HUNT_PENALTY_PCT);
  if (penalty <= 0) {
    return { success: true, penaltyPaid: 0 };
  }
  const economy = require('../economy/economy');
  const hunterWallet = economy.getCoins(hunterJid);
  // Hunter pays min(penalty, wallet) - can't go negative
  const actualPenalty = Math.min(penalty, hunterWallet);
  if (actualPenalty > 0) {
    economy.removeCoins(hunterJid, actualPenalty, `Failed bounty hunt penalty: ${targetJid}`);
    // Penalty goes to the target (consolation for being attacked)
    economy.addCoins(targetJid, actualPenalty, `Failed bounty hunt consolation from ${hunterJid}`);
  }

  // 💡 AUDIT FIX 2026-08-01: increment defendersWon + auto-terminate at threshold.
  // Track this on each active bounty on the target. If any reaches the
  // threshold, flip it to 'defended' (terminated, no refund).
  const defendedBounties = [];
  for (const bounty of bounties) {
    bounty.defendersWon = (bounty.defendersWon || 0) + 1;
    bounty.penaltyPaid = (bounty.penaltyPaid || 0) + actualPenalty;
    if (bounty.defendersWon >= DEFENDERS_WIN_THRESHOLD) {
      bounty.status = 'defended';
      bounty.defendedAt = new Date();
      defendedBounties.push(bounty);
    }
    await bounty.save();
  }

  let defenseMsg = '';
  if (defendedBounties.length > 0) {
    defenseMsg = `\n🛡️ *BOUNTY DEFENDED!* @${economy.getDisplayName(targetJid)} defeated ${DEFENDERS_WIN_THRESHOLD} challengers - ${defendedBounties.length} bounty(ies) cleared!`;
  }

  return {
    success: true,
    penaltyPaid: actualPenalty,
    defendedBounties,
    message: `💸 You lost the duel and paid ${economy.formatCoins(actualPenalty)} penalty (10% of bounty) to @${economy.getDisplayName(targetJid)}.${defenseMsg}`,
  };
}

// ─── EXPIRE OLD BOUNTIES (scheduler) ──────────────────────────────────────
// Called daily. Refunds placers for unclaimed expired bounties.
async function expireOldBounties() {
  console.log('[BountySystem] Expiring old bounties...');
  let expiredCount = 0;
  let refundedTotal = 0;
  try {
    const economy = require('../economy/economy');
    const expired = await Bounty.find({
      status: 'active',
      expiresAt: { $lt: new Date() },
    });
    for (const bounty of expired) {
      // 💡 AUDIT FIX 2026-11-01: atomic expire+claim race guard — a claim on
      // another tenant could previously pay the hunter WHILE we refunded the
      // placer for the same bounty. Only refund if the expire claim wins.
      const __exp = await Bounty.findOneAndUpdate(
        { _id: bounty._id, status: 'active' },
        { $set: { status: 'expired' } }
      ).catch(() => null);
      if (!__exp) continue;
      // Refund placer
      economy.addCoins(bounty.placerJid, bounty.amount, `Bounty expired (refund): ${bounty.bountyId}`);
      expiredCount++;
      refundedTotal += bounty.amount;
    }
    console.log(`[BountySystem] Expired ${expiredCount} bounties, refunded ${refundedTotal.toLocaleString()} bronze.`);
  } catch (e) {
    console.error('[BountySystem] Expire failed:', e.message);
  }
  return { expiredCount, refundedTotal };
}

// ─── CHECK IF USER HAS ACTIVE BOUNTY (for bank block) ─────────────────────
async function hasActiveBounty(userJid) {
  const count = await Bounty.countDocuments({ targetJid: userJid, status: 'active' });
  return count > 0;
}

// ─── GET USER'S PLACED BOUNTIES ───────────────────────────────────────────
async function getPlacedBounties(placerJid) {
  return await Bounty.find({ placerJid, status: 'active' }).sort({ placedAt: -1 });
}

// ─── CANCEL BOUNTY (placer can cancel early, 10% cancellation fee) ────────
async function cancelBounty(placerJid, bountyId) {
  // 2026-10-31 hammer: atomic flip first - double-cancel used to refund twice (refund was paid before the status save).
  const bounty = await Bounty.findOneAndUpdate({ bountyId: String(bountyId), placerJid, status: 'active' }, { $set: { status: 'cancelled' } });
  if (!bounty) {
    return { success: false, message: '❌ Bounty not found or not active.' };
  }
  const economy = require('../economy/economy');
  const cancelFee = Math.floor(bounty.amount * 0.10); // 10% cancellation fee
  const refund = bounty.amount - cancelFee;
  economy.addCoins(placerJid, refund, `Bounty cancelled (refund): ${bountyId}`);
  return {
    success: true,
    message: `✅ Cancelled bounty. Refunded ${economy.formatCoins(refund)} (10% cancellation fee: ${economy.formatCoins(cancelFee)}).`,
  };
}

module.exports = {
  MIN_BOUNTY,
  MAX_BOUNTY,
  MAX_ACTIVE_PER_TARGET,
  PLACER_COOLDOWN_MS,
  BOUNTY_EXPIRY_MS,
  HUNTER_FEE_PCT,
  FAILED_HUNT_PENALTY_PCT,
  placeBounty,
  getBountiesOnTarget,
  getTopBounties,
  claimBounty,
  failedHuntPenalty,
  expireOldBounties,
  hasActiveBounty,
  getPlacedBounties,
  cancelBounty,
  // Admin functions
  adminPurgeAllBounties,
  adminCancelBounty,
};

// ─── ADMIN: PURGE ALL BOUNTIES ────────────────────────────────────────────
async function adminPurgeAllBounties() {
  try {
    const result = await Bounty.deleteMany({});
    return {
      success: true,
      message: `✅ Purged ALL bounty data. ${result.deletedCount} bounty(ies) deleted. No refunds issued.`,
    };
  } catch (e) {
    return { success: false, message: `❌ Failed: ${e.message}` };
  }
}

// ─── ADMIN: CANCEL BOUNTY (full refund, no fee) ───────────────────────────
async function adminCancelBounty(bountyId) {
  try {
    const bounty = await Bounty.findOne({ bountyId });
    if (!bounty) {
      return { success: false, message: `❌ Bounty ${bountyId} not found.` };
    }
    if (bounty.status !== 'active') {
      return { success: false, message: `❌ Bounty is already ${bounty.status}.` };
    }
    const economy = require('../economy/economy');
    bounty.status = 'cancelled';
    await bounty.save();
    economy.addCoins(bounty.placerJid, bounty.amount, `Admin bounty cancel (full refund): ${bountyId}`);
    return {
      success: true,
      message: `✅ Admin-cancelled bounty ${bountyId}. Full refund (${economy.formatCoins(bounty.amount)}) issued to placer.`,
    };
  } catch (e) {
    return { success: false, message: `❌ Failed: ${e.message}` };
  }
}
