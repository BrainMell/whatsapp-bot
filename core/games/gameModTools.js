'use strict';
// ============================================
// 🎮 GAME MOD TOOLS (2026-11-28)
// Cross-game moderation: clear leaderboards, inspect/set/remove points.
// Dispatched from engine.js as `.gamemod` (Game Mods / Global Mods / owner —
// the engine gate runs before this handler).
//
// Storage map (all via the shared KV system util, matching each game's own
// keys exactly — verified against the game sources):
//   chess    → chess_scores          (elo; fresh row starts at 1200)
//   wordle   → wordle_scores         (points)
//   ttt      → ttt_scores            (score)
//   mahjong  → mahjong_scores        (bestScore)
//   scrabble → scrabble_scores       (best)
//   debate   → debate_leaderboard    (totalScore)
//   quiz     → quiz_scores:<chatId>  (points; per chat + quiz_scores:global)
// "remove all" deletes the player's row — every game re-creates a fresh row
// on the next game, which IS that game's zero state (chess → elo back to 1200).
// ============================================

const system = require('../utils/system');
const economy = require('../rpg/systems/economy/economy');
const botConfig = require('../../botConfig');

const norm = (jid) => String(jid || '').split('@')[0].split(':')[0];
const sameJid = (a, b) => !!a && !!b && norm(a) === norm(b);

// game registry — kv(chatId) returns the KV key(s) that hold { jid: row }
const GAMES = {
    chess: {
        label: 'Chess', metric: 'elo', metricLabel: 'Elo', floor: 100, max: 3000,
        kv: () => ['chess_scores'],
        rowName: (r) => r.name,
    },
    wordle: {
        label: 'Wordle', metric: 'points', metricLabel: 'points', floor: 0, max: 1000000,
        kv: () => ['wordle_scores'],
        rowName: (r) => r.name,
    },
    ttt: {
        label: 'Tic-Tac-Toe', metric: 'score', metricLabel: 'points', floor: 0, max: 1000000,
        aliases: ['tictactoe'],
        kv: () => ['ttt_scores'],
        rowName: (r) => r.name,
    },
    mahjong: {
        label: 'Mahjong', metric: 'bestScore', metricLabel: 'best score', floor: 0, max: 1000000,
        kv: () => ['mahjong_scores'],
        rowName: (r) => r.name,
    },
    scrabble: {
        label: 'Scrabble', metric: 'best', metricLabel: 'best game', floor: 0, max: 1000000,
        kv: () => ['scrabble_scores'],
        rowName: (r) => r.name,
    },
    debate: {
        label: 'Debate', metric: 'totalScore', metricLabel: 'points', floor: 0, max: 1000000,
        kv: () => ['debate_leaderboard'],
        rowName: (r) => economy.getDisplayName ? null : null, // rows are {wins,totalScore,debates} — keyed by jid
    },
    quiz: {
        label: 'Quiz', metric: 'points', metricLabel: 'points', floor: 0, max: 1000000,
        kv: (chatId) => [`quiz_scores:${chatId}`, 'quiz_scores:global'],
        kvPoints: (chatId) => [`quiz_scores:${chatId}`],
        rowName: (r) => r.name,
    },
};

function resolveGame(token) {
    const t = String(token || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!t) return null;
    if (GAMES[t]) return t;
    for (const [k, g] of Object.entries(GAMES)) {
        if ((g.aliases || []).includes(t)) return k;
        if (k.startsWith(t)) return k;
    }
    return null;
}

// target = @mention > reply > raw number/jid token
function resolveTarget(m, args, startIndex) {
    const mentioned = (m.message?.extendedTextMessage?.contextInfo?.mentionedJid) || [];
    if (mentioned.length) return mentioned[0];
    const quoted = m.message?.extendedTextMessage?.contextInfo?.participant;
    if (quoted) return quoted;
    for (let i = startIndex; i < args.length; i++) {
        const tok = args[i].replace(/[^0-9@.:a-zA-Z_-]/g, '');
        if (/^\d{7,15}$/.test(tok)) return `${tok}@s.whatsapp.net`;
        if (tok.includes('@')) return tok;
    }
    return null;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function rowsFor(game, chatId, mode) {
    const g = GAMES[game];
    const keys = mode === 'points' && g.kvPoints ? g.kvPoints(chatId) : g.kv(chatId);
    return keys.map((k) => ({ key: k, rows: system.get(k, {}) || {} }));
}

function display(sock, jid, row, g) {
    const name = (row && (g.rowName(row) || (row.fullJid ? undefined : undefined))) || null;
    let who;
    try { who = economy.getDisplayName(jid); } catch (e) { who = null; }
    return who || name || `+${norm(jid)}`;
}

async function handleGameMod(sock, chatId, senderJid, args, m, botMarker) {
    const prefix = botConfig.getPrefix();
    const send = (text, mentions) => sock.sendMessage(chatId, { text: botMarker + text, contextInfo: mentions ? { mentionedJid: mentions } : undefined });
    const sub = (args[0] || '').toLowerCase();

    const help = () => send(
        `🎮 *GAME MOD TOOLS*\n\n` +
        `Boards I can manage: ${Object.entries(GAMES).map(([k, g]) => `${g.label} (\`${k}\`)`).join(' · ')}\n\n` +
        `▸ \`${prefix} gamemod games\` — storage census per game\n` +
        `▸ \`${prefix} gamemod leaderboard clear <game|all> [confirm]\` — wipe boards (_all_ needs \`confirm\`)\n` +
        `▸ \`${prefix} gamemod points show <game> @user\` — inspect a player's row\n` +
        `▸ \`${prefix} gamemod points set <game> @user <n>\` — set their ${'{metric}'}\n` +
        `▸ \`${prefix} gamemod points remove <game> @user <n|all>\` — take points away\n\n` +
        `Chess extras: \`${prefix} chess difficulty\` (AI strength) · \`${prefix} chess pieces/theme <set>\` (chat look) — Game Mods only.`
    );

    if (!sub || sub === 'help') return help();

    if (sub === 'games') {
        const lines = [];
        for (const [key, g] of Object.entries(GAMES)) {
            const boards = rowsFor(key, chatId);
            const players = boards.reduce((n, b) => n + Object.keys(b.rows).length, 0);
            const top = boards.flatMap((b) => Object.entries(b.rows))
                .map(([jid, r]) => [jid, typeof r[g.metric] === 'number' ? r[g.metric] : -Infinity])
                .sort((a, b) => b[1] - a[1])[0];
            lines.push(`▸ *${g.label}* — ${players} player(s)${top ? ` · leader: ${display(sock, top[0], null, g)} (${top[1]} ${g.metricLabel})` : ''}`);
        }
        return send(`🗂 *GAME STORAGE CENSUS*\n\n${lines.join('\n')}\n\n_ludo / murdermystery keep no leaderboard boards._`);
    }

    if (sub === 'leaderboard' || sub === 'lb') {
        const action = (args[1] || '').toLowerCase();
        if (action !== 'clear' && action !== 'reset') return help();
        const which = (args[2] || '').toLowerCase();
        if (!which) return send(`❓ Which board? \`${prefix} gamemod leaderboard clear <${Object.keys(GAMES).join('|')}|all>\``);
        if (which === 'all' && (args[3] || '').toLowerCase() !== 'confirm') {
            return send(`⚠️ This wipes EVERY game board (chess Elo included). Repeat with \`confirm\`:\n\`${prefix} gamemod leaderboard clear all confirm\`\n_Or clear one game at a time._`);
        }
        const targets = which === 'all' ? Object.keys(GAMES) : [resolveGame(which)].filter(Boolean);
        if (!targets.length) return send(`❌ Unknown game _${which}_. Boards: ${Object.keys(GAMES).join(' · ')} (or \`all\`)`);
        const done = [];
        for (const key of targets) {
            const g = GAMES[key];
            for (const { key: kvKey, rows } of rowsFor(key, chatId)) {
                if (!Object.keys(rows).length) continue;
                system.set(kvKey, {});
                done.push(`${g.label} (${kvKey}: ${Object.keys(rows).length} rows)`);
            }
            if (key === 'quiz') {
                // quiz also renders a per-bot global board — covered above via quiz_scores:global
            }
        }
        return send(done.length
            ? `🧹 Cleared:\n${done.map((d) => `▸ ${d}`).join('\n')}`
            : '🧹 Nothing to clear — those boards are already empty.');
    }

    if (sub === 'points') {
        const op = (args[1] || '').toLowerCase();
        if (!['show', 'set', 'remove', 'reset'].includes(op)) return help();
        const gameKey = resolveGame(args[2]);
        if (!gameKey) return send(`❓ Which game? Boards: ${Object.keys(GAMES).join(' · ')}`);
        const g = GAMES[gameKey];
        const target = resolveTarget(m, args, 3);
        if (!target) return send(`❓ Tag or reply to the player: \`${prefix} gamemod points ${op} ${gameKey} @user ${op === 'show' ? '' : '<n|all>'}\``);

        if (op === 'show') {
            const boards = rowsFor(gameKey, chatId, 'points');
            const hits = [];
            for (const { key, rows } of boards) {
                const row = rows[norm(target)];
                if (row) hits.push(`▸ _${key}_ → ${g.metricLabel}: ${typeof row[g.metric] === 'number' ? row[g.metric] : 'n/a'}${g.metric === 'elo' ? ` (W ${row.wins || 0} / L ${row.losses || 0} / D ${row.draws || 0})` : ''}`);
            }
            return send(hits.length
                ? `👤 ${display(sock, target, null, g)} on *${g.label}*:\n${hits.join('\n')}`
                : `👤 ${display(sock, target, null, g)} has no *${g.label}* record.`);
        }

        if (op === 'reset') { // zero this player on every board of the game
            let touched = 0;
            for (const { key, rows } of rowsFor(gameKey, chatId, 'points')) {
                if (rows[norm(target)]) { delete rows[norm(target)]; system.set(key, rows); touched++; }
            }
            return send(touched
                ? `♻️ Removed ${display(sock, target, null, g)} from *${g.label}* (${touched} board(s)). Fresh record starts next game${gameKey === 'chess' ? ' at 1200 Elo' : ''}.`
                : `👤 No *${g.label}* record for ${display(sock, target, null, g)}.`);
        }

        const rawVal = (args[4] || args[3] || '').toLowerCase();
        const boards = rowsFor(gameKey, chatId, 'points');
        let changed = 0;
        const isAll = rawVal === 'all';
        const num = parseInt(rawVal, 10);
        if (!isAll && !Number.isInteger(num)) {
            return send(`❌ Need a number or \`all\`: \`${prefix} gamemod points ${op} ${gameKey} @user <${op === 'set' ? 'n' : 'n|all'}>\``);
        }
        for (const { key, rows } of boards) {
            const k = norm(target);
            let row = rows[k];
            if (!row) {
                if (op === 'remove' && isAll) continue;
                row = rows[k] = { name: null };
                if (gameKey === 'chess') Object.assign(row, { wins: 0, losses: 0, draws: 0, elo: g.resetMetric || 1200, ai: { wins: 0, losses: 0, draws: 0 } });
                else if (gameKey === 'wordle' || gameKey === 'quiz') Object.assign(row, { points: 0 });
                else if (gameKey === 'ttt') Object.assign(row, { score: 0 });
                else if (gameKey === 'mahjong') Object.assign(row, { played: 0, wins: 0, bestScore: 0, bestTime: 0 });
                else if (gameKey === 'scrabble') Object.assign(row, { played: 0, wins: 0, best: 0, bestWord: '', bestWordScore: 0 });
                else if (gameKey === 'debate') Object.assign(row, { wins: 0, totalScore: 0, debates: 0 });
            }
            try { row.name = economy.getDisplayName(target) || row.name; } catch (e) { /* keep */ }
            const cur = typeof row[g.metric] === 'number' ? row[g.metric] : (g.resetMetric || 0);
            if (op === 'set') row[g.metric] = clamp(num, g.floor, g.max);
            else if (isAll) { delete rows[k]; system.set(key, rows); changed++; continue; }
            else row[g.metric] = clamp(cur - num, g.floor, g.max);
            system.set(key, rows);
            changed++;
        }
        if (!changed) return send(`👤 Nothing to change — ${display(sock, target, null, g)} has no *${g.label}* record${isAll ? '' : ' (use `set` to create one)'}.`);
        return send(`✅ *${g.label}*: ${display(sock, target, null, g)} → ${op === 'set' ? `${g.metricLabel} set to ${clamp(num, g.floor, g.max)}` : isAll ? 'record removed' : `${g.metricLabel} reduced by ${num}`}.${gameKey === 'quiz' ? '\n_This chat\'s quiz board only — global board untouched._' : ''}`);
    }

    return help();
}

module.exports = { handleGameMod, GAMES, resolveGame };
