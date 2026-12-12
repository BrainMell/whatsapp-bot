// ============================================
// 🌳 SKILL TREE COMMANDS
// ============================================ 

const economy = require('../rpg/systems/economy/economy');
const progression = require('../rpg/systems/characters/progression');
const skillTree = require('../rpg/systems/characters/skillTree');
const botConfig = require('../../botConfig');

const getPrefix = () => botConfig.getPrefix();
const getBotMarker = () => `🃏 *${botConfig.getBotName()}*\n\n`;

// ==========================================
// 📊 DISPLAY SKILL TREE
// ==========================================

async function displaySkillTree(sock, chatId, senderJid, senderName) {
    economy.initializeClass(senderJid);
    const user = economy.getUser(senderJid);
    const userClass = economy.getUserClass(senderJid);
    const level = progression.getLevel(senderJid);
    const classSystem = require('../rpg/systems/characters/classSystem');

    if (!userClass) {
        await sock.sendMessage(chatId, {
            text: `❌ No class assigned! Register first with \`${getPrefix()} register\``
        });
        return;
    }

    if (!user.skills) {
        user.skills = {};
    }
    if (skillTree.ensureSkillPointsInitialized(user, userClass.id, level)) {
        economy.saveUser(senderJid);
    }

    // ── SKILLTREE card (primary, 2026-09-14 owner: "make the skill tree an
    // image card … take inspiration from other RPG skill trees") - a real
    // tree layout: 3 branch columns, tier fan-out, medallion states
    // (maxed/learned/open/locked), cur/max pips, class root. Falls back to
    // the legacy text layout below on any Go failure.
    let treeBuf = null;
    try {
        const goService = require('../utils/goImageService');
        const currentTree0 = skillTree.SKILL_TREES[userClass.id.toUpperCase()];
        const branches = [];
        if (currentTree0) {
            for (const [, treeData] of Object.entries(currentTree0.trees)) {
                const skills = [];
                for (const [skillId, skill] of Object.entries(treeData.skills)) {
                    const cur = user.skills[skillId] || 0;
                    const canLearn = skillTree.canLearnSkill(user.skills, skill);
                    const maxed = cur >= skill.maxLevel;
                    skills.push({
                        name: String(skill.name || skillId),
                        cur,
                        max: skill.maxLevel || 1,
                        tier: skill.tier || 1,
                        state: maxed ? 'maxed' : cur > 0 ? 'learned' : canLearn ? 'open' : 'locked',
                        // 🎨 2026-10-11 asset overhaul: node artwork filename
                        // (Go loads core/rpgasset/skills/<icon>.png; absent on
                        // older binaries -> medallion initials as before).
                        icon: (() => { try { return require('../rpg/systems/characters/skillAssets').skillArtFile(skillId); } catch (e) { return null; } })() || undefined,
                    });
                }
                branches.push({ name: String(treeData.name || 'Path'), skills });
            }
        }
        if (branches.length) {
            treeBuf = await goService.generatePortraitCard({
                kind: 'SKILLTREE',
                // 🧩 SPRITE CONSISTENCY 2026-09-17: hero sprite fields.
                playerClass: String((userClass && userClass.id) || '').toUpperCase(),
                playerIndex: Math.max(0, Math.floor(Number(user && user.spriteIndex) || 0)),
                style: (() => { try { return (user && user.cardStyle) || 0; } catch (e) { return 0; } })(),
                nickname: senderName,
                className: userClass.name,
                level,
                skillPoints: user.skillPoints || 0,
                branches,
                sealText: String(user.adventurerRank || 'F').toUpperCase(),
                caption: `${user.skillPoints || 0} points - spend with .skill up <name>`,
            });
        }
    } catch (e) {
        console.error('[skilltree] card render failed:', e?.message || e);
    }

    // 💡 2026-09-14 owner: "attach the old skill tree text as the caption -
    // no info may be lost". The legacy text layout is now ALWAYS built and
    // rides along as the image caption (capped to WhatsApp's 1024-char
    // caption limit); when the card fails it is still sent standalone.
    const lineage = classSystem.getLineage(userClass.id); // e.g. [ARCHMAGE, MAGE, APPRENTICE]

    const buildTreeText = () => {
        let t = `🌳 *SKILL TREE: ${userClass.name.toUpperCase()}*\n`;
        t += `${userClass.icon} *${senderName}* - Lv.${level} | 📊 Points: *${user.skillPoints || 0}*\n\n`;

        // --- Current class tree (SPECIALIZATION) ---
        const currentTree = skillTree.SKILL_TREES[userClass.id.toUpperCase()];
        if (currentTree) {
            t += `✨ *SPECIALIZATION*\n`;
            for (const [, treeData] of Object.entries(currentTree.trees)) {
                t += `${treeData.icon || '▪️'} *${treeData.name}*\n`;
                for (const [skillId, skill] of Object.entries(treeData.skills)) {
                    const curLevel = user.skills[skillId] || 0;
                    const canLearn = skillTree.canLearnSkill(user.skills, skill);
                    const maxed = curLevel >= skill.maxLevel;

                    let icon = '🔒';
                    if (maxed) icon = '✅';
                    else if (curLevel > 0) icon = '✅';
                    else if (canLearn) icon = '⭕';

                    t += `${icon} *${skill.name}*`;
                    if (curLevel > 0) t += ` [${curLevel}/${skill.maxLevel}]`;
                    t += `\n`;
                    t += `  ╰─ ${skill.desc || skill.description}\n`;
                    if (!maxed && canLearn && (user.skillPoints || 0) > 0) {
                        t += `  ✨ \`${getPrefix()} skill up ${skillId}\`\n`;
                    }
                }
            }
            t += `\n`;
        }

        // --- Lineage / heritage trees ---
        if (lineage.length > 1) {
            const parents = lineage.slice(1); // skip current class
            for (const parentId of parents) {
                const parentClass = classSystem.getClassById(parentId);
                const parentTree = skillTree.SKILL_TREES[parentId.toUpperCase()];
                if (!parentTree || !parentClass) continue;

                let inheritedSection = '';
                for (const [, treeData] of Object.entries(parentTree.trees)) {
                    for (const [skillId, skill] of Object.entries(parentTree.skills || treeData.skills)) {
                        const curLevel = user.skills[skillId] || 0;
                        const canLearn = skillTree.canLearnSkill(user.skills, skill);
                        const maxed = curLevel >= skill.maxLevel;

                        if (curLevel > 0) {
                            inheritedSection += `✅ *${skill.name}* [${curLevel}/${skill.maxLevel}]\n`;
                        } else if (canLearn && (user.skillPoints || 0) > 0) {
                            inheritedSection += `⭕ *${skill.name}* _(Inherited)_ - \`${getPrefix()} skill up ${skillId}\`\n`;
                        } else {
                            inheritedSection += `🔒 *${skill.name}*\n`;
                        }
                    }
                }

                if (inheritedSection) {
                    t += `🔰 *${parentClass.name.toUpperCase()} PATH*\n`;
                    t += inheritedSection;
                    t += `\n`;
                }
            }
        }

        t += `💡 \`${getPrefix()} skill up <name>\` invest • \`${getPrefix()} skill reset\` refund • \`${getPrefix()} abilities\` list`;
        return t;
    };
    const treeText = buildTreeText();

    if (treeBuf && treeBuf.length > 100) {
        // WhatsApp hard-caps image captions at 1024 chars - keep the most
        // valuable head of the legacy text and mark the cut.
        const head = treeText.length > 980 ? treeText.slice(0, 977) + '…' : treeText;
        await sock.sendMessage(chatId, {
            image: treeBuf,
            caption: getBotMarker() + head,
            mimetype: 'image/jpeg',
        });
        return;
    }

    await sock.sendMessage(chatId, { text: getBotMarker() + treeText });
}


// ==========================================
// ⬆️ UPGRADE SKILL
// ==========================================

async function upgradeSkill(sock, chatId, senderJid, skillId) {
    economy.initializeClass(senderJid);
    const user = economy.getUser(senderJid);
    const userClass = economy.getUserClass(senderJid);
    const level = progression.getLevel(senderJid);
    const classSystem = require('../rpg/systems/characters/classSystem');
    
    if (!userClass) {
        await sock.sendMessage(chatId, { text: '❌ No class assigned!' });
        return;
    }
    
    if (!user.skills) {
        user.skills = {};
    }
    if (skillTree.ensureSkillPointsInitialized(user, userClass.id, level)) {
        economy.saveUser(senderJid);
    }
    
    // Search the full class lineage for the skill
    const lineage = classSystem.getLineage(userClass.id);
    let targetSkill = null;
    let foundInClassName = null;

    // 2026-10-31 hammer: empty/underscore-only/non-string query made pass 2 `includes('')` match the FIRST skill (free random skill-up / mirror).
    const cleanSearch = String(skillId == null ? '' : skillId).replace(/[\s_]/g, "").toLowerCase();
    if (!cleanSearch) {
        await sock.sendMessage(chatId, { text: `❌ Tell me which skill. Use \`${getPrefix()} skill tree\` to see available skills.` });
        return;
    }

    // 💡 FIX (BUG 5: "skill up rally" skilled up "rallying cry"):
    // The old matcher used `cleanName.includes(cleanSearch)` which is a
    // SUBSTRING match. "rally" matches "rallyingcry" (from "Rallying Cry"),
    // so the wrong skill was returned. Now we do TWO passes:
    //   Pass 1: EXACT match on skill id OR skill name (case-insensitive,
    //           whitespace-insensitive).
    //   Pass 2: Only if pass 1 finds nothing, fall back to substring match.
    // This ensures `.g skill up rally` finds the skill literally named
    // "Rally" before it considers "Rallying Cry".

    // ── Pass 1: exact match ──
    for (const classId of lineage) {
        const tree = skillTree.SKILL_TREES[classId.toUpperCase()];
        if (!tree) continue;
        for (const [, treeData] of Object.entries(tree.trees)) {
            for (const [sId, skill] of Object.entries(treeData.skills)) {
                const cleanSId = sId.replace(/[\s_]/g, "").toLowerCase();
                const cleanName = skill.name.replace(/[\s_]/g, "").toLowerCase();
                if (cleanSId === cleanSearch || cleanName === cleanSearch) {
                    targetSkill = { ...skill, id: sId };
                    foundInClassName = classSystem.getClassById(classId)?.name || classId;
                    break;
                }
            }
            if (targetSkill) break;
        }
        if (targetSkill) break;
    }

    // ── Pass 2: substring fallback (only if no exact match) ──
    if (!targetSkill) {
        for (const classId of lineage) {
            const tree = skillTree.SKILL_TREES[classId.toUpperCase()];
            if (!tree) continue;
            for (const [, treeData] of Object.entries(tree.trees)) {
                for (const [sId, skill] of Object.entries(treeData.skills)) {
                    const cleanSId = sId.replace(/[\s_]/g, "").toLowerCase();
                    const cleanName = skill.name.replace(/[\s_]/g, "").toLowerCase();
                    if (cleanSId.includes(cleanSearch) || cleanName.includes(cleanSearch)) {
                        targetSkill = { ...skill, id: sId };
                        foundInClassName = classSystem.getClassById(classId)?.name || classId;
                        break;
                    }
                }
                if (targetSkill) break;
            }
            if (targetSkill) break;
        }
    }
    
    if (!targetSkill) {
        await sock.sendMessage(chatId, { 
            text: `❌ Skill "*${skillId}*" not found in your class lineage!\n\nUse \`${getPrefix()} skill tree\` to see available skills.` 
        });
        return;
    }
    
    const currentLevel = user.skills[targetSkill.id] || 0;
    
    if (currentLevel >= targetSkill.maxLevel) {
        await sock.sendMessage(chatId, { 
            text: `⭐ *${targetSkill.name}* is already maxed at level ${targetSkill.maxLevel}!` 
        });
        return;
    }
    
    if (!skillTree.canLearnSkill(user.skills, targetSkill) && currentLevel === 0) {
        const reqText = Object.entries(targetSkill.requires)
            .map(([req, lvl]) => `*${req}* Lv.${lvl}`)
            .join(', ');
        await sock.sendMessage(chatId, { 
            text: `🔒 Cannot learn *${targetSkill.name}* yet!\n\nRequires: ${reqText}` 
        });
        return;
    }
    
    // 🏆 RANK GATE: T3 skills require B rank, T4/Ascended skills require A rank
    // Grace period: if already unlocked (currentLevel > 0), allow use but block upgrades
    // 💡 QA FIX: was missing 'GOD' - GOD-rank players got indexOf=-1, treated
    // as below F-rank, and were blocked from learning ANY T3/T4 skills.
    const RANK_ORDER = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'GOD'];
    const userRank = user.adventurerRank || 'F';
    const userRankIdx = RANK_ORDER.indexOf(userRank);
    const skillTier = targetSkill.tier || 1;
    const isAscendedSkill = targetSkill.isAscended === true;
    
    if ((skillTier >= 4 || isAscendedSkill) && userRankIdx < RANK_ORDER.indexOf('A')) {
        if (currentLevel === 0) {
            // Block initial unlock
            await sock.sendMessage(chatId, {
                text: `🔒 *${targetSkill.name}* is a Tier 4 Ascended skill.\n\n⚠️ *Rank Required:* A rank or higher\n📊 *Your Rank:* ${userRank}\n\nReach A rank through dungeon progression to unlock this skill.`
            });
            return;
        } else {
            // Grace period: already unlocked, warn but allow use - block further upgrades
            await sock.sendMessage(chatId, {
                text: `⚠️ *${targetSkill.name}* is a Tier 4 Ascended skill.\n\nYou unlocked it before the rank system was enforced, so you can still use it - but upgrades are locked until you reach *A rank*.\n\n📊 *Your Rank:* ${userRank} (need A)`
            });
            return;
        }
    }
    
    if (skillTier >= 3 && userRankIdx < RANK_ORDER.indexOf('B')) {
        if (currentLevel === 0) {
            await sock.sendMessage(chatId, {
                text: `🔒 *${targetSkill.name}* is a Tier 3 skill.\n\n⚠️ *Rank Required:* B rank or higher\n📊 *Your Rank:* ${userRank}\n\nComplete B-rank dungeons to unlock Tier 3 skills.`
            });
            return;
        } else {
            await sock.sendMessage(chatId, {
                text: `⚠️ *${targetSkill.name}* is a Tier 3 skill.\n\nYou unlocked it before the rank system was enforced - upgrades are locked until you reach *B rank*.\n\n📊 *Your Rank:* ${userRank} (need B)`
            });
            return;
        }
    }
    
    let cost = 1;
    if (targetSkill.skillPointCost && targetSkill.skillPointCost[currentLevel] !== undefined) {
        cost = targetSkill.skillPointCost[currentLevel];
    }
    // 🔮 Core resonance: awakened players pay -20%..+15% depending on how well the skill's discipline suits their Core
    let coreNote = '';
    try {
        const rc = require('../rpg/systems/arcanecore').learnCost(user, targetSkill.id, cost);
        if (rc.cost !== cost) { coreNote = rc.cost < cost ? `🔮 Core resonance (${rc.discipline}): -${cost - rc.cost} SP` : `🔮 Foreign to your Core (${rc.discipline}): +${rc.cost - cost} SP`; cost = rc.cost; }
    } catch (e) { /* base cost */ }
    if ((user.skillPoints || 0) < cost) {
        await sock.sendMessage(chatId, { 
            text: `❌ Not enough skill points!\n\nNeed: ${cost} | Have: ${user.skillPoints || 0}\n\n💡 Earn points by leveling up!` 
        });
        return;
    }
    
    user.skills[targetSkill.id] = currentLevel + 1;
    user.skillPoints -= cost;
    // 💡 FIX 2026-08-31: record the ACTUAL cost paid so respec refunds are
    // exact. Without this ledger, calculateSpentPoints recomputed costs from
    // the CURRENT (evolved) class schedule - starter-class prices (1pt/level)
    // refunded at evolved-class rates ([2,3,4,5,6]...) = free skill points.
    if (!user.skillSpend || typeof user.skillSpend !== 'object') user.skillSpend = {};
    user.skillSpend[targetSkill.id] = (user.skillSpend[targetSkill.id] || 0) + cost;
    economy.saveUser(senderJid);
    if (coreNote) { try { await sock.sendMessage(chatId, { text: coreNote }); } catch (e) { /* cosmetic */ } }
    try { require('../rpg/systems/arcanecore').announceSigil(sock, chatId, senderJid, targetSkill.id, currentLevel + 1); } catch (e) { /* cosmetic */ }
    
    const newLevel = currentLevel + 1;
    const effect = skillTree.getSkillEffect(targetSkill, newLevel);

    const heritageNote = (foundInClassName !== userClass?.name) ? `_(${foundInClassName} Heritage)_\n` : '';

    // ── SKILLUP card (primary, 2026-09-14 owner: "make the skill upgrade an
    // image card as well") - giant tier-accented skill medallion, level pips,
    // THE PATH effect rows. Falls back to the plain text below.
    let upBuf = null;
    try {
        const goService = require('../utils/goImageService');
        const rows = [];
        if (effect?.type === 'damage' && effect.multiplier) {
            rows.push({ label: 'DAMAGE', value: `${Math.floor(effect.multiplier * 100)}% ${String(effect.damageType || 'atk').toUpperCase()}` });
        } else if (effect?.type === 'heal') {
            rows.push({ label: 'HEALING', value: `${effect.value} HP` });
        } else if (effect?.type === 'buff_self' || effect?.type === 'buff_team') {
            rows.push({ label: 'BUFF', value: `+${effect.value || '?'}% ${String(effect.buffType || '').toUpperCase()}`.trim() });
            if (effect.duration) rows.push({ label: 'DURATION', value: `${effect.duration} TURNS` });
        }
        rows.push({ label: 'POINTS LEFT', value: String(user.skillPoints) });
        if (foundInClassName !== userClass?.name) {
            rows.push({ label: 'HERITAGE', value: String(foundInClassName).toUpperCase() });
        } else if (newLevel === targetSkill.maxLevel) {
            rows.push({ label: 'MASTERY', value: 'COMPLETE' });
        }
        upBuf = await goService.generatePortraitCard({
            kind: 'SKILLUP',
            // 🎨 2026-10-11 asset overhaul: per-skill artwork inside the
            // medallion (Go service loads core/rpgasset/skills/<icon>.png).
            // Older Go binaries ignore the field - graceful degradation.
            icon: (() => { try { return require('../rpg/systems/characters/skillAssets').skillArtFile(targetSkill); } catch (e) { return null; } })() || undefined,
            // 🧩 SPRITE CONSISTENCY 2026-09-17: hero sprite fields.
            playerClass: String((userClass && userClass.id) || '').toUpperCase(),
            playerIndex: Math.max(0, Math.floor(Number(user && user.spriteIndex) || 0)),
            style: (() => { try { const _su = economy.getUser(senderJid); return (_su && _su.cardStyle) || 0; } catch (e) { return 0; } })(),
            nickname: economy.getDisplayName(senderJid),
            skillName: targetSkill.name,
            tier: targetSkill.tier || 1,
            ascended: targetSkill.isAscended === true,
            cur: newLevel,
            skillMax: targetSkill.maxLevel || 1,
            sealText: `T${targetSkill.tier || 1}`,
            caption: newLevel === targetSkill.maxLevel ? 'fully mastered' : 'the path sharpens',
            rows: rows.slice(0, 3),
        });
    } catch (e) {
        console.error('[skillup] card render failed:', e?.message || e);
    }

    if (upBuf && upBuf.length > 100) {
        await sock.sendMessage(chatId, {
            image: upBuf,
            caption: getBotMarker() +
                `✨ *SKILL UPGRADED!*\n` +
                (heritageNote.replace(/_/g, '')) +
                `🌟 *${targetSkill.name}* → Lv.${newLevel}/${targetSkill.maxLevel}\n` +
                `📊 Points Remaining: *${user.skillPoints}*` +
                (newLevel === targetSkill.maxLevel ? `\n⭐ *FULLY MASTERED!*` : ``),
            mimetype: 'image/jpeg',
        });
        return;
    }

    let msg = `✨ *SKILL UPGRADED!*\n\n`;
    msg += heritageNote;
    msg += `🌟 *${targetSkill.name}* → Lv.${newLevel}/${targetSkill.maxLevel}\n\n`;
    msg += `📊 Points Remaining: ${user.skillPoints}\n\n`;
    
    if (effect?.type === 'damage' && effect.multiplier) {
        msg += `💥 Damage: ${Math.floor(effect.multiplier * 100)}% ${effect.damageType === 'magic' ? 'MAG' : effect.damageType === 'true' ? 'TRUE' : 'ATK'}\n`;
    } else if (effect?.type === 'heal') {
        msg += `💚 Healing: ${effect.value} HP\n`;
    } else if (effect?.type === 'buff_self' || effect?.type === 'buff_team') {
        msg += `✨ Buff: +${effect.value || '?'}% ${effect.buffType || ''}\n`;
        if (effect.duration) msg += `⏱️ Duration: ${effect.duration} turns\n`;
    }
    
    if (newLevel === targetSkill.maxLevel) {
        msg += `\n⭐ *FULLY MASTERED!*`;
    }
    
    await sock.sendMessage(chatId, { text: msg });
}

// ==========================================
// 🔄 RESET SKILLS
// ==========================================

async function resetSkills(sock, chatId, senderJid) {
    economy.initializeClass(senderJid);
    const user = economy.getUser(senderJid);
    const userClass = economy.getUserClass(senderJid);
    const level = progression.getLevel(senderJid);
    
    if (!userClass) {
        await sock.sendMessage(chatId, { text: '❌ No class assigned!' });
        return;
    }

    if (!user.skills) {
        user.skills = {};
    }
    skillTree.ensureSkillPointsInitialized(user, userClass.id, level);
    
    if (Object.keys(user.skills).length === 0) {
        await sock.sendMessage(chatId, { text: '❌ You have no skills to reset!' });
        return;
    }

    // 💡 ECONOMY SINK (Item #4): scale reset cost with level². Previously
    // a flat 500 Zeni - trivially cheap for a level-100 player with
    // millions of Zeni. Now: level 10 = 50K, level 50 = 1.25M, level 100
    // = 5M. This makes skill resets a meaningful Zeni sink at high levels
    // while staying accessible for low-level players experimenting with
    // their first class.
    const RESET_COST = 500 * Math.max(1, level * level);
    const balance = economy.getCoins(senderJid);
    
    if (balance < RESET_COST) {
        await sock.sendMessage(chatId, { 
            text: `❌ Not enough coins!\n\nReset Cost: ${economy.formatCoins(RESET_COST)}\nYour Balance: ${economy.formatCoins(balance)}` 
        });
        return;
    }
    
    // Refund ALL invested points
    const spentPoints = skillTree.calculateSpentPoints(user, userClass.id);
    const totalPoints = (user.skillPoints || 0) + spentPoints;
    user.skills = {};
    // 💡 FIX 2026-08-31: clear the spend ledger with the skills - the refund
    // already credited every recorded point.
    user.skillSpend = {};
    user.skillPoints = totalPoints;
    economy.removeCoins(senderJid, RESET_COST);
    economy.saveUser(senderJid);
    
    await sock.sendMessage(chatId, { 
        text: `🔄 *SKILLS RESET!*\n\n💰 Cost: ${economy.formatCoins(RESET_COST)}\n📊 Points Restored: ${totalPoints}\n\n💡 Use \`${getPrefix()} skill tree\` to reinvest!` 
    });
}

// ==========================================
// 📝 ABILITY EFFECT TEXT (2026-09-16)
//    effect object -> one short readable line. This helper was referenced
//    by the abilities text/card builders but never defined, which made
//    every .abilities call die with "abilityEffectText is not defined".
// ==========================================
const ABILITY_CC_NAME = {
    stun: 'Stun', slow: 'Slow', freeze: 'Freeze', silence: 'Silence',
    sleep: 'Sleep', paralyze: 'Paralyze', petrify: 'Petrify', blind: 'Blind',
};
const ABILITY_DOT_NAME = { burn: 'Burn', poison: 'Poison', bleed: 'Bleed' };

function abilityEffectText(effect) {
    if (!effect || typeof effect !== 'object') return '';
    const t = String(effect.type || '').toLowerCase();
    const num = (x) => {
        const n = Number(x);
        return (x === undefined || x === null || x === '' || !Number.isFinite(n)) ? null : Math.round(n);
    };
    const v = num(effect.value);
    const dur = num(effect.duration);
    const durTxt = dur && dur > 0 ? ` for ${dur} turn${dur > 1 ? 's' : ''}` : '';
    const human = (s) => String(s || '').replace(/_/g, ' ').toLowerCase();
    const cc = ABILITY_CC_NAME[String(effect.cc || '').toLowerCase()] || human(effect.cc);
    const dot = ABILITY_DOT_NAME[String(effect.dot || '').toLowerCase()] || human(effect.dot);
    const buff = human(effect.buffType);
    const debuff = human(effect.debuffType);
    // 💡 FIX (tester issue 1c4322): damage skills carry their power in
    // `effect.multiplier` (a fraction of ATK/MAG), not `effect.value` - the
    // abilities list showed "Deals damage" with no numbers. Render the
    // multiplier whenever present, falling back to flat value.
    const mult = Number(effect.multiplier);
    const atkWord = effect.damageType === 'magic' ? 'MAG' : effect.damageType === 'true' ? 'TRUE' : 'ATK';
    const powerTxt = (Number.isFinite(mult) && mult > 0)
        ? `${Math.round(mult * 100)}% ${atkWord}`
        : (v != null ? `${v}` : null);
    const join = (parts, fallback) => {
        const out = parts.filter(Boolean).join(' + ');
        return out || fallback;
    };

    switch (t) {
        case 'damage':
            return powerTxt ? `Deals ${powerTxt} damage${durTxt}` : 'Deals damage';
        case 'damage_cc':
        case 'crowd_control':
            return join([powerTxt ? `${powerTxt} damage` : '', cc ? `${cc}${durTxt}` : ''], 'Control effect');
        case 'damage_dot':
        case 'damage_over_time':
            return join([powerTxt ? `${powerTxt} damage` : '', dot ? `${dot}${durTxt}` : 'damage over time'], 'Damage over time');
        case 'damage_heal':
            return powerTxt ? `${powerTxt} damage, heals the user for part of it` : 'Damage that heals the user';
        case 'hybrid_damage':
            return powerTxt ? `${powerTxt} hybrid damage (phys + magic)` : 'Hybrid damage';
        case 'chain':
            return powerTxt ? `${powerTxt} damage that chains to nearby foes` : 'Chained damage';
        case 'heal':
            return v != null ? `Restores ${v} HP` : 'Restores HP';
        case 'heal_over_time':
            return v != null ? `Restores ${v} HP over time${durTxt}` : 'Heals over time';
        case 'heal_team':
            return v != null ? `Heals the whole team ${v} HP` : 'Heals the whole team';
        case 'revive':
            return v != null ? `Revives a fallen ally at ${v}% HP` : 'Revives a fallen ally';
        case 'revive_team':
        case 'revive_all':
            return 'Revives the whole team';
        case 'buff':
        case 'buff_self':
            return join([buff ? `+${v != null ? v : ''}${buff ? `% ${buff}` : ''}` : '', durTxt ? `lasts${durTxt.replace(' for ', ' ')}` : ''], 'Self buff');
        case 'buff_team':
            return buff ? `Team +${v != null ? v : ''}% ${buff}${durTxt}` : 'Team buff';
        case 'buff_target':
            return buff ? `Ally +${v != null ? v : ''}% ${buff}${durTxt}` : 'Ally buff';
        case 'shield':
            return v != null ? `Grants a ${v} point shield${durTxt}` : 'Grants a shield';
        case 'debuff_target':
            return debuff ? `-${v != null ? v : ''}% ${debuff} on the target${durTxt}` : 'Debuffs the target';
        case 'debuff_enemies':
            return debuff ? `-${v != null ? v : ''}% ${debuff} on all enemies${durTxt}` : 'Debuffs all enemies';
        case 'defense_break':
            return 'Shreds the target\'s defense';
        case 'ignore_armor':
            return v != null ? `Ignores ${v}% of armor` : 'Ignores armor';
        case 'guaranteed_crit':
            return 'Next hit is a guaranteed crit';
        case 'haste':
            return v != null ? `+${v}% speed${durTxt}` : 'Raises speed';
        case 'berserk':
            return v != null ? `Berserk: +${v}% damage at low HP${durTxt}` : 'Berserk state';
        case 'aoe':
            return powerTxt ? `${powerTxt} damage to all enemies` : 'Hits all enemies';
        case 'execute':
            return v != null ? `Executes foes below ${v}% HP` : 'Executes weakened foes';
        case 'drain':
            return powerTxt ? `Drains ${powerTxt} from the target` : 'Drains HP';
        case 'summon':
            return 'Summons an ally to fight';
        case 'passive':
        case 'positive':
        case 'negative':
            return 'Passive effect';
        case 'dragon':
            return powerTxt ? `${powerTxt} draconic damage` : 'Draconic damage';
        default: {
            const name = human(t) || 'Special effect';
            return v != null ? `${name} (${v})${durTxt}` : name;
        }
    }
}

// ==========================================
// 📋 VIEW ABILITIES (COMBAT LIST)
// ==========================================

// ==========================================
// 🔎 ABILITY INSPECTION (2026-10-11, owner overhaul brief)
//    `.j abilities <number|id|name>` -> stylised skill card with artwork,
//    tier, stats and the skill's REAL rune sockets (runeSystem slot rules).
// ==========================================
const _abilityCards = () => require('../rpg/systems/characters/abilityCards');

async function sendAbilityInspection(sock, chatId, senderJid, senderName, ctx0) {
    const { user, userClass, ability } = ctx0;
    const runeSystem = require('../rpg/systems/inventory/runeSystem');
    const skillId = String(ability.id || '');
    let socketed = [];
    let slotCount = 1;
    try {
        slotCount = runeSystem.getSkillSlotCount(ability);
        const docs = await runeSystem.getSocketedRunes(senderJid, skillId);
        socketed = (docs || []).slice(0, slotCount);
    } catch (e) { /* DB hiccup -> render empty sockets */ }
    const sockets = [];
    for (let i = 0; i < slotCount; i++) {
        const r = socketed[i];
        sockets.push(r ? { type: r.type, tier: r.tier, runeId: r.runeId } : null);
    }

    const effect = ability.effect || {};
    const atkWord = effect.damageType === 'magic' ? 'MAG' : effect.damageType === 'true' ? 'TRUE' : 'ATK';
    const damageLine = (Number.isFinite(Number(effect.multiplier)) && Number(effect.multiplier) > 0)
        ? `${Math.round(Number(effect.multiplier) * 100)}% ${atkWord}`
        : (effect.value !== undefined && effect.value !== null ? `${effect.value}` : '—');

    // 💡 v2 card (2026-10-12): unlock requirement from the REAL tree data
    // (`requires: { <skillId>: <level> }`) + the skill's own flavor line.
    let requiresText = null;
    try {
        const req = ability.requires || (ability.skill && ability.skill.requires);
        if (req && typeof req === 'object' && Object.keys(req).length) {
            const st = require('../rpg/systems/characters/skillTree');
            const parts = [];
            for (const [rsId, rsLvl] of Object.entries(req)) {
                let nm = null;
                for (const tree of Object.values(st.SKILL_TREES || {})) {
                    let found = false;
                    for (const br of Object.values(tree.trees || {})) {
                        const s = (br.skills || {})[rsId];
                        if (s) { nm = s.name; found = true; break; }
                    }
                    if (found) break;
                }
                parts.push(`${nm || rsId} Lv.${rsLvl}`);
            }
            if (parts.length) requiresText = parts.join(' + ');
        }
    } catch (e) { /* cosmetic field only */ }

    const buf = await _abilityCards().renderAbilityInspectCard({
        nickname: senderName,
        className: userClass ? userClass.name : '',
        classId: userClass ? userClass.id : undefined,
        rank: user && user.adventurerRank,
        skill: {
            id: skillId,
            name: ability.name,
            tier: ability.tier || 1,
            maxLevel: ability.maxLevel || 1,
            isUltimate: ability.isUltimate === true,
            isAscended: ability.isAscended === true,
        },
        level: ability.level || 0,
        desc: ability.desc || '',
        effectText: abilityEffectText(effect),
        energy: ability.cost !== undefined ? ability.cost : (ability.cost !== undefined ? ability.cost : 0),
        cooldown: ability.cooldown || 0,
        damageLine,
        requiresText,
        sockets,
        skillIdHint: skillId,
    });

    if (buf && buf.length > 100) {
        const usedTxt = sockets.filter(Boolean).length;
        const socketLine = usedTxt > 0
            ? sockets.filter(Boolean).map((r) => `${runeSystem.RUNE_TYPES[r.type]?.icon || '💎'} ${runeSystem.RUNE_TYPES[r.type]?.name || r.type} (${runeSystem.RUNE_TIERS[r.tier]?.name || r.tier}) \`${r.runeId}\``).join('\n')
            : '_No runes socketed yet._';
        const caption = getBotMarker() +
            `🔍 *${ability.name}* — Lv.${ability.level || 0}/${ability.maxLevel || 1}\n` +
            `${abilityEffectText(effect)}\n\n` +
            `💎 Rune sockets: *${usedTxt}/${slotCount}*\n${socketLine}\n\n` +
            `💡 \`${getPrefix()} rune socket <rune> ${skillId}\` • \`${getPrefix()} rune slots ${skillId}\``;
        await sock.sendMessage(chatId, { image: buf, caption: caption.length > 1000 ? caption.slice(0, 997) + '…' : caption, mimetype: 'image/jpeg' });
        return;
    }

    // text fallback (card failed: memory pressure / canvas error)
    const usedTxt = sockets.filter(Boolean).length;
    let msg = `🔍 *${ability.name}* — Lv.${ability.level || 0}/${ability.maxLevel || 1}\n`;
    msg += `tier: ${ability.tier || 1}${ability.isUltimate ? ' (ultimate)' : ''}${ability.isAscended ? ' (ascended)' : ''}\n`;
    msg += `⚡ ${ability.cost || 0}${ability.cooldown ? ` | ⏱️ CD:${ability.cooldown}` : ''}\n`;
    const effLine = abilityEffectText(effect);
    if (effLine) msg += `${effLine}\n`;
    msg += `\n💎 Rune sockets: ${usedTxt}/${slotCount}\n`;
    for (const r of sockets) {
        msg += r
            ? `  ${runeSystem.RUNE_TYPES[r.type]?.icon || '💎'} ${runeSystem.RUNE_TYPES[r.type]?.name || r.type} (${runeSystem.RUNE_TIERS[r.tier]?.name || r.tier}) \`${r.runeId}\`\n`
            : `  ◻ _empty_\n`;
    }
    msg += `\n💡 \`${getPrefix()} rune socket <rune> ${skillId}\``;
    await sock.sendMessage(chatId, { text: getBotMarker() + msg });
}

/**
 * Data for the `.j rune sockets` board: the player's learned skills that have
 * rune slots, each with its filled/empty sockets. Socket capacity follows
 * runeSystem.getSkillSlotCount (T1=1, T2=2, T3+=3) — never invented.
 */
async function getSocketBoardData(senderJid) {
    const economyMod = economy;
    const user = economyMod.getUser(senderJid);
    const userClass = economyMod.getUserClass(senderJid);
    if (!user || !userClass) return null;
    const classSystem = require('../rpg/systems/characters/classSystem');
    const runeSystem = require('../rpg/systems/inventory/runeSystem');
    const lineage = classSystem.getLineage(userClass.id);
    const seen = new Set();
    const rows = [];
    for (const classId of lineage) {
        const tree = skillTree.SKILL_TREES[String(classId || '').toUpperCase()];
        if (!tree) continue;
        for (const [, treeData] of Object.entries(tree.trees || {})) {
            for (const [skillId, skill] of Object.entries(treeData.skills || {})) {
                const lvl = (user.skills || {})[skillId] || 0;
                if (lvl <= 0 || seen.has(skillId)) continue;
                seen.add(skillId);
                let slotCount = 1;
                let socketed = [];
                try {
                    slotCount = runeSystem.getSkillSlotCount(skill);
                    socketed = (await runeSystem.getSocketedRunes(senderJid, skillId)) || [];
                } catch (e) { /* keep defaults */ }
                const sockets = [];
                for (let i = 0; i < slotCount; i++) {
                    const r = socketed[i];
                    sockets.push(r ? { type: r.type, tier: r.tier, runeId: r.runeId } : null);
                }
                rows.push({
                    skill: {
                        id: skillId,
                        name: skill.name || skillId,
                        tier: skill.tier || 1,
                        maxLevel: skill.maxLevel || 1,
                        isUltimate: skill.isUltimate === true,
                        isAscended: skill.isAscended === true,
                    },
                    level: lvl,
                    sockets,
                });
            }
        }
    }
    rows.sort((a, b) => {
        const au = a.sockets.filter(Boolean).length;
        const bu = b.sockets.filter(Boolean).length;
        if (au !== bu) return bu - au;
        return String(a.skill.name).localeCompare(String(b.skill.name));
    });
    const totalSocketed = rows.reduce((s, r) => s + r.sockets.filter(Boolean).length, 0);
    const totalSlots = rows.reduce((s, r) => s + r.sockets.length, 0);
    return { rows, totalSocketed, totalSlots };
}

// ── 2026-10-24 (Mellow: ".j abilities <id>" was doing double duty — one use
// "viewing abilities ids", the other "move to the next ability page" — and the
// command could feel like it hangs) ──────────────────────────────────────────
// Resolution: page numbers now ride as REPLIES to the codex message itself
// (reply "2"/"3" → that page), the how-to is printed ON the codex footer, and
// every stage is bounded: card render races an 8s timer (text fallback wins),
// page sessions auto-expire after 5 minutes, and expiry is lazy (no timers,
// nothing left running to hang).
const ABILITIES_PAGE_TTL_MS = 5 * 60 * 1000;
const abilitiesPageSessions = new Map(); // sent codex msgId -> session

function registerAbilitiesSession(msgId, session) {
    if (!msgId) return;
    const now = Date.now();
    for (const [k, v] of abilitiesPageSessions) {
        if (now > v.expiresAt) abilitiesPageSessions.delete(k);
    }
    abilitiesPageSessions.set(String(msgId), {
        ...session,
        expiresAt: now + ABILITIES_PAGE_TTL_MS,
    });
}

// Returns true if this reply WAS a codex page-flip (caller stops processing).
async function handleAbilitiesPageReply(sock, chatId, senderJid, quotedId, pageStr) {
    const key = String(quotedId || '');
    if (!key || !abilitiesPageSessions.size) return false;
    const session = abilitiesPageSessions.get(key);
    if (!session) return false;
    abilitiesPageSessions.delete(key); // one-shot; the re-render registers the new id
    if (Date.now() > session.expiresAt) return false;
    if (session.ownerJid !== senderJid) return false; // not your codex — ignore silently
    const page = parseInt(pageStr, 10);
    if (!Number.isFinite(page) || page < 1 || page > session.totalPages) {
        await sock.sendMessage(chatId, {
            text: `↩ That codex has *${session.totalPages}* page${session.totalPages === 1 ? '' : 's'} — reply with a number between 1 and ${session.totalPages}.`,
        });
        return true;
    }
    // Re-render the requested page; registers the fresh message id so the
    // flip chain can continue (2 → 3 → …) until the TTL runs out.
    // forcePage: with the 2026-10-11 inspection mode, a small numeric arg
    // means "inspect ability #N" — the reply path must render the PAGE.
    await viewAbilities(sock, chatId, senderJid, session.senderName, String(page), { forcePage: true });
    return true;
}

async function viewAbilities(sock, chatId, senderJid, senderName, pageArg, opts = {}) {
    economy.initializeClass(senderJid);
    const user = economy.getUser(senderJid);
    const userClass = economy.getUserClass(senderJid);
    const classSystem = require('../rpg/systems/characters/classSystem');
    // r6 fix: the card payload used `level` but this function never defined
    // it - every .j abilities card render threw "level is not defined" and
    // silently fell back to the text list.
    const level = progression.getLevel(senderJid);
    
    if (!userClass) {
        await sock.sendMessage(chatId, { text: '❌ No class assigned!' });
        return;
    }
    
    const lineage = classSystem.getLineage(userClass.id);
    
    // Collect ALL learned skills, grouped by class origin
    const abilityGroups = [];
    const seen = new Set();
    
    for (const classId of lineage) {
        const classData = classSystem.getClassById(classId);
        const tree = skillTree.SKILL_TREES[classId.toUpperCase()];
        if (!tree || !classData) continue;

        const learnedInClass = [];
        for (const [, treeData] of Object.entries(tree.trees)) {
            for (const [skillId, skill] of Object.entries(treeData.skills)) {
                const lvl = (user.skills || {})[skillId] || 0;
                if (lvl > 0 && !seen.has(skillId)) {
                    seen.add(skillId);
                    const getVal = (val, l) => Array.isArray(val) ? val[Math.min(l - 1, val.length - 1)] : val;
                    const cost = skill.cost !== undefined ? skill.cost : (getVal(skill.energyCost, lvl) || 0);
                    const effect = skillTree.getSkillEffect(skill, lvl);
                    learnedInClass.push({
                        ...skill,
                        id: skillId,
                        level: lvl,
                        cost,
                        cooldown: getVal(skill.cooldown, lvl),
                        effect,
                    });
                }
            }
        }

        if (learnedInClass.length > 0) {
            abilityGroups.push({
                className: classData.name,
                classIcon: classData.icon,
                isCurrentClass: classId === userClass.id,
                skills: learnedInClass,
            });
        }
    }

    // 💡 FIX §2.11: Deduplicate mirrored/borrowed abilities against learned ones.
    // Previously, borrowedSkills were added without checking the `seen` Set,
    // so a skill that was both learned (via skill tree) AND borrowed (via mirror)
    // would appear twice in the abilities list.
    const mirroredAbilities = (user.borrowedSkills || [])
        .filter(s => !seen.has(s.id))  // Skip if already in learned abilities
        .map(s => ({ ...s, level: 1, isMirrored: true }));
    const totalCount = abilityGroups.reduce((sum, g) => sum + g.skills.length, 0) + mirroredAbilities.length;

    if (totalCount === 0) {
        await sock.sendMessage(chatId, { 
            text: `⚡ *No abilities learned yet!*\n\nUse \`${getPrefix()} skill tree\` to invest skill points into abilities.\n\n📊 You earn 1 point per level + bonus points every 10 levels.` 
        });
        return;
    }
    
    // ── ABILITIES card (2026-09-16 redesign) ──
    // The card is the player's CODEX: identity comes from the BEGINNER class
    // (Combat Codex / Hunter's Ledger / Ability Grimoire / Practitioner's
    // Codex), effect runes come from the REAL skill schema, and pagination
    // keeps 20+ skill collections readable (12 rows/page).
    const BEGINNER_DOC = {
        FIGHTER: { title: 'COMBAT CODEX', quote: '"Every scar is a lesson. Every battle, a page."' },
        SCOUT: { title: "HUNTER'S LEDGER", quote: '"The prey is already dead. It simply hasn\'t realized it yet."' },
        APPRENTICE: { title: 'ABILITY GRIMOIRE', quote: '"Every spell is a question the world must answer."' },
        ACOLYTE: { title: "PRACTITIONER'S CODEX", quote: '"Faith is the first armor. Devotion is the blade."' },
    };
    // DejaVu-safe symbols only (verified glyph coverage on the renderer host).
    const RUNE_MAP = {
        stun: '✦', slow: '✺', freeze: '❄', burn: '♨', bleed: '⚔', poison: '☠',
        dot: '✥', heal: '✚', buff: '▲', debuff: '▼', shield: '◈', aoe: '✷',
        execute: '⚡', passive: '❖', drain: '⨀', summon: '⚑',
    };
    // CARD payload tags: theme card faces carry no emoji glyphs, so the
    // card gets ASCII effect tags while the text message keeps the runes.
    const CARD_TAGS = {
        stun: 'STUN', slow: 'SLOW', freeze: 'FRZ', burn: 'BURN', bleed: 'BLD', poison: 'PSN',
        dot: 'DOT', heal: 'HEAL', buff: 'BUFF', debuff: 'DBF', shield: 'SHLD', aoe: 'AOE',
        execute: 'EXEC', passive: 'PASV', drain: 'DRN', summon: 'SUMN',
    };
    const effectTags = (ability) => {
        const out = [];
        const push = (t) => { if (t && !out.includes(t) && out.length < 4) out.push(t); };
        const e = ability.effect || {};
        for (const k of Object.keys(ability.effects || {})) push(CARD_TAGS[k]);
        if (e.cc && CARD_TAGS[e.cc]) push(CARD_TAGS[e.cc]);
        if (e.dot && CARD_TAGS[e.dot]) push(CARD_TAGS[e.dot]);
        if (e.buffType === 'shield') push(CARD_TAGS.shield);
        switch (e.type) {
            case 'heal': case 'heal_team': case 'heal_over_time': push(CARD_TAGS.heal); break;
            case 'buff_self': case 'buff_team': case 'buff_target': push(CARD_TAGS.buff); break;
            case 'debuff_target': case 'debuff_enemies': push(CARD_TAGS.debuff); break;
            case 'aoe': push(CARD_TAGS.aoe); break;
            case 'execute': push(CARD_TAGS.exec || CARD_TAGS.execute); break;
            case 'damage_dot': case 'damage_over_time': push(CARD_TAGS.dot); break;
            case 'passive': push(CARD_TAGS.passive); break;
        }
        if (ability.type === 'passive') push(CARD_TAGS.passive);
        return out.join(' ');
    };
    const effectRunes = (ability) => {
        const out = [];
        const push = (r) => { if (r && !out.includes(r) && out.length < 4) out.push(r); };
        const e = ability.effect || {};
        for (const k of Object.keys(ability.effects || {})) push(RUNE_MAP[k]);
        if (e.cc && RUNE_MAP[e.cc]) push(RUNE_MAP[e.cc]);
        if (e.dot && RUNE_MAP[e.dot]) push(RUNE_MAP[e.dot]);
        if (e.buffType === 'shield') push(RUNE_MAP.shield);
        if (e.type === 'damage_cc' && e.cc && RUNE_MAP[e.cc]) push(RUNE_MAP[e.cc]);
        switch (e.type) {
            case 'heal': case 'heal_team': push(RUNE_MAP.heal); break;
            case 'buff_self': case 'buff_team': push(RUNE_MAP.buff); break;
            case 'aoe': push(RUNE_MAP.aoe); break;
            case 'execute': push(RUNE_MAP.execute); break;
            case 'passive': push(RUNE_MAP.passive); break;
        }
        if (ability.type === 'passive') push(RUNE_MAP.passive);
        return out.join('');
    };

    const beginnerId = String(lineage[lineage.length - 1] || '').toUpperCase();
    const doc = BEGINNER_DOC[beginnerId] || { title: 'ABILITY GRIMOIRE', quote: '"Every skill is a story the body remembers."' };

    // ── pagination: flatten groups → 12 rows per page ──
    // 2026-10-24 (owner: "abilities too much for the card"): 12 rows + group headers
    // overflowed the fixed-height card; 7 per page always fits. Pages are cheap.
    const PAGE_SIZE = 7;
    const allRows = [];
    for (const group of abilityGroups) {
        for (const ability of group.skills) allRows.push({ group, ability });
    }
    for (const ability of mirroredAbilities) allRows.push({ group: null, ability });

    // ── 🔎 INSPECTION MODE (2026-10-11): the default inspection view ──
    // `.j abilities <number|id|name>` resolves against this player's codex
    // (numbers = the list numbering, ids = exact, names = exact then substring)
    // and renders the stylised inspection card. Anything that doesn't resolve
    // falls through to the legacy list/pagination below.
    // ⛔ skipped when opts.forcePage — the reply-paging path must render a
    // PAGE even for small numbers (that's the whole point of moving paging
    // off the ambiguous numeric arg, Mellow 2026-10-24).
    if (!opts.forcePage && pageArg !== undefined && pageArg !== null && String(pageArg).trim() !== '') {
        const q = String(pageArg).trim();
        let hit = null;
        if (/^\d{1,3}$/.test(q)) {
            const asNum = parseInt(q, 10);
            if (asNum >= 1 && asNum <= allRows.length) hit = allRows[asNum - 1];
        } else {
            const nq = q.toLowerCase().replace(/[^a-z0-9_]+/g, '');
            if (nq.length >= 3) {
                hit = allRows.find((r) => String(r.ability.id || '').toLowerCase() === nq)
                    || allRows.find((r) => String(r.ability.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === nq)
                    || allRows.find((r) => nq.length >= 4 && String(r.ability.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '').includes(nq));
            }
        }
        if (hit) {
            await sendAbilityInspection(sock, chatId, senderJid, senderName, {
                user, userClass, level, group: hit.group, ability: hit.ability,
            });
            return;
        }
        // numeric arg beyond the codex -> treat as a page request (legacy)
        if (!/^\d{1,3}$/.test(q)) {
            const nq = q.toLowerCase().replace(/[^a-z0-9_]+/g, '');
            if (nq.length >= 3) {
                await sock.sendMessage(chatId, {
                    text: getBotMarker() + `❌ No learned ability matches *${q}*.\nUse \`${getPrefix()} abilities\` to see your codex, or \`${getPrefix()} skill tree\` to learn more.`,
                });
                return;
            }
        }
    }

    const totalPages = Math.max(1, Math.ceil(allRows.length / PAGE_SIZE));
    let page = parseInt(pageArg, 10);
    if (!Number.isFinite(page) || page < 1) page = 1;
    if (page > totalPages) page = totalPages;
    const pageRows = allRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    const buildAbilitiesText = () => {
        let t = `⚡ *${doc.title}* - ${senderName}\n`;
        t += `${userClass.icon} *${userClass.name}* • ${totalCount} total abilities`;
        if (totalPages > 1) t += ` • Page ${page}/${totalPages}`;
        t += `\n\n`;
        let lastGroupKey = null;
        let count = (page - 1) * PAGE_SIZE;
        for (const row of pageRows) {
            const gKey = row.group ? row.group.className : '__MIRRORED__';
            if (gKey !== lastGroupKey) {
                lastGroupKey = gKey;
                if (row.group) {
                    t += row.group.isCurrentClass
                        ? `━━ ${row.group.classIcon} *${row.group.className}* ━━\n`
                        : `━━ ${row.group.classIcon} _${row.group.className} Heritage_ ━━\n`;
                } else {
                    t += `━━ 🪞 *Mirrored Skills* ━━\n`;
                }
            }
            count++;
            const ability = row.ability;
            if (row.group) {
                const costDisplay = ability.cost > 0 ? `⚡ ${ability.cost}` : (ability.effect?.type === 'passive' || ability.type === 'passive' ? `✨ Passive` : `⚡ 0`);
                const cdDisplay = ability.cooldown > 0 ? ` | ⏱️ CD:${ability.cooldown}` : '';
                const animation = ability.animation || ability.effect?.animation || '🔮';
                t += `*${count}.* ${animation} *${ability.name}* [Lv.${ability.level}/${ability.maxLevel}]\n`;
                t += `   ${costDisplay}${cdDisplay}\n`;
                const effectLine = abilityEffectText(ability.effect);
                if (effectLine) t += `   ${effectLine}\n`;
                t += `\n`;
            } else {
                const energyCost = ability.cost || (Array.isArray(ability.energyCost) ? ability.energyCost[0] : ability.energyCost) || 0;
                t += `*${count}.* 🪞 *${ability.name}* _(from ${ability.sourceClass})_\n`;
                t += `   ⚡ ${Math.floor(energyCost * 1.5)} (mirrored cost)\n\n`;
            }
        }
        if (totalPages > 1) {
            // 2026-10-24 (Mellow): numbers typed at the command now INSPECT a
            // specific ability (2026-10-11 overhaul), so the old
            // ".abilities <n> for page" advice was a lie. Paging rides on the
            // message itself: reply "2"/"3" to THIS codex message.
            t += `↩ *Reply to this message* with \`2\`–\`${totalPages}\` to flip pages (5 min)\n`;
        }
        t += `💡 \`${getPrefix()} combat ability <num>\` in battle\n`;
        t += `📊 \`${getPrefix()} skill tree\` to learn more skills`;
        return t;
    };
    const abilitiesText = buildAbilitiesText();

    let abBuf = null;
    try {
        const goService = require('../utils/goImageService');
        // group the PAGE slice - the card never overflows, 20+ skills OK
        const pageGroups = [];
        for (const row of pageRows) {
            const key = row.group ? row.group.className : '__MIRRORED__';
            let g = pageGroups.find((x) => x.__key === key);
            if (!g) {
                g = row.group
                    ? { __key: key, name: String(row.group.className || '').toUpperCase(), sub: row.group.isCurrentClass ? 'CURRENT' : 'HERITAGE', items: [] }
                    : { __key: key, name: 'MIRRORED', sub: 'BORROWED', items: [] };
                pageGroups.push(g);
            }
            if (row.group) {
                const ability = row.ability;
                const costPart = ability.cost > 0 ? `EN ${ability.cost}` : (ability.effect?.type === 'passive' || ability.type === 'passive' ? 'PASSIVE' : 'EN 0');
                const cdPart = ability.cooldown > 0 ? ` · CD${ability.cooldown}` : '';
                g.items.push({
                    title: String(ability.name || ''),
                    sub: `Lv.${ability.level}/${ability.maxLevel} · ${costPart}${cdPart}`,
                    value: abilityEffectText(ability.effect),
                    runes: effectTags(ability),
                });
            } else {
                const energyCost = row.ability.cost || (Array.isArray(row.ability.energyCost) ? row.ability.energyCost[0] : row.ability.energyCost) || 0;
                g.items.push({
                    title: String(row.ability.name || ''),
                    sub: `from ${row.ability.sourceClass || '?'} · ⚡${Math.floor(energyCost * 1.5)} mirrored`,
                    value: '',
                    runes: '',
                });
            }
        }
        if (pageGroups.length) {
            // ⏱️ 2026-10-24 (Mellow: "it shouldn't hang so terminate after abit"):
            // race the render against a hard 8s timer. goService already caps
            // axios at 10s, but a sick service + queue wait could still stack
            // delays — the race guarantees the codex (text form) always lands.
            let renderTimer;
            try {
                abBuf = await Promise.race([
                    goService.generatePortraitCard({
                        kind: 'ABILITIES',
                        // 🧩 SPRITE CONSISTENCY 2026-09-17: hero sprite fields.
                        playerClass: String((userClass && userClass.id) || '').toUpperCase(),
                        playerIndex: Math.max(0, Math.floor(Number(user && user.spriteIndex) || 0)),
                        style: (() => { try { return (user && user.cardStyle) || 0; } catch (e) { return 0; } })(),
                        nickname: senderName,
                        className: userClass.name,
                        level,
                        groups: pageGroups,
                        sealText: String(user.adventurerRank || 'F').toUpperCase(),
                        docTitle: doc.title,
                        docQuote: doc.quote,
                        pageLabel: totalPages > 1 ? `PAGE ${page}/${totalPages}` : '',
                        startNumber: (page - 1) * PAGE_SIZE + 1,
                        caption: `cast with .combat ability <num>`,
                    }),
                    new Promise((_, reject) => {
                        renderTimer = setTimeout(() => reject(new Error('abilities render timeout (8s)')), 8000);
                    }),
                ]);
            } finally {
                if (renderTimer) clearTimeout(renderTimer);
            }
        }
    } catch (e) {
        console.error('[abilities] card render failed:', e?.message || e);
    }

    if (abBuf && abBuf.length > 100) {
        // WhatsApp hard-caps image captions at 1024 chars - same rule as the
        // skill tree: the full legacy list rides along, cut only if huge.
        let head = abilitiesText;
        if (head.length > 980) { // cut on a whole-line boundary, never mid-ability
            const lines = head.split('\n'); head = '';
            for (const ln of lines) { if ((head + ln + '\n').length > 940) break; head += ln + '\n'; }
            // 2026-10-24 (Mellow): if the cut ate the reply-hint footer, the
            // trailer must still carry the paging instruction (numbers typed
            // at the command now INSPECT — they don't flip pages).
            head = head.trimEnd() + `\n…flip pages by *replying to this message* with the page number`;
        }
        const sentImg = await sock.sendMessage(chatId, {
            image: abBuf,
            caption: getBotMarker() + head,
            mimetype: 'image/jpeg',
        });
        // Track the codex message so a numeric REPLY to it flips pages.
        registerAbilitiesSession(sentImg?.key?.id, {
            ownerJid: senderJid, chatId, senderName, totalPages,
        });
        return;
    }

    const sentTxt = await sock.sendMessage(chatId, { text: getBotMarker() + abilitiesText });
    registerAbilitiesSession(sentTxt?.key?.id, {
        ownerJid: senderJid, chatId, senderName, totalPages,
    });
}

// ==========================================
// 🔮 LEARN SKILL (Essence Mirror)
// ==========================================

async function learnSkill(sock, chatId, senderJid, skillId) {
    const user = economy.getUser(senderJid);
    if (!user) return;

    if (!economy.hasItem(senderJid, 'essence_mirror')) {
        await sock.sendMessage(chatId, { 
            text: `❌ The 🪞 *Essence Mirror* is required to borrow abilities from other class trees.\n\n💰 Available in the shop for ${economy.formatCoins(100000)}.` 
        });
        return;
    }

    const classSystem = require('../rpg/systems/characters/classSystem');
    const userClass = economy.getUserClass(senderJid);
    const lineage = classSystem.getLineage(userClass?.id || '');

    let targetSkill = null;
    let sourceClassId = null;

    // 2026-10-31 hammer: empty/underscore-only/non-string query made pass 2 `includes('')` match the FIRST skill (free random skill-up / mirror).
    const cleanSearch = String(skillId == null ? '' : skillId).replace(/[\s_]/g, "").toLowerCase();
    if (!cleanSearch) {
        await sock.sendMessage(chatId, { text: `❌ Tell me which skill. Use \`${getPrefix()} skill tree\` to see available skills.` });
        return;
    }

    // 💡 BUG-06 fix: apply the same two-pass matcher (exact-then-substring)
    // as upgradeSkill. The old single-pass matcher used `cleanName.includes(cleanSearch)`
    // which matched 'Rallying Cry' when the user typed 'rally', 'Holy Fire' when
    // the user typed 'fire', etc. Now Pass 1 tries exact match on skill id OR
    // name; Pass 2 falls back to substring only if no exact match.

    // ── Pass 1: exact match across non-lineage classes ──
    for (const [classId, classData] of Object.entries(skillTree.SKILL_TREES)) {
        if (lineage.includes(classId)) continue;
        for (const [, treeData] of Object.entries(classData.trees)) {
            for (const [sId, skill] of Object.entries(treeData.skills)) {
                const cleanSId = sId.replace(/[\s_]/g, "").toLowerCase();
                const cleanName = skill.name.replace(/[\s_]/g, "").toLowerCase();
                if (cleanSId === cleanSearch || cleanName === cleanSearch) {
                    targetSkill = { ...skill, id: sId };
                    sourceClassId = classId;
                    break;
                }
            }
            if (targetSkill) break;
        }
        if (targetSkill) break;
    }

    // ── Pass 2: substring fallback (only if no exact match) ──
    if (!targetSkill) {
        for (const [classId, classData] of Object.entries(skillTree.SKILL_TREES)) {
            if (lineage.includes(classId)) continue;
            for (const [, treeData] of Object.entries(classData.trees)) {
                for (const [sId, skill] of Object.entries(treeData.skills)) {
                    const cleanSId = sId.replace(/[\s_]/g, "").toLowerCase();
                    const cleanName = skill.name.replace(/[\s_]/g, "").toLowerCase();
                    if (cleanSId.includes(cleanSearch) || cleanName.includes(cleanSearch)) {
                        targetSkill = { ...skill, id: sId };
                        sourceClassId = classId;
                        break;
                    }
                }
                if (targetSkill) break;
            }
            if (targetSkill) break;
        }
    }

    if (!targetSkill) {
        await sock.sendMessage(chatId, { 
            text: `❌ Skill "*${skillId}*" not found outside your lineage.\n\n💡 Skills from your own class evolution can be learned with \`${getPrefix()} skill up\`.` 
        });
        return;
    }

    if (!user.borrowedSkills) user.borrowedSkills = [];
    if (user.borrowedSkills.some(s => s.id === targetSkill.id)) {
        await sock.sendMessage(chatId, { text: `❌ You've already mirrored *${targetSkill.name}*!` });
        return;
    }

    const MAX_MIRRORED = 3;
    if (user.borrowedSkills.length >= MAX_MIRRORED) {
        await sock.sendMessage(chatId, { 
            text: `❌ Mirror limit reached (${MAX_MIRRORED} skills max).\n\nRemove one with \`${getPrefix()} skill unmirror <number>\`.` 
        });
        return;
    }

    const sourceClass = classSystem.getClassById(sourceClassId);
    user.borrowedSkills.push({
        ...targetSkill,
        sourceClass: sourceClass?.name || sourceClassId
    });
    economy.saveUser(senderJid);

    await sock.sendMessage(chatId, { 
        text: `🪞 *SKILL MIRRORED!*\n\n*${targetSkill.name}* captured from the *${sourceClass?.name || sourceClassId}* tree!\n\n⚠️ Mirrored skills cost 50% more energy in combat.\n📋 Slots used: ${user.borrowedSkills.length}/${MAX_MIRRORED}` 
    });
}

// ==========================================
// 🔄 EVOLVE CLASS
// ==========================================

async function handleEvolve(sock, chatId, senderJid, senderName, args) {
    const classSystem = require('../rpg/systems/characters/classSystem');
    const user = economy.getUser(senderJid);
    
    if (!user) {
        return sock.sendMessage(chatId, { text: `❌ Not registered! Use \`${getPrefix()} register\` first.` });
    }

    const currentClass = classSystem.getClassById(user.class);
    const level = progression.getLevel(senderJid);
    const questsDone = user.questsCompleted || 0;

    const evolutionCheck = classSystem.canEvolve(
        user.class,
        level,
        questsDone,
        user.stats?.dragonsKilled || 0,
        user.completedTrials || [],
        {
            gold: user.coins || 0,
            goldEarned: user.stats?.totalEarned || 0,
            victories: user.questsWon || user.stats?.questsWon || 0, // 💡 QA FIX: was falling back to gamesWon (gambling wins), not quest wins
            undeadKills: user.stats?.undeadKills || 0,
            kills: user.stats?.kills || 0, // 💡 FIX: pass total lifetime kills (DOOMSLAYER req)
        }
    );

    if (!evolutionCheck.canEvolve) {
        if (currentClass?.tier === 'ASCENDED') {
            return sock.sendMessage(chatId, { 
                text: `✨ *${currentClass.name}* - You stand at the very peak of power.\n\nNo higher path exists. Your legend is written.` 
            });
        }
        return sock.sendMessage(chatId, { text: `❌ *Evolution Not Available*\n\n${evolutionCheck.reason}` });
    }
    
    const allPaths = evolutionCheck.evolutions;
    const nextTier = currentClass?.tier === 'STARTER' ? 'EVOLVED' : 'ASCENDED';
    const requiredStone = nextTier === 'EVOLVED' ? 'evolution_stone' : 'ascension_stone';
    const stoneName = requiredStone === 'evolution_stone' ? '💎 Evolution Stone (T2)' : '🔮 Ascension Stone (T3)';

    if (!args[0]) {
        let text = `┏━━━━━━━━━━━━━━━━━━━━━━━┓\n`;
        text += `┃  🌟 *CLASS EVOLUTION*\n`;
        text += `┗━━━━━━━━━━━━━━━━━━━━━━━┛\n\n`;
        text += `*${currentClass?.icon} ${currentClass?.name}* seeks to evolve...\n\n`;
        
        allPaths.forEach((evo, i) => {
            text += `*${i + 1}. ${evo.icon} ${evo.name}*\n`;
            text += `   📝 ${evo.desc}\n`;
            text += `   🎭 ${evo.role}  |  💰 ${economy.formatCoins(evo.evolutionCost)}\n`;
            if (evo.passive) text += `   ⚡ *${evo.passive.name}:* _${evo.passive.desc}_\n`;
            if (evo.evolves_into && evo.evolves_into.length > 0) {
                const nextTierNames = evo.evolves_into.map(evoId => {
                    const c = classSystem.getClassById(evoId);
                    return c ? `${c.icon} ${c.name}` : evoId;
                }).join(', ');
                text += `   ⏫ Next Tier: ${nextTierNames}\n`;
            }
            if (!evo.meetsRequirements) {
                text += `   🔒 Missing: ${evo.missingRequirements.join(', ')}\n`;
            } else {
                text += `   ✅ Available!\n`;
            }
            text += `\n`;
        });
        
        text += `📦 Requires: ${stoneName}\n\n`;
        text += `✅ *Your existing skills are PRESERVED on evolution.*\n`;
        text += `You keep all learned abilities and receive bonus skill points.\n\n`;
        text += `\`${getPrefix()} evolve <number>\` to choose.`;
        
        return sock.sendMessage(chatId, { text });
    }

    const choiceNum = parseInt(args[0]);
    if (isNaN(choiceNum) || choiceNum < 1 || choiceNum > allPaths.length) {
        return sock.sendMessage(chatId, { text: '❌ Invalid choice!' });
    }
    
    const chosen = allPaths[choiceNum - 1];
    const nonTrialMissing = chosen.missingRequirements.filter(reqStr => !reqStr.toLowerCase().includes('defeat') && !reqStr.toLowerCase().includes('trial'));
    if (nonTrialMissing.length > 0) {
        return sock.sendMessage(chatId, { 
            text: `🔒 *Path Locked*\n\n*${chosen.name}* requires:\n• ${chosen.missingRequirements.join('\n• ')}` 
        });
    }

    const inventorySystem = require('../rpg/systems/inventory/inventorySystem');
    
    if (!inventorySystem.hasItem(senderJid, requiredStone)) {
        return sock.sendMessage(chatId, { text: `❌ You need a *${stoneName}* to evolve! Buy one from the shop.` });
    }

    if (chosen.requirement?.item && !inventorySystem.hasItem(senderJid, chosen.requirement.item)) {
        return sock.sendMessage(chatId, { text: `❌ Special item required: *${chosen.requirement.item}*` });
    }

    const balance = economy.getCoins(senderJid);
    if (balance < chosen.evolutionCost) {
        return sock.sendMessage(chatId, { 
            text: `❌ Need ${economy.formatCoins(chosen.evolutionCost)}! (Have: ${economy.formatCoins(balance)})` 
        });
    }

    // === TRIALS SYSTEM: Trigger Boss Fight if required ===
    if (chosen.requirement?.trialBoss && !(user.completedTrials || []).includes(chosen.requirement.trialBoss)) {
        const guildAdventure = require('../rpg/systems/adventures/guildAdventure');
        const sessionKey = `${chatId}_${senderJid}`;

        if (guildAdventure.isUserInAdventure(sessionKey)) {
            return sock.sendMessage(chatId, { text: `❌ Finish your current adventure before starting your Class Trial!` });
        }

        // ───────────────────────────────────────────────────────────────────
        //  💡 DRAGON GOD UNIQUENESS GATE
        //  Only ONE player may ever hold the DRAGON_GOD class - the first
        //  to defeat the Leviathan. Once crowned, the path closes forever
        //  and all future Dragon-class ascenders become DRAGON_LORD instead.
        //  We check here BEFORE the trial starts so we can redirect them
        //  to the Dragon Lord path (Leviathan Spawn Alpha trial) rather
        //  than waste their time fighting an unwinnable-for-the-title boss.
        // ───────────────────────────────────────────────────────────────────
        if (chosen.id === 'DRAGON_GOD') {
            try {
                const DragonGod = require('../models/DragonGod');
                const existing = await DragonGod.getCurrent();
                if (existing) {
                    // The Leviathan is dead. The path is closed.
                    // Find the Dragon Lord class definition so we can show
                    // the player their alternative path.
                    const dragonLord = classSystem.getClassById('DRAGON_LORD');
                    const godName = existing.dragonGodName || economy.getDisplayName(existing.dragonGodJid);
                    let redirectMsg = `┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n`;
                    redirectMsg    += `┃  🌊 *THE LEVIATHAN HAS FALLEN*  🌊 ┃\n`;
                    redirectMsg    += `┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n`;
                    redirectMsg    += `The Leviathan's soul recognized a single champion - *${godName}* - the one true Dragon God. The path has closed forever.\n\n`;
                    redirectMsg    += `Those who seek its power may instead ascend as a *Dragon Lord*, commanding the Leviathan's surviving children.\n\n`;
                    if (dragonLord) {
                        redirectMsg += `🐉 *Dragon Lord* ${dragonLord.icon}\n`;
                        redirectMsg += `_${dragonLord.desc}_\n`;
                        redirectMsg += `\n*Requirements:*\n`;
                        redirectMsg += `• Level ${dragonLord.requirement.level}\n`;
                        redirectMsg += `• ${dragonLord.requirement.questsCompleted} quests completed\n`;
                        redirectMsg += `• ${dragonLord.requirement.dragonsKilled} dragons killed\n`;
                        redirectMsg += `• ${economy.formatCoins(dragonLord.requirement.gold)}\n`;
                        redirectMsg += `• Trial: ${dragonLord.requirement.trialBoss.replace(/_/g, ' ')}\n\n`;
                        redirectMsg += `Use \`${getPrefix()} evolve\` and pick the Dragon Lord path to begin your trial.`;
                    } else {
                        redirectMsg += `_Dragon Lord path is being prepared. Try again soon._`;
                    }
                    return sock.sendMessage(chatId, { text: redirectMsg });
                }
                // No existing Dragon God - this player is attempting the
                // FIRST ascension. Let them proceed, but flag it.
                await sock.sendMessage(chatId, {
                    text: `🌊 *FIRST ASCENSION ATTEMPT* 🌊\n\nNo Dragon God has yet been crowned. If you defeat the *Leviathan*, you will become the *one and only* Dragon God - forever. The path will close for all who follow.\n\nThe Leviathan stirs...`
                });
            } catch (e) {
                console.error('[DragonGod] Uniqueness check failed:', e.message);
                // Fail-open is dangerous here - if the DB check errors, we
                // could accidentally let two players race to Dragon God.
                // Fail-closed: block the trial until the check works.
                return sock.sendMessage(chatId, {
                    text: `❌ Could not verify Dragon God uniqueness. Please try again in a moment.\n_Error: ${e.message}_`
                });
            }
        }

        const trialMsg = `⚔️ *CLASS TRIAL INITIATED* ⚔️\n\nTo evolve into a *${chosen.name}*, you must first defeat the **${chosen.requirement.trialBoss.replace('_', ' ')}**!\n\nPrepare yourself... the battle begins in 5 seconds.`;
        await sock.sendMessage(chatId, { text: trialMsg });

        // 💡 FIX: wrap trial kickoff in try/catch. If initAdventure throws
        // (transient state issue, corrupted gameStates entry, downstream
        // startCombat error), the player would otherwise see "CLASS TRIAL
        // INITIATED" then nothing - no error reply, no follow-up. The
        // unhandled promise rejection was silently swallowed by the
        // engine's outer try/catch (engine.js:20355-20366).
        setTimeout(async () => {
            try {
                const result = await guildAdventure.initAdventure(
                    sock,
                    chatId,
                    null, // No Groq required for trials
                    'TRIAL',
                    true, // Always solo
                    null, // No rank needed
                    senderJid,
                    null, // No smartGroqCall
                    {
                        trialBoss: chosen.requirement.trialBoss,
                        targetClass: chosen.id,
                        stoneId: requiredStone,
                        cost: chosen.evolutionCost
                    }
                );
                if (result && result.msg) {
                    await sock.sendMessage(chatId, { text: result.msg });
                }
            } catch (err) {
                console.error('Trial kickoff failed for', senderJid, ':', err.message, err.stack);
                try {
                    await sock.sendMessage(chatId, {
                        text: `❌ *TRIAL FAILED TO START*\n\nSomething went wrong initializing your class trial.\nError: ${err.message || 'unknown'}\n\nYour resources have not been consumed. Please try again or contact an admin.`
                    });
                } catch (e) {}
            }
        }, 5000);
        
        return;
    }

    // === EVOLUTION: PRESERVE SKILLS MODEL (If no trial or trial already won) ===
    // Verify all resource deductions succeed before mutating class - otherwise
    // the user could end up evolved without paying the cost (or losing the
    // stone). Previously the return values of removeItem and removeMoney
    // were ignored, so a race condition or stale inventory could let users
    // evolve for free.
    const stoneRemoved = inventorySystem.removeItem(senderJid, requiredStone, 1);
    if (!stoneRemoved.success) {
        return sock.sendMessage(chatId, {
            text: `❌ Failed to consume ${stoneName} - it may have been used elsewhere. Evolution cancelled.`
        });
    }
    if (chosen.requirement?.item) {
        const itemRemoved = inventorySystem.removeItem(senderJid, chosen.requirement.item, 1);
        if (!itemRemoved.success) {
            // Roll back the stone removal
            await inventorySystem.addItem(senderJid, requiredStone, 1);
            return sock.sendMessage(chatId, {
                text: `❌ Failed to consume required item ${chosen.requirement.item} - evolution cancelled.`
            });
        }
    }
    const paid = chosen.evolutionCost > 0
      ? economy.removeCoins(senderJid, chosen.evolutionCost, `Evolved to ${chosen.name}`)
      : true; // 💡 FIX: 17 T2 classes have evolutionCost: 0. removeMoney
              // returns false for amount <= 0, which aborted every free
              // T2 evolution. Skip the call entirely when cost is 0.
    if (!paid) {
        // Roll back the item removals
        await inventorySystem.addItem(senderJid, requiredStone, 1);
        if (chosen.requirement?.item) {
            await inventorySystem.addItem(senderJid, chosen.requirement.item, 1);
        }
        return sock.sendMessage(chatId, {
            text: `❌ Failed to deduct ${economy.formatCoins(chosen.evolutionCost)} - your coins may have changed. Evolution cancelled.`
        });
    }
    
    const oldClassName = currentClass?.name || 'Unknown';

    // Calculate HP ratio before changing class to scale it properly
    const oldMaxHp = progression.getBaseStats(senderJid, user.class).hp;
    const currentHp = user.stats?.hp || oldMaxHp;
    const ratio = Math.min(1, currentHp / oldMaxHp);

    user.class = chosen.id;

    // 💡 BUG FIX: Update actual User base stats in the database
    // Ensure the user stats object exists
    if (!user.stats) user.stats = { hp: 100, maxHp: 100, level: 1, xp: 0 };
    
    // Re-initialize base stats to the new class's defaults
    // (Progression.getBaseStats will combine these with level scaling)
    Object.assign(user.stats, chosen.stats);

    // Scale current and max HP based on level growth
    const newMaxHp = progression.getBaseStats(senderJid, chosen.id).hp;
    user.stats.hp = Math.round(newMaxHp * ratio);
    user.stats.maxHp = newMaxHp;

    // PRESERVE SKILLS: Do not wipe user.skills
    if (!user.skills) user.skills = {};
    
    // Initialize skill points if undefined/null
    skillTree.ensureSkillPointsInitialized(user, user.class, level);
    
    // Grant Bonus Points for Evolution Tier
    const bonusPoints = nextTier === 'ASCENDED' ? 10 : 5;
    user.skillPoints = (user.skillPoints || 0) + bonusPoints;
    
    user.evolvedAt = level;
    if (!user.evolutionHistory) user.evolutionHistory = [];
    user.evolutionHistory.push({ from: oldClassName, to: chosen.name, level, timestamp: Date.now() });
    
    economy.saveUser(senderJid);

    const statEmojis = { hp: '❤️', atk: '⚔️', def: '🛡️', mag: '🔮', spd: '💨', luck: '🍀', crit: '💥' };

    let successMsg = `┏━━━━━━━━━━━━━━━━━━━━━━━┓\n`;
    successMsg += `┃   ✨ *EVOLUTION COMPLETE!*\n`;
    successMsg += `┗━━━━━━━━━━━━━━━━━━━━━━━┛\n\n`;
    successMsg += `*${oldClassName}* ──▶ *${chosen.name}* ${chosen.icon}\n\n`;
    
    successMsg += `📊 *New Base Stats:*\n`;
    Object.entries(chosen.stats).forEach(([stat, val]) => {
        successMsg += `${statEmojis[stat] || '•'} ${stat.toUpperCase()}: ${val}\n`;
    });
    
    successMsg += `\n✅ *Skills Preserved!*\n`;
    successMsg += `🎁 *Tier Bonus:* +${bonusPoints} Skill Points\n`;
    successMsg += `📊 *Total Points Available:* ${user.skillPoints}\n\n`;
    
    if (chosen.passive) {
        successMsg += `⚡ *New Passive - ${chosen.passive.name}:*\n`;
        successMsg += `_${chosen.passive.desc}_\n\n`;
    }
    
    successMsg += `🌳 \`${getPrefix()} skill tree\` to continue your path!`;

    // 🎴 2026-09-12: TRIAL portrait card (kind=TRIAL) - same lamoot assets,
    // portrait orientation ("same assets but a different orientation").
    // Non-fatal - text fallback below.
    try {
        const goService = require('../utils/goImageService');
        if (await goService.isHealthy()) {
            const evolveBuf = await goService.generatePortraitCard({
                kind: 'TRIAL',
                // 🧩 SPRITE CONSISTENCY 2026-09-17: show the NEW class sprite.
                playerClass: String((chosen && chosen.id) || '').toUpperCase(),
                playerIndex: Math.max(0, Math.floor(Number(user && user.spriteIndex) || 0)),
                nickname: economy.getDisplayName(senderJid),
                caption: 'proven in the crucible of trial',
                sealText: String(nextTier || 'E').slice(0, 3),
                ledger: [
                    { label: 'Was', value: oldClassName },
                    { label: 'Now', value: chosen.name },
                    { label: 'Tier', value: nextTier || 'EVOLVED' },
                ],
                players: [
                    { name: 'Skill Points', xp: `+${bonusPoints}`, zeni: '' },
                    ...(user?.adventurerRank
                        ? [{ name: 'Guild Rank', xp: user.adventurerRank, zeni: '' }]
                        : []),
                ],
            });
            if (evolveBuf) {
                return sock.sendMessage(chatId, {
                    image: evolveBuf,
                    caption: successMsg,
                    mimetype: 'image/jpeg',
                });
            }
        }
    } catch (cardErr) {
        console.error('[Evolve] Portrait trial card failed (non-fatal):', cardErr.message);
    }

    return sock.sendMessage(chatId, { text: successMsg });
}

async function renderSocketBoard(payload) {
    return _abilityCards().renderRuneSocketsCard(payload);
}

module.exports = {
    displaySkillTree,
    upgradeSkill,
    resetSkills,
    viewAbilities,
    handleAbilitiesPageReply,
    learnSkill,
    handleEvolve,
    sendAbilityInspection,
    getSocketBoardData,
    renderSocketBoard,
};
