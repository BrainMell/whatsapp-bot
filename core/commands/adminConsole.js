// ═══════════════════════════════════════════════════════════════════════════
// 🎛️ GM ADMIN CONSOLE - RPG Moderation Toolkit
// ═══════════════════════════════════════════════════════════════════════════
// Two distinct features:
//
// 1. MAIN-ACCOUNT CLASS SWITCH (.g modclass <name>)
//    Lightweight - lets RPG Mods switch their own class freely for testing.
//    Everything else about their character stays the same.
//
// 2. ADMIN ACCOUNT (.g admin <subcommand>)
//    Full GM console for moderating players and testing content.
//    Direct actions on any player's account + sandbox tools.
//
// Permission gate: isOwner || isGlobalMod || isRpgMod
// ═══════════════════════════════════════════════════════════════════════════

const { randomUUID } = require('crypto');
const { generateWAMessageFromContent } = require('@whiskeysockets/baileys');
const { handleProtoLab } = require('./protoLab');
const economy = require('../rpg/systems/economy/economy');
const progression = require('../rpg/systems/characters/progression');
const classSystem = require('../rpg/systems/characters/classSystem');
const inventorySystem = require('../rpg/systems/inventory/inventorySystem');
const lootSystem = require('../rpg/systems/inventory/lootSystem');
const skillTree = require('../rpg/systems/characters/skillTree');
const summonCards = require('../rpg/systems/summonCards');
const passiveCardsLib = require('../rpg/systems/passiveCards');
const passiveCards = passiveCardsLib.createPassiveCardSystem(require('../rpg/systems/economy/economy'));

// ─── HELPER: resolve class by name or ID ───────────────────────────────────
function resolveClass(query) {
    if (!query) return null;
    const q = query.toUpperCase().trim();
    // Direct ID match
    const direct = classSystem.getClassById(q);
    if (direct) return direct;
    // Name match (case-insensitive)
    const all = classSystem.getAllClasses();
    for (const [id, cls] of Object.entries(all)) {
        if (cls.name.toUpperCase() === q || cls.name.toUpperCase().includes(q)) {
            return cls;
        }
    }
    return null;
}

// Shared skill-tree unlocker for mod class switches and sandbox tools.
function unlockClassSkills(classId, existingSkills) {
    const allTrees = skillTree.SKILL_TREES || {};
    const wanted = String(classId || '').toLowerCase();
    const found = Object.entries(allTrees).find(([key, value]) =>
        String(key).toLowerCase() === wanted || String(value?.id || '').toLowerCase() === wanted
    );
    const skills = existingSkills instanceof Map
        ? Object.fromEntries(existingSkills.entries())
        : { ...(existingSkills || {}) };
    let count = 0;
    for (const tree of Object.values(found?.[1]?.trees || {})) {
        for (const [skillId, skill] of Object.entries(tree?.skills || {})) {
            skills[skillId] = Math.max(1, Number(skill?.maxLevel) || 1);
            count++;
        }
    }
    return { skills, count };
}
// ─── HELPER: resolve skill by name or ID ───────────────────────────────────
function resolveSkill(query) {
    if (!query) return null;
    const q = query.toLowerCase().trim();
    const SK = skillTree.SKILL_TREES || skillTree;
    for (const [classId, tree] of Object.entries(SK)) {
        if (!tree.trees) continue;
        for (const [treeName, treeData] of Object.entries(tree.trees)) {
            if (!treeData.skills) continue;
            for (const [skillId, skill] of Object.entries(treeData.skills)) {
                if (skillId === q || (skill.name && skill.name.toLowerCase() === q)) {
                    return { ...skill, id: skillId, classId };
                }
            }
        }
    }
    return null;
}

// ─── HELPER: resolve item by name or ID ────────────────────────────────────
function resolveItem(query) {
    if (!query) return null;
    const q = query.toLowerCase().replace(/_/g, ' ').trim();
    // Try direct ID
    const direct = lootSystem.getItemInfo(query);
    if (direct && direct.name) return { id: query, ...direct };
    // Search by name
    const ITEM_DB = lootSystem.ITEM_DATABASE || {};
    for (const [id, item] of Object.entries(ITEM_DB)) {
        if (item.name && item.name.toLowerCase().replace(/_/g, ' ') === q) {
            return { id, ...item };
        }
    }
    // Partial match
    for (const [id, item] of Object.entries(ITEM_DB)) {
        if (item.name && item.name.toLowerCase().includes(q)) {
            return { id, ...item };
        }
    }
    return null;
}

// ─── HELPER: resolve player JID from mention/reply/self ───────────────────
// 💡 FIX: WhatsApp doesn't let you @mention yourself. So if no mention is
// provided, we check:
//   1. Is there a replied message? Use the sender of that message.
//   2. No reply? Default to the mod running the command (self-target).
// This means:
//   .g admin setlevel 50            → targets yourself (senderJid)
//   .g admin setlevel 50 (replying) → targets the replied message's sender
//   .g admin setlevel @friend 50    → targets @friend
function resolveTargetJid(getMentionOrReply, m, senderJid) {
    // 1. Try @mention first
    let target = getMentionOrReply(m);
    if (target) return target;

    // 2. Try replied message's sender
    const quotedCtx = m?.message?.extendedTextMessage?.contextInfo;
    if (quotedCtx?.participant) {
        const { jidNormalizedUser } = require('@whiskeysockets/baileys');
        return jidNormalizedUser(quotedCtx.participant);
    }

    // 3. Default to self (the mod running the command)
    return senderJid;
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. MAIN-ACCOUNT CLASS SWITCH
// ═══════════════════════════════════════════════════════════════════════════

async function handleModClass(sock, chatId, senderJid, args, BOT_MARKER, prefix) {
    const query = args.join(' ').trim();
    if (!query) {
        const all = classSystem.getAllClasses();
        const classList = Object.values(all).map(c => `${c.icon} ${c.name} (\`${c.id}\`)`).join('\n');
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `🎛️ *MOD CLASS SWITCH*\n\nSwitch your class freely (mod only).\n\nUsage: \`${prefix} modclass <name or ID>\`\nExample: \`${prefix} modclass Warlord\`\n\n*Available Classes:*\n${classList}`
        });
    }

    const targetClass = resolveClass(query);
    if (!targetClass) {
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `❌ Class "${query}" not found. Use \`${prefix} modclass\` (no args) to see all classes.`
        });
    }

    const engine = require('../engine');
    const sandboxJid = engine.getSandboxJid(senderJid);
    const isSandbox = !!sandboxJid || String(senderJid || '').startsWith('sandbox_');
    const realJid = isSandbox ? String(senderJid).replace(/^sandbox_/, '') : senderJid;
    const user = economy.getUser(senderJid);
    if (!user) {
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Not registered.' });
    }

    const oldClass = economy.getUserClass(senderJid);
    const oldClassName = oldClass ? `${oldClass.icon} ${oldClass.name}` : 'None';

    // Switch class - bypass all evolution requirements.
    // 💡 FIX 2026-10-03 (owner class-change report): modclass used to grant
    // +20 skill points on EVERY call, so repeated switches farmed infinite
    // points, and it never touched the class_change_ticket flow. Now:
    // - no free skill points (mods have `mod giveskillpoints` for that)
    // - the full max-level unlock only happens the FIRST time a class is
    //   taken (tracked in user.modclassHistory) - re-taking a class keeps
    //   the skills already unlocked
    // - a class_change_ticket in the inventory is consumed if present, so
    //   the item and the mod path share one lifecycle.
    user.class = targetClass.id;
    if (!isSandbox) economy.scheduleSave(senderJid);

    const firstTimeTaking = isSandbox || !(Array.isArray(user.modclassHistory) && user.modclassHistory.includes(targetClass.id));
    if (firstTimeTaking && !isSandbox) {
      if (!Array.isArray(user.modclassHistory)) user.modclassHistory = [];
      user.modclassHistory.push(targetClass.id);
    }
    // Normal-account switches consume a ticket when one is held. Sandbox
    // class changes are testing operations and must remain free.
    let ticketConsumed = false;
    if (!isSandbox) {
    try {
      const inv = inventorySystem.getInventory ? inventorySystem.getInventory(senderJid) : null;
      if (inv && (inv.class_change_ticket || inv.reroll_ticket)) {
        const rm = inventorySystem.removeItem(senderJid, inv.class_change_ticket ? 'class_change_ticket' : 'reroll_ticket', 1);
        ticketConsumed = !!(rm && rm.success);
      }
    } catch (e) { /* non-fatal */ }
    }

    // Normal accounts unlock a class the first time only. In the sandbox,
    // always unlock the selected class at max level, even when re-selecting it.
    let unlockedCount = 0;
    if (firstTimeTaking) {
        const result = unlockClassSkills(targetClass.id, user.skills);
        user.skills = result.skills;
        unlockedCount = result.count;
        if (isSandbox) {
            try {
                const AdminSandbox = require('../models/AdminSandbox');
                await AdminSandbox.patch(realJid, { class: targetClass.id, skills: result.skills });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Class changed, but sandbox skills could not be saved: ${e.message}` });
            }
        } else {
            economy.saveUser(senderJid);
        }
    }

    const unlockLine = isSandbox
        ? `✨ *All ${unlockedCount} class skills unlocked at max level!* (sandbox testing)`
        : firstTimeTaking
            ? `✨ *All ${unlockedCount} class skills unlocked at max level!*`
            : `📚 Skills kept as-is (you already unlocked this class before).`;
    return await sock.sendMessage(chatId, {
        text: BOT_MARKER + `✅ *CLASS SWITCHED (MOD)*\n\n👤 Your character: *${user.nickname}*\n🔄 *${oldClassName}* → ${targetClass.icon} *${targetClass.name}*\n📝 ${targetClass.desc || ''}\n\n${unlockLine}\n${ticketConsumed ? '🎫 Consumed 1 Class Change Ticket from your bag.' : ''}\n\n_No free skill points on class switches - use \`${prefix} mod giveskillpoints\` if needed._`
    });
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. ADMIN CONSOLE - Direct Actions
// ═══════════════════════════════════════════════════════════════════════════

// 💡 TICKET #b4f7bd (2026-09-21): robust numeric parsing for every numeric
// admin command (givezeni, givepoints, setwallet, setlevel, setstat,
// sandbox amounts...). parseInt used to read "1,000" as 1 and "100k" as 100,
// and amounts copy-pasted from WhatsApp linkified text can carry invisible
// Unicode (\u2060 etc.) that made parseInt return NaN - the reported
// "plain numbers like 100/5000 are rejected" behavior.
function parseAdminNumber(raw) {
    if (raw === undefined || raw === null) return NaN;
    let s = String(raw)
        .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\uFEFF]/g, '') // invisibles
        .replace(/[,\s'_]/g, '')                                        // separators
        .toLowerCase();
    let mult = 1;
    if (/\dk$/.test(s)) { mult = 1e3; s = s.replace(/k$/, ''); }
    else if (/\dm$/.test(s)) { mult = 1e6; s = s.replace(/m$/, ''); }
    else if (/\db$/.test(s)) { mult = 1e9; s = s.replace(/b$/, ''); }
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    return Math.floor(parseFloat(s) * mult);
}

async function handleAdmin(sock, chatId, senderJid, args, m, BOT_MARKER, prefix, getMentionOrReply) {
    const sub = args[0]?.toLowerCase();

    // Research-only WhatsApp message-format experiments.
    if (sub === 'proto' || sub === 'protomenu') {
        return handleProtoLab(sock, chatId, senderJid, sub === 'protomenu' ? ['menu'] : args.slice(1), BOT_MARKER);
    }
    // EXPERIMENTAL: HTML-rich mod menu prototype. This uses Meta's
    // undocumented FOAHtmlPrimitiveDemoDONOTUSE response primitive.
    // Keep isolated behind an explicit command until rendering is verified.
    if (sub === 'protomenu') {
        const html = `<!doctype html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
*{box-sizing:border-box} body{margin:0;padding:18px;background:#101014;color:#f5f1f5;font-family:Arial,Helvetica,sans-serif}
.shell{max-width:680px;margin:auto;border:1px solid #44303b;border-radius:18px;overflow:hidden;background:#15131a}
.hero{padding:24px 18px;text-align:center;background:linear-gradient(135deg,#260e19,#111116 68%);border-bottom:1px solid #593040}
.mark{font-size:12px;letter-spacing:4px;color:#e9a7b2}.name{font-size:34px;font-weight:900;letter-spacing:5px;margin:8px 0;color:#fff}.sub{font-size:11px;letter-spacing:2px;color:#c9a4af}.meta{margin-top:16px;font-size:12px;color:#d4c8d0}.meta b{color:#f3c3ce}
.content{padding:18px}.eyebrow{font-size:11px;letter-spacing:2px;color:#e27b91;margin:0 0 12px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.card{padding:13px 11px;border:1px solid #382b38;border-radius:11px;background:#1d1922;min-height:72px}
.card .icon{font-size:19px;margin-bottom:7px}.card strong{display:block;font-size:12px;letter-spacing:.4px}.card span{display:block;margin-top:5px;font-size:10px;line-height:1.4;color:#bcb0bf}
.feature{margin-top:16px;padding:15px;border-radius:12px;background:#25151e;border:1px solid #573043}.feature strong{font-size:12px;color:#f0b0c0}.feature p{margin:7px 0 0;font-size:11px;line-height:1.6;color:#d7cbd6}
.footer{text-align:center;padding:14px;border-top:1px solid #302631;color:#8e8291;font-size:10px;letter-spacing:1px}
@media(max-width:360px){body{padding:8px}.content{padding:12px}.grid{gap:6px}.card{padding:10px 8px}.name{font-size:27px}}
</style>
</head>
<body><main class="shell">
<header class="hero"><div class="mark">♠ THE PHANTOM COMMAND SYSTEM ♠</div><div class="name">JOKER</div><div class="sub">MODERATOR TERMINAL · PROTOTYPE</div><div class="meta"><b>VERSION 5.3.4</b> &nbsp;·&nbsp; BY MELLOW<br><br>PREFIX &nbsp; <b>.j</b></div></header>
<section class="content"><p class="eyebrow">▸ SELECT A DESTINATION</p><div class="grid">
<div class="card"><div class="icon">🧬</div><strong>RPG</strong><span>Character control and progression</span></div>
<div class="card"><div class="icon">🏗️</div><strong>FORGE</strong><span>Classes, skills and enemy tools</span></div>
<div class="card"><div class="icon">⚔️</div><strong>GUILD WAR</strong><span>War state and test skirmishes</span></div>
<div class="card"><div class="icon">🎴</div><strong>CARDS</strong><span>Spawns, tokens and eShop</span></div>
<div class="card"><div class="icon">🧪</div><strong>SANDBOX</strong><span>Test character and godmode</span></div>
<div class="card"><div class="icon">🎯</div><strong>QUIZ</strong><span>Quiz sessions and configuration</span></div>
<div class="card"><div class="icon">🛡️</div><strong>MANAGEMENT</strong><span>Moderator roles and permissions</span></div>
<div class="card"><div class="icon">🧰</div><strong>TESTERS</strong><span>Issues, reports and test controls</span></div>
</div><div class="feature"><strong>✦ QUICK NAVIGATION</strong><p>Use <b>.j mod sandbox on</b> to enter the RPG test sandbox.<br>Use <b>.j mod &lt;category&gt;</b> to open a command category.<br>Use <b>.j mod &lt;command&gt;</b> to inspect a command.</p></div><div class="feature"><strong>⚠ EXPERIMENTAL HTML VIEW</strong><p>This is a visual prototype. The cards are not clickable yet. WhatsApp may render this experimental message differently across clients.</p></div></section><footer class="footer">JOKER · MAKE YOUR NEXT MOVE</footer></main></body></html>`;
        try {
            const waMsg = generateWAMessageFromContent(chatId, {
                botForwardedMessage: {
                    message: {
                        richResponseMessage: {
                            messageType: 1,
                            unifiedResponse: {
                                data: Buffer.from(JSON.stringify({
                                    __typename: 'GenAIUnifiedResponse',
                                    response_id: randomUUID(),
                                    sections: [{
                                        __typename: 'GenAIUnifiedResponseSection',
                                        view_model: {
                                            __typename: 'GenAISingleLayoutViewModel',
                                            primitive: {
                                                __typename: 'FOAHtmlPrimitiveDemoDONOTUSE',
                                                trusted_sources: [],
                                                payload: html
                                            }
                                        }
                                    }]
                                })).toString('base64')
                            },
                            contextInfo: { isForwarded: true, forwardOrigin: 4 }
                        }
                    }
                }
            }, { userJid: senderJid });
            await sock.relayMessage(chatId, waMsg.message, { messageId: waMsg.key.id });
            return waMsg;
        } catch (err) {
            console.error('[mod protomenu] Rich HTML send failed:', err?.stack || err);
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + '⚠️ Rich HTML prototype failed to send on this Baileys build.\n\n' +
                    'The HTML view uses an undocumented WhatsApp primitive. Check the bot logs for the exact error.'
            });
        }
    }


    // 💡 LIVE MESSAGE EDITING: send a message, then edit it in-place as
    // actions complete. Baileys supports this via { edit: messageKey }.
    // Usage: const msgKey = await sendLive("Processing..."); then
    //        await editLive(msgKey, "Done! Result: ...");
    async function sendLive(text) {
        const sent = await sock.sendMessage(chatId, { text: BOT_MARKER + text });
        return sent?.key || null;
    }
    async function editLive(key, text) {
        if (!key) return;
        try {
            await sock.sendMessage(chatId, { text: BOT_MARKER + text, edit: key });
        } catch (e) {
            // Edit failed (old message, permissions, etc.) - send new message
            try { await sock.sendMessage(chatId, { text: BOT_MARKER + text }); } catch (e2) {}
        }
    }

    // 💡 HELPER: parse admin args. When there's an @mention, it's the first
    // arg. When there's no mention (self-target), the first arg IS the value.
    // 💡 NUMERIC-ARG FIX 2026-09-20 (owner: commands only work when the number
    // is clickable like a contact): the old filter SILENTLY DROPPED every
    // 10+ digit argument, which broke real use in both directions:
    //   • ".j admin givezeni 251453323092189 200" (bare number = target):
    //     the number was swallowed, remaining=[200], and the command paid
    //     the MOD 200 - only a clickable @mention ever reached the player.
    //   • Large legitimate values ("setwallet 10000000000") were eaten and
    //     the command answered with its usage line.
    // New contract:
    //   - @mention or reply -> target (unchanged).
    //   - FIRST arg phone/JID-like AND more args follow -> TARGET attempt:
    //     resolve through economy (LID/phone variants included). Found ->
    //     that player; not found -> CLEAR error (never a silent self-give,
    //     never a trillion-Zeni amount).
    //   - A number in ANY OTHER position is a plain VALUE and is NEVER
    //     stripped: "givezeni 1234567890" = self +1,234,567,890.
    // Returns null (after sending the error) on an unresolvable target.
    async function parseAdminArgs(getMentionOrReply, m, senderJid, args) {
        const hasExplicitCtx = !!getMentionOrReply(m) ||
            !!m?.message?.extendedTextMessage?.contextInfo?.participant;
        const target = resolveTargetJid(getMentionOrReply, m, senderJid);
        const rest = args.slice();

        const PHONE_LIKE = /^\+?\d{9,20}$/;     // bare phone / LID number
        const JID_LIKE = /^\+?\d{9,20}@.+$/;    // full JID typed by hand

        if (!hasExplicitCtx && rest.length >= 2) {
            const first = rest[0];
            if (PHONE_LIKE.test(first) || JID_LIKE.test(first)) {
                const resolved = resolveNumberTarget(first);
                if (resolved) {
                    rest.shift();
                    const remaining = rest.filter((a) => !a.includes('@'));
                    return { target: resolved, remaining, isSelfTarget: false };
                }
                // They clearly meant to target that number - fail LOUDLY
                // instead of silently paying/gifting themselves.
                await sock.sendMessage(chatId, {
                    text: BOT_MARKER +
                        `❌ No registered player found for *${first}*.` +
                        `\nUse an @mention, reply to one of their messages, or drop the number to target yourself.`
                });
                return null;
            }
        }

        // Strip leftover mention tokens (@...) - keep every bare number.
        const remaining = rest.filter((a) => !a.includes('@'));
        const isSelfTarget = target === senderJid && !hasExplicitCtx;
        return { target, remaining, isSelfTarget };
    }

    // Resolve a bare phone/LID number to a registered player account.
    // economy.getUser resolves LID↔phone variants internally, so probing
    // both domain spellings is enough to find the canonical account.
    function resolveNumberTarget(raw) {
        const digits = String(raw).replace(/^\+/, '').split('@')[0].split(':')[0];
        if (!/^\d{9,20}$/.test(digits)) return null;
        for (const candidate of [`${digits}@s.whatsapp.net`, `${digits}@lid`]) {
            try {
                const u = economy.getUser(candidate);
                if (u) return candidate;
            } catch (e) { /* try next variant */ }
        }
        return null;
    }

    // No subcommand - show detailed help
    if (!sub || sub === 'help') {
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `🎛️ *MOD CONSOLE - FULL GUIDE*\n\n` +
                `_Mod-only RPG moderation toolkit. Runs as \`.j mod <command>\` (or the \`.j sandbox <sub>\` alias). RPG Mods, Global Mods, and Owner only._\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `🎯 *HOW TO TARGET PLAYERS*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `All commands accept a target. 3 ways to specify:\n` +
                `1️⃣ **@mention** - tag the player: \`${prefix} mod setlevel @friend 50\`\n` +
                `2️⃣ **Reply** - reply to their message: \`${prefix} mod setlevel 50\`\n` +
                `3️⃣ **Self** - no mention/reply = targets YOU: \`${prefix} mod setlevel 50\`\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `👤 *PLAYER MANAGEMENT*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `• \`${prefix} mod setlevel <@user> <1-100>\`\n` +
                `  Sets level directly. Recalculates XP + grants stat points.\n` +
                `  Example: \`${prefix} mod setlevel 75\` (sets YOUR level to 75)\n\n` +
                `• \`${prefix} mod setstat <@user> <stat> <value>\`\n` +
                `  Sets an individual stat (hp, atk, def, mag, spd, luck, crit).\n` +
                `  Example: \`${prefix} mod setstat @friend hp 5000\`\n\n` +
                `• \`${prefix} mod setwallet <@user> <amount>\`\n` +
                `  Sets wallet balance directly (overwrites current).\n` +
                `  Example: \`${prefix} mod setwallet 1000000\`\n\n` +
                `• \`${prefix} mod giveitem <@user> <item_name> [qty]\`\n` +
                `  Gives items by name (resolves automatically). Default qty = 1.\n` +
                `  Example: \`${prefix} mod giveitem @friend legendary_enhancement_stone 10\`\n\n` +
                `• \`${prefix} mod takeitem <@user> <item_name> [qty]\`\n` +
                `  Removes items from inventory.\n\n` +
                `• \`${prefix} mod giveskill <@user> <skill_name> [level]\`\n` +
                `  Grants any skill regardless of class/level requirements.\n` +
                `  Example: \`${prefix} mod giveskill @friend meteor 3\`\n\n` +
                `• \`${prefix} mod revokeskill <@user> <skill_name>\`\n` +
                `  Removes a skill from the player.\n\n` +
                `• \`${prefix} mod resetplayer <@user>\`\n` +
                `  ☠️ FULL LIFE RESET: wipes level/rank/class/skills/items/Zeni/\n` +
                `  quests/history + AWAKEN status (Core, soul passive, summons,\n` +
                `  relics) back to fresh-player defaults — must re-run .j awaken.\n` +
                `  Keeps cards, runes, identity, social memory, guild, homestead.\n\n` +
                `• \`${prefix} mod forceevolve <@user> <class_name>\`\n` +
                `  Force-evolves to any class, bypassing all requirements.\n` +
                `  Example: \`${prefix} mod forceevolve @friend Warlord\`\n\n` +
                `• \`${prefix} mod givepoints <@user> <amount>\`\n` +
                `  Grants STAT points (for HP/ATK/DEF allocation).\n\n` +
                `• \`${prefix} mod setskillpoints <@user> <amount>\`\n` +
                `  Sets RPG SKILL points directly (for ability tree).\n\n` +
                `• \`${prefix} mod giveskillpoints <@user> <amount>\`\n` +
                `  Adds RPG SKILL points (does NOT overwrite).\n\n` +
                `• \`${prefix} mod fightenemy <bossId|name>\`\n` +
                `  Fight any boss for testing. Use \`mod enemy list\` to find IDs.\n\n` +
                `• \`${prefix} mod giverune <@user> <rune>\`\n` +
                `  Grant an Abyss rune (partial names OK).\n\n` +
                `• \`${prefix} mod vfx [class|all] [level]\`\n` +
                `  Preview class ultimate animations (aliases: ultpreview, vfxtest).\n\n` +
                `• \`${prefix} mod givezeni <@user> <amount>\`\n` +
                `  Adds Zeni to wallet (does NOT overwrite - adds to existing).\n\n` +
                `• \`${prefix} mod givecoin <@user> <amount>\`\n` +
                `  Adds RPG coins to the purse. Amount like 2g 5s 3b or plain bronze (1s = 100b, 1g = 10,000b).\n\n` +
                `• \`${prefix} mod setcoins <@user> <amount>\`\n` +
                `  Sets the purse to an exact amount (0 empties it).\n\n` +
                `• \`${prefix} mod setrank <@user> <F|E|D|C|B|A|S|SS|SSS|GOD>\`\n` +
                `  Sets adventurer rank directly.\n\n` +
                `• \`${prefix} mod unstick <@user>\`\n` +
                `  Clears stuck combat state (pendingActions, combatProcessing).\n` +
                `  Use when someone is locked out of combat.\n\n` +
                `• \`${prefix} mod inspect <@user>\`\n` +
                `  Full character inspection: stats, equipment, skills, wallet, rank.\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `🔧 *CONTENT TOOLS*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `• \`${prefix} mod createskill\`\n` +
                `  Sends a fill-in-the-blank template. Reply to it with the filled\n` +
                `  version to create a real skill in the skill tree.\n\n` +
                `• \`${prefix} mod createclass\`\n` +
                `  Same template pattern for creating a new class.\n\n` +
                `• \`${prefix} mod disableskill <skill_name>\`\n` +
                `  Disables a skill (players can't learn it, equipped ones no-op).\n\n` +
                `• \`${prefix} mod enableskill <skill_name>\`\n` +
                `  Re-enables a disabled skill.\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `👹 *ENEMY EDITOR (NEW)*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `• \`${prefix} mod enemy list\`\n` +
                `  Lists all bosses with HP/ATK/DEF/XP/Gold.\n\n` +
                `• \`${prefix} mod enemy info <bossId>\`\n` +
                `  Full stat block for one boss. Use list to find IDs.\n\n` +
                `• \`${prefix} mod enemy setstat <bossId> <stat> <value>\`\n` +
                `  Edit any stat (hp/atk/def/mag/spd/luck/crit). Applies immediately.\n\n` +
                `• \`${prefix} mod enemy sethp|setatk|setdef <bossId> <value>\`\n` +
                `  Shortcuts for the most-edited stats.\n\n` +
                `• \`${prefix} mod enemy setxp <bossId> <value>\`\n` +
                `  Set XP reward.\n\n` +
                `• \`${prefix} mod enemy setgold <bossId> <min> <max>\`\n` +
                `  Set gold reward range.\n\n` +
                `• \`${prefix} mod enemy reset\`\n` +
                `  Discards all runtime edits, reloads from source.\n\n` +
                `_Edits are in-memory only - a restart reverts them. For permanent changes, edit classEncounters.js._\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `⚡ *ENEMY SKILL EDITOR (NEW)*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `• \`${prefix} mod enemyskills [archetype]\`\n` +
                `  Lists all 63 monster skills across 12 archetypes with IDs.\n\n` +
                `• \`${prefix} mod enemyskill info <archetype> <skillId>\`\n` +
                `  Full skill details (cost, level req, type, chain).\n\n` +
                `• \`${prefix} mod enemyskill setcost <arch> <skillId> <value>\`\n` +
                `  Edit skill mana cost.\n\n` +
                `• \`${prefix} mod enemyskill setlevel <arch> <skillId> <level>\`\n` +
                `  Edit skill level requirement.\n\n` +
                `• \`${prefix} mod enemyskill setname <arch> <skillId> <name>\`\n` +
                `  Edit skill display name.\n\n` +
                `• \`${prefix} mod enemyskill reset\`\n` +
                `  Reload all monster skills from source.\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `🧪 *SANDBOX MODE (FULL RPG TESTING)*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `Fully stacked test character - Lv100, GOD rank, 1B Zeni, all trials done.\n` +
                `When ON, ALL your commands use the sandbox account. Your real account is safe.\n\n` +
                `*CORE:*\n` +
                `• \`${prefix} mod sandbox on\` - activate (swap to sandbox character)\n` +
                `• \`${prefix} mod sandbox off\` - deactivate (save + restore real account)\n` +
                `• \`${prefix} mod sandbox\` - show status (active/inactive + stats)\n` +
                `• \`${prefix} mod sandbox save\` - save sandbox data without turning off\n` +
                `• \`${prefix} mod sandbox reset\` - wipe to fresh stacked state\n\n` +
                `*COMBAT:*\n` +
                `• \`${prefix} mod godmode on/off\` - 99999 dmg per hit, 0 dmg taken\n` +
                `• \`${prefix} mod sandbox fightboss <bossId>\` - fight any boss\n\n` +
                `*CLASS & SKILLS:*\n` +
                `• \`${prefix} mod sandbox evolve <class>\` - switch to ANY class + unlock all skills\n` +
                `• \`${prefix} mod sandbox giveskillsall\` - unlock ALL skills from ALL classes\n` +
                `• \`${prefix} mod sandbox giveskill <skill> [level]\` - grant a specific skill\n\n` +
                `*STATS:*\n` +
                `• \`${prefix} mod sandbox maxstats\` - set all stats to 99999/9999\n` +
                `• \`${prefix} mod sandbox setlevel <1-100>\`\n` +
                `• \`${prefix} mod sandbox setrank <F-SSS|GOD>\`\n` +
                `• \`${prefix} mod sandbox setstat <stat> <value>\`\n\n` +
                `*ECONOMY:*\n` +
                `• \`${prefix} mod sandbox setwallet <amount>\`\n` +
                `• \`${prefix} mod sandbox givezeni <amount>\`\n\n` +
                `*INVENTORY:*\n` +
                `• \`${prefix} mod sandbox giveall\` - grant 99× all stones, keys + every equipment\n` +
                `• \`${prefix} mod sandbox giveitem <item> [qty]\`\n` +
                `• \`${prefix} mod sandbox clearinv\` - clear sandbox inventory\n` +
                `• \`${prefix} mod sandbox unequipall\` - unequip all equipment\n` +
                `• \`${prefix} mod sandbox setclass <name>\`\n\n` +
                `_Auto-saves after every command. Data persists in separate DB collection._\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `🎭 *MAIN-ACCOUNT CLASS SWITCH*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `• \`${prefix} modclass <class_name>\`\n` +
                `  Switches YOUR class freely (bypasses evolution requirements).\n` +
                `  All other stats/items/progress unchanged.\n` +
                `  Example: \`${prefix} modclass Archmage\`\n` +
                `  Use \`${prefix} modclass\` (no args) to see all available classes.\n\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `🧑‍💼 *STAFF & TESTERS (standalone, not under mod)*\n` +
                `━━━━━━━━━━━━━━━━━━━\n` +
                `• \`${prefix} addgtester @user\` / \`${prefix} delgtester @user\` / \`${prefix} listtesters\`\n` +
                `• \`${prefix} addrpgmod @user\` / \`${prefix} delrpgmod @user\` / \`${prefix} listmods\` (owner manages rosters)\n` +
                `• \`${prefix} testmode on|off|status\` / \`${prefix} testgc add|remove|list\`\n` +
                `• \`${prefix} bug <text>\` / \`${prefix} issues\` / \`${prefix} organizeissues\` / \`${prefix} editissue\` / \`${prefix} deleteissue\` / \`${prefix} clearissues\`\n` +
                `• \`${prefix} networth @user\`, \`${prefix} setmarketprice <tier> <amount>\`, \`${prefix} questcap [n]\`\n\n` +
                `🔎 Lost? \`${prefix} mod find <word>\` searches every mod command. Category list: \`${prefix} mod\`.\n\n` +
                `_Non-mods cannot use any of these commands._`
        });
    }

    // ── SET LEVEL ──────────────────────────────────────────────────────────
    if (sub === 'setlevel') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const level = parseAdminNumber(remaining[0]);
        if (!level || level < 1 || level > 100) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod setlevel <@user> <1-100>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldLevel = progression.getLevel(target);
        const xpForLevel = progression.getXPForLevel(level);
        user.progression = user.progression || {};
        user.progression.level = level;
        user.progression.xp = xpForLevel;
        // 💡 TICKET #b4f78f (2026-09-21): the grant rate was 2/level while the
        // normal level-up path awards 5/level + milestone bonuses - setlevel
        // silently UNDER-granted stat points vs the same levels earned through
        // play. Use the exact same formula (single source of truth in
        // progression.getStatPointsForRange).
        const __statPtsDelta = progression.getStatPointsForRange(oldLevel, level);
        if (level < oldLevel) {
            // 2026-11-01 owner report: Lv100 -> setlevel 1 left 200 unspent points (and any
            // allocated stats) on a level-1 character. Lowering the level now re-bases the
            // stat ledger to exactly what the new level is entitled to.
            user.progression.allocatedStats = { hp: 0, atk: 0, def: 0, mag: 0, spd: 0, luck: 0, crit: 0 };
            user.progression.allocatedStatPoints = { hp: 0, atk: 0, def: 0, mag: 0, spd: 0, luck: 0, crit: 0 };
            user.progression.statPoints = progression.getStatPointsForRange(1, level);
        } else {
            user.progression.statPoints = (user.progression.statPoints || 0) + __statPtsDelta;
        }
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *LEVEL SET*\n\n👤 @${economy.getDisplayName(target)}\n📊 Level: ${oldLevel} → *${level}*\n⚡ XP set to ${xpForLevel.toLocaleString()}\n💎 +${__statPtsDelta} stat points granted (5/level + milestones)`,
            mentions: [target]
        });
    }

    // ── SET STAT ───────────────────────────────────────────────────────────
    if (sub === 'setstat') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const statName = (remaining[0] || '').toLowerCase();
        const value = parseAdminNumber(remaining[1]);
        const validStats = ['hp', 'atk', 'def', 'mag', 'spd', 'luck', 'crit'];
        if (!target || !validStats.includes(statName) || isNaN(value)) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod setstat <@user> <hp|atk|def|mag|spd|luck|crit> <value>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        user.progression = user.progression || {};
        user.progression.allocatedStats = user.progression.allocatedStats || {};
        const oldValue = user.progression.allocatedStats[statName] || 0;
        user.progression.allocatedStats[statName] = value;
        // 💡 TICKET #b4f78f (2026-09-21): allocatedStatPoints is the refund
        // LEDGER that resetStats/.j respec read - setstat used to write
        // allocatedStats ONLY, so a later respec refunded the wrong number of
        // points for the stat the admin touched. Keep the ledger in sync with
        // the tier-1 equivalent (conservative: never refunds more than the
        // base conversion rate implies).
        user.progression.allocatedStatPoints = user.progression.allocatedStatPoints || {};
        const __baseVals = { hp: 15, atk: 3, def: 2, mag: 3, spd: 2, luck: 2, crit: 1 };
        user.progression.allocatedStatPoints[statName] = Math.max(0, Math.round(value / (__baseVals[statName] || 3)));
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *STAT SET*\n\n👤 @${economy.getDisplayName(target)}\n📊 ${statName.toUpperCase()}: ${oldValue} → *${value}*`,
            mentions: [target]
        });
    }

    // ── SET WALLET ─────────────────────────────────────────────────────────
    if (sub === 'setwallet') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const amount = parseAdminNumber(remaining[0]);
        if (!target || !Number.isSafeInteger(amount) || amount < 0) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod setwallet <@user> <amount>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldWallet = user.wallet || 0;
        user.wallet = amount;
        economy.ledgerMove(user, 'wallet', amount - oldWallet); // 47-l3
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *WALLET SET*\n\n👤 @${economy.getDisplayName(target)}\n💰 Wallet: ${oldWallet.toLocaleString()} → *${amount.toLocaleString()}*`,
            mentions: [target]
        });
    }

    // ── SMART GIVE (PHASE 7 FIX 2026-08-29) ──────────────────────────────────
    // 🃏 Auto-detects rune type → giverune; otherwise → giveitem.
    // (summon species detection removed with the 2026-11-06 summons overhaul)
    if (sub === 'give' || sub === 'additem') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        if (!target || remaining.length < 1) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod give <@user> <thing> [qty|level|tier]\`\n\nAuto-detects:\n  • Rune type (POWER, EFFICIENCY, FROST_CONVERSION, ...) → gives rune\n  • Otherwise → gives inventory item\n\nExamples:\n  \`${prefix} mod give @user POWER GREATER\` (Power rune, Greater tier)\n  \`${prefix} mod give @user health_potion 5\` (5 health potions)` });
        }
        const query = remaining[0];
        const extra1 = remaining[1] || '';
        const extra2 = remaining[2] || '';

        // Summon cards are owned RPG objects, not inventory items; use the
        // moderator-only grantsummoncard / revokesummoncard commands.

        // 2. Try rune type
        let runeSystem;
        try { runeSystem = require('../rpg/systems/inventory/runeSystem'); } catch (e) {}
        if (runeSystem && runeSystem.RUNE_TYPES[query.toUpperCase()]) {
            let tier = 'NORMAL';
            if (extra1 && runeSystem.RUNE_TIERS[extra1.toUpperCase()]) tier = extra1.toUpperCase();
            try {
                const result = runeSystem.awardRune(target, query.toUpperCase(), tier, 'admin_grant');
                const resolved = await Promise.resolve(result);
                if (!resolved.success) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ ${resolved.message}` });
                }
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `✅ *RUNE GIVEN (via smart give)*\n\n👤 @${economy.getDisplayName(target)}\n🔮 *${query.toUpperCase()}* (${tier})\n🆔 \`${resolved.rune.runeId}\``,
                    mentions: [target]
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to give rune: ${e.message}` });
            }
        }

        // 3. Fall through to inventory item
        const item = resolveItem(query);
        if (!item) {
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `❌ \`${query}\` is not a rune type or inventory item.\n\nUse \`${prefix} rune types\` for rune types.`
            });
        }
        // Block special RPG objects (same as giveitem)
        const SPECIAL_RPG_OBJECTS = new Set([
            'summon_card', 'summon_cards', 'rune', 'runes', 'card', 'cards',
            'class', 'classes', 'skill', 'skills', 'guild', 'guilds'
        ]);
        if (SPECIAL_RPG_OBJECTS.has(item.id.toLowerCase())) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Cannot give \`${item.id}\` - use the dedicated command (forceevolve / giveskill).` });
        }
        // Parse quantity
        let qty = 1;
        const q = parseInt(extra1);
        if (!isNaN(q) && q > 0) qty = q;
        const result = economy.addItem(target, item.id, qty);
        if (!result) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Failed to add item.' });
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *ITEM GIVEN (via smart give)*\n\n👤 @${economy.getDisplayName(target)}\n📦 ${item.icon || '📦'} *${item.name}* ×${qty}\n🆔 \`${item.id}\``,
            mentions: [target]
        });
    }

    // ── GIVE ITEM ──────────────────────────────────────────────────────────
    if (sub === 'giveitem') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const itemName = remaining.join(' ').trim();
        // Try to parse "itemname qty" from the remaining args
        const parts = itemName.split(/\s+/);
        let qty = 1;
        const lastPart = parseInt(parts[parts.length - 1]);
        if (!isNaN(lastPart) && lastPart > 0) {
            qty = lastPart;
            parts.pop();
        }
        const itemQuery = parts.join(' ');
        if (!target || !itemQuery) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod giveitem <@user> <item_name> [qty]\`` });
        }
        const item = resolveItem(itemQuery);
        if (!item) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Item "${itemQuery}" not found. Try the item ID.` });
        }
        // 💡 PHASE 7 2026-08-29: Block "special RPG objects" that aren't inventory items.
        const SPECIAL_RPG_OBJECTS = new Set([
            'summon_card', 'summon_cards', 'rune', 'runes', 'card', 'cards',
            'class', 'classes', 'skill', 'skills', 'guild', 'guilds'
        ]);
        if (SPECIAL_RPG_OBJECTS.has(item.id.toLowerCase())) {
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `❌ Cannot give special RPG object \`${item.id}\` via giveitem.\n\nUse the dedicated command instead:\n  • \`${prefix} mod grantsummoncard <@user> <ifrit|leviathan|shiva>\`\n  • \`${prefix} mod revokesummoncard <@user> <card|all>\`\n  • \`${prefix} mod giverune <@user> <type> [tier]\`\n  • \`${prefix} mod forceevolve <@user> <class>\`\n  • \`${prefix} mod giveskill <@user> <skill> [level]\``
            });
        }
        const result = economy.addItem(target, item.id, qty);
        if (!result) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Failed to add item.' });
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *ITEM GIVEN*\n\n👤 @${economy.getDisplayName(target)}\n📦 ${item.icon || '📦'} *${item.name}* ×${qty}\n🆔 \`${item.id}\``,
            mentions: [target]
        });
    }

    // ── SUMMON CARD GRANT / REVOKE: initial acquisition is moderator-only ──
    if (sub === 'grantsummoncard') {
        const parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!parsed) return;
        const { target, remaining } = parsed;
        if (!target || !remaining[0]) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Usage: ' + prefix + ' mod grantsummoncard <@user> <card|all|list>\nCards: ' + Object.keys(summonCards.CARD_CATALOG).join(', ') });
        if (String(remaining[0]).toLowerCase() === 'list') return await sock.sendMessage(chatId, { text: BOT_MARKER + '🃏 *Cards:* ' + Object.keys(summonCards.CARD_CATALOG).join(', ') });
        if (String(remaining[0]).toLowerCase() === 'all') {
            const got = Object.keys(summonCards.CARD_CATALOG).filter((id) => summonCards.grantCard(target, id, senderJid).success);
            return await sock.sendMessage(chatId, { text: BOT_MARKER + '✅ Granted ' + got.length + ' summon cards to @' + economy.getDisplayName(target) });
        }
        const result = summonCards.grantCard(target, remaining[0], senderJid);
        if (!result.success) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ ' + result.message });
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '✅ *SUMMON CARD GRANTED*\n\n👤 @' + economy.getDisplayName(target) + '\n' + result.card.icon + ' *' + result.card.name + '*\n✦ ' + result.card.abilityName, mentions: [target] });
    }
    if (sub === 'revokesummoncard') {
        const parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!parsed) return;
        const { target, remaining } = parsed;
        if (!target) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Usage: ' + prefix + ' mod revokesummoncard <@user> <card|all>' });
        const result = summonCards.revokeCard(target, remaining[0] || 'all');
        if (!result.success) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ ' + result.message });
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '✅ ' + result.message + '\n👤 @' + economy.getDisplayName(target), mentions: [target] });
    }

    // ── PASSIVE (RELIC) CARD GRANT / REVOKE (moderator-only acquisition, like summon cards) ──
    if (sub === 'grantpassive') {
        const parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!parsed) return;
        const { target, remaining } = parsed;
        const want = String(remaining[0] || '').toLowerCase();
        if (!target || !want) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Usage: ' + prefix + ' mod grantpassive <@user> <card|all|list>' });
        if (want === 'list') return await sock.sendMessage(chatId, { text: BOT_MARKER + '🃏 *Passive cards:* ' + Object.keys(passiveCards.catalog).join(', ') });
        if (want === 'all') {
            const got = Object.keys(passiveCards.catalog).filter((id) => passiveCards.grant(target, id, senderJid).success);
            return await sock.sendMessage(chatId, { text: BOT_MARKER + '✅ Granted ' + got.length + ' passive cards to @' + economy.getDisplayName(target), mentions: [target] });
        }
        const result = passiveCards.grant(target, remaining[0], senderJid);
        if (!result.success) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ ' + result.message });
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '✅ *PASSIVE CARD GRANTED*\n\n👤 @' + economy.getDisplayName(target) + '\n' + result.card.icon + ' *' + result.card.name + '* [' + result.card.rarity + ']', mentions: [target] });
    }
    if (sub === 'revokepassive') {
        const parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!parsed) return;
        const { target, remaining } = parsed;
        if (!target) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Usage: ' + prefix + ' mod revokepassive <@user> <card|all>' });
        const result = passiveCards.revoke(target, remaining[0] || 'all');
        if (!result.success) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ ' + result.message });
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '✅ ' + result.message + '\n👤 @' + economy.getDisplayName(target), mentions: [target] });
    }

    // ── GIVE RUNE (PHASE 7 2026-08-29) ───────────────────────────────────────
    if (sub === 'giverune') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        if (!target || remaining.length < 1) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod giverune <@user> <type> [tier]\`\nExample: \`${prefix} mod giverune @user POWER GREATER\`\n\nTypes: POWER, EFFICIENCY, FOCUS, ENDURANCE, PIERCE, FROST_CONVERSION, WET, STAR, etc.\nTiers: LESSER, NORMAL, GREATER, ABYSSAL (default: NORMAL).` });
        }
        let type = remaining[0].toUpperCase();
        let tier = 'NORMAL';
        if (remaining.length >= 2) tier = remaining[1].toUpperCase();
        const runeSystem = require('../rpg/systems/inventory/runeSystem');
        if (!runeSystem.RUNE_TYPES[type]) {
            const valid = Object.keys(runeSystem.RUNE_TYPES).join(', ');
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Unknown rune type: \`${type}\`\nValid types: ${valid}` });
        }
        if (!runeSystem.RUNE_TIERS[tier]) {
            const valid = Object.keys(runeSystem.RUNE_TIERS).join(', ');
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Unknown rune tier: \`${tier}\`\nValid tiers: ${valid}` });
        }
        try {
            const result = runeSystem.awardRune(target, type, tier, 'admin_grant');
            if (!result.success) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ ${result.message}` });
            }
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `✅ *RUNE GIVEN*\n\n👤 @${economy.getDisplayName(target)}\n🔮 *${type}* (${tier})\n🆔 \`${result.rune.runeId}\`\n\n💡 Recipient can socket with \`${prefix} rune socket ${type} <skillId>\`.`,
                mentions: [target]
            });
        } catch (e) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to give rune: ${e.message}` });
        }
    }

    // ── TAKE ITEM ──────────────────────────────────────────────────────────
    if (sub === 'takeitem') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const itemName = remaining.join(' ').trim();
        const parts = itemName.split(/\s+/);
        let qty = 1;
        const lastPart = parseInt(parts[parts.length - 1]);
        if (!isNaN(lastPart) && lastPart > 0) {
            qty = lastPart;
            parts.pop();
        }
        const itemQuery = parts.join(' ');
        if (!target || !itemQuery) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod takeitem <@user> <item_name> [qty]\`` });
        }
        const item = resolveItem(itemQuery);
        if (!item) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Item "${itemQuery}" not found.` });
        }
        const result = economy.removeItem(target, item.id, qty);
        if (!result) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Failed to remove item (not enough in inventory).' });
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *ITEM REMOVED*\n\n👤 @${economy.getDisplayName(target)}\n📦 ${item.icon || '📦'} *${item.name}* ×${qty}`,
            mentions: [target]
        });
    }

    // ── GIVE SKILL ─────────────────────────────────────────────────────────
    if (sub === 'giveskill') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const skillQuery = remaining.join(' ').trim();
        const parts = skillQuery.split(/\s+/);
        let level = 1;
        const lastPart = parseInt(parts[parts.length - 1]);
        if (!isNaN(lastPart) && lastPart > 0) {
            level = lastPart;
            parts.pop();
        }
        const skillName = parts.join(' ');
        if (!target || !skillName) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod giveskill <@user> <skill_name> [level]\`` });
        }
        const skill = resolveSkill(skillName);
        if (!skill) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill "${skillName}" not found.` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        if (!user.skills) user.skills = {};
        const oldLevel = user.skills[skill.id] || 0;
        user.skills[skill.id] = level;
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *SKILL GRANTED*\n\n👤 @${economy.getDisplayName(target)}\n✨ *${skill.name}* (Lv.${oldLevel || 0} → *${level}*)\n🆔 \`${skill.id}\``,
            mentions: [target]
        });
    }

    // ── REVOKE SKILL ───────────────────────────────────────────────────────
    if (sub === 'revokeskill') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const skillName = remaining.join(' ').trim();
        if (!target || !skillName) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod revokeskill <@user> <skill_name>\`` });
        }
        const skill = resolveSkill(skillName);
        if (!skill) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill "${skillName}" not found.` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        if (!user.skills || !user.skills[skill.id]) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ @${economy.getDisplayName(target)} doesn't have that skill.`, mentions: [target] });
        }
        const oldLevel = user.skills[skill.id];
        delete user.skills[skill.id];
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *SKILL REVOKED*\n\n👤 @${economy.getDisplayName(target)}\n❌ *${skill.name}* (was Lv.${oldLevel})\n🆔 \`${skill.id}\``,
            mentions: [target]
        });
    }

    // ── RESET PLAYER ───────────────────────────────────────────────────────
    if (sub === 'resetplayer') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target } = _parsed;
        if (!target) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod resetplayer <@user>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });

        // 2026-11-06 FULL-LIFE RESET (owner: "we are basically restarting a
        // player's rpg life"). The old behavior only zeroed allocated stats and
        // revoked skills — level, rank, class, wallet, inventory, cards and
        // runes all survived. This rebuilds the user doc from the schema's
        // fresh-player defaults (the exact template a brand-new user gets) and
        // purges every per-player side collection. Identity + social memory +
        // guild membership + homestead survive.
        const _p0 = user.progression || {};
        const _s0 = user.stats || {};
        const _c0 = user.core || {};
        const _aw0 = _c0.awakened ? `Core awakened` : `not awakened`;
        const _before = `Lv${_p0.level ?? _s0.level ?? '?'} · ${user.adventurerRank || '?'} rank · ${user.class || 'no class'} · ${(user.wallet || 0).toLocaleString()} Zeni · ${_s0.kills || 0} kills · ${user.questsWon || 0}W/${user.questsFailed || 0}L quests · ${user.pvpWins || 0}W/${user.pvpLosses || 0}L PvP · ${_aw0}`;

        // 2026-11-06 (owner: "you deleted their cards, that's a no no"):
        // collections are NEVER purged by this command — cards, runes, decks,
        // listings, loans and bounties all survive resets. Only the user doc's
        // RPG-progression fields are rebuilt below.
        // Rebuild the user object from fresh schema defaults, keeping only
        // identity/social. Top-level object identity is preserved (the
        // economy cache Map entry stays valid); nested objects are replaced
        // wholesale. _id/__v are stripped — the stored doc keeps its key.
        const User = require('../models/User');
        const _fresh = new User({
            userId: target,
            phoneHash: user.phoneHash || null,
            nickname: user.nickname || 'Adventurer',
            registered: true, // never lock the target out of econ commands
            membership: user.membership,
            profile: user.profile,
        }).toObject();
        delete _fresh._id;
        delete _fresh.__v;
        Object.assign(user, _fresh);

        // 2026-12-05 (owner: "should now also completely reset a players rpg
        // and awaken status"): the awaken/Core wipe is now EXPLICIT — belt &
        // suspenders over the schema-default rebuild above, so the reset can
        // never depend on mongoose default propagation quirks. Core (seed,
        // awakened flag, affinity, evolution stage, sigils, pending summon
        // offers), the soul-shape passive, starter + evolution summons and the
        // relic loadout all go — the player re-awakens from scratch with
        // `.j awaken` (fresh seed, fresh starter picks).
        user.core = null;
        user.summonCards = [];
        user.passiveCards = [];
        user.passiveLoadout = [];

        economy.saveUser(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `☠️ *FULL LIFE RESET*\n\n👤 @${economy.getDisplayName(target)}\n📊 Before: ${_before}\n🌱 After: Lv1 · F rank · no class · 1,000 Zeni · zero history · not awakened\n\n_Level, rank, class, skills, items, money, quests, history and AWAKEN status (Core, soul passive, summons, relics) are all gone — they re-run ${prefix} awaken from scratch. Cards, runes, identity, social memory, guild and homestead kept._`,
            mentions: [target]
        });
    }

    // ── FORCE EVOLVE ───────────────────────────────────────────────────────
    if (sub === 'forceevolve') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const className = remaining.join(' ').trim();
        if (!target || !className) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod forceevolve <@user> <class_name>\`` });
        }
        const targetClass = resolveClass(className);
        if (!targetClass) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Class "${className}" not found.` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldClass = classSystem.getClassById(user.class);
        const oldName = oldClass ? `${oldClass.icon} ${oldClass.name}` : 'None';
        user.class = targetClass.id;
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *FORCE EVOLVE*\n\n👤 @${economy.getDisplayName(target)}\n🔄 ${oldName} → ${targetClass.icon} *${targetClass.name}*\n📝 ${targetClass.desc || ''}\n\n_All requirements bypassed. Stats/items unchanged._`,
            mentions: [target]
        });
    }

    // ── GIVE STAT POINTS ───────────────────────────────────────────────────
    if (sub === 'givepoints') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const amount = parseAdminNumber(remaining[0]);
        if (!target || !Number.isSafeInteger(amount) || amount <= 0) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod givepoints <@user> <amount>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        user.progression = user.progression || {};
        const oldPoints = user.progression.statPoints || 0;
        user.progression.statPoints = oldPoints + amount;
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *STAT POINTS GRANTED*\n\n👤 @${economy.getDisplayName(target)}\n💎 Stat Points: ${oldPoints} → *${oldPoints + amount}* (+${amount})`,
            mentions: [target]
        });
    }

    // ── GIVE ZENI ──────────────────────────────────────────────────────────
    if (sub === 'givezeni') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const amount = parseAdminNumber(remaining[0]);
        if (!target || !Number.isSafeInteger(amount) || amount <= 0) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod givezeni <@user> <amount>\`\nAmounts accept plain numbers and separators: \`100\`, \`5,000\`, \`5k\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldWallet = user.wallet || 0;
        user.wallet = oldWallet + amount;
        economy.ledgerMove(user, 'wallet', amount); // 47-l3
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *ZENI GRANTED*\n\n👤 @${economy.getDisplayName(target)}\n💰 Wallet: ${oldWallet.toLocaleString()} → *${(oldWallet + amount).toLocaleString()}* (+${amount.toLocaleString()})`,
            mentions: [target]
        });
    }

    // ── GIVE / SET RPG COINS (bronze/silver/gold purse; separate from the Zeni wallet) ──
    if (sub === 'givecoin' || sub === 'givecoins' || sub === 'setcoins') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const isSet = sub === 'setcoins';
        const amount = economy.parseCoins(remaining.join(' '));
        const usage = isSet
            ? `❌ Usage: \`${prefix} mod setcoins <@user> <amount>\`\nAmounts: \`2g 5s 3b\` or a plain bronze number. 1s = 100b, 1g = 10,000b. Use \`0\` to empty the purse.`
            : `❌ Usage: \`${prefix} mod givecoin <@user> <amount>\`\nAmounts: \`2g 5s 3b\` or a plain bronze number. 1s = 100b, 1g = 10,000b.`;
        const zeroSet = isSet && remaining.length === 1 && /^0+$/.test(remaining[0]);
        if (!target || (!zeroSet && (!Number.isSafeInteger(amount) || amount <= 0))) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + usage });
        }
        if (!economy.getUser(target)) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const before = economy.getCoins(target);
        const want = zeroSet ? 0 : amount;
        let ok = true;
        if (isSet) {
            if (want > before) ok = economy.addCoins(target, want - before, 'Mod set coins');
            else if (want < before) ok = economy.removeCoins(target, before - want, 'Mod set coins');
        } else {
            ok = economy.addCoins(target, want, 'Mod give coins');
        }
        if (!ok) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Coin update failed. Nothing was changed.' });
        const after = economy.getCoins(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *COINS ${isSet ? 'SET' : 'GRANTED'}*\n\n👤 @${economy.getDisplayName(target)}\n👝 Purse: ${economy.formatCoins(before)} → *${economy.formatCoins(after)}*`,
            mentions: [target]
        });
    }

    // ── SET RANK ───────────────────────────────────────────────────────────
    if (sub === 'setrank') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const rank = (remaining[0] || '').toUpperCase();
        const validRanks = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'GOD'];
        if (!target || !validRanks.includes(rank)) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod setrank <@user> <F|E|D|C|B|A|S|SS|SSS|GOD>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldRank = user.adventurerRank || 'F';
        user.adventurerRank = rank;
        economy.scheduleSave(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *RANK SET*\n\n👤 @${economy.getDisplayName(target)}\n🏆 Rank: ${oldRank} → *${rank}*`,
            mentions: [target]
        });
    }

    // ── UNSTICK (clear stuck combat state) ─────────────────────────────────
    // ── VFX PREVIEW (owner 2026-10-26: check every class's animated skill + levels instantly) ──
    if (sub === 'vfx' || sub === 'vfxtest' || sub === 'ultpreview') {
        const skillVfx = require('../rpg/systems/combat/skillVfx');
        const ultFx = require('../rpg/systems/combat/ultimateFx');
        const skillTreeData = require('../rpg/systems/characters/skillTree').SKILL_TREES || {};
        const sigs = skillVfx.SIGNATURE_SKILLS;
        const info = (cid) => {
            const entry = sigs[cid]; if (!entry) return null;
            let name = entry.id.replace(/_/g, ' '), max = 3;
            const tree = skillTreeData[cid];
            outer: for (const t of Object.values((tree && tree.trees) || {})) {
                const sk = t.skills && t.skills[entry.id];
                if (sk) { name = sk.name || name; max = Number(sk.maxLevel) || 3; break outer; }
            }
            return { cid, entry, name, max };
        };
        const all = Object.keys(sigs).map(info).filter(Boolean);
        const q = String(args[1] || '').trim();
        if (!q) {
            const lines = all.map((x) => `• *${x.cid}* — ${x.name} (Lv 1-${x.max})`).join('\n');
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `🎞️ *VFX PREVIEW*\n\n${lines}\n\n` +
                `\`${prefix} mod vfx <class>\` — every level of that class's ultimate\n` +
                `\`${prefix} mod vfx <class> <level>\` — one level\n` +
                `\`${prefix} mod vfx all [level]\` — every class (default: max level)\n` +
                `Add \`aoe\` to preview the multi-enemy version (3 enemies), e.g. \`${prefix} mod vfx archmage 3 aoe\`.\n` +
                `_Previews use a test stage (blue = caster, red = target)._` });
        }
        const restArgs = args.slice(2).map((a) => String(a).toLowerCase());
        const aoePrev = restArgs.includes('aoe');
        const lvArg = restArgs.find((a) => /^\d+$/.test(a)) || '';
        let list, levelsFor;
        if (q.toLowerCase() === 'all') {
            list = all;
            levelsFor = (x) => [lvArg && /^\d+$/.test(lvArg) ? Math.min(x.max, Math.max(1, parseInt(lvArg, 10))) : x.max];
        } else {
            const cls = resolveClass(q);
            const x = cls && info(String(cls.id).toUpperCase());
            if (!x) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ No ultimate animation for "${q}". Use \`${prefix} mod vfx\` to list classes.` });
            list = [x];
            levelsFor = (y) => (lvArg && /^\d+$/.test(lvArg)) ? [Math.min(y.max, Math.max(1, parseInt(lvArg, 10)))] : Array.from({ length: y.max }, (_, i) => i + 1);
        }
        const total = list.reduce((n, x) => n + levelsFor(x).length, 0);
        await sock.sendMessage(chatId, { text: BOT_MARKER + `🎞️ Rendering ${total} clip${total === 1 ? '' : 's'}…` });
        let sent = 0;
        for (const x of list) {
            for (const lv of levelsFor(x)) {
                try {
                    const k = x.max <= 1 ? 1 : (lv - 1) / (x.max - 1);
                    const pal = skillVfx.PALETTE[x.cid];
                    const stage = require('../rpg/systems/combat/vfxPreviewStage')(aoePrev ? 3 : 1);
                    const vid = await ultFx.renderUltimateVideo({ classId: x.cid, name: x.name, side: x.entry.side, palette: pal, skillLevel: lv, maxLevel: x.max, intensity: k, layers: stage, casterIndex: 0, targetIndex: 0, focusIndex: 0, targetSide: 'enemy', aoe: aoePrev, targets: [{ index: 0, hp: 800, maxHp: 1000 }] });
                    if (vid && vid.mp4) {
                        await sock.sendMessage(chatId, { video: vid.mp4, mimetype: 'video/mp4', gifPlayback: true, jpegThumbnail: vid.thumb || undefined, caption: `🎞️ *${x.cid}* — ${x.name}  ·  Lv ${lv}/${x.max}${aoePrev ? '  ·  AoE' : ''}` });
                        sent++;
                    } else {
                        await sock.sendMessage(chatId, { text: BOT_MARKER + `⚠️ ${x.cid} Lv${lv}: render returned nothing.` });
                    }
                } catch (e) {
                    await sock.sendMessage(chatId, { text: BOT_MARKER + `⚠️ ${x.cid} Lv${lv}: ${e.message}` });
                }
            }
        }
        return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ Sent ${sent}/${total} clips.` });
    }

    if (sub === 'unstick') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target } = _parsed;
        if (!target) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod unstick <@user>\`` });
        }
        const guildAdventure = require('../rpg/systems/adventures/guildAdventure');
        const chatIdState = chatId;
        const soloKey = `${chatIdState}_${target}`;
        let cleared = 0;
        // Clear solo state
        if (guildAdventure.getGameState(soloKey)) {
            const state = guildAdventure.getGameState(soloKey);
            state.inCombat = false;
            state.active = false;
            state.combatProcessing = false;
            if (state.pendingActions) delete state.pendingActions[target];
            cleared++;
        }
        // Clear group state
        if (guildAdventure.getGameState(chatIdState)) {
            const state = guildAdventure.getGameState(chatIdState);
            if (state.pendingActions) delete state.pendingActions[target];
            state.combatProcessing = false;
            cleared++;
        }
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *UNSTUCK*\n\n👤 @${economy.getDisplayName(target)}\n🧹 Cleared ${cleared} combat state(s)\n_pendingActions cleared, combatProcessing reset_`,
            mentions: [target]
        });
    }

    // ── INSPECT (full character inspection) ────────────────────────────────
    if (sub === 'inspect') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target } = _parsed;
        if (!target) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod inspect <@user>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const cls = economy.getUserClass(target);
        const level = progression.getLevel(target);
        const stats = progression.getBaseStats(target, user.class);
        const equipStats = inventorySystem.getEquipmentStats(target);
        const equipment = inventorySystem.getEquipment(target);

        let msg = `🔍 *CHARACTER INSPECTION*\n\n`;
        msg += `👤 *${user.nickname}*\n`;
        msg += `🆔 \`${target}\`\n`;
        msg += `${cls?.icon || '👤'} Class: *${cls?.name || 'None'}* (${cls?.tier || '?'})\n`;
        msg += `📊 Level: *${level}* | Rank: *${user.adventurerRank || 'F'}*\n`;
        msg += `💰 Wallet: ${(user.wallet || 0).toLocaleString()} | Bank: ${(user.bank || 0).toLocaleString()}\n`;
        msg += `💎 Stat Points: ${user.progression?.statPoints || 0}\n\n`;

        msg += `*Base Stats:*\n`;
        msg += `❤️ HP: ${stats.hp} | ⚡ EN: ${stats.maxEnergy}\n`;
        msg += `⚔️ ATK: ${stats.atk} | 🛡️ DEF: ${stats.def}\n`;
        msg += `🔮 MAG: ${stats.mag} | 💨 SPD: ${stats.spd}\n`;
        msg += `🍀 LUCK: ${stats.luck} | 💥 CRIT: ${stats.crit}%\n`;
        msg += `🛡️ Dmg Reduction: ${stats.dmgReduction || 0}% | 💨 Evasion: ${stats.evasion || 0}%\n\n`;

        msg += `*Equipment:*\n`;
        for (const [slot, item] of Object.entries(equipment || {})) {
            if (item) {
                const info = lootSystem.getItemInfo(item.id);
                msg += `${slot}: ${info?.name || item.id} ${item.enhancementLevel ? `(+${item.enhancementLevel})` : ''}\n`;
            }
        }

        msg += `\n*Skills:*\n`;
        if (user.skills && Object.keys(user.skills).length > 0) {
            for (const [skillId, level] of Object.entries(user.skills)) {
                msg += `  • ${skillId} (Lv.${level})\n`;
            }
        } else {
            msg += `  _None_\n`;
        }

        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + msg,
            mentions: [target]
        });
    }

    // ── DISABLE SKILL ──────────────────────────────────────────────────────
    if (sub === 'disableskill') {
        const skillName = args.slice(1).join(' ').trim();
        if (!skillName) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod disableskill <skill_name>\`` });
        }
        const skill = resolveSkill(skillName);
        if (!skill) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill "${skillName}" not found.` });
        }
        // Find and disable in skillTree
        const SK = skillTree.SKILL_TREES || skillTree;
        if (SK[skill.classId]?.trees) {
            for (const treeData of Object.values(SK[skill.classId].trees)) {
                if (treeData.skills?.[skill.id]) {
                    treeData.skills[skill.id].disabled = true;
                    return await sock.sendMessage(chatId, {
                        text: BOT_MARKER + `✅ *SKILL DISABLED*\n\n❌ *${skill.name}* is now disabled.\n_Existing players keep it but it won't fire. New players can't learn it._`
                    });
                }
            }
        }
        return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Could not find skill in tree to disable.` });
    }

    // ── ENABLE SKILL ───────────────────────────────────────────────────────
    if (sub === 'enableskill') {
        const skillName = args.slice(1).join(' ').trim();
        if (!skillName) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enableskill <skill_name>\`` });
        }
        const skill = resolveSkill(skillName);
        if (!skill) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill "${skillName}" not found.` });
        }
        const SK = skillTree.SKILL_TREES || skillTree;
        if (SK[skill.classId]?.trees) {
            for (const treeData of Object.values(SK[skill.classId].trees)) {
                if (treeData.skills?.[skill.id]) {
                    delete treeData.skills[skill.id].disabled;
                    return await sock.sendMessage(chatId, {
                        text: BOT_MARKER + `✅ *SKILL ENABLED*\n\n✨ *${skill.name}* is now active again.`
                    });
                }
            }
        }
        return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Could not find skill in tree.` });
    }

    // ── CREATE SKILL (template) ────────────────────────────────────────────
    if (sub === 'createskill') {
        const template = `📝 *SKILL CREATOR*\n\nReply to this message with the filled-in template:\n\n\`\`\`\nName: <skill name>\nIcon: <emoji>\nClass: <class name or ID>\nTree: <tree name e.g. FIRE>\nTier: <1-4>\nLevelReq: <required level>\nMaxLevel: <1-5>\nCost: <energy cost>\nCooldown: <turns>\nDamageType: <PHYSICAL|MAGICAL|TRUE>\nTargeting: <SINGLE|AOE|AOE_LARGE|ALL_ENEMIES|SELF|TEAM>\nDamageMult: <multiplier e.g. 2.5>\nDescription: <short description>\n\`\`\``;
        return await sock.sendMessage(chatId, { text: BOT_MARKER + template });
    }

    // ── CREATE CLASS (template) ────────────────────────────────────────────
    if (sub === 'createclass') {
        // 💡 TICKET #b4fbef (2026-09-21): Sprite field added - mods can pick
        // the class's sprite at creation time. Values are file names from
        // core/rpgasset/characters (clean/ copies preferred automatically).
        const spriteNames = (() => {
            try {
                const fs = require('fs');
                const path = require('path');
                const dir = path.join(__dirname, '..', 'rpgasset', 'characters');
                const clean = path.join(dir, 'clean');
                const all = new Set();
                for (const d of [dir, clean]) {
                    try { for (const f of fs.readdirSync(d)) if (f.toLowerCase().endsWith('.png')) all.add(f); } catch (e) {}
                }
                return Array.from(all).sort().slice(0, 10).join(', ') + ', ...';
            } catch (e) { return 'e.g. warrior1.png'; }
        })();
        const template = `📝 *CLASS CREATOR*\n\nReply to this message with the filled-in template:\n\n\`\`\`\nName: <class name>\nIcon: <emoji>\nSprite: <sprite file - optional, e.g. ${spriteNames}>\nTier: <STARTER|EVOLVED|ASCENDED>\nRole: <TANK|DPS|MAGE|SUPPORT|HYBRID>\nHP: <base hp>\nATK: <base atk>\nDEF: <base def>\nMAG: <base mag>\nSPD: <base spd>\nLUCK: <base luck>\nCRIT: <base crit>\nDesc: <short description>\nEvolvesFrom: <parent class ID or NONE>\nReqLevel: <level to evolve into this - optional>\nReqQuests: <quests to evolve into this - optional>\nPassiveName: <passive name>\nPassiveEffect: <all_stats|dodge_chance|magic_damage|regen|lifesteal|damage_reduction|scaling_damage|crit_when_low|etc>\nPassiveValue: <number>\n\`\`\`\n\n_Created classes are saved to the database - they survive restarts. The Sprite you pick is used on character sheets; unknown names fall back to the Apprentice art._`;
        return await sock.sendMessage(chatId, { text: BOT_MARKER + template });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // ── ENEMY EDITOR (Item #12 - deeper admin console integration) ─────────
    // ═══════════════════════════════════════════════════════════════════════
    // Lets GMs inspect and edit boss/enemy stats at runtime. Changes apply
    // to the in-memory BOSS_ENCOUNTERS registry (classEncounters.js), so
    // they take effect immediately for all subsequent encounters. They are
    // NOT persisted to MongoDB - a restart reverts them. This is by design:
    // the editor is for live-tuning and testing, not permanent overrides.
    // Permanent changes should go in the source file.
    //
    // Subcommands:
    //   admin enemy list [pool]            - list all bosses (or one pool)
    //   admin enemy info <bossId>          - show full boss stat block
    //   admin enemy setstat <bossId> <stat> <value> - edit one stat
    //   admin enemy sethp <bossId> <value> - shortcut for HP
    //   admin enemy setatk <bossId> <value> - shortcut for ATK
    //   admin enemy setxp <bossId> <value> - set XP reward
    //   admin enemy setgold <bossId> <min> <max> - set gold reward range
    //   admin enemy reset                  - reset all edits (reload from source)
    if (sub === 'enemy') {
        const classEncounters = require('../rpg/systems/combat/classEncounters');
        const enemySub = (args[1] || '').toLowerCase();
        const bossId = args[2]?.toUpperCase();
        const { BOSS_ENCOUNTERS } = classEncounters;

        // ── enemy list [pool] ──
        if (!enemySub || enemySub === 'list') {
            const poolFilter = (args[1] || '').toUpperCase();
            let msg = `👹 *BOSS REGISTRY*\n\n`;
            const pools = Object.keys(BOSS_ENCOUNTERS);
            for (const pool of pools) {
                if (poolFilter && pool !== poolFilter && poolFilter !== 'LIST') continue;
                msg += `━ *${pool}* (${BOSS_ENCOUNTERS[pool].length} bosses) ━\n`;
                for (const boss of BOSS_ENCOUNTERS[pool]) {
                    msg += `  • ${boss.icon} *${boss.name}* - \`${boss.id}\`\n`;
                    msg += `    ❤️ ${boss.stats.hp} | ⚔️ ${boss.stats.atk} | 🛡️ ${boss.stats.def}\n`;
                    msg += `    ⭐ XP ${boss.xpReward} | 💰 ${(boss.goldReward?.[0] || 0)}-${(boss.goldReward?.[1] || 0)}\n`;
                }
                msg += `\n`;
            }
            msg += `_Edit with: \`${prefix} mod enemy setstat <bossId> <stat> <value>\`_\n`;
            msg += `_Reset all edits: \`${prefix} mod enemy reset\`_`;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + msg });
        }

        // ── enemy reset ──
        if (enemySub === 'reset') {
            // Force-reload the module from source
            try {
                delete require.cache[require.resolve('../rpg/classEncounters')];
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ *ENEMY EDITS RESET*\n\nAll boss stats reloaded from source. Runtime edits discarded.` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Reset failed: ${e.message}` });
            }
        }

        // ── enemy info <bossId> ──
        if (enemySub === 'info') {
            if (!bossId) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemy info <bossId>\`` });
            let boss = null;
            for (const pool of Object.values(BOSS_ENCOUNTERS)) {
                const found = pool.find(b => b.id === bossId);
                if (found) { boss = found; break; }
            }
            if (!boss) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Boss \`${bossId}\` not found. Use \`${prefix} mod enemy list\` to see IDs.` });
            let msg = `${boss.icon} *${boss.name}*\n🆔 \`${boss.id}\`\n\n`;
            msg += `📊 *Stats:*\n`;
            for (const [stat, val] of Object.entries(boss.stats)) {
                msg += `  • ${stat.toUpperCase()}: ${val}\n`;
            }
            msg += `\n⭐ XP: ${boss.xpReward}\n`;
            msg += `💰 Gold: ${(boss.goldReward?.[0] || 0)}-${(boss.goldReward?.[1] || 0)}\n`;
            msg += `🎯 Level Range: ${(boss.levelRange?.[0] || '?')}-${(boss.levelRange?.[1] || '?')}\n`;
            if (boss.skills) msg += `⚡ Skills: ${boss.skills.join(', ')}\n`;
            if (boss.phases) msg += `🎭 Phases: ${boss.phases.join(' → ')}\n`;
            msg += `\n_Edit: \`${prefix} mod enemy setstat ${boss.id} <stat> <value>\`_`;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + msg });
        }

        // ── enemy setstat <bossId> <stat> <value> ──
        if (enemySub === 'setstat') {
            const statName = (args[3] || '').toLowerCase();
            const value = parseInt(args[4]);
            if (!bossId || !statName || isNaN(value)) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemy setstat <bossId> <hp|atk|def|mag|spd|luck|crit> <value>\`` });
            }
            let boss = null;
            for (const pool of Object.values(BOSS_ENCOUNTERS)) {
                const found = pool.find(b => b.id === bossId);
                if (found) { boss = found; break; }
            }
            if (!boss) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Boss \`${bossId}\` not found.` });
            const validStats = ['hp', 'atk', 'def', 'mag', 'spd', 'luck', 'crit'];
            if (!validStats.includes(statName)) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Invalid stat. Valid: ${validStats.join(', ')}` });
            }
            const oldValue = boss.stats[statName] || 0;
            boss.stats[statName] = value;
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `✅ *BOSS STAT UPDATED*\n\n${boss.icon} *${boss.name}*\n📊 ${statName.toUpperCase()}: ${oldValue} → *${value}*\n\n_Applies immediately to all new encounters. Use \`${prefix} mod enemy reset\` to revert._`
            });
        }

        // ── enemy sethp <bossId> <value> ── (shortcut)
        if (enemySub === 'sethp' || enemySub === 'setatk' || enemySub === 'setdef') {
            const statMap = { sethp: 'hp', setatk: 'atk', setdef: 'def' };
            const statName = statMap[enemySub];
            const value = parseInt(args[3]);
            if (!bossId || isNaN(value)) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemy ${enemySub} <bossId> <value>\`` });
            }
            let boss = null;
            for (const pool of Object.values(BOSS_ENCOUNTERS)) {
                const found = pool.find(b => b.id === bossId);
                if (found) { boss = found; break; }
            }
            if (!boss) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Boss \`${bossId}\` not found.` });
            const oldValue = boss.stats[statName] || 0;
            boss.stats[statName] = value;
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `✅ ${boss.icon} *${boss.name}*: ${statName.toUpperCase()} ${oldValue} → *${value}*`
            });
        }

        // ── enemy setxp <bossId> <value> ──
        if (enemySub === 'setxp') {
            const value = parseInt(args[3]);
            if (!bossId || isNaN(value)) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemy setxp <bossId> <value>\`` });
            let boss = null;
            for (const pool of Object.values(BOSS_ENCOUNTERS)) {
                const found = pool.find(b => b.id === bossId);
                if (found) { boss = found; break; }
            }
            if (!boss) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Boss \`${bossId}\` not found.` });
            const oldValue = boss.xpReward || 0;
            boss.xpReward = value;
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `✅ ${boss.icon} *${boss.name}*: XP ${oldValue} → *${value}*`
            });
        }

        // ── enemy setgold <bossId> <min> <max> ──
        if (enemySub === 'setgold') {
            const min = parseInt(args[3]);
            const max = parseInt(args[4]);
            if (!bossId || isNaN(min) || isNaN(max)) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemy setgold <bossId> <min> <max>\`` });
            let boss = null;
            for (const pool of Object.values(BOSS_ENCOUNTERS)) {
                const found = pool.find(b => b.id === bossId);
                if (found) { boss = found; break; }
            }
            if (!boss) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Boss \`${bossId}\` not found.` });
            const oldGold = boss.goldReward || [0, 0];
            boss.goldReward = [min, max];
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `✅ ${boss.icon} *${boss.name}*: Gold ${oldGold[0]}-${oldGold[1]} → *${min}-${max}*`
            });
        }

        return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Unknown enemy subcommand: \`${enemySub}\`\nUse \`${prefix} mod enemy list\` to see bosses.` });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // ── ENEMY SKILL VIEWER/EDITOR ─────────────────────────────────────────
    // .g admin enemyskills [archetype]
    // .g admin enemyskill info <archetype> <skillId>
    // .g admin enemyskill setcost <archetype> <skillId> <value>
    // .g admin enemyskill setlevel <archetype> <skillId> <levelReq>
    // .g admin enemyskill setname <archetype> <skillId> <new name>
    // .g admin enemyskill reset
    // ═══════════════════════════════════════════════════════════════════════
    if (sub === 'enemyskills' || sub === 'enemyskill') {
        const monsterSkills = require('../rpg/systems/combat/monsterSkills');
        const { MONSTER_ARCHETYPES } = monsterSkills;

        // ── enemyskills [archetype] - list all skills ──
        if (sub === 'enemyskills') {
            const archFilter = (args[1] || '').toUpperCase();
            let msg = `👹 *ENEMY SKILL DATABASE*\n\n`;
            const archetypes = Object.entries(MONSTER_ARCHETYPES);
            for (const [archId, arch] of archetypes) {
                if (archFilter && archId !== archFilter) continue;
                const skillIds = Object.keys(arch.skills);
                msg += `━ *${archId}* (${arch.name}) - ${skillIds.length} skills ━\n`;
                for (const [sid, s] of Object.entries(arch.skills)) {
                    msg += `  • \`${sid}\` - ${s.name} [${s.type}, cost=${s.cost}, lvl=${s.levelReq}]\n`;
                }
                msg += `\n`;
            }
            msg += `_Edit: \`${prefix} mod enemyskill info <arch> <skillId>\`\n_`;
            msg += `_Reset: \`${prefix} mod enemyskill reset\`_`;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + msg });
        }

        // ── enemyskill <subcommand> ──
        const skillSub = (args[1] || '').toLowerCase();
        const archetype = (args[2] || '').toUpperCase();
        const skillId = args[3]?.toLowerCase();
        const arch = MONSTER_ARCHETYPES[archetype];

        // ── enemyskill info <arch> <skillId> ──
        if (skillSub === 'info') {
            if (!archetype || !skillId) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemyskill info <archetype> <skillId>\`\n\nExample: \`${prefix} mod enemyskill info TANK harden\`` });
            }
            if (!arch) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Archetype \`${archetype}\` not found. Use \`${prefix} mod enemyskills\` to see all.` });
            const skill = arch.skills[skillId];
            if (!skill) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill \`${skillId}\` not found in ${archetype}.` });

            let msg = `⚡ *ENEMY SKILL INFO*\n\n`;
            msg += `📛 Name: ${skill.name}\n`;
            msg += `🆔 ID: \`${skill.id}\`\n`;
            msg += `📁 Archetype: ${archetype} (${arch.name})\n`;
            msg += `📊 Type: ${skill.type}\n`;
            msg += `💎 Mana Cost: ${skill.cost}\n`;
            msg += `📈 Level Req: ${skill.levelReq}\n`;
            msg += `📝 Message: _${skill.msg}_\n`;
            if (skill.cooldown) msg += `⏳ Cooldown: ${skill.cooldown}\n`;
            if (skill.nextSkill) msg += `🔗 Chains to: \`${skill.nextSkill}\`\n`;
            msg += `\n_Edit cost: \`${prefix} mod enemyskill setcost ${archetype} ${skillId} <value>\`\n_`;
            msg += `_Edit level req: \`${prefix} mod enemyskill setlevel ${archetype} ${skillId} <level>\`\n_`;
            msg += `_Edit name: \`${prefix} mod enemyskill setname ${archetype} ${skillId} <new name>\`_`;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + msg });
        }

        // ── enemyskill setcost <arch> <skillId> <value> ──
        if (skillSub === 'setcost') {
            const value = parseInt(args[4]);
            if (!arch || !skillId || isNaN(value) || value < 0) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemyskill setcost <archetype> <skillId> <value>\`` });
            }
            const skill = arch.skills[skillId];
            if (!skill) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill \`${skillId}\` not found in ${archetype}.` });
            const oldCost = skill.cost;
            skill.cost = value;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ ${archetype}.${skillId} (${skill.name}): cost ${oldCost} → *${value}*` });
        }

        // ── enemyskill setlevel <arch> <skillId> <level> ──
        if (skillSub === 'setlevel') {
            const value = parseInt(args[4]);
            if (!arch || !skillId || isNaN(value) || value < 1) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemyskill setlevel <archetype> <skillId> <level>\`` });
            }
            const skill = arch.skills[skillId];
            if (!skill) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill \`${skillId}\` not found in ${archetype}.` });
            const oldLvl = skill.levelReq;
            skill.levelReq = value;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ ${archetype}.${skillId} (${skill.name}): level req ${oldLvl} → *${value}*` });
        }

        // ── enemyskill setname <arch> <skillId> <new name> ──
        if (skillSub === 'setname') {
            const newName = args.slice(4).join(' ');
            if (!arch || !skillId || !newName) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod enemyskill setname <archetype> <skillId> <new name>\`` });
            }
            const skill = arch.skills[skillId];
            if (!skill) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill \`${skillId}\` not found in ${archetype}.` });
            const oldName = skill.name;
            skill.name = newName;
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ ${archetype}.${skillId}: name "${oldName}" → *"${newName}"*` });
        }

        // ── enemyskill reset ──
        if (skillSub === 'reset') {
            try {
                delete require.cache[require.resolve('../rpg/monsterSkills')];
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ *ENEMY SKILLS RESET*\n\nAll monster skill edits reloaded from source.` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Reset failed: ${e.message}` });
            }
        }

        return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Unknown enemyskill subcommand. Use \`${prefix} mod enemyskills\` to list all.` });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // ── SET SKILL POINTS (admin gives RPG skill points to any account) ───
    // ═══════════════════════════════════════════════════════════════════════
    if (sub === 'setskillpoints') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const amount = parseAdminNumber(remaining[0]);
        if (!target || !Number.isSafeInteger(amount) || amount < 0) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod setskillpoints <@user> <amount>\`\n\n_Sets RPG skill points (used to unlock abilities). Use \`givepoints\` for stat points._` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldPoints = user.skillPoints || 0;
        user.skillPoints = amount;
        economy.saveUser(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *SKILL POINTS SET*\n\n👤 @${economy.getDisplayName(target)}\n💎 Skill Points: ${oldPoints} → *${amount}*\n\n_Use \`${prefix} skill tree\` to spend them on abilities._`,
            mentions: [target]
        });
    }

    // ── GIVE SKILL POINTS (admin adds RPG skill points) ───────────────────
    if (sub === 'giveskillpoints') {
        const _parsed = await parseAdminArgs(getMentionOrReply, m, senderJid, args.slice(1));
        if (!_parsed) return;
        const { target, remaining } = _parsed;
        const amount = parseAdminNumber(remaining[0]);
        if (!target || !Number.isSafeInteger(amount) || amount <= 0) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod giveskillpoints <@user> <amount>\`` });
        }
        const user = economy.getUser(target);
        if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ User not found.' });
        const oldPoints = user.skillPoints || 0;
        user.skillPoints = oldPoints + amount;
        economy.saveUser(target);
        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *SKILL POINTS GRANTED*\n\n👤 @${economy.getDisplayName(target)}\n💎 Skill Points: ${oldPoints} → *${oldPoints + amount}* (+${amount})`,
            mentions: [target]
        });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // ── FIGHT ANY ENEMY (mod testing tool) ───────────────────────────────
    // .g admin fightenemy <bossId|enemyName>
    // Starts a solo trial fight against a specific boss. Used for testing
    // enemy stats after editing them with `mod enemy setstat`.
    // ═══════════════════════════════════════════════════════════════════════
    if (sub === 'fightenemy') {
        const query = args.slice(1).join(' ').trim();
        if (!query) {
            return await sock.sendMessage(chatId, {
                text: BOT_MARKER + `❌ Usage: \`${prefix} mod fightenemy <bossId|name>\`\n\nExample: \`${prefix} mod fightenemy LEVIATHAN\`\nExample: \`${prefix} mod fightenemy ancient_dragon_boss\`\n\n_Use \`${prefix} mod enemy list\` to see all boss IDs._`
            });
        }

        try {
            const classEncounters = require('../rpg/systems/combat/classEncounters');
            const guildAdventure = require('../rpg/systems/adventures/guildAdventure');

            // Find the boss by ID or name
            let bossId = null;
            const { BOSS_ENCOUNTERS } = classEncounters;
            const allBosses = [];
            for (const pool of Object.values(BOSS_ENCOUNTERS)) {
                for (const b of pool) allBosses.push(b);
            }
            const queryUpper = query.toUpperCase().replace(/ /g, '_');
            for (const b of allBosses) {
                if (b.id && (b.id.toUpperCase() === queryUpper || b.id.toUpperCase() === query.toUpperCase())) {
                    bossId = b.id;
                    break;
                }
            }
            // Also check bossMechanics registry (lowercase IDs)
            if (!bossId) {
                try {
                    const bossMechanics = require('../rpg/systems/combat/bossMechanics');
                    if (bossMechanics.BOSS_REGISTRY) {
                        for (const key of Object.keys(bossMechanics.BOSS_REGISTRY)) {
                            if (key.toLowerCase() === query.toLowerCase() || key.toUpperCase() === queryUpper) {
                                bossId = key;
                                break;
                            }
                        }
                    }
                } catch (e) {}
            }

            if (!bossId) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Enemy "${query}" not found.\nUse \`${prefix} mod enemy list\` to see all boss IDs.` });
            }

            // If sandbox mode is active, launch the trial as the isolated test
            // character rather than accidentally starting it on the moderator's
            // real account.
            const engine = require('../engine');
            const combatJid = engine.getSandboxJid(senderJid) || senderJid;
            const result = await guildAdventure.initAdventure(
                sock, chatId, null, 'TRIAL', true, null, combatJid, null,
                {
                    trialBoss: bossId,
                    targetClass: economy.getUserClass(combatJid)?.id || 'FIGHTER',
                    stoneId: 'evolution_stone',
                    cost: 0,
                }
            );

            if (result && result.msg) {
                await sock.sendMessage(chatId, { text: BOT_MARKER + result.msg });
            }
            return;
        } catch (e) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to start fight: ${e.message}` });
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // ── ADMIN SANDBOX (Item #11 - isolated test character) ───────────────
    // ═══════════════════════════════════════════════════════════════════════
    // Each mod gets ONE sandbox test character stored in a separate MongoDB
    // collection (adminsandboxes). It has its own wallet, stats, class,
    // skills, inventory - fully isolated from real player data. Mods can
    // test combat/dungeons/evolutions/economy without risking real accounts.
    //
    // Subcommands:
    //   admin sandbox                     - show your sandbox status
    //   admin sandbox reset               - wipe sandbox to level-1 fresh state
    //   admin sandbox setlevel <1-100>    - set sandbox level (recalcs XP)
    //   admin sandbox setclass <name>     - set sandbox class (bypasses reqs)
    //   admin sandbox setrank <F-SSS>     - set sandbox adventurer rank
    //   admin sandbox setwallet <amount>  - set sandbox wallet
    //   admin sandbox givezeni <amount>   - add Zeni to sandbox wallet
    //   admin sandbox setstat <stat> <v>  - set a sandbox stat
    //   admin sandbox giveitem <item> [n] - add items to sandbox inventory
    //   admin sandbox giveskill <skill> [lvl] - grant a skill to sandbox
    if (sub === 'sandbox') {
        const AdminSandbox = require('../models/AdminSandbox');
        const senderName = m?.pushName || economy.getDisplayName(senderJid);
        const sandboxSub = (args[1] || '').toLowerCase();

        // Sandbox class-switch commands use the shared unlockClassSkills()
        // helper above so class trees stay consistent across both entry points.
        // ── sandbox on - activate sandbox mode ──
        if (sandboxSub === 'on') {
            try {
                const engine = require('../engine');
                const sb = await engine.enableSandbox(senderJid, senderName);
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `🧪 *SANDBOX MODE ON*\n\nYou are now using your sandbox test character.\n\n📊 Level: ${sb.progression?.level || 1}\n🏷️ Class: ${sb.class || 'FIGHTER'}\n💰 Wallet: ${(sb.wallet || 0).toLocaleString()} Zeni\n\n_All commands (.char, .bank, .solo, etc.) now use the sandbox account._\n_Use \`${prefix} mod sandbox off\` to return to your real account._`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to enable sandbox: ${e.message}` });
            }
        }

        // ── sandbox off - deactivate sandbox mode ──
        if (sandboxSub === 'off') {
            try {
                const engine = require('../engine');
                const result = await engine.disableSandbox(senderJid);
                if (result) {
                    return await sock.sendMessage(chatId, {
                        text: BOT_MARKER + `✅ *SANDBOX MODE OFF*\n\nYou are back on your real account. Sandbox data has been saved.\n\n_Use \`${prefix} mod sandbox on\` to test again, or \`${prefix} mod sandbox reset\` to wipe._`
                    });
                } else {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not currently active.` });
                }
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to disable sandbox: ${e.message}` });
            }
        }

        // ── sandbox status (no args) - show status ──
        if (!sandboxSub || sandboxSub === 'status') {
            try {
                const engine = require('../engine');
                const isActive = engine.getSandboxJid(senderJid) !== null;
                const sb = await AdminSandbox.getOrCreate(senderJid, senderName);
                let msg = `🧪 *SANDBOX TEST CHARACTER*\n\n`;
                msg += `🔄 Status: ${isActive ? '🟢 ACTIVE (commands use sandbox)' : '🔴 OFF (commands use real account)'}\n\n`;
                msg += `📛 Name: ${sb.name}\n`;
                msg += `📊 Level: ${sb.progression?.level || 1} | XP: ${(sb.progression?.xp || 0).toLocaleString()}\n`;
                msg += `🏷️ Class: ${sb.class || 'FIGHTER'} | Rank: ${sb.adventurerRank || 'F'}\n`;
                msg += `❤️ HP: ${sb.stats?.hp || 100}/${sb.stats?.maxHp || 100}\n`;
                msg += `💰 Wallet: ${(sb.wallet || 0).toLocaleString()} Zeni\n`;
                msg += `🏦 Bank: ${(sb.bank || 0).toLocaleString()} Zeni\n`;
                msg += `💎 Skill Points: ${sb.skillPoints || 0}\n`;
                msg += `🔄 Resets: ${sb.resetCount || 0}\n\n`;
                msg += `_Toggle: \`${prefix} mod sandbox on/off\`_\n`;
                msg += `_Save: \`${prefix} mod sandbox save\`_\n`;
                msg += `_Reset: \`${prefix} mod sandbox reset\`_`;
                return await sock.sendMessage(chatId, { text: BOT_MARKER + msg });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to load sandbox: ${e.message}` });
            }
        }

        // ── sandbox save - save sandbox data to DB without turning off ──
        if (sandboxSub === 'save') {
            try {
                const engine = require('../engine');
                const sandboxJid = engine.getSandboxJid(senderJid);
                if (!sandboxJid) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
                }
                const economy = require('../rpg/systems/economy/economy');
                const sandboxUser = economy.economyData.get(sandboxJid);
                if (!sandboxUser) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox user data not found in cache.` });
                }
                await AdminSandbox.patch(senderJid, {
                    wallet: sandboxUser.wallet,
                    bank: sandboxUser.bank,
                    class: sandboxUser.class,
                    adventurerRank: sandboxUser.adventurerRank,
                    spriteIndex: sandboxUser.spriteIndex,
                    stats: sandboxUser.stats,
                    statBonuses: sandboxUser.statBonuses,
                    skillPoints: sandboxUser.skillPoints,
                    skills: sandboxUser.skills,
                    completedTrials: sandboxUser.completedTrials,
                    evolutionHistory: sandboxUser.evolutionHistory,
                    evolvedAt: sandboxUser.evolvedAt,
                    inventory: sandboxUser.inventory,
                    equipment: sandboxUser.equipment,
                    progression: sandboxUser.progression,
                    questsCompleted: sandboxUser.questsCompleted,
                    questsWon: sandboxUser.questsWon,
                    questsFailed: sandboxUser.questsFailed,
                    bossesDefeated: sandboxUser.bossesDefeated,
                    dragonsKilled: sandboxUser.dragonsKilled,
                    pvpWins: sandboxUser.pvpWins,
                    pvpLosses: sandboxUser.pvpLosses,
                });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ *Sandbox data saved.* Your progress has been persisted to the database.` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Save failed: ${e.message}` });
            }
        }

        // ── sandbox reset - wipe to fresh state ──
        if (sandboxSub === 'reset') {
            try {
                // If sandbox is currently active, disable first so data is saved
                const engine = require('../engine');
                const isActive = engine.getSandboxJid(senderJid) !== null;
                if (isActive) {
                    await engine.disableSandbox(senderJid);
                }
                // Ensure it exists first
                await AdminSandbox.getOrCreate(senderJid, senderName);
                const sb = await AdminSandbox.reset(senderJid);
                // If it was active, re-enable with fresh data
                if (isActive) {
                    await engine.enableSandbox(senderJid, senderName);
                }
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `🧹 *SANDBOX RESET*\n\nSandbox character wiped to fresh stacked state.\n\n📊 Level: 100\n💰 Wallet: 999,999,999 Zeni\n🏦 Bank: 999,999,999 Zeni\n🏷️ Class: WARLORD\n🏆 Rank: GOD\n\n_Reset count: ${sb.resetCount}_`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Reset failed: ${e.message}` });
            }
        }

        // ── sandbox giveall - grant all enhancement stones + key items ──
        if (sandboxSub === 'giveall') {
            try {
                const engine = require('../engine');
                const sandboxJid = engine.getSandboxJid(senderJid);
                if (!sandboxJid) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
                }
                const economy = require('../rpg/systems/economy/economy');
                const inventorySystem = require('../rpg/systems/inventory/inventorySystem');
                const lootSystem = require('../rpg/systems/inventory/lootSystem');

                // Grant all enhancement stones
                const stones = ['minor_enhancement_stone', 'rare_enhancement_stone', 'legendary_enhancement_stone'];
                // Grant key items
                const keyItems = ['dragon_key', 'dragon_key_reusable', 'evolution_stone', 'ascension_stone', 'dragon_seal_ring'];
                // Grant all equipment from ITEM_DATABASE
                const allItems = { ...lootSystem.ITEM_DATABASE };
                const equipItems = Object.entries(allItems).filter(([id, item]) => item.type === 'EQUIPMENT');

                let granted = 0;
                for (const stone of stones) {
                    await inventorySystem.addItem(sandboxJid, stone, 99, { source: 'sandbox_giveall' });
                    granted += 99;
                }
                for (const item of keyItems) {
                    await inventorySystem.addItem(sandboxJid, item, 99, { source: 'sandbox_giveall' });
                    granted += 99;
                }
                for (const [itemId, itemData] of equipItems) {
                    await inventorySystem.addItem(sandboxJid, itemId, 1, { source: 'sandbox_giveall' });
                    granted++;
                }

                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `🎁 *SANDBOX GIVEALL*\n\nGranted ${granted} items to sandbox:\n• 99× each enhancement stone\n• 99× dragon keys + seal ring\n• 99× evolution/ascension stones\n• 1× every equipment in the database\n\n_Use \`${prefix} inventory\` to see them._`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Giveall failed: ${e.message}` });
            }
        }

        // ── sandbox evolve - switch to any class without trial/stones/Zeni ──
        if (sandboxSub === 'evolve') {
            try {
                const engine = require('../engine');
                const sandboxJid = engine.getSandboxJid(senderJid);
                if (!sandboxJid) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
                }
                const className = args.slice(2).join(' ').trim();
                if (!className) {
                    const classSystem = require('../rpg/systems/characters/classSystem');
                    const all = classSystem.getAllClasses();
                    const classList = Object.values(all)
                        .filter(c => c.tier !== 'STARTER')
                        .map(c => `${c.icon} ${c.name} (\`${c.id}\`)`)
                        .join('\n');
                    return await sock.sendMessage(chatId, {
                        text: BOT_MARKER + `🧬 *SANDBOX EVOLVE*\n\nUsage: \`${prefix} mod sandbox evolve <class name or ID>\`\n\n*Available Classes:*\n${classList}`
                    });
                }
                const targetClass = resolveClass(className);
                if (!targetClass) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Class "${className}" not found.` });
                }
                const economy = require('../rpg/systems/economy/economy');
                const user = economy.getUser(sandboxJid);
                if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Sandbox user not found.' });
                const oldClassName = user.class || 'None';
                const { skills: unlockedSkills, count: unlockedCount } =
                    unlockClassSkills(targetClass.id, user.skills);
                await AdminSandbox.patch(senderJid, {
                    class: targetClass.id,
                    skills: unlockedSkills
                });
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `🧬 *SANDBOX EVOLVED*\n\n🔄 ${oldClassName} → ${targetClass.icon} *${targetClass.name}*\n✨ ${unlockedCount} class skills unlocked at max level!\n\n_No trials, stones, or Zeni required in sandbox._`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Evolve failed: ${e.message}` });
            }
        }

        // ── sandbox maxstats - set all stats to max ──
        if (sandboxSub === 'maxstats') {
            try {
                const engine = require('../engine');
                const sandboxJid = engine.getSandboxJid(senderJid);
                if (!sandboxJid) {
                    return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active.` });
                }
                const economy = require('../rpg/systems/economy/economy');
                const user = economy.getUser(sandboxJid);
                if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Sandbox user not found.' });
                user.statBonuses = { hp: 99999, atk: 9999, def: 9999, mag: 9999, spd: 9999, luck: 9999, crit: 999 };
                user.stats.maxHp = 99999;
                user.stats.hp = 99999;
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `💪 *SANDBOX MAX STATS*\n\nAll stats set to maximum for testing.\n❤️ HP: 99999\n⚔️ ATK: 9999\n🛡️ DEF: 9999\n🔮 MAG: 9999\n💨 SPD: 9999\n🍀 LUCK: 9999\n💥 CRIT: 999`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox setlevel <1-100> ──
        if (sandboxSub === 'setlevel') {
            const level = parseInt(args[2]);
            if (!level || level < 1 || level > 100) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox setlevel <1-100>\`` });
            }
            try {
                await AdminSandbox.getOrCreate(senderJid, senderName);
                const progression = require('../rpg/systems/characters/progression');
                const xpForLevel = progression.getXPForLevel(level);
                const sb = await AdminSandbox.patch(senderJid, {
                    'progression.level': level,
                    'progression.xp': xpForLevel,
                    'progression.statPoints': (level - 1) * 2,
                    'stats.level': level,
                    'stats.xp': xpForLevel,
                    'stats.maxHp': 100 + (level - 1) * 15,
                    'stats.hp': 100 + (level - 1) * 15,
                });
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `✅ *SANDBOX LEVEL SET*\n\n📊 Level: ${level}\n⚡ XP: ${xpForLevel.toLocaleString()}\n💎 Stat Points: ${(level - 1) * 2}\n❤️ Max HP: ${100 + (level - 1) * 15}`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox setclass <name> ──
        if (sandboxSub === 'setclass') {
            const className = args.slice(2).join(' ').trim();
            if (!className) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: ${prefix} mod sandbox setclass <class name or ID>` });
            }
            const cls = resolveClass(className);
            if (!cls) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Class "${className}" not found.` });
            }
            try {
                const sb = await AdminSandbox.getOrCreate(senderJid, senderName);
                const engine = require('../engine');
                const sandboxJid = engine.getSandboxJid(senderJid);
                const live = sandboxJid ? economy.getUser(sandboxJid) : null;
                const { skills, count } = unlockClassSkills(cls.id, live?.skills || sb.skills);
                const hp = Number(cls.stats?.hp) || Number(live?.stats?.maxHp) || Number(sb.stats?.maxHp) || 100;
                await AdminSandbox.patch(senderJid, {
                    class: cls.id,
                    'stats.maxHp': hp,
                    'stats.hp': hp,
                    skills
                });
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `✅ *SANDBOX CLASS SET*\n\n${cls.icon} *${cls.name}*\n🆔 \`${cls.id}\`\n📊 Tier: ${cls.tier || 'STARTER'}\n✨ ${count} class skills unlocked at max level\n\n_Sandbox now has this class for testing. No requirements were checked._`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox setrank <F-SSS|GOD> ──
        if (sandboxSub === 'setrank') {
            const rank = (args[2] || '').toUpperCase();
            const validRanks = ['F', 'E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'GOD'];
            if (!validRanks.includes(rank)) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Invalid rank. Valid: ${validRanks.join(', ')}` });
            }
            try {
                await AdminSandbox.getOrCreate(senderJid, senderName);
                await AdminSandbox.patch(senderJid, { adventurerRank: rank });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ Sandbox rank set to *${rank}*` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox setwallet <amount> ──
        if (sandboxSub === 'setwallet') {
            const amount = parseAdminNumber(args[2]);
            if (!Number.isSafeInteger(amount) || amount < 0) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox setwallet <amount>\`` });
            }
            try {
                await AdminSandbox.getOrCreate(senderJid, senderName);
                await AdminSandbox.patch(senderJid, { wallet: amount });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ Sandbox wallet set to *${amount.toLocaleString()}* Zeni` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox givezeni <amount> ──
        if (sandboxSub === 'givezeni') {
            const amount = parseAdminNumber(args[2]);
            if (!Number.isSafeInteger(amount) || amount <= 0) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox givezeni <amount>\`` });
            }
            try {
                const sb = await AdminSandbox.getOrCreate(senderJid, senderName);
                const newWallet = (sb.wallet || 0) + amount;
                await AdminSandbox.patch(senderJid, { wallet: newWallet });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ Added *${amount.toLocaleString()}* Zeni to sandbox wallet.\n💰 New wallet: ${newWallet.toLocaleString()}` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox setstat <stat> <value> ──
        if (sandboxSub === 'setstat') {
            const statName = (args[2] || '').toLowerCase();
            const value = parseInt(args[3]);
            const validStats = ['hp', 'atk', 'def', 'mag', 'spd', 'luck', 'crit'];
            if (!validStats.includes(statName) || isNaN(value)) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox setstat <${validStats.join('|')}> <value>\`` });
            }
            try {
                await AdminSandbox.getOrCreate(senderJid, senderName);
                // Use Mongoose nested-path update
                const update = {};
                update[`statBonuses.${statName}`] = value;
                if (statName === 'hp') {
                    update['stats.maxHp'] = 100 + value;
                    update['stats.hp'] = 100 + value;
                }
                await AdminSandbox.patch(senderJid, update);
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ Sandbox ${statName.toUpperCase()} set to *${value}*` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox giveitem <item> [qty] ──
        if (sandboxSub === 'giveitem') {
            const itemName = args[2];
            const qty = parseInt(args[3]) || 1;
            if (!itemName) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox giveitem <item_name> [qty]\`` });
            }
            const item = resolveItem(itemName);
            if (!item) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Item "${itemName}" not found.` });
            }
            try {
                const sb = await AdminSandbox.getOrCreate(senderJid, senderName);
                const inventory = sb.inventory || {};
                const existing = inventory[item.id] || { id: item.id, name: item.name, qty: 0, rarity: item.rarity || 'COMMON' };
                existing.qty = (existing.qty || 0) + qty;
                inventory[item.id] = existing;
                await AdminSandbox.patch(senderJid, { inventory });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `✅ Added *${qty}× ${item.name}* to sandbox inventory.\n🎒 ${Object.keys(inventory).length}/${sb.inventorySlots || 50} slots used` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }

        // ── sandbox giveskill <skill> [level] ──
        if (sandboxSub === 'giveskill') {
            const skillName = args[2];
            const skillLvl = parseInt(args[3]) || 1;
            if (!skillName) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox giveskill <skill_name> [level]\`` });
            }
            const skill = resolveSkill(skillName);
            if (!skill) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Skill "${skillName}" not found.` });
            }
            try {
                const sb = await AdminSandbox.getOrCreate(senderJid, senderName);
                const skills = sb.skills || {};
                skills[skill.id] = skillLvl;
                await AdminSandbox.patch(senderJid, { skills });
                return await sock.sendMessage(chatId, {
                    text: BOT_MARKER + `✅ *SANDBOX SKILL GRANTED*\n\n${skill.icon || '✨'} *${skill.name}*\n🆔 \`${skill.id}\`\n📊 Level: ${skillLvl}\n📋 Class: ${skill.classId || 'unknown'}\n\n_Sandbox now has this skill for testing. No requirements were checked._`
                });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed: ${e.message}` });
            }
        }


        // Unlock every class skill into the active sandbox and persist it.
        if (sandboxSub === 'giveskillsall') {
            try {
                const engine = require('../engine');
                const sandboxJid = engine.getSandboxJid(senderJid);
                if (!sandboxJid) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
                const user = economy.getUser(sandboxJid);
                if (!user) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Sandbox user not found.' });
                const allTrees = skillTree.SKILL_TREES || {};
                const skills = user.skills instanceof Map
                    ? Object.fromEntries(user.skills.entries())
                    : { ...(user.skills || {}) };
                let count = 0;
                for (const tree of Object.values(allTrees)) {
                    for (const branch of Object.values(tree?.trees || {})) {
                        for (const [skillId, skill] of Object.entries(branch?.skills || {})) {
                            skills[skillId] = Math.max(1, Number(skill?.maxLevel) || 1);
                            count++;
                        }
                    }
                }
                await AdminSandbox.patch(senderJid, { skills });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `🔮 *ALL SKILLS UNLOCKED*\n\nGranted ${count} skills from all classes at max level.\n\n_Only skills compatible with the current class can be used in combat._` });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to unlock skills: ${e.message}` });
            }
        }

        // Clear the sandbox inventory in both the persisted profile and live cache.
        if (sandboxSub === 'clearinv') {
            try {
                const engine = require('../engine');
                if (!engine.getSandboxJid(senderJid)) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
                await AdminSandbox.patch(senderJid, { inventory: {} });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + '🧹 *Sandbox inventory cleared.*' });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to clear inventory: ${e.message}` });
            }
        }

        // Unequip every slot in both persisted sandbox data and the live account.
        if (sandboxSub === 'unequipall') {
            try {
                const engine = require('../engine');
                if (!engine.getSandboxJid(senderJid)) return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
                const emptyEquipment = {
                    main_hand: null, off_hand: null, armor: null, helmet: null,
                    boots: null, ring: null, amulet: null, cloak: null, gloves: null
                };
                await AdminSandbox.patch(senderJid, { equipment: emptyEquipment });
                return await sock.sendMessage(chatId, { text: BOT_MARKER + '🛡️ *All sandbox equipment unequipped.*' });
            } catch (e) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Failed to unequip items: ${e.message}` });
            }
        }

        // Run the existing mod boss-fight flow under the sandbox JID.
        if (sandboxSub === 'fightboss') {
            const bossQuery = args.slice(2).join(' ').trim();
            if (!bossQuery) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Usage: \`${prefix} mod sandbox fightboss <bossId|name>\`\nExample: \`${prefix} mod sandbox fightboss LEVIATHAN\`` });
            }
            const engine = require('../engine');
            if (!engine.getSandboxJid(senderJid)) {
                return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Sandbox mode is not active. Use \`${prefix} mod sandbox on\` first.` });
            }
            return await handleAdmin(sock, chatId, senderJid, ['fightenemy', bossQuery], m, BOT_MARKER, prefix, getMentionOrReply);
        }

        return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Unknown sandbox subcommand: \`${sandboxSub}\`\nUse \`${prefix} mod sandbox\` to see status.` });
    }

    // ═══════════════════════════════════════════════════════════════════════
    // ── SANDBOX GODMODE - combat cheats for testing ──────────────────────
    // .g admin godmode [on|off]
    // When on: sandbox user deals 99999 damage per hit and takes 0 damage.
    // Implemented via a global flag that calculateDamage() checks.
    // ═══════════════════════════════════════════════════════════════════════
    if (sub === 'godmode') {
        const engine = require('../engine');
        const godSub = (args[1] || '').toLowerCase();
        const sandboxJid = engine.getSandboxJid(senderJid);

        if (godSub === 'on') {
            if (!sandboxJid) return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Enable sandbox mode first: `' + prefix + ' admin sandbox on`' });
            if (!global.godModeUsers) global.godModeUsers = new Set();
            global.godModeUsers.add(sandboxJid);
            return await sock.sendMessage(chatId, { text: BOT_MARKER + '⚡ *GODMODE ON*\n\nSandbox user now deals 99999 damage per hit and takes 0 damage.\n\n_Use `' + prefix + ' admin godmode off` to disable._' });
        }
        if (godSub === 'off') {
            if (global.godModeUsers) global.godModeUsers.delete(sandboxJid || senderJid);
            return await sock.sendMessage(chatId, { text: BOT_MARKER + '⚡ *GODMODE OFF*\n\nCombat damage normalized.' });
        }
        const isActive = global.godModeUsers && global.godModeUsers.has(sandboxJid || senderJid);
        return await sock.sendMessage(chatId, { text: BOT_MARKER + `⚡ *GODMODE: ${isActive ? '🟢 ON' : '🔴 OFF'}*\n\n_Toggle: \`${prefix} mod godmode on/off\`_` });
    }

    // ── UNKNOWN SUBCOMMAND ──────────────────────────────────────────────────
    // 💡 2026-09-10: pointer now aims at the Mod Terminal (<prefix> mod) -
    // the single command browser - not the legacy admin console.
    return await sock.sendMessage(chatId, {
        text: BOT_MARKER + `❌ Unknown command: \`${sub}\`\nUse \`${prefix} mod\` to see all commands.`
    });
}

// ─── HANDLE SKILL CREATION REPLY ───────────────────────────────────────────
async function handleSkillCreationReply(sock, chatId, senderJid, replyText, BOT_MARKER, prefix) {
    try {
        const lines = replyText.split('\n');
        const data = {};
        for (const line of lines) {
            // 💡 FIX (2026-08-16): Was /^(\w+):\s*(.+)$/ which fails on leading
            // whitespace (WhatsApp adds spaces to reply messages). Now allows
            // optional leading whitespace and strips code-block backticks.
            const cleaned = line.replace(/^```/, '').replace(/```$/, '').trim();
            const match = cleaned.match(/^(\w+):\s*(.+)$/);
            if (match) data[match[1]] = match[2].trim();
        }

        if (!data.Name || !data.Class) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Template incomplete. At minimum Name and Class are required.' });
        }

        const targetClass = resolveClass(data.Class);
        if (!targetClass) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Class "${data.Class}" not found.` });
        }

        const skillId = data.Name.toLowerCase().replace(/[^a-z0-9]/g, '_');
        const treeName = (data.Tree || 'CUSTOM').toUpperCase();

        const SK = skillTree.SKILL_TREES || skillTree;
        if (!SK[targetClass.id]) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ Class ${targetClass.id} not found in skill tree.` });
        }
        if (!SK[targetClass.id].trees) SK[targetClass.id].trees = {};
        if (!SK[targetClass.id].trees[treeName]) {
            SK[targetClass.id].trees[treeName] = { name: treeName, icon: '✨', skills: {} };
        }

        const maxLevel = parseInt(data.MaxLevel) || 5;
        const dmgMult = parseFloat(data.DamageMult) || 1.0;
        const cost = parseInt(data.Cost) || 20;
        const cooldown = parseInt(data.Cooldown) || 1;
        const tier = parseInt(data.Tier) || 1;
        const reqLevel = parseInt(data.LevelReq) || 1;

        const newSkill = {
            id: skillId,
            name: data.Name,
            tier: tier,
            requiredLevel: reqLevel,
            maxLevel: maxLevel,
            energyCost: Array(maxLevel).fill(cost),
            cooldown: cooldown,
            damageMultiplier: Array(maxLevel).fill(dmgMult),
            damageType: data.DamageType || 'PHYSICAL',
            targeting: data.Targeting || 'SINGLE',
            description: data.Description || '',
            animation: data.Icon || '✨',
            skillPointCost: Array(maxLevel).fill(tier),
        };

        SK[targetClass.id].trees[treeName].skills[skillId] = newSkill;
        // 💡 2026-09-14: persist so mod-created skills survive restarts (was memory-only)
        await skillTree.saveCustomSkill(targetClass.id, treeName, skillId, newSkill);

        return await sock.sendMessage(chatId, {
            text: BOT_MARKER + `✅ *SKILL CREATED!*\n\n${data.Icon || '✨'} *${data.Name}*\n🆔 \`${skillId}\`\n📋 Class: ${targetClass.icon} ${targetClass.name}\n📊 Tier: ${tier} | Lv.${reqLevel}+ | Max Lv.${maxLevel}\n⚡ Cost: ${cost} | CD: ${cooldown}\n💥 ${data.DamageType || 'PHYSICAL'} ×${dmgMult} - ${data.Targeting || 'SINGLE'}\n📝 ${data.Description || ''}\n\n_Immediately usable. Players can learn it via skill tree._`
        });
    } catch (e) {
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Parse error: ' + e.message });
    }
}

// ─── HANDLE CLASS CREATION REPLY ───────────────────────────────────────────
// 💡 2026-09-14 REWRITE (owner: "investigate the create class mod command"):
// The old version did `classSystem.getAllClasses()[id] = newClass` - a write
// into the THROWAWAY spread object that getAllClasses() returns, so created
// classes evaporated instantly (modclass/classes/evolve never saw them).
// Now: validated, registered via classSystem.registerCustomClass (in-memory
// + MongoDB persistence), wired into the parent's evolves_into chain, and
// the companion skill-tree entry is persisted via skillTree.saveCustomSkillTree.
const KNOWN_PASSIVE_EFFECTS = new Set([
    'all_stats', 'cooldown_reduction', 'crit_when_low', 'damage_per_hit',
    'damage_reduction', 'damage_when_low_hp', 'dodge_chance', 'dragon_3x',
    'enemy_debuff', 'energy_cost_reduction', 'energy_regen', 'extra_action',
    'first_turn_bonus', 'gold_find', 'healing_boost', 'lifesteal',
    'magic_damage', 'party_all_buff', 'party_physical_buff', 'regen',
    'revive', 'rotate_elements', 'scaling_damage', 'summon_buff',
    'team_healing',
]);

async function handleClassCreationReply(sock, chatId, senderJid, replyText, BOT_MARKER, prefix) {
    try {
        const lines = replyText.split('\n');
        const data = {};
        for (const line of lines) {
            // 💡 FIX (2026-08-16): Same leading-whitespace + backtick fix as skill creator
            const cleaned = line.replace(/^```/, '').replace(/```$/, '').trim();
            const match = cleaned.match(/^(\w+):\s*(.+)$/);
            if (match) data[match[1]] = match[2].trim();
        }

        if (!data.Name) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Template incomplete. Name is required.' });
        }

        const classId = data.Name.toUpperCase().replace(/[^A-Z0-9]/g, '_');
        if (classSystem.getClassById(classId)) {
            return await sock.sendMessage(chatId, { text: BOT_MARKER + `❌ A class with ID \`${classId}\` already exists. Pick a different name.` });
        }

        // 💡 TICKET #b4fbef (2026-09-21): SPRITE selection - validate against
        // the actual sprite files on disk (characters/ + characters/clean/)
        // so a typo degrades to the Apprentice fallback with a clear warning
        // instead of a silently broken class.
        let spriteWarning = null;
        let chosenSprite = null;
        if (data.Sprite) {
            const fs = require('fs');
            const path = require('path');
            const charDir = path.join(__dirname, '..', 'rpgasset', 'characters');
            const wantedRaw = String(data.Sprite).trim().replace(/^\/+/, '');
            const wanted = wantedRaw.toLowerCase().endsWith('.png') ? wantedRaw : `${wantedRaw}.png`;
            let found = null;
            try {
                const files = new Set();
                for (const d of [charDir, path.join(charDir, 'clean')]) {
                    try { for (const f of fs.readdirSync(d)) files.add(f); } catch (e) {}
                }
                found = Array.from(files).find((f) => f.toLowerCase() === wanted.toLowerCase());
            } catch (e) {}
            if (found) {
                chosenSprite = found;
            } else {
                spriteWarning = `Sprite "${data.Sprite}" not found in the sprite library - the class will use Apprentice art until it is re-created with a valid file name.`;
            }
        }

        // ── validated fields ──
        const TIERS = ['STARTER', 'EVOLVED', 'ASCENDED'];
        const ROLES = ['TANK', 'DPS', 'MAGE', 'SUPPORT', 'HYBRID'];
        const tier = (data.Tier || 'STARTER').toUpperCase();
        const role = (data.Role || 'HYBRID').toUpperCase();
        const warnings = [];
        if (!TIERS.includes(tier)) {
            warnings.push(`Tier "${data.Tier}" not recognized - used STARTER`);
        }
        if (!ROLES.includes(role)) {
            warnings.push(`Role "${data.Role}" not recognized - used HYBRID`);
        }

        const newClass = {
            id: classId,
            name: data.Name,
            icon: data.Icon || '✨',
            desc: data.Desc || 'A custom class.',
            tier: TIERS.includes(tier) ? tier : 'STARTER',
            role: ROLES.includes(role) ? role : 'HYBRID',
            stats: {
                hp: parseInt(data.HP) || 100,
                atk: parseInt(data.ATK) || 10,
                def: parseInt(data.DEF) || 10,
                mag: parseInt(data.MAG) || 10,
                spd: parseInt(data.SPD) || 10,
                luck: parseInt(data.LUCK) || 10,
                crit: parseInt(data.CRIT) || 10,
            },
            evolves_into: [],
        };
        if (chosenSprite) newClass.sprite = chosenSprite;

        if (data.EvolvesFrom && data.EvolvesFrom.toUpperCase() !== 'NONE') {
            const parent = classSystem.getClassById(data.EvolvesFrom.toUpperCase());
            if (!parent) {
                warnings.push(`EvolvesFrom "${data.EvolvesFrom}" is not a known class - evolve chain NOT wired`);
            } else {
                newClass.evolvedFrom = parent.id;
                // optional evolution gate (canEvolve reads requirement.level / .questsCompleted)
                const reqLevel = parseInt(data.ReqLevel);
                const reqQuests = parseInt(data.ReqQuests);
                if (!isNaN(reqLevel) || !isNaN(reqQuests)) {
                    newClass.requirement = {};
                    if (!isNaN(reqLevel)) newClass.requirement.level = reqLevel;
                    if (!isNaN(reqQuests)) newClass.requirement.questsCompleted = reqQuests;
                }
            }
        }

        if (data.PassiveName && data.PassiveEffect) {
            const effect = data.PassiveEffect.toLowerCase().replace(/\s+/g, '_');
            if (!KNOWN_PASSIVE_EFFECTS.has(effect)) {
                warnings.push(`PassiveEffect "${data.PassiveEffect}" is not a known effect - it will DISPLAY but not trigger`);
            }
            newClass.passive = {
                name: data.PassiveName,
                effect,
                value: parseFloat(data.PassiveValue) || 5,
            };
        }

        // ── register + persist (throws on duplicate - already checked above) ──
        await classSystem.registerCustomClass(newClass);

        // ── companion skill tree (in-memory + persisted) ──
        const SK = skillTree.SKILL_TREES || skillTree;
        let treeEntry = SK[classId];
        if (!treeEntry) {
            treeEntry = {
                name: data.Name,
                icon: data.Icon || '✨',
                skillPointsPerLevel: 2,
                trees: {
                    CUSTOM: { name: 'Custom Path', icon: '✨', skills: {} }
                }
            };
            SK[classId] = treeEntry;
            await skillTree.saveCustomSkillTree(classId, treeEntry);
        }

        let msg = `✅ *CLASS CREATED!*\n\n${data.Icon || '✨'} *${data.Name}*\n🆔 \`${classId}\`\n📊 Tier: ${newClass.tier} | Role: ${newClass.role}\n❤️ HP: ${newClass.stats.hp} | ⚔️ ATK: ${newClass.stats.atk} | 🛡️ DEF: ${newClass.stats.def}\n🔮 MAG: ${newClass.stats.mag} | 💨 SPD: ${newClass.stats.spd} | 🍀 LUCK: ${newClass.stats.luck}\n📝 ${data.Desc || ''}\n`;
        if (chosenSprite) msg += `🖼️ Sprite: *${chosenSprite}*\n`;
        if (newClass.evolvedFrom) msg += `🧬 Evolves from: *${newClass.evolvedFrom}*${newClass.requirement ? ` (Lv ${newClass.requirement.level || 0}+ / ${newClass.requirement.questsCompleted || 0} quests)` : ''}\n`;
        if (newClass.passive) msg += `✨ Passive: ${newClass.passive.name} (${newClass.passive.effect} ${newClass.passive.value})\n`;
        if (spriteWarning) msg += `\n⚠️ ${spriteWarning}\n`;
        if (warnings.length) msg += `\n⚠️ ${warnings.join('\n⚠️ ')}\n`;
        msg += `\n💾 _Saved to database - survives restarts._\n_Selectable now via \`${prefix} modclass ${data.Name}\`; players see it in \`${prefix} classes\`${newClass.evolvedFrom ? ' and it appears in the evolve chain' : ''}._`;

        return await sock.sendMessage(chatId, { text: BOT_MARKER + msg });
    } catch (e) {
        return await sock.sendMessage(chatId, { text: BOT_MARKER + '❌ Create failed: ' + e.message });
    }
}

module.exports = {
    handleAdmin,
    handleModClass,
    handleSkillCreationReply,
    handleClassCreationReply,
    resolveClass,
    resolveSkill,
    resolveItem,
    // 💡 TICKET #b4f7bd: exported for QA pinning (scripts/qa_ticket_pass.js)
    parseAdminNumber,
};
