// ============================================
// 🔨 REPAIR SYSTEM COMMANDS
// ============================================

const inventorySystem = require('../rpg/systems/inventory/inventorySystem');
const durabilitySystem = require('../rpg/systems/inventory/durabilitySystem');
const economy = require('../rpg/systems/economy/economy');
const botConfig = require('../../botConfig');
// 💡 COSMOLOGY PASS: occasional blacksmith lore drops (plain text, never on
// failure, 30-min per-user cooldown handled inside the module).
const loreDrops = require('../rpg/systems/shared/loreDrops');

const getZENI = () => botConfig.getCurrency().symbol;
const getPrefix = () => botConfig.getPrefix();

const CONDITION_ICONS = {
    BROKEN: '💔',
    SEVERE: '🟧',
    MINOR: '🟨',
    GOOD: '🟩'
};

// §9 base-fusion helper — one zoomed blacksmith card. Never creates a base;
// returns null on any failure so the caller falls back to the text flow.
async function smithCard(userId, banner, activity = 'browse') {
    try {
        return await require('../rpg/systems/homestead/baseBuilder').zoomForCommand({ userId, prefix: getPrefix() }, 'blacksmith', { activity, banner });
    } catch (e) { return null; }
}
const _cardOk = (c) => c && c.buffer && c.buffer.length > 500;

function getConditionIcon(pct) {
    if (pct <= 0) return CONDITION_ICONS.BROKEN;
    if (pct < 0.25) return CONDITION_ICONS.SEVERE;
    if (pct < 0.75) return CONDITION_ICONS.MINOR;
    return CONDITION_ICONS.GOOD;
}

/**
 * Displays the blacksmith menu showing the repair status and cost for all equipped gear
 */
async function displayBlacksmith(sock, chatId, userId) {
    const equipment = inventorySystem.getEquipment(userId);
    const user = economy.getUser(userId);
    
    let msg = `🔨 *BLACKSMITH REPAIR SERVICE* 🔨\n`;
    msg += `Wallet: 💰 ${getZENI()}${(user.wallet || 0).toLocaleString()}\n\n`;
    msg += `Here is the status of your equipped gear:\n\n`;
    
    let totalCost = 0;
    let index = 1;
    const itemsList = [];
    
    for (const [slot, item] of Object.entries(equipment)) {
        if (item) {
            const maxDur = item.maxDurability || 100;
            const curDur = item.durability !== undefined ? item.durability : maxDur;
            const pct = curDur / maxDur;
            const conditionIcon = getConditionIcon(pct);
            const repairCost = durabilitySystem.getRepairCost(item);
            
            msg += `*${index}.* ${conditionIcon} *${item.name}* (${slot.toUpperCase()})\n`;
            msg += `   ⚙️ Durability: ${Math.ceil(curDur)}/${maxDur}\n`;
            msg += `   💰 Repair Cost: ${getZENI()}${repairCost.toLocaleString()}\n\n`;
            
            totalCost += repairCost;
            itemsList.push({ index, slot, item, cost: repairCost });
            index++;
        }
    }
    
    if (itemsList.length === 0) {
        msg += `❌ You do not have any gear equipped to repair!\n`;
    } else {
        msg += `━━━━━━━━━━━━━━━━━━━━\n`;
        msg += `🛠️ *Repair All Cost:* ${getZENI()}${totalCost.toLocaleString()}\n\n`;
        msg += `💡 *How to repair:* \n`;
        msg += `- Repair single slot: \`${getPrefix()} repair <slot_name>\` or \`${getPrefix()} repair <#>\`\n`;
        msg += `  Example: \`${getPrefix()} repair main_hand\` or \`${getPrefix()} repair 1\`\n`;
        msg += `- Repair all items: \`${getPrefix()} repair all\`\n`;
    }

    // 💡 LORE DROP: blacksmith voice on the menu view (10%) - its own
    // message box (owner ruling: a drop is a distinct lore event).
    let __loreDrop = null;
    try { __loreDrop = loreDrops.maybeDrop('blacksmith', { userId, chatId, chance: 0.10 }); } catch (e) {}
    // §9: the visit plays at the forge (FORGE READY banner + wallet) — the
    // full gear/cost menu below remains the source of truth.
    const forgeTxt = msg;
    try {
        const c = await smithCard(userId, {
            head: 'FORGE READY',
            lines: [`Wallet: ${getZENI()}${(user.wallet || 0).toLocaleString()}`, `Repair with \`${getPrefix()} repair <slot|#>\``],
        }, 'browse');
        if (_cardOk(c)) {
            await sock.sendMessage(chatId, { image: c.buffer, caption: forgeTxt });
            await loreDrops.sendOwn(sock, chatId, __loreDrop);
            return;
        }
    } catch (e) { /* text below */ }
    await sock.sendMessage(chatId, { text: msg });
    await loreDrops.sendOwn(sock, chatId, __loreDrop);
}

/**
 * Repairs a specific item or all equipped gear
 */
async function repair(sock, chatId, userId, target) {
    if (!target) {
        return await sock.sendMessage(chatId, { text: `❌ Usage: \`${getPrefix()} repair <slot_name/index>\` or \`${getPrefix()} repair all\`` });
    }
    
    const equipment = inventorySystem.getEquipment(userId);
    const user = economy.getUser(userId);
    const cleanTarget = target.toLowerCase().trim();
    
    if (cleanTarget === 'all') {
        let totalCost = 0;
        const toRepair = [];
        
        for (const [slot, item] of Object.entries(equipment)) {
            if (item) {
                const cost = durabilitySystem.getRepairCost(item);
                if (cost > 0) {
                    totalCost += cost;
                    toRepair.push({ slot, item, cost });
                }
            }
        }
        
        if (toRepair.length === 0) {
            return await sock.sendMessage(chatId, { text: `✅ All your equipped gear is already at full durability!` });
        }
        
        if (user.wallet < totalCost) {
            return await sock.sendMessage(chatId, { text: `❌ Insufficient Zeni! You need 💰 ${getZENI()}${totalCost.toLocaleString()} but only have 💰 ${getZENI()}${(user.wallet || 0).toLocaleString()}.` });
        }
        
        // Deduct money
        economy.removeMoney(userId, totalCost, `Repaired all equipped gear`);
        
        // Repair all items
        for (const entry of toRepair) {
            durabilitySystem.repairItem(entry.item);
        }
        
        economy.saveUser(userId);
        
        let successMsg = `🔨 *REPAIRS COMPLETE!* 🔨\n━━━━━━━━━━━━━━━━━━━━\n`;
        successMsg += `Successfully repaired all equipped items for 💰 ${getZENI()}${totalCost.toLocaleString()}.\n`;
        successMsg += `Your gear is now in pristine condition! ✨`;

        // 💡 LORE DROP: blacksmith voice (12%) - own message box
        let __loreDrop = null;
        try { __loreDrop = loreDrops.maybeDrop('blacksmith', { userId, chatId, chance: 0.12 }); } catch (e) {}

        // §9: sparks fly at the anvil — real total cost on the ribbon
        try {
            const c = await smithCard(userId, {
                head: 'REPAIRS COMPLETE',
                lines: [`${toRepair.length} item${toRepair.length === 1 ? '' : 's'} restored`, `Cost: ${getZENI()}${totalCost.toLocaleString()}`],
            }, 'repair');
            if (_cardOk(c)) {
                await sock.sendMessage(chatId, { image: c.buffer, caption: successMsg });
                await loreDrops.sendOwn(sock, chatId, __loreDrop);
                return;
            }
        } catch (e) { /* text below */ }
        await sock.sendMessage(chatId, { text: successMsg });
        await loreDrops.sendOwn(sock, chatId, __loreDrop);
        return; // 💡 AUDIT FIX 2026-11-01: the 'all' text path fell through into the single-item lookup → bogus "❌ Item/Slot not found!" right after a successful repair-all
    }
    
    // Repair single item
    let selectedSlot = null;
    let selectedItem = null;
    
    // Check if index
    if (!isNaN(cleanTarget)) {
        const index = parseInt(cleanTarget) - 1;
        let currentIndex = 0;
        for (const [slot, item] of Object.entries(equipment)) {
            if (item) {
                if (currentIndex === index) {
                    selectedSlot = slot;
                    selectedItem = item;
                    break;
                }
                currentIndex++;
            }
        }
    } else {
        // Match slot name
        const match = Object.keys(equipment).find(slot => slot.toLowerCase() === cleanTarget);
        if (match) {
            selectedSlot = match;
            selectedItem = equipment[match];
        }
    }
    
    if (!selectedSlot || !selectedItem) {
        return await sock.sendMessage(chatId, { text: `❌ Item/Slot not found! Please check \`${getPrefix()} blacksmith\` for active slots.` });
    }
    
    const cost = durabilitySystem.getRepairCost(selectedItem);
    if (cost <= 0) {
        return await sock.sendMessage(chatId, { text: `✅ *${selectedItem.name}* is already at full durability!` });
    }
    
    if (user.wallet < cost) {
        return await sock.sendMessage(chatId, { text: `❌ Insufficient Zeni! You need 💰 ${getZENI()}${cost.toLocaleString()} to repair this item.` });
    }
    
    // Deduct and repair
    economy.removeMoney(userId, cost, `Repaired ${selectedItem.name}`);
    durabilitySystem.repairItem(selectedItem);
    economy.saveUser(userId);
    
    let successMsg = `🔨 *REPAIRS COMPLETE!* 🔨\n━━━━━━━━━━━━━━━━━━━━\n`;
    successMsg += `Successfully repaired *${selectedItem.name}* (${selectedSlot.toUpperCase()}) for 💰 ${getZENI()}${cost.toLocaleString()}.\n`;
    successMsg += `Remaining Wallet: 💰 ${getZENI()}${(user.wallet || 0).toLocaleString()}`;

    // 💡 LORE DROP: blacksmith voice (12%) - own message box
    let __loreDrop = null;
    try { __loreDrop = loreDrops.maybeDrop('blacksmith', { userId, chatId, chance: 0.12 }); } catch (e) {}

    // §9: the repaired item lands on the anvil — real name + real cost
    try {
        const c = await smithCard(userId, {
            head: 'REPAIR COMPLETE',
            lines: [`${selectedItem.name}`.slice(0, 56), `Cost: ${getZENI()}${cost.toLocaleString()}`],
        }, 'repair');
        if (_cardOk(c)) {
            await sock.sendMessage(chatId, { image: c.buffer, caption: successMsg });
            await loreDrops.sendOwn(sock, chatId, __loreDrop);
            return;
        }
    } catch (e) { /* text below */ }
    await sock.sendMessage(chatId, { text: successMsg });
    await loreDrops.sendOwn(sock, chatId, __loreDrop);
}

/**
 * Renders an inspect card detail view for equipped or bagged items.
 */
async function inspectItem(sock, chatId, userId, target) {
    if (!target) {
        return await sock.sendMessage(chatId, { text: `❌ Usage: \`${getPrefix()} inspect <#bag_index>\` or \`${getPrefix()} inspect <equipped_slot>\`` });
    }
    
    const inventory = inventorySystem.formatInventory(userId);
    const equipment = inventorySystem.getEquipment(userId);
    const lootSystem = require('../rpg/systems/inventory/lootSystem');
    const weaponSynergy = require('../rpg/systems/inventory/weaponSynergy');
    
    let item = null;
    let isEquipped = false;
    let slotName = null;
    
    const cleanTarget = target.toLowerCase().trim();
    if (!isNaN(cleanTarget)) {
        const index = parseInt(cleanTarget) - 1;
        if (!inventory.isEmpty && inventory.items[index]) {
            item = inventory.items[index];
        } else {
            let currentIndex = 0;
            for (const [slot, eqItem] of Object.entries(equipment)) {
                if (eqItem) {
                    if (currentIndex === index) {
                        item = eqItem;
                        isEquipped = true;
                        slotName = slot;
                        break;
                    }
                    currentIndex++;
                }
            }
        }
    } else {
        const match = Object.keys(equipment).find(slot => slot.toLowerCase() === cleanTarget);
        if (match) {
            item = equipment[match];
            isEquipped = true;
            slotName = match;
        }
    }
    
    if (!item) {
        return await sock.sendMessage(chatId, { text: `❌ Item not found! Please check your bag or equipped gear.` });
    }
    
    const itemInfo = lootSystem.getItemInfo(item.id);
    const rarity = (item.rarity || itemInfo.rarity || 'COMMON').toUpperCase();
    const rarityInfo = inventorySystem.ITEM_RARITY[rarity] || { name: rarity, icon: '⚪' };
    const maxDur = item.maxDurability || 100;
    const curDur = item.durability !== undefined ? item.durability : maxDur;
    const isEquippedItem = isEquipped && item.durability !== undefined;
    const stats = item.stats || itemInfo.stats || {};
    
    // Try rendering image card via Go Service profile card endpoint
    try {
        // 💡 singleton (PERF PATCH 2026-07-27): reuse shared instance
        const goService = require('../utils/goImageService');
        
        const cardData = {
            nickname: item.name || itemInfo.name || item.id,
            whatsappName: "Item Inspect",
            level: item.levelReq || itemInfo.levelReq || 1,
            xp: Math.ceil(curDur),
            xpNeeded: maxDur,
            gp: itemInfo.value || item.value || 0,
            rank: rarity,
            class: `${rarity} ${itemInfo.type}`,
            classIcon: itemInfo.type === 'WEAPON' ? '⚔️' : '🛡️',
            title: slotName ? `Slot: ${slotName.toUpperCase().replace('_', ' ')}` : "In Storage (Bag)",
            guildName: itemInfo.description || "No description available.",
            wallet: isEquippedItem ? durabilitySystem.getRepairCost(item) : 0,
            bank: itemInfo.value || item.value || 0,
            zeniSymbol: getZENI(),
            questsWon: 0,
            gamesWon: 0,
            messageCount: 0,
            pfpUrl: "",
            statPoints: 0,
            
            // Map stats to character stats
            hp: stats.hp || 0,
            atk: stats.atk || 0,
            def: stats.def || 0,
            mag: stats.mag || 0,
            spd: stats.spd || 0,
            luck: stats.luck || 0,
            crit: stats.crit || 0,
            evasion: stats.evasion || 0,
            
            equipHp: 0, equipAtk: 0, equipDef: 0, equipMag: 0, equipSpd: 0, equipLuck: 0,
            gearMainHand: "None", gearOffHand: "None", gearArmor: "None", gearHelmet: "None",
            gearBoots: "None", gearRing: "None", gearAmulet: "None", gearCloak: "None", gearGloves: "None"
        };
        
        const buffer = await goService.generateProfileCard(cardData);
        if (buffer) {
            let caption = `🔎 *ITEM INSPECTION* 🔎\n━━━━━━━━━━━━━━━━━━━━\n`;
            caption += `${rarityInfo.icon} *${cardData.nickname}*\n`;
            caption += `Type: *${cardData.class}*\n`;
            caption += `Condition: ⚙️ *${cardData.xp}/${cardData.xpNeeded}* (${Math.round(cardData.xp/cardData.xpNeeded*100)}%)\n`;
            if (isEquippedItem) {
                caption += `💰 Repair Cost: ${getZENI()}${cardData.wallet.toLocaleString()}\n`;
                if (item.durabilityTraits && item.durabilityTraits.length > 0) {
                    caption += `🧬 Traits: *${item.durabilityTraits.join(', ')}*\n`;
                }
            } else {
                caption += `💰 Value: ${getZENI()}${cardData.bank.toLocaleString()}\n`;
            }
            caption += `\n📝 _${cardData.guildName}_\n━━━━━━━━━━━━━━━━━━━━`;
            
            await sock.sendMessage(chatId, { image: buffer, caption, mimetype: 'image/jpeg' });
            return;
        }
    } catch (err) {
        console.error("Failed to generate inspect card image:", err.message);
    }
    
    // Fallback to text message
    let msg = `🔎 *ITEM INSPECTION* 🔎\n━━━━━━━━━━━━━━━━━━━━\n`;
    msg += `${rarityInfo.icon} *${item.name || itemInfo.name || item.id}*\n`;
    msg += `Rarity: *${rarityInfo.name}*\n`;
    msg += `Type: *${itemInfo.type}*\n`;
    
    const arch = weaponSynergy.inferArchetype(item, itemInfo);
    if (arch !== 'UNKNOWN') {
        msg += `Archetype: *${arch}*\n`;
    }
    
    msg += `\n*STATS:*\n`;
    let statLines = '';
    for (const [stat, val] of Object.entries(stats)) {
        if (val) statLines += `• ${stat.toUpperCase()}: +${val}\n`;
    }
    msg += statLines || '• No stat bonuses\n';
    
    msg += `\n*CONDITION & VALUE:*\n`;
    if (isEquippedItem) {
        const repairCost = durabilitySystem.getRepairCost(item);
        msg += `⚙️ Durability: ${Math.ceil(curDur)}/${maxDur}\n`;
        if (item.durabilityTraits && item.durabilityTraits.length > 0) {
            msg += `✨ Traits: ${item.durabilityTraits.join(', ')}\n`;
        }
        msg += `💰 Repair Cost: ${getZENI()}${repairCost.toLocaleString()}\n`;
    } else {
        msg += `⚙️ Durability: _In storage (Pristine)_\n`;
    }
    
    const value = itemInfo.value || item.value || 0;
    msg += `💰 Base Value: ${getZENI()}${value.toLocaleString()}\n`;
    
    msg += `\n📝 _${itemInfo.description || 'No description available.'}_\n`;
    msg += `━━━━━━━━━━━━━━━━━━━━`;
    
    await sock.sendMessage(chatId, { text: msg });
}

module.exports = {
    displayBlacksmith,
    repair,
    inspectItem
};
