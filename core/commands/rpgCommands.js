// ============================================ 
// 👤 CHARACTER & RPG COMMANDS 
// ============================================ 

const progression = require('../rpg/systems/characters/progression');
const inventorySystem = require('../rpg/systems/inventory/inventorySystem');
const lootSystem = require('../rpg/systems/inventory/lootSystem');
const craftingSystem = require('../rpg/systems/inventory/craftingSystem');
const economy = require('../rpg/systems/economy/economy');
const classSystem = require('../rpg/systems/characters/classSystem');
const botConfig = require('../../botConfig');
const goService = require('../utils/goImageService'); // 💡 singleton (PERF PATCH 2026-07-27)
const fs = require('fs');
const profileHelper = require('../utils/profileHelper');
const { fetchPfp: fetchPfpCached } = require('../utils/pfpCache'); // 💡 PERF PATCH 2026-07-27: cached + 8s-timeout PFP fetcher
// 💡 Visual Overhaul: node-canvas profile card renderer
const profileCardRenderer = require('../rpg/systems/meta/profileCardRenderer');

const getPrefix = () => botConfig.getPrefix();

// 💡 OWNER RULE 2026-09-11: cards show "[guild title] of [guild name]" -
// custom guild title, else the member's guild role; empty when no guild.
function safeGuildInfo(jid) {
  try { return require('../rpg/systems/guildwar/guilds').getCardGuildInfo(jid) || { name: '', title: '' }; }
  catch (e) { return { name: '', title: '' }; }
}
const getCurrency = () => botConfig.getCurrency();

// ==========================================
// 💀 KILL COUNT - .j kills
//    Owner request (2026-09-20): the stat existed forever (user.stats.kills,
//    incremented in recordEnemyKill on every dungeon/abyss/boss kill and
//    required by DOOMSLAYER ascension at 500) but there was NO way to view
//    it. This is the player-facing tally. Text-only by design: it is a
//    ledger line, not an event card.
// ==========================================
async function displayKills(sock, chatId, senderJid) {
    const user = economy.getUser(senderJid);
    if (!user) {
        return await sock.sendMessage(chatId, { text: `❌ Not registered! Use \`${getPrefix()} register\` first.` });
    }
    const stats = user.stats || {};
    const totalKills = stats.kills || 0;
    const undead = stats.undeadKills || 0;
    const dragons = stats.dragonsKilled || 0;
    const bosses = stats.bossesDefeated || 0;
    const pvpWins = user.pvpWins || 0;

    let msg = `💀 *KILL COUNT*\n`;
    msg += `━━━━━━━━━━━━━━━\n`;
    msg += `⚔️ Total Kills: *${totalKills.toLocaleString()}*\n`;
    msg += `👑 Bosses Slain: *${bosses.toLocaleString()}*\n`;
    msg += `🐉 Dragons Slain: *${dragons.toLocaleString()}*\n`;
    msg += `🦴 Undead Slain: *${undead.toLocaleString()}*\n`;
    msg += `🗡️ PvP Wins: *${pvpWins.toLocaleString()}*\n`;
    msg += `━━━━━━━━━━━━━━━\n`;
    // Ascension context - the count is not just vanity, it gates classes.
    if (totalKills < 500) {
        msg += `\n_${totalKills.toLocaleString()}/500 kills toward the next trial that demands blood._`;
    } else {
        msg += `\n_The count is high enough for any trial that demands blood._`;
    }
    await sock.sendMessage(chatId, { text: msg });
}

// ==========================================
// 📊 CHARACTER SHEET
// ==========================================

async function displayCharacterSheet(sock, chatId, senderJid, senderName) {
    inventorySystem.repairUserEquipmentStats(senderJid);
    // 💡 FIX 2026-10-03 (owner "Adventurer" class bug): custom classes live in
    // the DB and are rehydrated async at boot - profile renders must wait for
    // that load (memoized, instant after the first call) before resolving the
    // player's class, or mod-created classes render as "Adventurer".
    try { await classSystem.ensureCustomClassesLoaded(); } catch (e) { /* non-fatal */ }
    const sheet = progression.getCharacterSheet(senderJid);
    const economyUser = economy.getUser(senderJid);
    
    if (!sheet || !economyUser) { 
        await sock.sendMessage(chatId, { 
            text: `❌ Not registered! Use \`${getPrefix()} register\` first.` 
        });
        return;
    }
    // Self-heal legacy documents: class stored as an object, or a classless
    // account that never got its starter roll (initializeClass used to run
    // only on shop/profile-card paths, so ".j char" kept showing Adventurer).
    if (economyUser.class && typeof economyUser.class === 'object') {
        economyUser.class = economyUser.class.id || economyUser.class.name || null;
        economy.saveUser(senderJid);
    }
    if (!economyUser.class) {
        try { economy.initializeClass(senderJid); } catch (e) { /* non-fatal */ }
    }
    // 💡 TUTORIAL: the sheet was opened - advance the tutorial's stats step
    // (no-op unless a tutorial session is active).
    try { require('../rpg/systems/meta/tutorial').notify(senderJid, 'char', { sock, chatId }).catch(() => {}); } catch (e) { /* non-fatal */ }
    
    const classData = classSystem.getClassById(sheet.class);
    const stats = progression.getBaseStats(senderJid, sheet.class);
    const equipment = inventorySystem.getEquipment(senderJid);
    const equipStats = inventorySystem.getEquipmentStats(senderJid);
    
    // Handle PFP
    // 💡 PERF PATCH 2026-07-27: replaced inline 8s timeout + raw
    // sock.profilePictureUrl() call with the shared pfpCache helper.
    // Behaviour preserved (8s timeout, returns null on failure) PLUS
    // 5min positive cache + 60s negative cache + in-flight de-dup.
    let pfpUrl;
    try {
        pfpUrl = await fetchPfpCached(sock, senderJid);
    } catch (e) {
        console.warn('[displayCharacterSheet] profilePictureUrl failed:', e.message);
        pfpUrl = null;
    }

    // 💡 Visual Overhaul: Try node-canvas profile card FIRST (new design).
    // Falls back to Go service → text if canvas isn't available.
    try {
        // 🃏 SUMMONS OVERHAUL (2026-11-06): no active-summon portrait on the
        // char card while the summon system is rebuilt as special cards.
        const activeSummon = null;

        // Fetch PFP as buffer (download if URL available)
        let pfpBuffer = null;
        if (pfpUrl) {
          try {
            const axios = require('axios');
            const resp = await axios.get(pfpUrl, { responseType: 'arraybuffer', timeout: 5000 });
            pfpBuffer = Buffer.from(resp.data);
          } catch (e) {}
        }

        const _guildCard = safeGuildInfo(senderJid);
        const cardBuffer = await profileCardRenderer.renderProfileCard({
          user: economyUser,
          classData,
          stats,
          equipStats,
          equipment,
          // 💡 SILVER VEIL: level renders as "??" when the charm is active
          level: economy.displayLevel(senderJid, sheet?.level) ?? '??',
          rank: sheet?.adventurerRank || 'F',
          xpPercent: sheet?.progressPercent || 0,
          // 💡 Owner rule 2026-09-14: cards show the XP requirement itself,
          // not just a percentage ("42% · 12.4K/29.6K")
          xpCurrent: sheet?.xpProgress || 0,
          xpNeeded: sheet?.xpForThisLevel || 0,
          activeSummon,
          pfpBuffer,
          prefix: getPrefix(),
          // 💡 card styles: player-chosen design + guild title/name line (only if in a guild)
          style: economyUser.cardStyle,
          guildName: _guildCard.name,
          guildTitle: _guildCard.title
        });

        if (cardBuffer && cardBuffer.length > 0) {
          // 💡 2026-09-15: surface unallocated stat points on the primary
          // (image) profile output so players discover `.allocate`.
          const unallocPts = Number(sheet?.statPoints) || 0;
          const allocHint = unallocPts > 0
            ? `\n\n⚡ *You have ${unallocPts} unallocated stat point${unallocPts === 1 ? '' : 's'}!*\n✨ Use \`${getPrefix()} allocate\` to distribute them.`
            : '';
          await sock.sendMessage(chatId, {
            image: cardBuffer,
            caption: `👤 *${senderName}* - ${classData?.icon || '🛡️'} ${classData?.name || 'Adventurer'}\n⭐ Lv.${economy.displayLevel(senderJid, sheet?.level) ?? '??'} | 🏆 ${sheet?.adventurerRank || 'F'}-Rank | 💰 ${economy.formatCoins(economyUser?.coins || 0)}${allocHint}`,
            mentions: [senderJid]
          });
          return;
        }
    } catch (err) {
        console.error('[displayCharacterSheet] node-canvas profile card failed:', err.message);
    }

    // ── Fallback: Try Go Image Service ──
    try {
        const cardData = await profileHelper.buildCardData(senderJid, senderName, pfpUrl);
        if (cardData) {
            const cardBuffer = await goService.generateProfileCard(cardData);
            if (cardBuffer) {
                let captionMsg = `👤 *Character:* ${cardData.nickname}\n`;
                captionMsg += `🛡️ *Class:* ${classData?.icon || '🛡️'} ${classData?.name || 'Adventurer'}\n`;
                captionMsg += `⭐ *Level:* ${sheet?.level || 1}  |  🏆 *Rank:* ${cardData.rank}\n`;
                captionMsg += `💰 *Coins:* ${economy.formatCoins(economyUser?.coins || 0)}\n\n`;
                captionMsg += `*STATS:*\n`;
                // 💡 PERSISTENT HP SYSTEM (2026-07-31): Show current/max HP.
                // If currentHP < maxHP, show in red/warning format.
                const maxHP = stats?.hp || 100;
                const currentHP = economy.getPersistentHP(senderJid, maxHP);
                const hpDisplay = currentHP < maxHP
                  ? `❤️ HP: ${currentHP}/${maxHP} ⚠️  |  ⚔️ ATK: ${stats?.atk || 10}\n`
                  : `❤️ HP: ${maxHP}  |  ⚔️ ATK: ${stats?.atk || 10}\n`;
                captionMsg += hpDisplay;
                captionMsg += `🛡️ DEF: ${stats?.def || 10}${equipStats?.def ? `+${equipStats.def}` : ''}  |  🔮 MAG: ${stats?.mag || 10}${equipStats?.mag ? `+${equipStats.mag}` : ''}\n`;
                captionMsg += `💨 SPD: ${stats?.spd || 10}${equipStats?.spd ? `+${equipStats.spd}` : ''}  |  🍀 LCK: ${stats?.luck || 10}${equipStats?.luck ? `+${equipStats.luck}` : ''}\n`;
                captionMsg += `💥 CRIT: ${stats?.crit || 0}%  |  🕊️ EVA: ${(stats?.evasion || 0).toFixed(1)}%\n`;
                
                // Gear list - name + rarity mark + critical durability warning only
                // (Full durability bar renders in the profile image card via durXxx fields in cardData)
                captionMsg += `\n*GEAR:*\n`;
                const captionEquipped = [];
                if (equipment) {
                    for (const [slot, item] of Object.entries(equipment)) {
                        if (item) {
                            const itemInfo = lootSystem.getItemInfo(item.id);
                            if (itemInfo) {
                                let condLabel = '';
                                if (item.durability !== undefined && item.maxDurability) {
                                    const pct = Math.round((item.durability / item.maxDurability) * 100);
                                    if (pct <= 0)      condLabel = ' 💔 *BROKEN*';
                                    else if (pct < 25) condLabel = ` 🔴 ${pct}%`;
                                    else if (pct < 50) condLabel = ` 🟠 ${pct}%`;
                                }
                                const RARITY_MARK = { UNCOMMON: ' ✦', RARE: ' ✦✦', EPIC: ' ✦✦✦', LEGENDARY: ' ★', MYTHIC: ' ★★' };
                                // 💡 BUG-05 fix: read INSTANCE rarity (item.rarity) first, fall back to
                                // DB rarity (itemInfo.rarity). The old code read only itemInfo.rarity,
                                // so an instance-rolled Mythic weapon displayed as Uncommon (the DB default).
                                const itemRarity = (item.rarity || itemInfo.rarity || 'COMMON').toUpperCase();
                                const rarityMark = RARITY_MARK[itemRarity] || '';
                                const slotName = slot.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
                                // 💡 Also use item.name (preserves enhancement prefix like "+5 Iron Sword")
                                const displayName = item.name || itemInfo.name;
                                captionEquipped.push(`${getSlotIcon(slot)} *${slotName}:* ${displayName}${rarityMark}${condLabel}`);
                            }
                        }
                    }
                }
                if (captionEquipped.length > 0) {
                    captionMsg += captionEquipped.join('\n') + '\n';
                } else {
                    captionMsg += `_None equipped_\n`;
                }

                if (cardData.statPoints > 0) {
                    captionMsg += `\n✨ *${cardData.statPoints} Stat Points available!*\nUse \`${getPrefix()} allocate <stat> <amount>\` to assign them.`;
                }
                await sock.sendMessage(chatId, { 
                    image: cardBuffer,
                    caption: captionMsg,
                    mimetype: 'image/jpeg',
                    mentions: [senderJid]
                });
                return;
            }
        }
    } catch (err) {
        console.error("Failed to generate Go character card:", err.message);
    }

    let msg = `👤 PROFILE\n\n`;
    
    // Basic info
    msg += `🎭 *${senderName}*\n`;
    msg += `${classData?.icon || '🛡️'} ${classData?.name || 'Adventurer'} | 🏆 ${sheet?.adventurerRank || 'F'}-Rank\n`;
    msg += `⭐ Level ${sheet?.level || 1} | 💰 ${economy.formatCoins(economyUser?.coins || 0)}\n\n`;
    
    // XP Progress
    const progressBar = createProgressBar(sheet?.progressPercent || 0);
    msg += `📈 ${progressBar} ${sheet?.progressPercent || 0}%\n`;
    msg += `${(sheet?.xpProgress || 0).toLocaleString()}/${(sheet?.xpForThisLevel || 100).toLocaleString()} XP\n\n`;
    
    // Stats (compact 2-column)
    msg += `*STATS:*\n`;
    // 💡 PERSISTENT HP: show current/max HP
    const maxHP2 = stats?.hp || 100;
    const currentHP2 = economy.getPersistentHP(senderJid, maxHP2);
    const hpStr2 = currentHP2 < maxHP2
      ? `❤️ HP:${currentHP2}/${maxHP2}⚠️ ⚔️ ATK:${stats?.atk || 10}\n`
      : `❤️ HP:${maxHP2} ⚔️ ATK:${stats?.atk || 10}\n`;
    msg += hpStr2;
    msg += `🛡️ DEF:${stats?.def || 10}${equipStats?.def ? `+${equipStats.def}` : ''} 🔮 MAG:${stats?.mag || 10}${equipStats?.mag ? `+${equipStats.mag}` : ''}\n`;
    msg += `💨 SPD:${stats?.spd || 10}${equipStats?.spd ? `+${equipStats.spd}` : ''} 🍀 LCK:${stats?.luck || 10}${equipStats?.luck ? `+${equipStats.luck}` : ''}\n`;
    msg += `💥 CRIT:${stats?.crit || 0}% | 🕊️ EVA:${(stats?.evasion || 0).toFixed(1)}%\n`;
    
    // Stat points - always visible so players know the feature exists
    const statPts = sheet?.statPoints || 0;
    if (statPts > 0) {
        msg += `\n⚡ *You have ${statPts} unallocated stat point${statPts === 1 ? '' : 's'}!*\n`;
        msg += `✨ Use \`${botConfig.getPrefix()} allocate\` to distribute them.\n`;
        msg += `_(e.g. \`${botConfig.getPrefix()} allocate atk 5\`)_\n`;
    } else {
        msg += `\n🔹 *Stat Points:* 0 _(earn more by leveling up)_\n`;
    }
    
    // Equipment summary
    msg += `\n*GEAR:*\n`;
    const equipped = [];
    if (equipment) {
        for (const [slot, item] of Object.entries(equipment)) { 
            if (item) { 
                const itemInfo = lootSystem.getItemInfo(item.id);
                if (itemInfo) {
                    let durStr = '';
                    if (item.durability !== undefined && item.maxDurability !== undefined) {
                        const pct = Math.max(0, Math.min(100, Math.round((item.durability / item.maxDurability) * 100)));
                        let block = '🟩';
                        if (pct <= 20) block = '🟥';
                        else if (pct <= 50) block = '🟨';
                        const filled = Math.max(0, Math.min(5, Math.round(pct / 20)));
                        durStr = ` (${block.repeat(filled)}${'⬜'.repeat(5 - filled)} ${pct}%)`;
                    }
                    const slotName = slot.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
                    // 💡 BUG-05 fix: use instance name (preserves enhancement prefix)
                    const displayName = item.name || itemInfo.name;
                    equipped.push(`• ${getSlotIcon(slot)} *${slotName}:* ${displayName}${durStr}`);
                }
            }
        }
    }
    if (equipped.length > 0) { 
        msg += equipped.join('\n') + '\n';
    } else { 
        msg += `_None equipped_\n`;
    }
    
    msg += `📜 Quests: ${economyUser?.questsCompleted || 0}\n`;
    msg += `\`${botConfig.getPrefix()} inventory\` · \`${botConfig.getPrefix()} equip\``;

    try {
        if (pfpUrl) { 
            await sock.sendMessage(chatId, { 
                image: { url: pfpUrl },
                caption: msg,
                mentions: [senderJid]
            });
        } else { 
            const placeholderPath = botConfig.getAssetPath('placeholder.png');
            if (fs.existsSync(placeholderPath)) { 
                await sock.sendMessage(chatId, { 
                    image: fs.readFileSync(placeholderPath),
                    caption: msg,
                    mentions: [senderJid]
                });
            } else { 
                await sock.sendMessage(chatId, { text: msg, mentions: [senderJid] });
            }
        }
    } catch (sendErr) {
        console.error("Failed to send character sheet:", sendErr.message);
        try {
            await sock.sendMessage(chatId, { text: "⚠️ Error displaying character sheet, but you are active!" });
        } catch (fatal) {}
    }
}

// ========================================== 
// 📦 INVENTORY DISPLAY 
// ========================================== 

async function displayInventory(sock, chatId, senderJid, page = 1) {
  inventorySystem.repairUserEquipmentStats(senderJid);
  const formatted = inventorySystem.formatInventory(senderJid);
  const equipment = inventorySystem.getEquipment(senderJid);
  const equippedIds = Object.values(equipment).filter(i => i !== null).map(i => i.id);
  const economyUser = economy.getUser(senderJid);
  const currency = getCurrency();
  const walletBalance = economyUser?.coins || 0;
  const questGold = economyUser?.questGold || 0;

  const ITEMS_PER_PAGE = 12;
  const rarityOrder = ['MYTHIC', 'LEGENDARY', 'EPIC', 'RARE', 'UNCOMMON', 'COMMON'];

  if (formatted.isEmpty) {
    let emptyMsg = `🎒 BAG\n\n`;
    emptyMsg += `💰 Coins: ${economy.formatCoins(walletBalance)}\n`;
    if (questGold > 0) emptyMsg += `🏆 Quest Gold: ${questGold.toLocaleString()}\n`;
    emptyMsg += `\n_Your bag is empty._\n\n💡 Complete quests to earn items!`;

    return await sock.sendMessage(chatId, {
      text: emptyMsg
    });
  }

  // Build flat ordered list
  const orderedItems = [];
  const rarityGroups = {};
  for (const item of formatted.items) {
    if (!rarityGroups[item.rarity]) rarityGroups[item.rarity] = [];
    rarityGroups[item.rarity].push(item);
  }
  for (const rarity of rarityOrder) {
    if (rarityGroups[rarity]) orderedItems.push(...rarityGroups[rarity]);
  }

  const totalItems = orderedItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
  const clampedPage = Math.min(Math.max(1, page), totalPages);
  const pageItems = orderedItems.slice((clampedPage - 1) * ITEMS_PER_PAGE, clampedPage * ITEMS_PER_PAGE);
  const pageStartIndex = (clampedPage - 1) * ITEMS_PER_PAGE;

  let msg = `🎒 BAG\n\n`;
  msg += `💰 Coins: ${economy.formatCoins(walletBalance)}`;
  if (questGold > 0) msg += `  •  🏆 Quest Gold: ${questGold.toLocaleString()}`;
  msg += `\n`;
  msg += `📦 ${formatted.count}/${formatted.slots} slots  •  Page ${clampedPage}/${totalPages}\n\n`;

  let lastRarity = null;
  pageItems.forEach((item, i) => {
    const globalNum = pageStartIndex + i + 1;
    const rarityInfo = inventorySystem.ITEM_RARITY[item.rarity];
    if (item.rarity !== lastRarity) {
      if (lastRarity !== null) msg += `\n`;
      msg += `━━ ${rarityInfo.icon} ${rarityInfo.name} ━━\n`;
      lastRarity = item.rarity;
    }

    const isEquipped = equippedIds.includes(item.id);
    const itemName = item.name || item.id;
    msg += `*${globalNum}.* ${rarityInfo.icon} ${itemName}`;
    if (item.quantity > 1) msg += ` ×${item.quantity}`;
    if (isEquipped) msg += ` ✅`;
    msg += `\n`;

    // Stat delta (equipment only, compact)
    if (item.type === 'EQUIPMENT' && !isEquipped && item.stats) {
      const slot = item.slot;
      const equippedInSlot = equipment[slot];
      let statLine = '';
      if (equippedInSlot?.stats) {
        const parts = [];
        for (const s of ['atk', 'def', 'mag', 'hp', 'spd']) {
          const delta = (item.stats[s] || 0) - (equippedInSlot.stats[s] || 0);
          if (delta !== 0) parts.push(`${s.toUpperCase()}${delta > 0 ? '🟢+' : '🔴'}${delta}`);
        }
        if (parts.length) statLine = `  📊 ${parts.join(' ')}\n`;
      } else {
        // 💡 AUDIT FIX 2026-08-01: negative stats were displayed as "SPD+-10"
        // (the literal string "+" followed by the negative number). The
        // filter `[,v]) => v` correctly excludes 0 but the template
        // `${s.toUpperCase()}+${v}` always prepends "+", producing ugly
        // output like "SPD+-10". Now: filter on `v !== 0`, and only show
        // "+" for positive values - negative values show "SPD-10" naturally.
        const parts = Object.entries(item.stats)
          .filter(([,v]) => v !== 0)
          .map(([s, v]) => `${s.toUpperCase()}${v > 0 ? '+' : ''}${v}`);
        if (parts.length) statLine = `  ✨ ${parts.join(' ')}\n`;
      }
      msg += statLine;
    }
  });

  msg += `\n━━━━━━━━━━━━━━━\n`;
  msg += `💡 Page: \`${botConfig.getPrefix()} bag <p>\`  •  Equip: \`${botConfig.getPrefix()} equip <#>\`\n`;
  msg += `💰 Sell: \`${botConfig.getPrefix()} sell <#> [qty]\`  •  Use: \`${botConfig.getPrefix()} use <#>\`\n`;
  // 🧳 2026-10-17: players didn't know the upgrade prompt ("what's the prompt
  // to upgrade inventory") — surface it on every bag view.
  msg += `📦 Expand: \`${botConfig.getPrefix()} upgrade bag\` (+5 slots)`;

  await sock.sendMessage(chatId, { text: msg });
}

// ========================================== 
// 💪 ALLOCATE STATS 
// ========================================== 

async function allocateStats(sock, chatId, senderJid, stat, amount = 1) { 
    const result = progression.allocateStatPoint(senderJid, stat.toLowerCase(), amount);
    
    if (!result.success) { 
        await sock.sendMessage(chatId, { text: `❌ ${result.message}` });
        return;
    }
    
    const sheet = progression.getCharacterSheet(senderJid);
    
    let msg = `✨ STAT UP!\n\n`;
    msg += `${getStatIcon(result.stat)} *${result.stat}:* +${result.valueGained}\n\n`;
    msg += `📊 Points Spent: ${result.pointsSpent}\n`;
    msg += `💎 Remaining: ${result.remainingPoints}\n\n`;
    msg += `━━━━━━━━━━━━━\n*NEW STATS:*\n`;
    msg += `❤️ HP: ${Math.floor(sheet.stats.hp)}\n⚔️ ATK: ${Math.floor(sheet.stats.atk)}\n🛡️ DEF: ${Math.floor(sheet.stats.def)}\n🔮 MAG: ${Math.floor(sheet.stats.mag)}\n💨 SPD: ${Math.floor(sheet.stats.spd)}\n🍀 LUCK: ${Math.floor(sheet.stats.luck)}\n💥 CRIT: ${Math.floor(sheet.stats.crit)}%`;
    
    await sock.sendMessage(chatId, { text: msg });
}

// ========================================== 
// 🔄 RESET STATS 
// ========================================== 

async function resetStats(sock, chatId, senderJid) { 
    const RESET_COST = 5000;
    const user = economy.getUser(senderJid);
    
    if (!user || economy.getCoins(senderJid) < RESET_COST) { 
        await sock.sendMessage(chatId, { 
            text: `❌ Not enough coins! Need ${economy.formatCoins(RESET_COST)}` 
        });
        return;
    }
    
    const result = progression.resetStats(senderJid);
    economy.removeCoins(senderJid, RESET_COST, "Stat Reset");
    
    await sock.sendMessage(chatId, { 
        text: `✅ *STATS RESET!*\n\n💰 Cost: ${economy.formatCoins(RESET_COST)}\n💎 Refunded: ${result.pointsRefunded} stat points\n📊 Total Points: ${result.totalPoints}\n\n💡 Use \`${getPrefix()} allocate\` to re-allocate!` 
    });
}

// ========================================== 
// 🏆 LEADERBOARD 
// ========================================== 

async function displayLeaderboard(sock, chatId, type = 'level') { 
    const leaderboard = progression.getLeaderboard(type, 10);
    
    if (leaderboard.length === 0) { 
        await sock.sendMessage(chatId, { text: '❌ No data available!' });
        return;
    }
    
    let msg = `🏆 TOP 10\n\n`;
    if (type === 'pvp') {
        msg += `⚔️ PvP Leaderboard (Wins / Losses)\n\n`;
        for (let i = 0; i < leaderboard.length; i++) { 
            const player = leaderboard[i];
            const economyUser = economy.getUser(player.userId);
            const name = economyUser?.nickname || economy.getDisplayName(player.userId);
            
            const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
            msg += `${medal} *${name}*\n   ⚔️ Wins: \`${player.pvpWins || 0}\` | 💀 Losses: \`${player.pvpLosses || 0}\``;
            msg += `\n\n`;
        }
    } else {
        msg += `📊 Ranking by: ${type === 'level' ? 'Level' : 'Total XP'}\n\n`;
        for (let i = 0; i < leaderboard.length; i++) { 
            const player = leaderboard[i];
            const economyUser = economy.getUser(player.userId);
            const name = economyUser?.nickname || economy.getDisplayName(player.userId);
            
            const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
            msg += `${medal} *${name}*\n   Level ${player.level}`;
            if (type === 'xp') msg += ` | ${player.totalXPEarned.toLocaleString()} XP`;
            msg += `\n\n`;
        }
    }
    
    await sock.sendMessage(chatId, { text: msg });
}

// ========================================== 
// 📦 SELL ITEM 
// ========================================== 

async function sellItem(sock, chatId, senderJid, itemId, quantity = 1) { 
    let targetItemId = itemId;
    if (!isNaN(parseInt(itemId))) { 
        const inventory = inventorySystem.formatInventory(senderJid);
        const index = parseInt(itemId) - 1;
        if (!inventory.isEmpty && inventory.items[index]) { 
            targetItemId = inventory.items[index].id;
        }
    }

    const result = inventorySystem.sellItem(senderJid, targetItemId, quantity);
    
    if (!result.success) { 
        await sock.sendMessage(chatId, { text: `❌ ${result.message}` });
        return;
    }
    
    const itemInfo = lootSystem.getItemInfo(result.itemId);
    const rarityIcon = inventorySystem.ITEM_RARITY[itemInfo.rarity]?.icon || '⚪';
    
    let msg = `💰 *ITEM SOLD!*\n\n`;
    msg += `${rarityIcon} ${itemInfo.name} x${result.quantity}\n`;
    msg += `💵 Sold for: ${economy.formatCoins(result.soldFor)}\n`;

    if (result.guildContribution) {
        msg += `🏛️ Guild Contribution: ${economy.formatCoins(result.guildContribution.amount)} (${result.guildContribution.xp} XP, ${result.guildContribution.bank} Bank)\n`;
    }

    if (result.remaining > 0) msg += `📦 Remaining: ${result.remaining}`;
    
    await sock.sendMessage(chatId, { text: msg });
    // 💡 Phase B TUTORIAL: selling lesson advances on a REAL sale
    // (no-op unless a tutorial session is active).
    try { require('../rpg/systems/meta/tutorial').notify(senderJid, 'sell', { sock, chatId }).catch(() => {}); } catch (e) {}
}

// ========================================== 
// 🎁 UPGRADE INVENTORY 
// ========================================== 

async function upgradeInventory(sock, chatId, senderJid) { 
    const result = inventorySystem.upgradeInventory(senderJid);
    
    if (!result.success) { 
        await sock.sendMessage(chatId, { text: `❌ ${result.message}` });
        return;
    }
    
    let msg = `✨ BAG+ ✨\n\n`;
    msg += `💰 Cost: ${economy.formatCoins(result.cost)}\n`;
    msg += `📦 Slots: ${result.oldSlots} → ${result.newSlots}\n`;
    msg += `🎁 Gained: +${result.slotsGained} slots`;
    
    await sock.sendMessage(chatId, { text: msg });
}

// ========================================== 
// ⚔️ EQUIPMENT COMMANDS 
// ========================================== 

async function equipItem(sock, chatId, senderJid, itemId, slot) { 
    const equipment = inventorySystem.getEquipment(senderJid);
    if (!equipment) return;

    if (!itemId) { 
        let msg = `🛡️ *EQUIPMENT*\n━━━━━━━━━━━━━━━\n\n`;
        const slots = Object.values(inventorySystem.EQUIPMENT_SLOTS);
        const durabilitySystem = require('../rpg/systems/inventory/durabilitySystem');
        
        slots.forEach(slotName => { 
            const item = equipment[slotName];
            const icon = getSlotIcon(slotName);
            const title = slotName.charAt(0).toUpperCase() + slotName.slice(1);
            if (item) { 
                const itemInfo = lootSystem.getItemInfo(item.id);
                const maxDur = item.maxDurability || 100;
                const curDur = item.durability !== undefined ? item.durability : maxDur;
                const durStr = `⚙️ ${Math.ceil(curDur)}/${maxDur}`;
                const brokenStr = durabilitySystem.isBroken(item) ? " 💔 *[BROKEN]*" : "";
                // 💡 BUG-05 fix: use instance name (preserves enhancement prefix)
                const displayName = item.name || itemInfo.name;
                msg += `${icon} *${title}*: ${displayName}${brokenStr} · ${durStr} · \`${item.id}\`\n`;
            } else { 
                msg += `${icon} *${title}*: _Empty_\n`;
            }
        });
        
        msg += `━━━━━━━━━━━━━━━\n💡 Equip: \`${getPrefix()} equip <# or id> [slot]\` (e.g. \`${getPrefix()} equip 1\`)`;
        await sock.sendMessage(chatId, { text: msg });
        return;
    }

    let targetItemId = itemId;
    if (!isNaN(parseInt(itemId))) { 
        const inventory = inventorySystem.formatInventory(senderJid);
        const index = parseInt(itemId) - 1;
        if (!inventory.isEmpty && inventory.items[index]) { 
            targetItemId = inventory.items[index].id;
        }
    }

    const result = await inventorySystem.equipItem(senderJid, targetItemId, slot);
    if (!result.success) { 
        const _m = result.message || 'Cannot equip that.';
        await sock.sendMessage(chatId, { text: _m.startsWith('❌') ? _m : `❌ ${_m}` });
        return;
    }
    
    const itemInfo = lootSystem.getItemInfo(result.equipped);
    const updatedEquipment = inventorySystem.getEquipment(senderJid);
    const equippedInstance = updatedEquipment[result.slot];
    const durStr = equippedInstance && equippedInstance.durability !== undefined
        ? ` (⚙️ ${equippedInstance.durability}/${equippedInstance.maxDurability})`
        : "";
    await sock.sendMessage(chatId, { text: `✅ Equipped *${itemInfo.name}* to *${result.slot}* slot!${durStr}` });
    // 💡 TUTORIAL: gear step done - the practice fight fires next
    // (no-op unless a tutorial session is active).
    try { require('../rpg/systems/meta/tutorial').notify(senderJid, 'equip', { sock, chatId }).catch(() => {}); } catch (e) { /* non-fatal */ }
}

async function unequipItem(sock, chatId, senderJid, slot) { 
    if (!slot) { 
        await sock.sendMessage(chatId, { text: `❌ Usage: \`${getPrefix()} unequip <slot>\`\n\nSlots: weapon, armor, helmet, boots, ring, amulet, cloak, gloves` });
        return;
    }

    const result = await inventorySystem.unequipItem(senderJid, slot);
    if (!result.success) { 
        await sock.sendMessage(chatId, { text: `❌ ${result.message}` });
        return;
    }
    
    const itemInfo = lootSystem.getItemInfo(result.unequipped);
    await sock.sendMessage(chatId, { text: `✅ Unequipped ${itemInfo.name} from *${result.slot}* slot.` });
}

// ========================================== 
// 🛠️ HELPER FUNCTIONS 
// ========================================== 

function createProgressBar(percent, length = 10) {
    // Safeguard against NaN or non-finite values
    const validPercent = isFinite(percent) ? percent : 0;
    const safePercent = Math.max(0, Math.min(100, validPercent));
    const filled = Math.floor((safePercent / 100) * length);
    const empty = Math.max(0, length - filled);
    return `[${'█'.repeat(filled)}${'░'.repeat(empty)}]`;
}
function getStatIcon(stat) { 
    const icons = { HP: '❤️', ATK: '⚔️', DEF: '🛡️', MAG: '🔮', SPD: '💨', LUCK: '🍀', CRIT: '💥' };
    return icons[stat] || '📊';
}

function getSlotIcon(slot) { 
    const icons = { main_hand: '⚔️', off_hand: '🗡️', weapon: '⚔️', armor: '🛡️', helmet: '⛑️', boots: '👢', ring: '💍', amulet: '📿', cloak: '🧥', gloves: '🧤' };
    return icons[slot] || '📦';
}

// ========================================== 
// 🛠️ CRAFTING & BREWING COMMANDS 
// ========================================== 

// ── CRAFT-MENU SHOP PARITY (owner side-note: ".jk craft should have the same
// look and all the functionality of the regular shop for easy navigation") ──
// The crafting menu now behaves like displayShop:
//   • numbered entries → `.craft <#>` crafts from the LIST YOU ARE LOOKING AT
//     (remembered per chat, 10-min TTL — identical to the shop's `.buy <#>`)
//   • category navigation + rank filter + search, same grammar as the shop
//   • rarity icons match the shop's icon set
//   • affordability marks (have/need) per ingredient — the craft equivalent
//     of the shop's price line
const RARITY_ICONS_CRAFT = { COMMON: '⚪', UNCOMMON: '🟢', RARE: '🔵', EPIC: '🟣', LEGENDARY: '🟠', MYTHIC: '🔴' };
const RANK_ALIASES_CRAFT = Object.assign(Object.create(null), {
    common: 'COMMON', commons: 'COMMON',
    uncommon: 'UNCOMMON', uncommons: 'UNCOMMON', uc: 'UNCOMMON',
    rare: 'RARE', rares: 'RARE',
    epic: 'EPIC', epics: 'EPIC',
    legendary: 'LEGENDARY', legendaries: 'LEGENDARY', leg: 'LEGENDARY',
    mythic: 'MYTHIC', mythics: 'MYTHIC', myth: 'MYTHIC',
});
const _lastCraftList = new Map(); // chatId → { list: [recipe...], expiresAt }
const CRAFT_LIST_TTL_MS = 10 * 60 * 1000;
const STATION_KEYWORDS = new Set(['forge', 'brew', 'brewing', 'cook', 'cooking', 'craft', 'all']);

function rememberCraftList(chatId, list, senderJid) {
    // 2026-10-17: keyed per (chat, sender). The old chatId-only key let two
    // players browsing different pages in the same group overwrite each
    // other's menus for up to 10 minutes — `.craft 4` then crafted from
    // someone else's page ("I have the item to craft but it doesn't work").
    const key = senderJid ? `${chatId}|${senderJid}` : chatId;
    _lastCraftList.set(key, { list, expiresAt: Date.now() + CRAFT_LIST_TTL_MS });
    if (_lastCraftList.size > 500) {
        const oldest = _lastCraftList.keys().next().value;
        _lastCraftList.delete(oldest);
    }
}

function getRememberedCraftList(chatId, senderJid) {
    const key = senderJid ? `${chatId}|${senderJid}` : chatId;
    const entry = _lastCraftList.get(key);
    if (!entry || Date.now() > entry.expiresAt) {
        _lastCraftList.delete(key);
        return null;
    }
    return entry.list;
}

// split ".craft <args>" into { rank, rest }: rank = rarity keyword (or null)
function parseCraftArgs(raw) {
    const tokens = String(raw || '').trim().split(/\s+/).filter(Boolean);
    let rank = null;
    if (tokens.length && RANK_ALIASES_CRAFT[tokens[tokens.length - 1].toLowerCase()]) {
        rank = RANK_ALIASES_CRAFT[tokens.pop().toLowerCase()];
    } else if (tokens.length && RANK_ALIASES_CRAFT[tokens[0].toLowerCase()]) {
        rank = RANK_ALIASES_CRAFT[tokens.shift().toLowerCase()];
    }
    return { rank, rest: tokens.join(' ') };
}

async function displayRecipes(sock, chatId, page = 1, categoryFilter = 'CRAFT', searchQuery = null, rank = null, senderJid = null) {
    let recipes = Object.values(craftingSystem.getRecipes());

    const STATION_CATEGORIES = {
        'FORGE': ['WEAPON', 'ARMOR'],
        'BREWING': ['BREWING'],
        'COOKING': ['COOKING'],
        'CRAFT': ['CRAFT', 'ACCESSORY', 'CLOTHING', 'ENGINEERING', 'EVOLUTION']
    };

    if (categoryFilter) {
        const allowedCategories = STATION_CATEGORIES[categoryFilter] || [];
        recipes = recipes.filter(r => allowedCategories.includes(r.category));
    }

    if (searchQuery) {
        const query = searchQuery.toLowerCase().trim();
        recipes = recipes.filter(r =>
            r.name.toLowerCase().includes(query) ||
            r.id.toLowerCase().includes(query) ||
            (r.desc && r.desc.toLowerCase().includes(query))
        );
    }

    if (rank) {
        recipes = recipes.filter(r => {
            const info = lootSystem.getItemInfo(r.id) || {};
            return (info.rarity || 'COMMON').toUpperCase() === rank;
        });
    }

    // 💡 FIX 2026-08-03 (bug report #8): Sort by RARITY first (Mythic → Common),
    // then by reqLevel (lowest first), then alphabetically.
    const RARITY_ORDER = ['MYTHIC', 'LEGENDARY', 'EPIC', 'RARE', 'UNCOMMON', 'COMMON'];
    recipes.sort((a, b) => {
        const aInfo = lootSystem.getItemInfo(a.id) || {};
        const bInfo = lootSystem.getItemInfo(b.id) || {};
        const aRarity = (aInfo.rarity || 'COMMON').toUpperCase();
        const bRarity = (bInfo.rarity || 'COMMON').toUpperCase();
        const aRarityIdx = RARITY_ORDER.indexOf(aRarity);
        const bRarityIdx = RARITY_ORDER.indexOf(bRarity);
        const aR = aRarityIdx === -1 ? RARITY_ORDER.length : aRarityIdx;
        const bR = bRarityIdx === -1 ? RARITY_ORDER.length : bRarityIdx;

        // Primary: rarity (Mythic first)
        if (aR !== bR) return aR - bR;

        // Secondary: reqLevel (lowest first)
        const aLvl = aInfo.reqLevel;
        const bLvl = bInfo.reqLevel;
        if (aLvl === undefined && bLvl === undefined) return a.name.localeCompare(b.name);
        if (aLvl === undefined) return -1;
        if (bLvl === undefined) return 1;
        if (aLvl !== bLvl) return aLvl - bLvl;

        // Tertiary: alphabetical
        return a.name.localeCompare(b.name);
    });

    const itemsPerPage = 6;
    const totalPages = Math.ceil(recipes.length / itemsPerPage) || 1;
    const currentPage = Math.max(1, Math.min(page, totalPages));
    const startIdx = (currentPage - 1) * itemsPerPage;
    const pageItems = recipes.slice(startIdx, startIdx + itemsPerPage);

    const titleMap = { 'FORGE': '⚒️ BLACKSMITH', 'BREWING': '⚗️ ALCHEMY', 'COOKING': '🍳 KITCHEN', 'CRAFT': '⚒️ CRAFTING' };
    const baseTitle = titleMap[categoryFilter] || categoryFilter;
    const p = getPrefix();
    const rankTag = rank ? ` • ${RARITY_ICONS_CRAFT[rank] || '⚪'} ${rank}` : '';

    // player inventory for affordability marks (shop-parity: the price line)
    let invCounts = null;
    try {
        const inv = inventorySystem.getInventory(senderJid || senderJidOf(chatId, sock) || chatId);
        invCounts = new Map();
        for (const it of (inv?.items || inv || [])) {
            const id = typeof it === 'string' ? it : it?.id;
            const qty = typeof it === 'string' ? 1 : (it?.quantity ?? it?.qty ?? 1);
            if (id) invCounts.set(id, (invCounts.get(id) || 0) + qty);
        }
    } catch (e) { invCounts = null; }

    let msg = `${baseTitle} *CRAFTING MENU*${rankTag} • Page ${currentPage}/${totalPages}\n`;
    msg += `━━━━━━━━━━━━━━━\n`;
    msg += `📂 \`${p} craft all · forge · brew · cook\` · 🏷️ \`${p} craft forge legendary\` · 🔍 \`${p} craft search <name>\`\n\n`;

    if (searchQuery) msg += `🔍 *Search:* _"${searchQuery}"_\n\n`;
    if (pageItems.length === 0) msg += `_No recipes found._\n\n`;

    const cmdName = categoryFilter === 'COOKING' ? 'cook' : (categoryFilter === 'BREWING' ? 'brew' : (categoryFilter === 'FORGE' ? 'forge' : 'craft'));

    pageItems.forEach((r, i) => {
        const info = lootSystem.getItemInfo(r.id) || {};
        const slotIcon = getSlotIcon(info.slot);
        const rarityEmoji = RARITY_ICONS_CRAFT[(info.rarity || 'COMMON').toUpperCase()] || '⚪';
        const lvlStr = info.reqLevel !== undefined ? ` · Lvl ${info.reqLevel}` : '';

        // affordability: ✔ when stocked, ✘ with have/need when short
        const ingredients = Object.entries(r.ingredients).map(([id, qty]) => {
            const ingInfo = lootSystem.getItemInfo(id);
            const have = invCounts ? (invCounts.get(id) || 0) : null;
            if (have === null) return `${qty}x ${ingInfo?.name || id}`;
            return `${have >= qty ? '✔' : '✘'} ${qty}x ${ingInfo?.name || id}${have >= qty ? '' : ` (${have}/${qty})`}`;
        }).join(', ');

        // 2026-10-17: show the Zeni cost — it used to be invisible until the
        // craft failed on it (EPIC=25k, LEGENDARY=100k, MYTHIC=250k), reading
        // to players as "I have everything, why won't it craft?"
        const zeniCost = craftingSystem.getRecipeGoldCost(r);
        const zeniStr = zeniCost > 0 ? `\n   💸 ${economy.formatCoins(zeniCost)}` : '';

        msg += `*${startIdx + i + 1}.* ${slotIcon} ${rarityEmoji} *${r.name}* \`${r.id}\`${lvlStr}\n`;
        msg += `   🛠️ ${ingredients}${zeniStr}\n`;
    });

    // shop-parity: the menu powers `.craft <#>` — remember EXACTLY what was shown
    rememberCraftList(chatId, pageItems.map(r => ({ ...r, _station: categoryFilter })), senderJid);

    msg += `━━━━━━━━━━━━━━━\n`;
    msg += `💡 Craft: \`${p} ${cmdName} <#>\` (numbers from this list) or \`${p} ${cmdName} <id>\` (e.g. \`${p} ${cmdName} ${pageItems[0]?.id || 'refined_steel'}\`)\n`;
    msg += `📖 Page: \`${p} ${cmdName} page ${currentPage + 1 <= totalPages ? currentPage + 1 : 1}\`${searchQuery ? ` • \`${p} ${cmdName} search ${searchQuery} <page>\`` : ''}`;
    // §9/§10 base-fusion: browsing a STATION opens at that station's building —
    // BREWING at the alchemy bench, FORGE at the anvil. A menu view is NOT a
    // craft: the banner says browsing, never a success. Text menu unchanged.
    try {
        const _cardOk = (c) => c && c.buffer && c.buffer.length > 500;
        if (categoryFilter === 'BREWING') {
            const c = await require('../rpg/systems/homestead/baseBuilder').zoomForCommand({ senderJid, prefix: p }, 'alchemy', { activity: 'browse', banner: { head: 'BREWING LEDGER', lines: ['The cauldron idles, ready', `Brew with \`${p} brew <potion>\``] } });
            if (_cardOk(c)) return void await sock.sendMessage(chatId, { image: c.buffer, caption: msg });
        } else if (categoryFilter === 'FORGE') {
            const c = await require('../rpg/systems/homestead/baseBuilder').zoomForCommand({ senderJid, prefix: p }, 'blacksmith', { activity: 'browse', banner: { head: 'FORGE READY', lines: ['Recipes from the smithy ledger', `Forge with \`${p} forge <item>\``] } });
            if (_cardOk(c)) return void await sock.sendMessage(chatId, { image: c.buffer, caption: msg });
        }
    } catch (e) { /* card is a garnish — the menu always ships */ }
    await sock.sendMessage(chatId, { text: msg });
}

// the menu's affordability marks need the VIEWER's jid; displayRecipes only
// receives chatId — resolve the sender for DMs (chatId === jid), best-effort.
function senderJidOf(chatId, sock) {
    if (chatId && chatId.endsWith('@s.whatsapp.net')) return chatId;
    return null;
}

async function craftItem(sock, chatId, senderJid, recipeId, categoryFilter = 'CRAFT') {
    if (!recipeId || recipeId.trim() === '') {
        return displayRecipes(sock, chatId, 1, categoryFilter, null, null, senderJid);
    }

    const input = recipeId.trim();

    // 🏪 SHOP PARITY: ".craft page <n>" pages (old bare-number behavior kept
    // reachable), ".craft <rank>" filters, ".craft <#>" crafts from the list
    // currently shown in this chat — exactly how ".shop"/".buy <#>" behave.
    const pageMatch = input.match(/^page\s+(\d+)$/i);
    if (pageMatch) {
        return displayRecipes(sock, chatId, parseInt(pageMatch[1]), categoryFilter, null, null, senderJid);
    }

    // rank keyword anywhere in the args → filtered view (".craft forge epic")
    const { rank, rest } = parseCraftArgs(input);
    if (rank && (!rest || STATION_KEYWORDS.has(rest.toLowerCase()))) {
        const station = rest ? rest.toLowerCase() : categoryFilter;
        const stationMap = { forge: 'FORGE', brew: 'BREWING', brewing: 'BREWING', cook: 'COOKING', cooking: 'COOKING', craft: 'CRAFT', all: 'CRAFT' };
        return displayRecipes(sock, chatId, 1, stationMap[station] || categoryFilter, null, rank, senderJid);
    }
    if (/^all$/i.test(input)) {
        return displayRecipes(sock, chatId, 1, categoryFilter, null, null, senderJid);
    }

    // Check if input is pagination page number — ONLY when no remembered
    // menu exists for this chat+sender (with a menu on screen, numbers craft).
    if (/^\d+$/.test(input)) {
        const remembered = getRememberedCraftList(chatId, senderJid);
        if (remembered) {
            const idx = parseInt(input) - 1;
            const recipe = remembered[idx];
            if (!recipe) {
                return sock.sendMessage(chatId, { text: `❌ No recipe #${input} in the menu you're viewing. Check the numbers, or use \`${getPrefix()} craft <id>\`.` });
            }
            return craftItem(sock, chatId, senderJid, recipe.id, recipe._station || categoryFilter);
        }
        return displayRecipes(sock, chatId, parseInt(input), categoryFilter, null, null, senderJid);
    }

    // Check if input is search
    const searchMatch = input.match(/^search\s+(.+)$/i);
    if (searchMatch) {
        const queryStr = searchMatch[1].trim();
        const parts = queryStr.split(/\s+/);
        let page = 1;
        let searchQuery = queryStr;

        const lastPart = parts[parts.length - 1];
        if (/^\d+$/.test(lastPart) && parts.length > 1) {
            page = parseInt(lastPart);
            searchQuery = parts.slice(0, -1).join(" ");
        }
        return displayRecipes(sock, chatId, page, categoryFilter, searchQuery, null, senderJid);
    }
    
    // Normal crafting execution
    const result = await craftingSystem.performCraft(senderJid, input.toLowerCase(), categoryFilter);
    if (result.success) {
        try {
            const recipe = result.recipe;
            const economyUser = economy.getUser(senderJid) || {};
            // 💡 PERF PATCH 2026-07-27: cached + 8s timeout (was no timeout, could hit 90s global)
            const pfpUrl = await fetchPfpCached(sock, senderJid);
            const nickname = economyUser.nickname || economy.getDisplayName(senderJid);
            const currency = getCurrency();
            
            // the station itself: a brew/forge shows the player's own Alchemy Centre / Blacksmith with the paper note over it (null when they have no base -> the old card)
            const _station = categoryFilter === 'BREWING' ? { type: 'alchemy', activity: 'brewing', title: 'BREW COMPLETE', stamp: 'BREWED' } : (categoryFilter === 'FORGE' ? { type: 'blacksmith', activity: 'forging', title: 'FORGE COMPLETE', stamp: 'FORGED' } : null);
            if (_station) {
                try {
                    const _res = recipe && recipe.result ? (require('../rpg/systems/inventory/lootSystem').getItemInfo(typeof recipe.result === 'string' ? recipe.result : (recipe.result.id || recipe.result.itemId)) || {}) : {};
                    const _gold = Number(recipe && (recipe.goldCost || recipe.cost || 0)) || 0;
                    const _sc = await require('../rpg/systems/homestead/baseBuilder').zoomForCommand({ senderJid, prefix: getPrefix() }, _station.type, {
                        activity: _station.activity,
                        banner: { head: _station.title, lines: [String(recipe?.name || input).slice(0, 56)] },
                        receipt: { id: _res.id || (recipe && recipe.id) || input, name: recipe?.name || _res.name || input, kind: recipe?.category || _res.type, rarity: _res.rarity || recipe?.rarity || 'COMMON', desc: String(_res.description || _res.desc || recipe?.description || ''), qty: 1, title: _station.title, stamp: _station.stamp, priceLabel: 'COST', price: _gold > 0 ? economy.formatCoins(_gold) : 'Materials', note: 'A fine piece of work!' },
                    });
                    if (_sc && _sc.buffer && _sc.buffer.length > 500) {
                        await sock.sendMessage(chatId, { image: _sc.buffer, caption: result.message });
                        if (result.loreDrop) { try { await require('../rpg/systems/shared/loreDrops').sendOwn(sock, chatId, result.loreDrop); } catch (e) {} }
                        return;
                    }
                } catch (e) { console.warn('[craft] station card failed, using the transaction card:', e.message); }
            }
            const cardType = categoryFilter === 'BREWING' ? 'BREW' : (categoryFilter === 'COOKING' ? 'COOK' : (categoryFilter === 'FORGE' ? 'FORGE' : 'CRAFT'));
            
            const imgBuf = await goService.generateTransactionCard({
                nickname: nickname,
                type: cardType,
                style: economyUser.cardStyle || 0,
                amount: 1,
                newWallet: economyUser.coins || 0,
                newBank: economyUser.bank || 0,
                zeniSymbol: currency.symbol || 'Z',
                pfpUrl: pfpUrl,
                itemName: recipe?.name || input,
                item: recipe?.name || input,
                details: `Crafted: ${recipe?.name || input}`,
                description: recipe?.name || input
            });

            if (imgBuf) {
                await sock.sendMessage(chatId, { 
                    image: imgBuf, 
                    caption: result.message 
                });
            } else {
                throw new Error("No image buffer returned");
            }
            // 💡 2026-09-20: craft lore drops ride out-of-band on
            // result.loreDrop and arrive as their own message box.
            if (result.loreDrop) {
                try {
                    const loreDrops = require('../rpg/systems/shared/loreDrops');
                    await loreDrops.sendOwn(sock, chatId, result.loreDrop);
                } catch (e) {}
            }
        } catch (e) {
            console.error("Failed to generate crafting image card:", e.message);
            // Fallback to text message
            await sock.sendMessage(chatId, { text: result.message });
            if (result.loreDrop) {
                try {
                    const loreDrops = require('../rpg/systems/shared/loreDrops');
                    await loreDrops.sendOwn(sock, chatId, result.loreDrop);
                } catch (e) {}
            }
        }
    } else {
        await sock.sendMessage(chatId, { text: `❌ *ACTION FAILED*\n\n${result.reason || result.message}` });
    }
}
async function cookItem(sock, chatId, senderJid, recipeId) { return craftItem(sock, chatId, senderJid, recipeId, 'COOKING'); }
async function brewItem(sock, chatId, senderJid, recipeId) { return craftItem(sock, chatId, senderJid, recipeId, 'BREWING'); }
async function forgeItem(sock, chatId, senderJid, recipeId) { return craftItem(sock, chatId, senderJid, recipeId, 'FORGE'); }

async function dismantleItem(sock, chatId, senderJid, input) {
    let targetItemId = input;
    if (!isNaN(parseInt(input))) {
        const inventory = inventorySystem.formatInventory(senderJid);
        const index = parseInt(input) - 1;
        if (!inventory.isEmpty && inventory.items[index]) targetItemId = inventory.items[index].id;
    }
    if (!targetItemId) return await sock.sendMessage(chatId, { text: `❌ Usage: \`${getPrefix()} dismantle <id or bag_#>\`` });
    const result = await craftingSystem.dismantleItem(senderJid, targetItemId);
    await sock.sendMessage(chatId, { text: result.message });
}
// ========================================== 
// ⛏️ MINING SYSTEM 
// ========================================== 

async function mineOre(sock, chatId, senderJid, locationId) { 
    const sheet = progression.getCharacterSheet(senderJid);
    if (!sheet) return await sock.sendMessage(chatId, { text: `❌ Register first!` });

    const locations = craftingSystem.getMiningLocations();
    // §12 (owner spec 2026-10-21): the Mines BUILDING level is the mining
    // level — the separate mining profession is retired (stored data left
    // untouched). No base = Mines Lv.1 (the fixed zone exists for everyone).
    const _bb = require('../rpg/systems/homestead/baseBuilder');
    const minesLvl = Math.max(1, await _bb.getStructureLevel(senderJid, 'mines'));
    const minesMult = [1, 1.25, 1.5][minesLvl - 1] || 1;
    const minesDisc = [0, 3, 6, 9][minesLvl] || 0; // percentage points off energy
    // ⚔️ OWNER FIX (2026-10-05 "energy never gets finished"): the pool scales
    // to 1000+ (100 + 15/level + 3×MAG) while costs were FLAT (15-60) with a
    // mining-level discount flooring at 5 — and the 25% recovery roll (8-22)
    // often EXCEEDED the discounted cost, so endgame mining could never run
    // the bar dry. Costs (and the display) now stay PROPORTIONAL to the pool,
    // preserving the original 15/25/40/60-per-100 balance at every level:
    // a starting pool of 100 pays exactly the old flat 15.
    const user = economy.getUser(senderJid);
    const derivedStats = progression.getBaseStats(senderJid, user && user.class);
    const maxEn = derivedStats.maxEnergy || 100;
    // the discount shrinks the RATE, never below 5% of the pool — otherwise a
    // maxed profession pays 5 flat energy (0.5% of an endgame pool) forever
    const pctCost = (loc) => Math.max(5, Math.round(maxEn * Math.max(5, loc.energyCost - minesDisc) / 100));

    if (!locationId) { 
        let msg = `⛏️ *MINING* • Mines Lv.${minesLvl} · yield ×${minesMult}\n━━━━━━━━━━━━━━━\n\n`;
        const rankOrder = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
        const userRankIdx = rankOrder.indexOf(sheet.adventurerRank);

        Object.values(locations).forEach(loc => { 
            const reqRankIdx = rankOrder.indexOf(loc.req.rank);
            const bldReq = loc.req.mineBuilding || 1;
            const isLocked = sheet.level < loc.req.level || userRankIdx < reqRankIdx || minesLvl < bldReq;
            const cost = pctCost(loc);
            if (isLocked) msg += `🔒 *${loc.name}* · Req Lv.${loc.req.level} + ${loc.req.rank}-Rank + Mines Lv.${bldReq}\n`;
            else msg += `✅ *${loc.name}* \`${loc.id}\` · ⚡ ${cost} Energy\n`;
        });

        msg += `━━━━━━━━━━━━━━━\n💡 Mine: \`${getPrefix()} mine <location_id>\` (e.g. \`${getPrefix()} mine shimmering_caves\`)`;
        await sock.sendMessage(chatId, { text: msg });
        return;
    }

    const loc = locations[locationId.toLowerCase()];
    if (!loc) return await sock.sendMessage(chatId, { text: `❌ Invalid location! Type \`${getPrefix()} mine\` to see all.` });

    const rankOrder = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS'];
    const userRankIdx = rankOrder.indexOf(sheet.adventurerRank);
    const reqRankIdx = rankOrder.indexOf(loc.req.rank);
    const mineBuildingReq = loc.req.mineBuilding || 1;

    if (sheet.level < loc.req.level || userRankIdx < reqRankIdx || minesLvl < mineBuildingReq) { 
        return await sock.sendMessage(chatId, { text: `❌ *LOCATION LOCKED*\n\nYou need to be Lv.${loc.req.level}, ${loc.req.rank}-Rank, and a Mines Lv.${mineBuildingReq} (\`${getPrefix()} base upgrade mines\`) to enter the ${loc.name}.` });
    }

    // PERSISTENT ENERGY SYSTEM (2026-09-17): mining drains the SAME
    // canonical pool every other RPG system uses (see economy.getPersistentEnergy).
    const energyCost = pctCost(loc);
    const currentEnergy = economy.getPersistentEnergy(senderJid, maxEn);

    if (currentEnergy < energyCost) return await sock.sendMessage(chatId, { text: `❌ Not enough energy! Need ${energyCost}, have ${currentEnergy}/${maxEn}. It recharges over time (~6h for a full bar).` });

    const leftAfterMine = Math.max(0, currentEnergy - energyCost);
    economy.setPersistentEnergy(senderJid, leftAfterMine, maxEn);
    // §12: no more mining-profession XP writes — the Mines building level IS
    // the progression. Legacy user.professions.mining data stays untouched.

    if (Math.random() < 0.25) {
        // ⚔️ recovery is a fraction of the SPEND now — it can never net-gain
        // energy (the old flat 8-22 could exceed a discounted 5-cost mine).
        const energyRecovered = Math.max(1, Math.round(energyCost * 0.25));
        economy.setPersistentEnergy(senderJid, leftAfterMine + energyRecovered, maxEn);
    }

    // ⛏️ 2026-10-24 (owner: "when the player sends the command before the gif
    // send a message saying descending into the mines"): instant feedback line
    // while the haul card renders. Sent right after validation passes, so
    // rejected commands (locked / dry energy / bad location) never announce a
    // descent — and it doubles as the narrative beat between command and card.
    await sock.sendMessage(chatId, { text: `⛏️ Descending into the ${loc.name}…` });

    let msg = `⛏️ *MINING: ${loc.name.toUpperCase()}* ⛏️\n\nYou strike the veins of the earth...\n\n`;
    const luck = sheet.stats.luck || 5;
    const baseRolls = 2 + Math.floor((minesLvl - 1) * 1.5);
    const bonusRolls = Math.floor(luck / 15);
    const totalRolls = baseRolls + bonusRolls;
    const found = {};
    const totalWeight = loc.ores.reduce((s, o) => s + o.weight, 0);
    let luckyFinds = 0;

    for (let i = 0; i < totalRolls; i++) {
        if (Math.random() < 0.02) {
            const foundZeni = Math.floor(Math.random() * 500) + 100;
            economy.addCoins(senderJid, foundZeni, "Mining Lucky Find");
            luckyFinds += foundZeni;
        }
        let roll = Math.random() * totalWeight;
        for (const ore of loc.ores) {
            roll -= ore.weight;
            if (roll <= 0) {
                const qty0 = ore.quantity || (Math.floor(Math.random() * (ore.max - ore.min + 1)) + ore.min);
                // §12: the deeper mine yields more — deterministic rounding
                const qty = Math.max(1, Math.round(qty0 * minesMult));
                await inventorySystem.addItem(senderJid, ore.id, qty);
                found[ore.id] = (found[ore.id] || 0) + qty;
                break;
            }
        }
    }

    // 💎 Aether seam (GW_CONQUEST): a very rare hidden gem seam; deeper Mines find it a little more often.
    try {
        const _gc = require('../rpg/systems/guildwar/conquest/config');
        if (_gc.enabled()) {
            const _gm = require('../rpg/systems/guildwar/conquest/gems');
            const _seam = _gm.rollSeam(minesLvl);
            if (_seam > 0) { const _u = economy.getUser(senderJid); _gm.credit(_u, _seam); if (economy.scheduleSave) economy.scheduleSave(senderJid); found.__gems = _seam; }
        }
    } catch (_e) { /* gems are a bonus — never break mining */ }
    Object.entries(found).filter(([id]) => id !== '__gems').forEach(([id, qty]) => { msg += `- ${qty}x ${lootSystem.getItemInfo(id).name}\n`; });
    if (found.__gems) msg += `\n💎 *AETHER SEAM!* A glowing vein yields ${found.__gems} Aether Gems!\n`;
    if (luckyFinds > 0) msg += `\n💰 *LUCKY FIND!* You found a lost pouch containing ${economy.formatCoins(luckyFinds)}!\n`;
    const energyLeft = economy.getPersistentEnergy(senderJid, maxEn);
    msg += `\n⚡ Energy Left: ${energyLeft}/${maxEn} (-${energyCost})\n⛏️ Mines Lv.${minesLvl} · yield ×${minesMult}`;
    // ⛏️ 2026-10-23 (owner: "let's make a mine card, one that takes place
    // underground with rocks and animations … have the assets saved on the
    // repo, and have them call for said assets and overlay like the fishing
    // so that it's instant"): the haul ships on the PRE-BAKED underground POV
    // loop — a committed repo MP4 (core/rpgasset/minepov) + the loot ribbon
    // plastered in ONE ffmpeg pass, cached per (loc, band, haul text). No
    // scene bake at runtime, so spam can't queue renders. Loot rarity picks
    // the loop: rarest ore in the haul = the epic sparkle surge.
    try {
        const minePov = require('../rpg/systems/world/minePov');
        const lines = Object.entries(found).map(([id, qty]) => `${qty}× ${lootSystem.getItemInfo(id).name}`);
        if (luckyFinds > 0) lines.push(`+${economy.formatCoins(luckyFinds)} (lucky find)`);
        lines.push(`⚡ -${energyCost} energy · Mines Lv.${minesLvl} (×${minesMult})`);
        const media = await minePov.renderMineCard({ loc: loc.id, drops: found, banner: { head: loc.name, lines } });
        if (media && media.buffer && media.buffer.length > 500) {
            const payload = { caption: msg, gifPlayback: true };
            if (media.contentType === 'video/mp4') payload.video = media.buffer;
            else payload.image = media.buffer;
            if (media.thumb) payload.jpegThumbnail = media.thumb;
            return await sock.sendMessage(chatId, payload);
        }
    } catch (e) { console.error('[MineCard] pov lane failed, falling back:', e.message); }
    // 🏔️ §12 static fallback: the zoomed-in MINES card (full-scene render —
    // slower, so it only answers when the pre-baked lane is unavailable)
    try {
        const lines = Object.entries(found).map(([id, qty]) => `${qty}× ${lootSystem.getItemInfo(id).name}`);
        if (luckyFinds > 0) lines.push(`+${economy.formatCoins(luckyFinds)} (lucky find)`);
        lines.push(`⚡ -${energyCost} energy · Mines Lv.${minesLvl} (×${minesMult})`);
        const card = await _bb.zoomForCommand({ senderJid, prefix: getPrefix() }, 'mines', { activity: 'mining', drops: found, banner: { head: loc.name, lines } });
        if (card && card.buffer && card.buffer.length > 500) return await sock.sendMessage(chatId, { image: card.buffer, caption: msg });
    } catch (e) { /* text result below */ }
    await sock.sendMessage(chatId, { text: msg });
}

// ========================================== 
// 🔍 SOURCE FINDER 
// ========================================== 

async function showItemSource(sock, chatId, itemId) { 
    const miningLocs = craftingSystem.getMiningLocations();
    const recipes = craftingSystem.getRecipes();

    if (!itemId) { 
        let msg = `━━━━━━━━━━━━━\n🔍 SOURCES \n┗━━━━━━━━━━━━━\n\n`;
        const categories = { 'Drops': [], 'Mining': [], 'Crafting': [] };
        const db = lootSystem.ITEM_DATABASE;
        Object.keys(db).forEach(id => { 
            for (const loc of Object.values(miningLocs)) if (loc.ores.some(o => o.id === id)) if (!categories['Mining'].includes(`\`${id}\``)) categories['Mining'].push(`\`${id}\``);
            for (const table of Object.values(lootSystem.LOOT_TABLES)) if (table.items.some(i => i.id === id)) if (!categories['Drops'].includes(`\`${id}\``)) categories['Drops'].push(`\`${id}\``);
            for (const boss of Object.values(lootSystem.BOSS_DROPS)) if (boss.guaranteed.some(i => i.id === id) || boss.special.some(i => i.id === id)) if (!categories['Drops'].includes(`\`${id}\``)) categories['Drops'].push(`\`${id}\``);
            if (recipes[id]) if (!categories['Crafting'].includes(`\`${id}\``)) categories['Crafting'].push(`\`${id}\``);
        });
        msg += `💎 *Mining Ores:*\n${categories['Mining'].join(', ')}\n\n👹 *Monster Drops:*\n${categories['Drops'].join(', ')}\n\n🛠️ *Craftables:*\n${categories['Crafting'].join(', ')}\n\n💡 Use \`${getPrefix()} source <id>\` for exact details.`;
        return await sock.sendMessage(chatId, { text: msg });
    }

    const id = itemId.toLowerCase();
    const info = lootSystem.getItemInfo(id);
    let msg = `━━━━━━━━━━━━━\n🔍 FINDING \n┗━━━━━━━━━━━━━\n\n*Target:* ${info.name}\n\n`;
    const sources = [];
    for (const loc of Object.values(miningLocs)) if (loc.ores.some(o => o.id === id)) sources.push(`• *Mining*: Found in the *${loc.name}*.`);
    for (const [tableName, table] of Object.entries(lootSystem.LOOT_TABLES)) if (table.items.some(i => i.id === id)) sources.push(`• *${tableName.replace('_', ' ')}*: Found in standard drops.`);
    for (const [bossName, drops] of Object.entries(lootSystem.BOSS_DROPS)) if (drops.guaranteed.some(i => i.id === id) || drops.special.some(i => i.id === id)) sources.push(`• *${bossName.replace('_', ' ')}*: Drops from this boss.`);
    if (recipes[id]) sources.push(`• *Crafting*: Can be created using \`${getPrefix()} craft ${id}\`.`);
    msg += sources.length > 0 ? sources.join('\n') : `_This item currently has no known source._`;
    await sock.sendMessage(chatId, { text: msg });
}

async function useItem(sock, chatId, senderJid, target) {
    if (!target) {
        const inv = inventorySystem.getInventory(senderJid);
        const consumables = Object.keys(inv).filter(k => {
            const info = lootSystem.getItemInfo(k);
            return info.type === 'POTION' || info.type === 'CONSUMABLE';
        });
        let tip = consumables.length > 0 ? `Items you can use: ${consumables.join(', ')}` : `You don't have any usable consumables. (Use \`${getPrefix()} use repair_kit_basic <slot>\` to repair gear in the field!)`;
        let msg = `🧪 USE ITEM\n\n*Usage:* \`${getPrefix()} use <#bag_index> [slot]\`\n*Example:* \`${getPrefix()} use 1 main_hand\`\n\n💡 *Tip:* _${tip}_`;
        return await sock.sendMessage(chatId, { text: msg });
    }
    const parts = target.toLowerCase().trim().split(/\s+/);
    const itemInput = parts[0];
    const targetSlot = parts[1] || null;

    let itemId = itemInput.replace(/ /g, '_');
    if (!isNaN(itemInput)) {
        const invData = inventorySystem.formatInventory(senderJid);
        const item = invData.items[parseInt(itemInput) - 1];
        if (item) itemId = item.id;
    }

    const result = inventorySystem.useItem(senderJid, itemId, targetSlot);
    if (result.success) {
        await sock.sendMessage(chatId, { text: `✅ *ITEM USED!*\n━━━━━━━━━━━━━━━\n📦 *Item:* ${itemId}\n✨ *Effect:* ${result.message}\n━━━━━━━━━━━━━━━` });
        // 💡 2026-09-20: lore drops travel out-of-band and arrive as their
        // own message box (owner ruling).
        if (result.loreDrop) {
            try {
                const loreDrops = require('../rpg/systems/shared/loreDrops');
                await loreDrops.sendOwn(sock, chatId, result.loreDrop);
            } catch (e) {}
        }
    }
    else await sock.sendMessage(chatId, { text: `❌ ${result.message}` });
}

// 💡 FIX 2026-08-01 (BUG #2 + GAP #2): enhance command now:
//   1. Accepts an optional stone-type arg: `.jk enhance <#> [mythic|legendary|rare|minor]`
//   2. Defaults to best-available stone (mythic > legendary > rare > minor)
//   3. Previously the priority list omitted mythic_enhancement_stone entirely,
//      so even if a player had Mythic stones the command would skip them.
// Stone priority - best first. Player can override with the 2nd arg.
const ENHANCE_STONE_PRIORITY = [
    'mythic_enhancement_stone',
    'legendary_enhancement_stone',
    'rare_enhancement_stone',
    'minor_enhancement_stone'
];
// Maps the optional arg keyword → stone id (case-insensitive)
const STONE_KEYWORD_MAP = {
    'mythic': 'mythic_enhancement_stone',
    'legendary': 'legendary_enhancement_stone',
    'rare': 'rare_enhancement_stone',
    'minor': 'minor_enhancement_stone'
};

async function enhanceItem(sock, chatId, senderJid, input) {
    // Parse input: `<#> [stoneKeyword]`
    const parts = (input || '').trim().split(/\s+/);
    const indexArg = parts[0];
    const stoneKeyword = parts[1] ? parts[1].toLowerCase() : null;

    if (!indexArg) {
        return await sock.sendMessage(chatId, { text: `❌ Usage: \`${getPrefix()} enhance <#bag_index> [mythic|legendary|rare|minor]\`\nExample: \`${getPrefix()} enhance 1 mythic\`\n\n💡 If no stone type is specified, the best available stone is used automatically.` });
    }

    const inventory = inventorySystem.formatInventory(senderJid);
    const targetItem = inventory.items[parseInt(indexArg) - 1];
    if (!targetItem) return await sock.sendMessage(chatId, { text: `❌ Item not found at index ${indexArg}!` });

    // Resolve which stone to use:
    //   - If player specified a keyword, try that stone first.
    //   - Otherwise walk the priority list (best → worst).
    let stoneId = null;
    if (stoneKeyword) {
        const requestedId = STONE_KEYWORD_MAP[stoneKeyword];
        if (!requestedId) {
            return await sock.sendMessage(chatId, { text: `❌ Unknown stone type "${stoneKeyword}". Valid: mythic, legendary, rare, minor.` });
        }
        const hasIt = inventory.items.some(item => item.id === requestedId);
        if (!hasIt) {
            return await sock.sendMessage(chatId, { text: `❌ You don't have any *${lootSystem.getItemInfo(requestedId)?.name || requestedId}*!` });
        }
        stoneId = requestedId;
    } else {
        // Auto-pick best available
        for (const sid of ENHANCE_STONE_PRIORITY) {
            if (inventory.items.some(item => item.id === sid)) {
                stoneId = sid;
                break;
            }
        }
        if (!stoneId) {
            return await sock.sendMessage(chatId, { text: `❌ You don't have any Enhancement Stones!` });
        }
    }

    const result = inventorySystem.enhanceItem(senderJid, targetItem.id, stoneId);
    await sock.sendMessage(chatId, { text: result.message });
}

// ==========================================
// 🛠️ CUSTOM CRAFTING & RECIPES SYSTEM (.g craft)
// ==========================================

const CRAFTING_RECIPES = [
    {
        id: "rusty_dagger",
        name: "Rusted Dagger",
        description: "A simple blade. (+5 ATK)",
        levelReq: 1,
        ingredients: [
            { itemId: "iron_shard", qty: 2 }
        ],
        output: { itemId: "rusty_dagger", qty: 1 }
    },
    {
        id: "iron_sword",
        name: "Iron Sword",
        description: "A sturdy iron blade. (+12 ATK)",
        levelReq: 5,
        ingredients: [
            { itemId: "iron_shard", qty: 3 },
            { itemId: "tough_leather", qty: 1 }
        ],
        output: { itemId: "iron_sword", qty: 1 }
    },
    {
        id: "steel_sabre",
        name: "Steel Sabre",
        description: "Sharp and finely forged. (+25 ATK, +5 SPD)",
        levelReq: 10,
        ingredients: [
            { itemId: "iron_sword", qty: 1 },
            { itemId: "refined_steel", qty: 3 },
            { itemId: "sharp_whetstone", qty: 1 }
        ],
        output: { itemId: "steel_sabre", qty: 1 }
    },
    {
        id: "mythril_staff",
        name: "Mythril Staff",
        description: "Amplifies resonance. (+45 MAG, +15 HP)",
        levelReq: 20,
        ingredients: [
            { itemId: "arcane_wand", qty: 1 },
            { itemId: "mythril_ore", qty: 5 },
            { itemId: "mana_crystal", qty: 2 }
        ],
        output: { itemId: "mythril_staff", qty: 1 }
    },
    {
        id: "chainmail",
        name: "Chainmail",
        description: "Interlinked metal rings. (+12 DEF)",
        levelReq: 4,
        ingredients: [
            { itemId: "iron_shard", qty: 5 },
            { itemId: "tough_leather", qty: 2 }
        ],
        output: { itemId: "chainmail", qty: 1 }
    },
    {
        id: "iron_plate",
        name: "Iron Plate",
        description: "Sturdy iron protection. (+15 DEF)",
        levelReq: 5,
        ingredients: [
            { itemId: "refined_steel", qty: 4 },
            { itemId: "tough_leather", qty: 2 }
        ],
        output: { itemId: "iron_plate", qty: 1 }
    },
    {
        id: "reinforced_plate",
        name: "Reinforced Plate",
        description: "Impenetrable steel plating. (+45 DEF, +50 HP)",
        levelReq: 15,
        ingredients: [
            { itemId: "iron_plate", qty: 1 },
            { itemId: "refined_steel", qty: 6 },
            { itemId: "demon_hide", qty: 2 }
        ],
        output: { itemId: "reinforced_plate", qty: 1 }
    },
    {
        id: "dragon_scale_armor",
        name: "Dragon-Scale Plate",
        description: "Forged from dragon scales. (+85 DEF, +150 HP)",
        levelReq: 30,
        ingredients: [
            { itemId: "reinforced_plate", qty: 1 },
            { itemId: "dragon_blood", qty: 2 },
            { itemId: "demon_hide", qty: 5 }
        ],
        output: { itemId: "dragon_scale_armor", qty: 1 }
    }
];

async function handleCraftCommand(sock, chatId, senderJid, args) {
    const prefix = getPrefix();
    
    // Check registration first
    const economyUser = economy.getUser(senderJid);
    if (!economyUser) {
        await sock.sendMessage(chatId, {
            text: `❌ *ERROR*: You must be registered to craft items. Register using \`${prefix} register <nickname>\`.`
        });
        return;
    }
    
    const playerLevel = economyUser.progression?.level || 1;
    
    // Get inventory
    const inventoryData = inventorySystem.formatInventory(senderJid) || {};
    const inventoryItems = inventoryData.isEmpty ? [] : (inventoryData.items || []);
    
    // Map of itemId to quantity
    const playerInventory = {};
    for (const item of inventoryItems) {
        if (item && item.id) {
            playerInventory[item.id] = (playerInventory[item.id] || 0) + (item.quantity || 0);
        }
    }
    
    // Parse arguments
    let parsedArgs = [];
    if (Array.isArray(args)) {
        parsedArgs = args;
    } else if (typeof args === 'string') {
        parsedArgs = args.trim().split(/\s+/).filter(Boolean);
    }
    
    if (parsedArgs.length === 0 || parsedArgs[0].trim() === "") {
        // No args: get inventory, filter by both conditions (levelReq & ingredients), and render list
        const craftableRecipes = CRAFTING_RECIPES.filter(recipe => {
            // 1. Level Requirement
            if (playerLevel < recipe.levelReq) {
                return false;
            }

            // 2. Ingredient Availability
            for (const ing of recipe.ingredients) {
                const hasQty = playerInventory[ing.itemId] || 0;
                if (hasQty < ing.qty) {
                    return false;
                }
            }

            return true;
        });
        
        let msg = `⚒️ *CRAFTABLE ITEMS* • Your Lv ${playerLevel}\n━━━━━━━━━━━━━━━\n\n`;

        if (craftableRecipes.length === 0) {
            msg += `_You cannot craft or use any items right now._\n`;
        } else {
            craftableRecipes.forEach((recipe, i) => {
            const outputInfo = lootSystem.getItemInfo(recipe.output.itemId) || {};
            const rarityEmojis = {
                'MYTHIC': '🌌',
                'LEGENDARY': '👑',
                'EPIC': '🔮',
                'RARE': '🔷',
                'UNCOMMON': '🟢',
                'COMMON': '⚪'
            };
            const rarityEmoji = rarityEmojis[outputInfo.rarity] || '⚪';
            const yieldStr = recipe.output.qty > 1 ? ` ×${recipe.output.qty}` : '';

            const ingredientsStr = recipe.ingredients.map(ing => {
                const ingInfo = lootSystem.getItemInfo(ing.itemId) || {};
                return `${ing.qty}x ${ingInfo.name || ing.itemId}`;
            }).join(', ');

            // Unified 2-line entry - no flavor text (consistent with station recipe lists)
            msg += `*${i + 1}.* ✨ ${rarityEmoji} *${recipe.name}* \`${recipe.id}\` · Lvl ${recipe.levelReq}${yieldStr}\n`;
            msg += `   🛠️ ${ingredientsStr}\n`;
        });
        
        msg += `\n💡 Craft: \`${prefix} craft <id>\` (e.g. \`${prefix} craft iron_sword\`)`;
    }
        
        await sock.sendMessage(chatId, { text: msg });
        return;
    }
    
    // args has recipe ID
    const recipeId = parsedArgs[0].trim().toLowerCase();
    const recipe = CRAFTING_RECIPES.find(r => r.id.toLowerCase() === recipeId);
    
    if (!recipe) {
        await sock.sendMessage(chatId, {
            text: `❌ *ERROR*: Recipe for \`${recipeId}\` not found.`
        });
        return;
    }
    
    // Check level req
    if (playerLevel < recipe.levelReq) {
        await sock.sendMessage(chatId, {
            text: `❌ *CRAFT FAILED*\n━━━━━━━━━━━━━━━━\nLevel requirement not met.\nReq: Level *${recipe.levelReq}*\nYour Level: *${playerLevel}*`
        });
        return;
    }
    
    // Check ingredients
    const missingIngredients = [];
    for (const ing of recipe.ingredients) {
        const hasQty = playerInventory[ing.itemId] || 0;
        if (hasQty < ing.qty) {
            const ingInfo = lootSystem.getItemInfo(ing.itemId) || {};
            missingIngredients.push(`${ing.qty - hasQty}x ${ingInfo.name || ing.itemId}`);
        }
    }
    
    if (missingIngredients.length > 0) {
        await sock.sendMessage(chatId, {
            text: `❌ *CRAFT FAILED*\n━━━━━━━━━━━━━━━━\nMissing ingredients:\n_` + missingIngredients.join('\n') + `_`
        });
        return;
    }
    
    // Check space
    if (!inventorySystem.hasInventorySpace(senderJid, 1, recipe.output.itemId)) {
        await sock.sendMessage(chatId, {
            text: `❌ *CRAFT FAILED*\n━━━━━━━━━━━━━━━━\nYour inventory is full! Sell some items or upgrade your bag size first.`
        });
        return;
    }
    
    // Deduct ingredients
    // 💡 FIX 2026-10-17: check removeItem results — a failed consumption used
    // to be silently ignored and the output was added anyway (free item), or
    // half-consumed stacks left the player short with no rollback.
    const consumed = [];
    for (const ing of recipe.ingredients) {
        const removeResult = inventorySystem.removeItem(senderJid, ing.itemId, ing.qty);
        if (!removeResult || !removeResult.success) {
            for (const [rid, rq] of consumed) {
                await inventorySystem.addItem(senderJid, rid, rq);
            }
            const ingInfo = lootSystem.getItemInfo(ing.itemId) || {};
            await sock.sendMessage(chatId, {
                text: `❌ *CRAFT FAILED*\n━━━━━━━━━━━━━━━━\nCouldn't consume ${ingInfo.name || ing.itemId} — materials refunded. Try again.`
            });
            return;
        }
        consumed.push([ing.itemId, ing.qty]);
    }
    
    // Add output
    await inventorySystem.addItem(senderJid, recipe.output.itemId, recipe.output.qty);

    // 💡 FIX: track itemsCrafted for rank missions. handleCraftCommand is a
    // SEPARATE craft path from craftItem() - it does its own ingredient
    // deduction and item add, but was missing the rank-mission tracking
    // call. Players crafting the 8 legacy recipes (rusty_dagger, iron_sword,
    // steel_sabre, mythril_staff, chainmail, iron_plate, reinforced_plate,
    // dragon_scale_armor) were getting ZERO itemsCrafted credit toward
    // the Trial of Mastery (15 items) and Trial of Divinity (50 items)
    // rank missions. craftItem() already had this via craftingSystem.performCraft.
    try {
        economy.trackMissionStat(senderJid, 'itemsCrafted', recipe.output.qty || 1);
    } catch (e) {}

    // 💡 LORE DROP: legacy gear recipes are the forge family -> blacksmith
    // voice (8%). Sent as its OWN message after whichever reply path
    // succeeds (owner ruling: a drop is a distinct lore event).
    let __craftDrop = null;
    try {
        const loreDrops = require('../rpg/systems/shared/loreDrops');
        __craftDrop = loreDrops.maybeDrop('blacksmith', { userId: senderJid, chatId, chance: 0.08 });
    } catch (e) {}

    // Generate transaction card image if possible
    try {
        // 💡 PERF PATCH 2026-07-27: cached + 8s timeout (was no timeout, could hit 90s global)
        const pfpUrl = await fetchPfpCached(sock, senderJid);
        const nickname = economyUser.nickname || economy.getDisplayName(senderJid);
        const currency = getCurrency();
        
        const imgBuf = await goService.generateTransactionCard({
            nickname: nickname,
            type: 'CRAFT',
            style: economyUser.cardStyle || 0,
            amount: recipe.output.qty,
            newWallet: economyUser.coins || 0,
            newBank: economyUser.bank || 0,
            zeniSymbol: currency.symbol || 'Z',
            pfpUrl: pfpUrl,
            itemName: recipe.name,
            item: recipe.name,
            details: `Crafted: ${recipe.name}`,
            description: recipe.description || `Crafted ${recipe.name}`
        });

        // Confirmation text message
        const outputInfo = lootSystem.getItemInfo(recipe.output.itemId) || {};
        let confirmMsg = `✅ *CRAFT SUCCESSFUL!*\n`;
        confirmMsg += `━━━━━━━━━━━━━━━━\n`;
        confirmMsg += `🔨 Forged *${recipe.name}*\n\n`;
        confirmMsg += `➖ *Used:* \n`;
        recipe.ingredients.forEach(ing => {
            const ingInfo = lootSystem.getItemInfo(ing.itemId) || {};
            confirmMsg += `  • ${ing.qty}x ${ingInfo.name || ing.itemId}\n`;
        });
        confirmMsg += `\n➕ *Received:* \n`;
        confirmMsg += `  • ${recipe.output.qty}x *${outputInfo.name || recipe.output.itemId}*\n`;
        confirmMsg += `━━━━━━━━━━━━━━━━`;

        if (imgBuf) {
            await sock.sendMessage(chatId, { 
                image: imgBuf, 
                caption: confirmMsg 
            });
            await loreDropsSendOwn(sock, chatId, __craftDrop);
        } else {
            throw new Error("No image buffer returned");
        }
    } catch (e) {
        console.error("Failed to generate crafting image card:", e.message);
        // Fallback to text message
        const outputInfo = lootSystem.getItemInfo(recipe.output.itemId) || {};
        let confirmMsg = `✅ *CRAFT SUCCESSFUL!*\n`;
        confirmMsg += `━━━━━━━━━━━━━━━━\n`;
        confirmMsg += `🔨 Forged *${recipe.name}*\n\n`;
        confirmMsg += `➖ *Used:* \n`;
        recipe.ingredients.forEach(ing => {
            const ingInfo = lootSystem.getItemInfo(ing.itemId) || {};
            confirmMsg += `  • ${ing.qty}x ${ingInfo.name || ing.itemId}\n`;
        });
        confirmMsg += `\n➕ *Received:* \n`;
        confirmMsg += `  • ${recipe.output.qty}x *${outputInfo.name || recipe.output.itemId}*\n`;
        confirmMsg += `━━━━━━━━━━━━━━━━`;
        await sock.sendMessage(chatId, { text: confirmMsg });
        await loreDropsSendOwn(sock, chatId, __craftDrop);
    }
}

// 💡 helper: fire-and-forget own-box delivery for the craft lore drop
async function loreDropsSendOwn(sock, chatId, drop) {
    try {
        const loreDrops = require('../rpg/systems/shared/loreDrops');
        await loreDrops.sendOwn(sock, chatId, drop);
    } catch (e) {}
}


// ==========================================
// 🛡️ EQUIPMENT - .j equipment (.j gear)
//    Image card of everything currently worn: slot, item name,
//    tier (derived from rarity) + remaining durability. Own layout
//    (Go kind EQUIP, 800x1100 armory board - distinct orientation).
//    Falls back to the classic text list on any render failure.
// ==========================================
const EQUIP_TIER_ORDER = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC'];
const EQUIP_SLOT_META = {
    main_hand: { label: 'MAIN HAND', icon: '⚔️' },
    off_hand:  { label: 'OFF HAND',  icon: '🛡️' },
    armor:     { label: 'ARMOR',     icon: '🥋' },
    helmet:    { label: 'HELMET',    icon: '🪖' },
    boots:     { label: 'BOOTS',     icon: '🥾' },
    ring:      { label: 'RING',      icon: '💍' },
    amulet:    { label: 'AMULET',    icon: '📿' },
    cloak:     { label: 'CLOAK',     icon: '🧥' },
    gloves:    { label: 'GLOVES',    icon: '🧤' },
};

async function displayEquipmentCard(sock, chatId, senderJid, senderName) {
    inventorySystem.repairUserEquipmentStats(senderJid);
    const equipment = inventorySystem.getEquipment(senderJid);
    if (!equipment) {
        await sock.sendMessage(chatId, { text: `❌ You need to register first.` });
        return;
    }

    const econUser = economy.getUser(senderJid);
    const nickname = economy.getDisplayName ? economy.getDisplayName(senderJid) : senderName;
    const rankLetter = String(econUser?.adventurerRank || 'F').toUpperCase();

    // Build slot payloads (order: EQUIP_SLOT_META)
    const slots = [];
    const worn = [];
    for (const [slotKey, meta] of Object.entries(EQUIP_SLOT_META)) {
        const item = equipment[slotKey];
        if (!item) {
            slots.push({ slot: meta.label, icon: meta.icon, empty: true, name: '', tier: 0, tierLabel: '', dur: 0, durMax: 0 });
            continue;
        }
        const info = lootSystem.getItemInfo(item.id) || {};
        const rarity = String(item.rarity || info.rarity || 'COMMON').toUpperCase();
        const tier = Math.max(1, EQUIP_TIER_ORDER.indexOf(rarity) + 1);
        const dur = typeof item.durability === 'number' ? item.durability : null;
        const durMax = typeof item.maxDurability === 'number' ? item.maxDurability : null;
        slots.push({
            slot: meta.label,
            icon: meta.icon,
            empty: false,
            name: String(item.name || info.name || item.id || 'Unknown'),
            tier,
            tierLabel: rarity,
            dur,
            durMax,
        });
        worn.push({ meta, item, info, rarity, tier, dur, durMax });
    }

    let buf = null;
    try {
        const goService = require('../utils/goImageService');
        // r6 landscape armory: the card's hero panel draws the player's class
        // sprite (same asset family as the quest-start card), so the payload
        // now carries the class registry key + sprite index.
        const classInfo = economy.getUserClass ? economy.getUserClass(senderJid) : null;
        buf = await goService.generatePortraitCard({
            kind: 'EQUIP',
            nickname,
            sealText: rankLetter,
            caption: `${worn.length}/9 slots filled - repair at ${getPrefix()} blacksmith`,
            slots,
            playerClass: String(classInfo?.id || '').toUpperCase(),
            playerIndex: econUser?.spriteIndex || 0,
            style: (econUser && econUser.cardStyle) || 0,
        });
    } catch (e) {
        console.error('[equipment] card render failed:', e?.message || e);
    }

    if (buf && buf.length > 100) {
        const marker = `🃏 *${botConfig.getBotName()}*\n\n`;
        const cap =
            marker +
            `🛡️ *EQUIPPED GEAR - ${nickname}*\n` +
            worn.map(({ meta, item, rarity, tier, dur, durMax }) => {
                const durTxt = typeof dur === 'number' && durMax
                    ? ` · 🛠️ ${Math.round(dur * 10) / 10}/${durMax} (${Math.max(0, Math.min(100, Math.round((dur / durMax) * 100)))}%)`
                    : '';
                return `${meta.icon} ${meta.label}: *${item.name || item.id}* (T${tier} ${rarity})${durTxt}`;
            }).join('\n');
        await sock.sendMessage(chatId, {
            image: buf,
            caption: cap.length > 1000 ? cap.slice(0, 997) + '…' : cap,
            mimetype: 'image/jpeg',
        });
        return;
    }

    // ── fallback: classic text list ──
    let msg = `🛡️ *EQUIPPED GEAR - ${nickname}*\n\n`;
    for (const { meta, item, rarity, tier, dur, durMax } of worn) {
        const durTxt = typeof dur === 'number' && durMax ? ` · 🛠️ ${Math.round(dur * 10) / 10}/${durMax}` : '';
        msg += `${meta.icon} *${meta.label}:* ${item.name || item.id} (T${tier} ${rarity})${durTxt}\n`;
    }
    if (!worn.length) msg += `_Nothing equipped yet - use \`${getPrefix()} equip <#bag_index>\`._\n`;
    msg += `\n💡 \`${getPrefix()} equipment\` shows this card anytime.`;
    await sock.sendMessage(chatId, { text: `🃏 *${botConfig.getBotName()}*\n\n` + msg });
}

// ==========================================
// 🎨 CARD STYLE - pick one of the 10 approved character-card designs
//    .j cardstyle         -> style sheet + current pick
//    .j cardstyle <1-10>  -> set + live preview of your card
// ==========================================
const CARD_STYLE_NAMES = { 1: "Stonekeep", 2: "Golden Arcanum", 3: "Retro Court", 4: "Woodmere", 5: "Emblem Noir", 6: "Soul Forge", 7: "Royal Decree", 8: "Neon Arcade", 9: "Rune Monolith", 10: "Crimson Court" };
const CARD_STYLE_ALIASES = { stonekeep: 1, arcanum: 2, golden: 2, retro: 3, court: 3, woodmere: 4, noir: 5, emblem: 5, gacha: 6, holo: 6, decree: 7, royal: 7, arcade: 8, neon: 8, rune: 9, monolith: 9, crimson: 10 };
async function handleCardStyle(sock, chatId, senderJid, args, senderName) {
    const user = economy.getUser(senderJid) || economy.getOrCreateUser(senderJid);
    const current = user.cardStyle || profileCardRenderer.getDefaultStyle();
    const defStyle = profileCardRenderer.getDefaultStyle();
    const input = ((args && args[0]) ? String(args[0]) : "").trim().toLowerCase();
    let pick = null;
    if (/^\d+$/.test(input)) pick = parseInt(input, 10);
    else if (input && CARD_STYLE_ALIASES[input]) pick = CARD_STYLE_ALIASES[input];
    if (!pick) {
        const sheet = await profileCardRenderer.renderStyleSheet(current);
        await sock.sendMessage(chatId, {
            image: sheet,
            caption: `🎨 *CHARACTER CARD STYLES*\n\nYour card: *#${current} - ${CARD_STYLE_NAMES[current] || "?"}*${current === defStyle ? " (default)" : ""}\n\nSwitch with \`${getPrefix()} cardstyle <1-10>\` - you'll get a live preview of your own card.`,
            mentions: [senderJid]
        });
        return;
    }
    if (pick < 1 || pick > 10) {
        await sock.sendMessage(chatId, { text: `❌ Pick a number *1-10* (see \`${getPrefix()} cardstyle\`).` });
        return;
    }
    user.cardStyle = pick;
    economy.saveUser(senderJid);
    await sock.sendMessage(chatId, { text: `✅ Card style set to *#${pick} - ${CARD_STYLE_NAMES[pick]}*. Here's your card:` });
    try { await displayCharacterSheet(sock, chatId, senderJid, senderName); } catch (e) {
        console.error("[handleCardStyle] preview failed:", e.message);
    }
}

// ==========================================
// 🛡️ SET DEFAULT CARD - RPG MOD COMMAND
//    .j setdefaultcard        -> current default + style list
//    .j setdefaultcard <1-10> -> set the SERVER-WIDE default card
// Players who never picked a style (and every fresh registration) get the
// default design. Stored under a shared system key so it survives restarts.
// ==========================================
async function handleSetDefaultCard(sock, chatId, senderJid, args) {
    const input = ((args && args[0]) ? String(args[0]) : "").trim().toLowerCase();
    if (!input) {
        const defStyle = profileCardRenderer.getDefaultStyle();
        let msg = `🛡️ *DEFAULT CHARACTER CARD*\n\n`;
        msg += `Current default: *#${defStyle} - ${CARD_STYLE_NAMES[defStyle] || "?"}*\n\n`;
        for (let i = 1; i <= 10; i++) msg += `${i === defStyle ? "▶️" : "▫️"} #${i} - ${CARD_STYLE_NAMES[i]}\n`;
        msg += `\nSet it with \`${getPrefix()} setdefaultcard <1-10 or name>\`.\n_Player picks via \`${getPrefix()} cardstyle\` always override this._`;
        await sock.sendMessage(chatId, { text: msg });
        return;
    }
    let pick = null;
    if (/^\d+$/.test(input)) pick = parseInt(input, 10);
    else if (CARD_STYLE_ALIASES[input]) pick = CARD_STYLE_ALIASES[input];
    if (!pick || pick < 1 || pick > 10) {
        await sock.sendMessage(chatId, { text: `❌ Pick a number *1-10* or a style name (e.g. \`decree\`). See \`${getPrefix()} setdefaultcard\`.` });
        return;
    }
    await require('../utils/system').set('_shared_default_card_style', pick);
    const defStyle = profileCardRenderer.getDefaultStyle();
    await sock.sendMessage(chatId, { text: `✅ Default card is now *#${pick} - ${CARD_STYLE_NAMES[pick]}*.\nEveryone who hasn't picked their own style will see it. Here's the style sheet:` });
    try {
        const sheet = await profileCardRenderer.renderStyleSheet(defStyle);
        await sock.sendMessage(chatId, { image: sheet });
    } catch (e) {
        console.error("[handleSetDefaultCard] sheet render failed:", e.message);
    }
}

module.exports = { displayCharacterSheet, handleCardStyle, handleSetDefaultCard, displayInventory, displayEquipmentCard, allocateStats, resetStats, displayLeaderboard, sellItem, upgradeInventory, equipItem, unequipItem, useItem, displayRecipes, craftItem, dismantleItem, mineOre, showItemSource, enhanceItem, cookItem, brewItem, forgeItem, handleCraftCommand, displayKills, CRAFTING_RECIPES };
