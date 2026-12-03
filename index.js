require("dotenv").config();
require('./core/wa/libHook');

// 🩹 2026-11-27 Baileys runtime patch (shared chat themes) - must run before Baileys is first required
try { const _bp = require('./core/utils/baileysPatch').apply(); if (_bp !== 'already') console.log('[baileysPatch]', _bp); } catch (e) { /* never block boot */ }

// Force IPv4 first to eliminate 60-90s IPv6 connection hangs on WhatsApp servers
const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (e) {}

// OWNER DIRECTIVE 2026-10-07 ("queued image processing" — approved "I'd
// prefer you go"): every canvas render — current AND future code — flows
// through the render queue automatically (memory brake + serialization +
// telemetry). This MUST run before core/engine requires the renderer
// modules: the patch hooks the shared 'canvas' module cache, so even
// top-level destructured imports (`const { createCanvas } = require('canvas')`)
// receive the gated versions. Escape hatch: RENDERQ_DISABLE=1 + pm2 restart.
require('./core/utils/canvasAutoGate').install();

// OWNER 2026-10-24 ("let's make it faster … the existing overlay being the
// only thing generated on demand, like the fishing"): the mine/fish overlay
// chain costs ~3.9s on the FIRST card after a restart (painter module
// compiles, fonts, lootArt, x264 init) — whichever user fires the first
// .mine eats it. This idle warm runs ONE throwaway mine-card plaster at
// boot+20s so every real haul afterwards pays disk prices (~0.6s fresh
// plaster / ~80ms repeat). Guarded, once, unref'd — never holds the process.
setTimeout(() => {
    try { require('./core/rpg/systems/world/minePov').warm(); } catch (e) { /* lane optional */ }
}, 20000).unref();
// guild cards: pre-bake every guild x every time of day so `.j guild` is a disk read
try { require('./core/rpg/systems/guildwar/guildCardWarmer').schedule(); } catch (e) { /* optional */ }

/*
 * GLOBAL RAM TRAP - ULTRA AGGRESSIVE
 * Intercepts hardcoded library logs that serialize large Buffer objects.
 */
const maskLogs = (originalFn) => {
    return function(...args) {
        const str = args[0];
        // NOTE: Only mask truly noisy library internals that spam the log with large buffers.
        // 'Connection Closed', '440', and similar disconnect signals are LEFT UNMASKED
        // so we can diagnose the "connected but silent" outage pattern.
        if (typeof str === 'string' && (
            str.includes('Removing old closed session') || 
            str.includes('SessionEntry') || 
            str.includes('Closing open session') ||
            str.includes('Ratchet')
        )) {
            return;
        }
        originalFn.apply(console, args);
    };
};

console.log = maskLogs(console.log);
console.info = maskLogs(console.info);
console.warn = maskLogs(console.warn);
console.debug = maskLogs(console.debug);
console.error = maskLogs(console.error);

const express = require('express');
const app = express();
const port = process.env.PORT || 3000;

const fs = require('fs');
const path = require('path');
const { startBot, getBotInstancesHealth } = require('./core/engine');
const { BotConfig } = require('./botConfig');
const connectDB = require('./db');

// Keep-alive endpoint for Render/UptimeRobot - serves a rich dashboard
app.get('/', (req, res) => {
    const uptimeSeconds = process.uptime();
    const uptimeStr = formatUptime(uptimeSeconds);
    const memory = process.memoryUsage();
    const rssMb = (memory.rss / 1024 / 1024).toFixed(1);
    const limitMb = 512;
    const memoryPercent = Math.min((memory.rss / 1024 / 1024 / limitMb) * 100, 100).toFixed(0);

    const healthMap = getBotInstancesHealth ? getBotInstancesHealth() : new Map();
    const instances = [];
    let activeCount = 0;
    let disconnectedCount = 0;
    let qrCount = 0;
    let otherCount = 0; // connecting / logged_out / needs_pairing / unknown

    for (const [botId, health] of healthMap.entries()) {
        instances.push({ botId, ...health });
        if (health.status === 'connected') activeCount++;
        else if (health.status === 'disconnected') disconnectedCount++;
        else if (health.status === 'needs_qr' || health.status === 'needs_pairing') qrCount++;
        else otherCount++; // connecting, logged_out, unknown, etc.
    }

    let overallStatus = 'Healthy';
    let overallClass = 'healthy';
    if (instances.length > 0) {
        if (disconnectedCount === instances.length) {
            overallStatus = 'Offline';
            overallClass = 'down';
        } else if (disconnectedCount > 0 || qrCount > 0 || otherCount > 0) {
            // 💡 FIX: any non-connected bot (including `connecting`, `logged_out`,
            // `needs_pairing`) makes the fleet Degraded. Previously these fell
            // through and the dashboard reported "Healthy" while bots were
            // crash-looping.
            overallStatus = 'Degraded';
            overallClass = 'degraded';
        }
    } else {
        overallStatus = 'Idle';
        overallClass = 'degraded';
    }

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Joker Bot Manager Dashboard</title>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;800&display=swap" rel="stylesheet">
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: 'Outfit', sans-serif;
            background: radial-gradient(circle at top right, #1a1c29, #0f1016);
            color: #f3f4f6;
            min-height: 100vh;
            display: flex;
            justify-content: center;
            align-items: center;
            padding: 20px;
        }
        .container {
            width: 100%;
            max-width: 850px;
            background: rgba(255, 255, 255, 0.03);
            backdrop-filter: blur(16px);
            -webkit-backdrop-filter: blur(16px);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 28px;
            padding: 35px;
            box-shadow: 0 30px 60px rgba(0, 0, 0, 0.4);
        }
        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 30px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
            padding-bottom: 20px;
        }
        .header-title h1 {
            font-size: 26px;
            font-weight: 800;
            letter-spacing: -0.5px;
            background: linear-gradient(135deg, #a78bfa, #818cf8);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
        }
        .header-title p {
            font-size: 13px;
            color: #9ca3af;
            margin-top: 4px;
        }
        .status-pill {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 16px;
            border-radius: 50px;
            font-weight: 600;
            font-size: 13px;
        }
        .status-pill.healthy {
            background: rgba(52, 211, 153, 0.1);
            border: 1px solid rgba(52, 211, 153, 0.2);
            color: #34d399;
        }
        .status-pill.degraded {
            background: rgba(245, 158, 11, 0.1);
            border: 1px solid rgba(245, 158, 11, 0.2);
            color: #fbbf24;
        }
        .status-pill.down {
            background: rgba(239, 68, 68, 0.1);
            border: 1px solid rgba(239, 68, 68, 0.2);
            color: #f87171;
        }
        .pulse-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background-color: currentColor;
            box-shadow: 0 0 8px currentColor;
            animation: pulse 1.8s infinite;
        }
        @keyframes pulse {
            0% { transform: scale(0.95); opacity: 0.5; }
            50% { transform: scale(1.1); opacity: 1; }
            100% { transform: scale(0.95); opacity: 0.5; }
        }
        .stats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }
        .stat-card {
            background: rgba(255, 255, 255, 0.015);
            border: 1px solid rgba(255, 255, 255, 0.04);
            border-radius: 18px;
            padding: 20px;
        }
        .stat-label {
            font-size: 12px;
            color: #9ca3af;
            text-transform: uppercase;
            letter-spacing: 1.2px;
            margin-bottom: 6px;
        }
        .stat-value {
            font-size: 22px;
            font-weight: 600;
            color: #f3f4f6;
        }
        .progress-bar {
            width: 100%;
            height: 6px;
            background: rgba(255, 255, 255, 0.06);
            border-radius: 10px;
            margin-top: 12px;
            overflow: hidden;
        }
        .progress-fill {
            height: 100%;
            border-radius: 10px;
            background: linear-gradient(90deg, #6366f1, #818cf8);
        }
        .progress-fill.warn {
            background: linear-gradient(90deg, #f59e0b, #fbbf24);
        }
        .progress-fill.danger {
            background: linear-gradient(90deg, #ef4444, #f87171);
        }
        .section-title {
            font-size: 16px;
            font-weight: 600;
            margin-bottom: 15px;
            color: #d1d5db;
            letter-spacing: 0.5px;
        }
        .bot-list {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .bot-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: rgba(255, 255, 255, 0.015);
            border: 1px solid rgba(255, 255, 255, 0.04);
            border-radius: 16px;
            padding: 16px 20px;
            transition: all 0.25s ease;
        }
        .bot-item:hover {
            border-color: rgba(255, 255, 255, 0.08);
            background: rgba(255, 255, 255, 0.03);
            transform: translateY(-1px);
        }
        .bot-info {
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .bot-name {
            font-weight: 600;
            font-size: 16px;
            color: #f3f4f6;
        }
        .bot-id {
            font-size: 11px;
            color: #6b7280;
            font-family: monospace;
        }
        .bot-status-container {
            display: flex;
            align-items: center;
            gap: 15px;
        }
        .bot-status {
            font-size: 12px;
            font-weight: 600;
            padding: 6px 12px;
            border-radius: 50px;
            text-transform: capitalize;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .bot-status.connected { background: rgba(52, 211, 153, 0.15); border: 1px solid rgba(52, 211, 153, 0.25); color: #34d399; }
        .bot-status.connecting { background: rgba(251, 191, 36, 0.15); border: 1px solid rgba(251, 191, 36, 0.25); color: #fbbf24; }
        .bot-status.needs_qr { background: rgba(167, 139, 250, 0.15); border: 1px solid rgba(167, 139, 250, 0.25); color: #a78bfa; }
        .bot-status.logged_out { background: rgba(244, 63, 94, 0.15); border: 1px solid rgba(244, 63, 94, 0.25); color: #f43f5e; }
        .bot-status.disconnected { background: rgba(248, 113, 113, 0.15); border: 1px solid rgba(248, 113, 113, 0.25); color: #f87171; }
        
        .bot-meta {
            font-size: 11px;
            color: #9ca3af;
            text-align: right;
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 120px;
        }
        .bot-meta span {
            color: #ef4444;
            font-size: 10px;
        }
        .no-bots {
            text-align: center;
            padding: 30px;
            color: #6b7280;
            font-size: 14px;
            background: rgba(255, 255, 255, 0.01);
            border: 1px dashed rgba(255, 255, 255, 0.05);
            border-radius: 16px;
        }
        .footer {
            margin-top: 35px;
            font-size: 11px;
            color: #4b5563;
            text-align: center;
            border-top: 1px solid rgba(255, 255, 255, 0.06);
            padding-top: 20px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        .footer-guardian {
            display: flex;
            align-items: center;
            gap: 6px;
            color: #818cf8;
        }
        .guardian-active-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background-color: #818cf8;
            animation: pulse 1s infinite;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <div class="header-title">
                <h1>Joker Bot Manager</h1>
                <p>Render Free Tier Optimization Console</p>
            </div>
            <div class="status-pill ${overallClass}">
                <div class="pulse-dot"></div>
                ${overallStatus}
            </div>
        </div>

        <div class="stats-grid">
            <div class="stat-card">
                <div class="stat-label">RAM Usage</div>
                <div class="stat-value">${rssMb} MB / ${limitMb} MB</div>
                <div class="progress-bar">
                    <div class="progress-fill ${memoryPercent > 80 ? 'danger' : memoryPercent > 65 ? 'warn' : ''}" style="width: ${memoryPercent}%"></div>
                </div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Uptime</div>
                <div class="stat-value">${uptimeStr}</div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Active Bots</div>
                <div class="stat-value">${activeCount} / ${instances.length} Online</div>
            </div>
        </div>

        <div class="section-title">Spawned Tenant Instances</div>
        <div class="bot-list">
            ${instances.length === 0 ? '<div class="no-bots">No bot instances have registered yet. Spawning in progress...</div>' : ''}
            ${instances.map(bot => {
                const dateStr = new Date(bot.lastUpdated).toLocaleTimeString();
                const statusClass = bot.status;
                const errText = bot.error ? `<span>${bot.error}</span>` : '';
                return `
                <div class="bot-item">
                    <div class="bot-info">
                        <div class="bot-name">${bot.name}</div>
                        <div class="bot-id">ID: ${bot.botId}</div>
                    </div>
                    <div class="bot-status-container">
                        <div class="bot-meta">
                            Last State Sync: &nbsp;${dateStr}
                            ${errText}
                        </div>
                        <div class="bot-status ${statusClass}">
                            <div class="pulse-dot" style="animation-duration: 2.5s"></div>
                            ${bot.status.replace('_', ' ')}
                        </div>
                    </div>
                </div>
                `;
            }).join('')}
        </div>

        <div class="footer">
            <div>&copy; 2026 Joker Multi-Tenant Manager</div>
            <div class="footer-guardian">
                <div class="guardian-active-dot"></div>
                Render Guardian Active (Self-Healing Enabled)
            </div>
        </div>
    </div>
</body>
</html>
    `;
    res.send(html);
});

function formatUptime(seconds) {
    const d = Math.floor(seconds / (3600*24));
    const h = Math.floor(seconds % (3600*24) / 3600);
    const m = Math.floor(seconds % 3600 / 60);
    const s = Math.floor(seconds % 60);

    const dDisplay = d > 0 ? d + "d " : "";
    const hDisplay = h > 0 ? h + "h " : "";
    const mDisplay = m > 0 ? m + "m " : "";
    const sDisplay = s + "s";
    return dDisplay + hDisplay + mDisplay + sDisplay;
}

// ============================================================
// ⚠️ DEPLOY NOTIFY (2026-10-11, owner: "if there's gonna be a commit and a
// restart the bot should send a message saying any active game might be
// interrupted because an update is pushing to the GCs marked as RPG")
// The deploy script curls this endpoint BEFORE `pm2 restart` so every
// RPG-marked GC gets a heads-up while the bot is still connected. Fire-and-
// forget from the deploy side: messages flush before the restart lands.
app.use(express.json());
app.post('/notify-deploy', async (req, res) => {
    try {
        const engine = require('./core/engine');
        const sock = engine.getSock ? engine.getSock() : null;
        if (!sock) {
            return res.status(503).json({ ok: false, reason: 'socket-not-ready' });
        }
        // Process-level identity (no ALS context here) — same resolution the
        // Guild War tick broadcast uses.
        let botId = 'global';
        try { botId = require('./core/utils/botInstance').resolveBotId(); } catch (e) {}
        const system = require('./core/utils/system');
        const gcs = system.get(`gw_rpg_gcs_${botId}`, []) || [];
        const message = (req.body && typeof req.body.message === 'string' && req.body.message.trim())
            ? req.body.message.trim()
            : "⚠️ *UPDATE INCOMING* 🛠️\n\nA bot update is being pushed right now — any active game (solo quests, Abyss runs, Guild Wars) may be interrupted in the next minute or two.\n\nAfter the update: interrupted quest fights (solo + group) auto-continue on their own within ~30s · Abyss fights → `.j abyss resume`\n\nSorry for the bump!";
        let sent = 0;
        const failed = [];
        for (const gc of gcs) {
            try {
                await sock.sendMessage(gc, { text: message });
                sent++;
                await new Promise((r) => setTimeout(r, 400)); // gentle pacing
            } catch (e) {
                failed.push(gc);
            }
        }
        console.log(`⚠️ [DeployNotify] bot=${botId} sent=${sent}/${gcs.length} failed=${failed.length}`);
        return res.json({ ok: true, botId, sent, total: gcs.length, failed });
    } catch (e) {
        console.error('[DeployNotify] error:', e.message);
        return res.status(500).json({ ok: false, error: e.message });
    }
});

// ============================================================
// 🧪 QA send endpoint (2026-11-08 speed test, owner-sanctioned).
// Token-guarded; file-path based so heavy rendering stays out of
// the bot process. POST { jid, kind: image|video|text, path, caption }
// with header x-qa-token.
app.post('/qa-send', async (req, res) => {
    try {
        if ((req.headers['x-qa-token'] || '') !== 'qa-oat-2026-x7') {
            return res.status(403).json({ ok: false, reason: 'bad-token' });
        }
        const efs = require('fs');
        const engine = require('./core/engine');
        const sock = engine.getSock ? engine.getSock() : null;
        if (!sock) return res.status(503).json({ ok: false, reason: 'socket-not-ready' });
        const { jid, kind, path: fp, caption } = req.body || {};
        if (!jid || !String(jid).endsWith('@g.us')) return res.status(400).json({ ok: false, reason: 'bad-jid' });
        if (!['image', 'video', 'text'].includes(kind)) return res.status(400).json({ ok: false, reason: 'bad-kind' });
        let content;
        let bytes = 0;
        if (kind === 'text') {
            content = { text: String(caption || '[QA]').slice(0, 300) };
        } else {
            if (!fp || !efs.existsSync(fp)) return res.status(400).json({ ok: false, reason: 'no-file' });
            const buf = efs.readFileSync(fp);
            bytes = buf.length;
            if (bytes > 30 * 1024 * 1024) return res.status(413).json({ ok: false, reason: 'too-big' });
            content = kind === 'image'
                ? { image: buf, caption: String(caption || '').slice(0, 160) }
                : { video: buf, caption: String(caption || '').slice(0, 160) };
        }
        const t0 = Date.now();
        await sock.sendMessage(jid, content);
        const sendMs = Date.now() - t0;
        console.log(`🧪 [QASend] kind=${kind} bytes=${bytes} sendMs=${sendMs}`);
        return res.json({ ok: true, sendMs, bytes });
    } catch (e) {
        console.error('QA send error:', e.message);
        return res.status(500).json({ ok: false, error: e.message });
    }
});

app.get('/qa-groups', async (req, res) => {
    try {
        if ((req.headers['x-qa-token'] || '') !== 'qa-oat-2026-x7') {
            return res.status(403).json({ ok: false, reason: 'bad-token' });
        }
        const engine = require('./core/engine');
        const sock = engine.getSock ? engine.getSock() : null;
        if (!sock) return res.status(503).json({ ok: false, reason: 'socket-not-ready' });
        const groups = await sock.groupFetchAllParticipating();
        const all = Object.entries(groups || {}).map(([jid, info]) => ({
            jid, subject: info.subject || '', participants: (info.participants || []).length,
        }));
        const hits = all.filter((g) => /joker|subaru|omni|qa|test/i.test(g.subject));
        return res.json({ ok: true, total: all.length, hits });
    } catch (e) {
        return res.status(500).json({ ok: false, error: e.message });
    }
});

app.listen(port, '0.0.0.0', () => {
  console.log(`📡 Keep-alive server listening on port ${port}`);
});

// ============================================================
// 💓 EVENT LOOP HEARTBEAT
// Prints every 30s. If this stops printing during a freeze,
// the Node.js event loop itself is blocked (not a socket issue).
// If this keeps printing but messages stop → zombie socket.
// ============================================================
setInterval(() => {
    const mem = process.memoryUsage();
    const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
    const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(1);
    console.log(`💓 [Heartbeat] ALIVE | uptime=${Math.floor(process.uptime())}s | rss=${rssMb}MB | heap=${heapMb}MB`);
}, 30000);

// ============================================================
// 🧟 ZOMBIE SOCKET DETECTOR
// Tracks the last time messages.upsert fired across all bots.
// If the bot is 'connected' but silent for 4+ minutes in an
// active chat window, this triggers a process.exit so Render
// restarts cleanly instead of staying in zombie state.
// ============================================================
// Engine calls this whenever a real (non-stale) message is processed
function recordUpsert(botId) {
    // No-op: Zombie socket detector disabled to prevent false-positive reboots during quiet hours.
}

module.exports = module.exports || {};
module.exports.recordUpsert = recordUpsert;

// Self-healing connection guardian (specifically for Render Free Tier stability)
const BOOT_GRACE_PERIOD = 5 * 60 * 1000; // 5 minutes grace period on startup
const DISCONNECT_TIMEOUT = 5 * 60 * 1000; // 5 minutes maximum disconnected state allowed
const spawnTime = Date.now();
const disconnectedTimestamps = new Map(); // botId -> timestamp

setInterval(() => {
    const uptime = Date.now() - spawnTime;
    if (uptime < BOOT_GRACE_PERIOD) return; // Wait until grace period passes
    try { if (require('./core/games/quiz').anyActive()) return; } catch (_) { /* quiz module optional */ }   // never reboot mid-quiz

    const healthMap = getBotInstancesHealth ? getBotInstancesHealth() : new Map();
    let needsReboot = false;
    let stuckBotName = '';

    for (const [botId, health] of healthMap.entries()) {
        const isLoggedOut = health.status === 'logged_out' || 
                            (health.error && (health.error.includes('401') || health.error.toLowerCase().includes('logged out')));
        if (health.status === 'disconnected' && !isLoggedOut) {
            if (!disconnectedTimestamps.has(botId)) {
                disconnectedTimestamps.set(botId, Date.now());
            } else {
                const disconnectedDuration = Date.now() - disconnectedTimestamps.get(botId);
                if (disconnectedDuration > DISCONNECT_TIMEOUT) {
                    needsReboot = true;
                    stuckBotName = health.name;
                    break;
                }
            }
        } else {
            disconnectedTimestamps.delete(botId);
        }
    }

    if (needsReboot) {
        console.error(`🚨 [Guardian] Bot instance '${stuckBotName}' is unresponsive. Triggering container restart...`);
        process.exit(1);
    }
}, 30000);

async function boot() {
    // Kill Switch Check
    if (process.env.BOT_ACTIVE === 'false') {
        console.log("🛑 Kill Switch Triggered (BOT_ACTIVE=false). Manager shutting down...");
        process.exit(0);
    }

    // 💡 SANDBOX AUTO-SAVE: save all active sandboxes on process exit
    // so data isn't lost when the bot restarts.
    async function gracefulShutdown() {
        try {
            const engine = require('./core/engine');
            if (typeof engine.saveAllSandboxes === 'function') {
                await engine.saveAllSandboxes();
            }
        } catch (e) {
            console.error('🧪 [Sandbox] Graceful shutdown save failed:', e.message);
        }
        process.exit(0);
    }
    process.on('SIGTERM', gracefulShutdown);
    process.on('SIGINT', gracefulShutdown);

    console.log(" Multi-Tenant Manager Booting...");

    // ── 3-tenant pm2 split support (2026-10-03) ─────────────────────────
    // In split-process mode each pm2 app runs ONE tenant (BOT_INSTANCE).
    //   START_DELAY_MS    - staggers boots across processes so tenants never
    //                       reconnect to WhatsApp simultaneously (same-IP
    //                       multi-device rate limit → slow/failed relogin).
    //   GLOBAL_SCHEDULERS - the schedulers below are GLOBAL-DB (they iterate
    //                       every user in the economy, not one tenant): wealth
    //                       tax, raid spawn/voting, bounty expiry, passive
    //                       regen. Exactly ONE process per fleet must run them
    //                       or their effects stack 3x. Default '1' keeps the
    //                       single-process behaviour intact.
    const RUN_GLOBAL_SCHEDULERS = (process.env.GLOBAL_SCHEDULERS || '1') !== '0';
    const START_DELAY_MS = parseInt(process.env.START_DELAY_MS || '0', 10) || 0;
    if (START_DELAY_MS > 0) {
        console.log(`⏳ [Split] START_DELAY_MS=${START_DELAY_MS} - delaying boot to stagger WhatsApp reconnects...`);
        await new Promise(resolve => setTimeout(resolve, START_DELAY_MS));
    }

    // 1. Connect to Shared Database once
    await connectDB();

    // 2. Identify bot instances
    const instancesDir = path.join(__dirname, 'instances');
    if (!fs.existsSync(instancesDir)) {
        console.error("❌ /instances folder not found!");
        process.exit(1);
    }

    let folders = fs.readdirSync(instancesDir).filter(f => {
        return fs.statSync(path.join(instancesDir, f)).isDirectory();
    });

    const selectedInstances = (process.env.BOT_INSTANCES || process.env.BOT_INSTANCE || '')
        .split(',')
        .map(name => name.trim())
        .filter(Boolean);

    if (selectedInstances.length > 0) {
        // Case-insensitive match so BOT_INSTANCE=subaru matches the Subaru folder
        const selectedLower = new Set(selectedInstances.map(n => n.toLowerCase()));
        folders = folders.filter(folder => selectedLower.has(folder.toLowerCase()));
        console.log(`🎯 Instance filter active: ${selectedInstances.join(', ')}`);
    }

    if (folders.length === 0) {
        console.warn("⚠️ No bot instances found in /instances. Please create a folder with botConfig.json.");
        return;
    }

    // 3. Schedule weekly wealth tax (Phase 1 - Economy Rebalance)
    // (GLOBAL_SCHEDULERS gate: global-DB scheduler → runs on ONE process only)
    if (RUN_GLOBAL_SCHEDULERS) try {
      const economy = require('./core/rpg/systems/economy/economy');
      if (typeof economy.scheduleWealthTax === 'function') {
        economy.scheduleWealthTax();
        console.log("💸 Wealth tax scheduler initialized.");
      }
    } catch (e) {
      console.error("Failed to init wealth tax scheduler:", e.message);
    }

    // 3b. (REMOVED 2026-10-03, GW overhaul: bank interest + auto loan
    // penalties are gone — loans are no-interest, GM-approved support.)

    // 3c. Schedule weekly raid spawn + voting round resolver (Phase 5 - Avatar Raid)
    // (GLOBAL_SCHEDULERS gate: global-DB scheduler → runs on ONE process only)
    if (RUN_GLOBAL_SCHEDULERS) try {
      const raidSystem = require('./core/rpg/systems/adventures/raidSystem');
      // Spawn raid boss if it doesn't exist for this week (runs on boot + every hour)
      const checkAndSpawnRaid = async () => {
        try {
          const existing = await raidSystem.getRaidStatus();
          if (!existing) {
            // Estimate active player count from economy
            const economy = require('./core/rpg/systems/economy/economy');
            const econInfo = economy.getGlobalEconomyStats ? economy.getGlobalEconomyStats() : { totalUsers: 50 };
            const activeCount = econInfo.totalUsers || 50;
            const result = await raidSystem.spawnWeeklyRaid(activeCount);
            if (result.success) {
              console.log(`[RaidSystem] Spawned weekly raid: ${result.raid.bossName}`);
            }
          }
        } catch (e) {
          console.error('[RaidSystem] Spawn check failed:', e.message);
        }
      };
      // Check on boot (delayed 2 min so DB is ready), then every hour
      setTimeout(checkAndSpawnRaid, 2 * 60 * 1000);
      setInterval(checkAndSpawnRaid, 60 * 60 * 1000);

      // Voting round resolver - runs every 30s to check if voting window closed
      const resolveRaidRound = async () => {
        try {
          await raidSystem.resolveVotingRound();
        } catch (e) {
          // Silent - raid may not exist yet
        }
      };
      setInterval(resolveRaidRound, 30 * 1000);

      console.log("⚔️ Raid scheduler initialized (spawn check every 1h, voting resolver every 30s).");
    } catch (e) {
      console.error("Failed to init raid scheduler:", e.message);
    }

    // 3d. Schedule daily bounty expiry (Phase 6 - Bounty System)
    // (GLOBAL_SCHEDULERS gate: global-DB scheduler → runs on ONE process only)
    if (RUN_GLOBAL_SCHEDULERS) try {
      const bountySystem = require('./core/rpg/systems/adventures/bountySystem');
      const ONE_DAY = 24 * 60 * 60 * 1000;
      // First run in 30 min, then daily
      setTimeout(() => {
        bountySystem.expireOldBounties().catch(e => console.error('[Bounty] Expire failed:', e.message));
        setInterval(() => {
          bountySystem.expireOldBounties().catch(e => console.error('[Bounty] Expire failed:', e.message));
        }, ONE_DAY);
      }, 30 * 60 * 1000);
      console.log("💰 Bounty expiry scheduler initialized (runs every 24h).");
    } catch (e) {
      console.error("Failed to init bounty scheduler:", e.message);
    }


    // 3f. Out-of-combat passive regen scheduler (AUDIT FIX 2026-08-01)
    // Skill-tree passives (e.g. Dragon God's "Soul of the Deep": +2-6% HP/turn,
    // +5-13% MP/turn) and class passives with effect:'regen' (e.g. Druid's
    // Nature's Wrath: +5 HP/turn) were ONLY applied during combat rounds.
    // Outside combat, players had no regen at all - they could only heal via
    // .g hospital. Now a global tick runs every 60s and applies passive regen
    // to ALL users with persistent HP below max.
    //
    // Design notes:
    //   - 60s tick = "1 turn" out of combat (combat turns are ~1-5s).
    //   - Regen is CAPPED at maxHP - no overheal.
    //   - Only users with currentHP < maxHP are touched (efficient).
    //   - Reads the same passive definitions the combat engine uses, so
    //     there's ONE source of truth.
    //   - Non-fatal: any error for one user doesn't break the tick.
    try {
      const economy = require('./core/rpg/systems/economy/economy');
      const classSystem = require('./core/rpg/systems/characters/classSystem');
      const progression = require('./core/rpg/systems/characters/progression');
      const skillTreeMod = require('./core/rpg/systems/characters/skillTree');

      const OUT_OF_COMBAT_TICK_MS = 60 * 1000; // 60s = 1 "turn"

      // 💡 AUDIT FIX 2026-08-01 (Round 5): comprehensive rewrite of the
      // out-of-combat regen scheduler. Fixes 4 bugs from the Round 1 version:
      //
      // BUG 1: user.class is a STRING (e.g. 'FIGHTER'), not an object. The
      //   old code did `user.class?.passive` which is undefined for strings.
      //   Class passive regen (Fighter Tenacity +3, Druid Nature's Wrath +5)
      //   was NEVER applied out of combat. Now resolves via getUserClass().
      //
      // BUG 2: No in-combat check. Users in combat got DOUBLE regen - once
      //   from the combat tick (applySkillPassivesPerTurn) and once from
      //   this scheduler. Now skips users with an active game state.
      //
      // BUG 3: manaRegenPerTurn was ignored. Soul of the Deep grants +5-13%
      //   MP/turn but the out-of-combat scheduler only healed HP. Now also
      //   restores MP (stored on user.stats.currentMP, same as HP).
      //
      // BUG 4: Performance - getBaseStats() is expensive (calls
      //   getEquipmentStats + summon trial passives). Calling it for every
      //   user every 60s caused event loop lag on 3400+ users. Now caches
      //   maxHP per user + invalidates on level-up (detected via user.level
      //   change). Falls back to a lightweight maxHP estimate if cache miss.
      const maxHPCache = new Map(); // userId → { level, maxHP }
      let guildAdventureRef = null;
      try { guildAdventureRef = require('./core/rpg/systems/adventures/guildAdventure'); } catch (e) {}

      // ⚔️ Guild War boot (overhaul 2026-10-03): combat hooks + recovery
      try {
        const gw = require('./core/rpg/systems/guildwar/index');
        gw.installCombatHooks();
        gw.state.recoverOnBoot().then((n) => {
          if (n.length) console.log(`⚔️ [GuildWar] recovered in-flight events: ${n.map((e) => `${e.eventId}:${e.state}`).join(', ')}`);
        }).catch(() => {});
      } catch (e) { console.error('[GuildWar] boot init failed:', e.message); }

      const applyOutOfCombatPassiveRegen = async () => {
        try {
          const economyData = economy.economyData;
          if (!economyData || typeof economyData.entries !== 'function') return;
          let touched = 0;
          let skipped = 0;
          for (const [userId, user] of economyData.entries()) {
            try {
              if (!user) continue;
              // BUG 2 FIX: skip users in active combat
              // 💡 CROSS-BOT FIX 2026-09-20: battle state is now bot-scoped
              // (Joker battles are invisible to Subaru and vice versa), so
              // the regen pass uses an explicit any-bot check instead of a
              // scoped lookup - a player fighting on EITHER bot must not be
              // passively healed mid-battle.
              if (guildAdventureRef && typeof guildAdventureRef.isUserInAnyCombat === 'function') {
                if (guildAdventureRef.isUserInAnyCombat(userId)) { skipped++; continue; }
                // Group combat covered by the same scan (solo + group states)
              }

              // BUG 1 FIX: resolve class properly. user.class is a STRING.
              const userClass = economy.getUserClass(userId);
              if (!userClass) continue; // no class = can't have passives
              const classId = userClass.id || userClass.name?.toUpperCase() || 'FIGHTER';

              // BUG 4 FIX: cache maxHP, invalidate on level change
              const userLevel = user.level || 1;
              let maxHP;
              const cached = maxHPCache.get(userId);
              if (cached && cached.level === userLevel) {
                maxHP = cached.maxHP;
              } else {
                // Cache miss - compute + cache. This is the expensive path
                // but only runs on first tick or after level-up.
                const baseStats = progression.getBaseStats(userId, classId);
                maxHP = baseStats?.hp || 100;
                maxHPCache.set(userId, { level: userLevel, maxHP });
              }

              const currentHP = economy.getPersistentHP(userId, maxHP);
              if (currentHP >= maxHP) continue; // full HP, skip

              // Compute regen rate from:
              //   1. Class passive effect:'regen' (flat HP/turn)
              //   2. Skill-tree passiveEffects.hpRegenPerTurn (% of maxHP/turn)
              let flatRegen = 0;
              let pctRegen = 0;
              let manaPctRegen = 0;

              // BUG 1 FIX: read passive from the resolved class object
              const classPassive = userClass.passive;
              if (classPassive && classPassive.effect === 'regen') {
                flatRegen += Number(classPassive.value) || 0;
              }

              // Skill-tree passives (iterate lineage + learned skills)
              if (user.skills) {
                const lineage = classSystem.getLineage(classId) || [];
                const seen = new Set();
                for (const cId of lineage) {
                  const tree = skillTreeMod.SKILL_TREES[cId.toUpperCase()];
                  if (!tree) continue;
                  for (const [, treeData] of Object.entries(tree.trees || {})) {
                    for (const [skillId, skill] of Object.entries(treeData.skills || {})) {
                      if (!skill.passive) continue;
                      const level = user.skills[skillId] || 0;
                      if (level < 1) continue;
                      if (seen.has(skillId)) continue;
                      seen.add(skillId);
                      const pe = skill.passiveEffects;
                      if (!pe) continue;
                      if (Array.isArray(pe.hpRegenPerTurn)) {
                        const idx = Math.min(level - 1, pe.hpRegenPerTurn.length - 1);
                        const val = pe.hpRegenPerTurn[idx];
                        if (typeof val === 'number' && val > pctRegen) pctRegen = val;
                      }
                      // BUG 3 FIX: also read manaRegenPerTurn
                      if (Array.isArray(pe.manaRegenPerTurn)) {
                        const idx = Math.min(level - 1, pe.manaRegenPerTurn.length - 1);
                        const val = pe.manaRegenPerTurn[idx];
                        if (typeof val === 'number' && val > manaPctRegen) manaPctRegen = val;
                      }
                    }
                  }
                }
              }

              const pctHeal = Math.floor(maxHP * pctRegen);
              const totalHeal = flatRegen + pctHeal;
              if (totalHeal <= 0 && manaPctRegen <= 0) continue; // no regen passive, skip

              // Apply HP regen
              if (totalHeal > 0) {
                const newHP = Math.min(maxHP, currentHP + totalHeal);
                const actualHeal = newHP - currentHP;
                if (actualHeal > 0) {
                  economy.setPersistentHP(userId, newHP, maxHP);
                  touched++;
                }
              }

              // BUG 3 FIX: apply MP regen (out-of-combat)
              // MP is stored on user.stats.currentMP (same pattern as HP).
              // maxMP = 100 + level bonuses (mirrors getBaseStats maxEnergy formula).
              if (manaPctRegen > 0) {
                try {
                  const maxMP = 100 + ((userLevel - 1) * 15);
                  const currentMP = typeof user.stats?.currentMP === 'number'
                    ? user.stats.currentMP
                    : maxMP; // lazy-init to max
                  if (currentMP < maxMP) {
                    const mpHeal = Math.floor(maxMP * manaPctRegen);
                    const newMP = Math.min(maxMP, currentMP + mpHeal);
                    if (newMP > currentMP) {
                      if (!user.stats) user.stats = {};
                      user.stats.currentMP = newMP;
                      economy.scheduleSave(userId);
                    }
                  }
                } catch (mpErr) {
                  // Non-fatal - MP regen is best-effort
                }
              }
            } catch (userErr) {
              // Non-fatal - one user's error shouldn't break the tick
            }
          }
          if (touched > 0) {
            console.log(`🌊 [PassiveRegen] Out-of-combat regen: ${touched} user(s) healed, ${skipped} in combat (skipped).`);
          }
        } catch (tickErr) {
          console.error('[PassiveRegen] Tick failed:', tickErr.message);
        }
      };

      // First run in 5 min (let DB settle), then every 60s.
      // (GLOBAL_SCHEDULERS gate: the boot block above also wires the per-process
      //  Guild War combat hooks + recoverOnBoot - those MUST stay on every
      //  process; only the global regen timers are single-owner.)
      if (RUN_GLOBAL_SCHEDULERS) {
        setTimeout(applyOutOfCombatPassiveRegen, 5 * 60 * 1000);
        setInterval(applyOutOfCombatPassiveRegen, OUT_OF_COMBAT_TICK_MS);
        console.log("🌊 Out-of-combat passive regen scheduler initialized (runs every 60s).");
      } else {
        console.log("🌊 Out-of-combat passive regen: skipped here (GLOBAL_SCHEDULERS=0 - fleet owner runs it).");
      }
    } catch (e) {
      console.error("Failed to init passive regen scheduler:", e.message);
    }

    // 4. Start each instance with a stagger delay
    for (let i = 0; i < folders.length; i++) {
        const folder = folders[i];
        const instancePath = path.join(instancesDir, folder);
        const configPath = path.join(instancePath, 'botConfig.json');
        
        if (fs.existsSync(configPath)) {
            // Create a dedicated config instance for this bot
            const config = new BotConfig(instancePath);
            if (!config.isEnabled()) {
                console.log(`🔇 Skipping disabled bot: ${config.getBotName()} [${config.getBotId()}]`);
                continue;
            }
            console.log(`📡 Spawning bot: ${config.getBotName()} [${config.getBotId()}]`);
            startBot(config);

            // Add a stagger delay between bot startups (except the last one)
            if (i < folders.length - 1) {
                console.log(`⏳ Waiting 15s before spawning next bot to prevent conflicts...`);
                await new Promise(resolve => setTimeout(resolve, 15000));
            }
        } else {
            console.warn(`⚠️ Skipping instance '${folder}': botConfig.json missing.`);
        }
    }
}

if (require.main === module) {
    // 🫀 event-loop stall canary (2026-10-06): a sync spin hung a bot >1h with
    // every in-process watchdog equally blocked. The canary child survives the
    // stall and SIGKILLs us so pm2 restarts within ~90s. LIVENESS_CANARY=0 off.
    try {
        require('./core/utils/livenessCanary').arm();
    } catch (e) {
        console.error('[Liveness] canary failed to arm (non-fatal):', e.message);
    }

    boot();

    // 🃏 SUMMONS OVERHAUL (2026-11-06): the Digimon sprite warm-up was removed
    // with the old summon system (summonSprites/summonRegistry modules deleted;
    // the asset bank itself stays at core/rpgasset/summons/).
}
