const economy = require('../rpg/systems/economy/economy');
const inventorySystem = require('../rpg/systems/inventory/inventorySystem');
const lootSystem = require('../rpg/systems/inventory/lootSystem');
const classSystem = require('../rpg/systems/characters/classSystem');
const progression = require('../rpg/systems/characters/progression');
const botConfig = require('../../botConfig');

async function buildCardData(userId, userName, pfpUrl = "") {
    // Initialize class if needed
    economy.initializeClass(userId);
    // 💡 FIX 2026-10-03 (owner "Adventurer" class bug): wait for the async
    // custom-class rehydration before resolving - Go profile cards used to
    // render "Adventurer" for custom-class players after a fresh boot.
    try { await classSystem.ensureCustomClassesLoaded(); } catch (e) { /* non-fatal */ }

    const sheet = progression.getCharacterSheet(userId);
    const economyUser = economy.getUser(userId);
    if (!sheet || !economyUser) {
        return null;
    }

    const classData = classSystem.getClassById(sheet.class);
    const stats = progression.getBaseStats(userId, sheet.class);
    const equipment = inventorySystem.getEquipment(userId);
    const equipStats = inventorySystem.getEquipmentStats(userId);

    // Update rank - awaited (audit "rank sheet and captions are
    // different"): fire-and-forget let the card snapshot the OLD letter
    // while the sheet already moved. The result pre-check keeps a failed
    // check from killing the whole card (falls back to the doc's rank).
    const rankRes = await economy.updateAdventurerRank(userId).catch(() => null);
    const rank = (rankRes && rankRes.ranked_up && rankRes.new_rank) || economyUser.adventurerRank || 'F';

    return {
        nickname: economyUser.nickname || userName,
        whatsappName: economyUser.profile?.whatsappName || userName,
        level: sheet.level || 1,
        // 💡 SILVER VEIL (2026-10-03): Go renders "??" when levelHidden is set.
        levelHidden: !!economyUser.levelVeil,
        xp: sheet.xpProgress || 0,
        xpNeeded: sheet.xpForThisLevel || 100,
        gp: sheet.gp || 0,
        rank: rank,
        class: classData?.name || "Adventurer",
        classIcon: classData?.icon || "🛡️",
        // 🧩 SPRITE CONSISTENCY 2026-09-17: carry the assigned sprite index so
        // any sprite-drawing consumer resolves the same variant as combat.
        playerClass: String(classData?.id || classData?.name || '').toUpperCase(),
        playerIndex: Math.max(0, Math.floor(Number(economyUser && economyUser.spriteIndex) || 0)),
        guildName: require('../rpg/systems/guildwar/guilds').getUserGuild(userId) || "",
        wallet: economyUser.wallet || 0,
        coins: require('../rpg/systems/economy/economy').getCoins(userId),
        bank: economyUser.bank || 0,
        zeniSymbol: botConfig.getCurrency().symbol,
        questsWon: economyUser.questsWon || 0,
        gamesWon: economyUser.stats?.gamesWon || 0,
        messageCount: economyUser.profile?.stats?.messageCount || 0,
        pfpUrl: pfpUrl || "",
        title: economyUser.title || "",
        statPoints: sheet.statPoints || 0,

        // RPG Stats
        hp: stats?.hp || 100,
        atk: stats?.atk || 10,
        def: stats?.def || 10,
        mag: stats?.mag || 10,
        spd: stats?.spd || 10,
        luck: stats?.luck || 10,
        crit: stats?.crit || 0,
        evasion: stats?.evasion || 0,

        // Gear Stats
        equipHp: equipStats?.hp || 0,
        equipAtk: equipStats?.atk || 0,
        equipDef: equipStats?.def || 0,
        equipMag: equipStats?.mag || 0,
        equipSpd: equipStats?.spd || 0,
        equipLuck: equipStats?.luck || 0,

        // Gear Item Names
        gearMainHand: equipment?.main_hand ? (lootSystem.getItemInfo(equipment.main_hand.id)?.name || "None") : "None",
        gearOffHand: equipment?.off_hand ? (lootSystem.getItemInfo(equipment.off_hand.id)?.name || "None") : "None",
        gearArmor: equipment?.armor ? (lootSystem.getItemInfo(equipment.armor.id)?.name || "None") : "None",
        gearHelmet: equipment?.helmet ? (lootSystem.getItemInfo(equipment.helmet.id)?.name || "None") : "None",
        gearBoots: equipment?.boots ? (lootSystem.getItemInfo(equipment.boots.id)?.name || "None") : "None",
        gearRing: equipment?.ring ? (lootSystem.getItemInfo(equipment.ring.id)?.name || "None") : "None",
        gearAmulet: equipment?.amulet ? (lootSystem.getItemInfo(equipment.amulet.id)?.name || "None") : "None",
        gearCloak: equipment?.cloak ? (lootSystem.getItemInfo(equipment.cloak.id)?.name || "None") : "None",
        gearGloves: equipment?.gloves ? (lootSystem.getItemInfo(equipment.gloves.id)?.name || "None") : "None",

        // Durability percent per slot (0-100), -1 = slot empty/no item
        // Go renderer uses these to draw a vertical fill bar behind each gear slot box.
        durMainHand:  equipment?.main_hand?.maxDurability ? Math.round((equipment.main_hand.durability  / equipment.main_hand.maxDurability)  * 100) : -1,
        durOffHand:   equipment?.off_hand?.maxDurability  ? Math.round((equipment.off_hand.durability   / equipment.off_hand.maxDurability)   * 100) : -1,
        durArmor:     equipment?.armor?.maxDurability     ? Math.round((equipment.armor.durability      / equipment.armor.maxDurability)      * 100) : -1,
        durHelmet:    equipment?.helmet?.maxDurability    ? Math.round((equipment.helmet.durability     / equipment.helmet.maxDurability)     * 100) : -1,
        durBoots:     equipment?.boots?.maxDurability     ? Math.round((equipment.boots.durability      / equipment.boots.maxDurability)      * 100) : -1,
        durRing:      equipment?.ring?.maxDurability      ? Math.round((equipment.ring.durability       / equipment.ring.maxDurability)       * 100) : -1,
        durAmulet:    equipment?.amulet?.maxDurability    ? Math.round((equipment.amulet.durability     / equipment.amulet.maxDurability)     * 100) : -1,
        durCloak:     equipment?.cloak?.maxDurability     ? Math.round((equipment.cloak.durability      / equipment.cloak.maxDurability)      * 100) : -1,
        durGloves:    equipment?.gloves?.maxDurability    ? Math.round((equipment.gloves.durability     / equipment.gloves.maxDurability)     * 100) : -1,
    };
}

module.exports = { buildCardData };
