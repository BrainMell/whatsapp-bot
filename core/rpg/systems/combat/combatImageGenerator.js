// ============================================
// 🎨 COMBAT IMAGE GENERATOR - GO MICROSERVICE CLIENT
// ============================================
// Generates static PNG combat scenes OR animated MP4 combat scenes
// via the Go microservice.
//
// Static PNG  → /api/combat         (default)
// Animated MP4 → /api/combat/animated (when options.action is set)
//
// The animated endpoint falls back to static PNG server-side if anything
// goes wrong, so callers can always assume a successful response contains
// either a PNG (image/png) or MP4 (video/mp4) buffer.

const goService = require('../../../utils/goImageService'); // 💡 singleton (PERF PATCH 2026-07-27)
const botConfig = require('../../../../botConfig');

/**
 * Build the standard combat payload (shared by static + animated endpoints).
 */
// 🔮 ARCANECORE PARITY (2026-12-04): render this player's Core sprite (base64 PNG,
// transparent) so the Go fallback card / encounter scene can hover it beside the
// fighter - same art the Node canvas card paints via battle.js paintCores.
// Respects ARCANE_CORE_BATTLE=0; silent null on any failure (cosmetic only).
function coreSpriteFor(src) {
    try {
        if (process.env.ARCANE_CORE_BATTLE === '0') return null;
        if (!src || src._isSummon || src.mode === 'summon') return null;
        const hp = Number(src.currentHP ?? src.stats?.hp ?? src.hp ?? 0);
        if (!(hp > 0)) return null;
        const jid = src.jid || src.userId || src.id;
        if (!jid || typeof jid !== 'string' || !jid.includes('@')) return null;
        const battle = require('../arcanecore/battle');
        const sb = battle.spriteBuffer(jid, battle.currentPhase());
        if (!sb || !sb.png) { if (process.env.ARCANE_DIAG === '1') console.log('[CoreDiag] go sprite empty for', jid); return null; }
        return { sprite: sb.png.toString('base64'), glow: Array.isArray(sb.glow) ? sb.glow.slice(0, 3) : null };
    } catch (e) { if (process.env.ARCANE_DIAG === '1') console.log('[CoreDiag] go sprite failed:', e && e.message); return null; }
}

function buildPayload(players, enemies, options = {}) {
    return {
        players: players.map(p => ({
            name: String(p.name || 'Unknown'),
            // 💡 TICKET #b4f7aa (2026-09-21): fall back to APPRENTICE, the same
            // fallback the character sheet uses (CLASS_SPRITE_SETS.APPRENTICE in
            // profileCardRenderer) - combat previously fell back to a DIFFERENT
            // class ('FIGHTER'), so unknown/mod-created classes rendered a
            // different sprite in combat than on their character sheet.
            // 💀 FIX 2026-10-11 (owner fight-card audit): guildAdventure's
            // CLASSES entries carry NO `id` field, so p.class?.id was undefined
            // and String(p.class) serialized the whole object as
            // "[object Object]" - the Go registry missed and EVERY base-class
            // hero rendered as Fighter1 in battle while the QUESTSTART portrait
            // (which sends userClass.id) showed the real class. Resolve the id
            // through .name too, drop objects entirely, and normalize the case
            // so the payload always carries a registry-shaped key ("NECROMANCER").
            class: String(
                p.class?.id ||
                (typeof p.class?.name === 'string' ? p.class.name : '') ||
                (typeof p.class === 'string' ? p.class : '') ||
                'APPRENTICE'
            ).trim().toUpperCase(),
            level: Math.floor(Number(p.level) || 1),
            hp: Math.floor(Number(p.currentHP ?? p.stats?.hp ?? p.hp ?? 0)),
            maxHp: Math.floor(Number(p.stats?.maxHp || p.maxHp || 100)),
            currentHP: Math.floor(Number(p.currentHP ?? p.stats?.hp ?? p.hp ?? 0)),
            energy: Math.floor(Number(p.stats?.energy || p.energy || 100)),
            maxEnergy: Math.floor(Number(p.stats?.maxEnergy || p.maxEnergy || 100)),
            adventurerRank: String(p.adventurerRank || 'F'),
            // 💡 TICKET #b4f7aa: clamp exactly like the sheet resolver
            // (Math.max(0, ...)) so negative/NaN indices can desync the sprite.
            spriteIndex: Math.max(0, Math.floor(Number(p.spriteIndex) || 0)),
            // 💡 NEW 2026-08-05: Pass mode + species so Go service renders summon sprites
            mode: String(p.mode || (p._isSummon ? 'summon' : '') || ''),
            species: String(p.species || p.type || ''),
            // 🔮 Go cards composite this beside the fighter (core_sprite.go)
            ...(() => { const c = coreSpriteFor(p); return c ? { coreSprite: c.sprite, coreGlow: c.glow || undefined } : {}; })()
        })),
        enemies: enemies.map(e => ({
            name: String(e.name || 'Enemy'),
            currentHP: Math.floor(Number(e.currentHP !== undefined ? e.currentHP : (e.stats?.hp || 0))),
            maxHp: Math.floor(Number(e.stats?.maxHp || e.stats?.hp || 100)),
            isBoss: Boolean(e.isBoss),
            justDied: Boolean(e.justDied),
            spriteIndex: Math.floor(Number(e.spriteIndex) || 0),
            // 💡 FIX 2026-09-17: wild summons as ENEMIES (abyss floors) must
            // render their summon species sprite, not a random monster.
            mode: String(e.mode || ((e.isWildSummon || e._isSummon) ? 'summon' : '') || ''),
            species: String(e.species || ((e.isWildSummon || e._isSummon) ? (e.speciesId || e.id) : '') || ''),
            bossId: String(e.id || e.name || '').toUpperCase().replace(/\s+/g, '_'),
            level: Math.floor(Number(e.level || e.stats?.level || 1))
        })),
        // 💡 Phase 7: Include summons in the combat render payload.
        // 💡 TICKET #b4fc58 (2026-09-21): pass each summon's FACING through to
        // the renderer ('right' = facing the enemy side, 'left' = facing its
        // own side). summonAI.performSummonAction updates summonEntity.facing
        // every turn; summonSystem.buildCombatEntity defaults it to 'right'.
        // The Go renderer flips the sprite horizontally when facing === 'left',
        // matching player-sprite facing behavior. Static (turret) summons keep
        // their orientation.
        summons: (options.summons || []).map(s => ({
            name: String(s.name || 'Summon'),
            species: String(s.type || s.species || 'skeleton'),
            currentHP: Math.floor(Number(s.currentHP !== undefined ? s.currentHP : (s.stats?.hp || 0))),
            maxHp: Math.floor(Number(s.stats?.maxHp || s.maxHP || 100)),
            justDied: Boolean(s.justDied),
            ownerIndex: Math.floor(Number(s.ownerIndex) || 0),
            isStationary: Boolean(s.isStationary),
            facing: String(s.facing || 'right')
        })),
        combatType: String(options.combatType || 'PVE'),
        rank: String(options.rank || 'F'),
        floor: Math.floor(Number(options.floor) || 0),
        // ⚔️ ENCOUNTER SCENE (2026-10-02): ruins room payload — when present
        // the Go renderer switches to scene mode (props + square map panel,
        // no banner/menu for exploration kinds). Nil-safe: absent = classic.
        encounter: options.encounter || undefined,
        // 💡 HUD 2026-10-26: Go renderer HUD selector - "v2" left-attached rail,
        // "v3" compact corner plate, "none" clean battlefield (ultimate video
        // bases), "" legacy parchment panels (deadWorld keeps its own look).
        hud: String(options.hud || ''),
        // 💡 FIX 2026-09-11 R2 (owner directive: "PvP background = montage_E_4
        // style"): the colosseum (spark_15) was rejected by the owner - the
        // duel arena is now spark_5.png (the bright open beach arena from the
        // approved E-series audit renders). The Go service mirrors this guard.
        background: String(options.backgroundPath
            ? options.backgroundPath.split(/[\/\\]/).pop()
            // 💡 OWNER BRIEF 2026-10-09 §2 (encounter bg consistency): the PVE
            // fallback was spark_1 (a legacy flat) — any flow that omitted
            // backgroundPath leaked the old style AND mismatched the fight's
            // own background. env1 = the new-style lava cavern, deterministic.
            : (String(options.combatType).toUpperCase() === 'PVP' ? 'spark_15.png' : 'env1.png'))
    };
}

/**
 * Build the action sub-payload for animated combat.
 * Maps skill info + damage into the format expected by the Go animator.
 *
 * @param {object} action - { attackerSide, attackerIndex, targetSide, targetIndex, skillName, element, vfx, damage, isCrit, missed, heal }
 * @returns {object} - action payload ready for the Go service
 */
function buildActionPayload(action = {}) {
    return {
        attackerSide:  String(action.attackerSide || 'player'),
        attackerIndex: Math.floor(Number(action.attackerIndex) || 0),
        targetSide:    String(action.targetSide || 'enemy'),
        targetIndex:   Math.floor(Number(action.targetIndex) || 0),
        skillName:     String(action.skillName || ''),
        element:       String(action.element || 'physical'),
        vfx:           String(action.vfx || ''),
        damage:        Math.floor(Number(action.damage) || 0),
        isCrit:        Boolean(action.isCrit),
        missed:        Boolean(action.missed),
        heal:          Math.floor(Number(action.heal) || 0)
    };
}

/**
 * Generate a static PNG combat image.
 *
 * @param {Array} players
 * @param {Array} enemies
 * @param {object} options - { combatType, summons, action, backgroundPath, bypassQueue }
 *   bypassQueue (bool): when true, skip the _enqueue semaphore and POST directly
 *   to the Go service. Used by PvP duel images (static PNGs that must not stall
 *   behind slow GIF renders in the queue). Default false (PvE keeps queued behavior).
 */
/**
 * 💡 2026-09-15 PERF: sniff the buffer's magic bytes instead of hardcoding.
 * The Go static renderer now serves fmt=jpeg (much smaller uploads), and the
 * animated endpoint can still return MP4 or its static fallback - so the
 * mimeType must follow the actual bytes, not an assumption.
 */
function sniffMediaMime(buf) {
    if (!buf || buf.length < 12) return 'image/png';
    if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';           // JPEG SOI
    if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';            // PNG magic
    const brand = buf.slice(4, 12).toString('latin1');
    if (brand.endsWith('ftyp')) return 'video/mp4';                        // MP4 ftyp box
    if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x00 && buf[3] === 0x1c) return 'video/mp4';
    return 'image/png';
}

// 🐢 2026-11-08 (owner: "effects missing, wasn't an issue earlier"): the Node card used to be abandoned after a hard 6s and the plain Go card
// (which has NO hit/miss/heal fx) was sent instead — on a busy/slow box every turn fell through. The fallback is a second Go call that is just as
// slow, so waiting is strictly better. Budget matches the layers request ceiling; env-tunable.
const NODE_CARD_BUDGET_MS = Math.max(6000, Number(process.env.NODE_CARD_BUDGET_MS) || 14000);   // + Go fallback (<=10s) stays well under the engine's 45s command ceiling

async function generateCombatImage(players, enemies, options = {}) {
    // 🎴 HUD v4 (2026-11-06): classic PvE battle cards are composed in Node from Go's HUD-less layers (new rank ribbon,
    // compact portrait + capsule plate, summon deck tray). Any failure/timeout falls straight through to the Go card.
    if (options.hud === 'v2' && String(options.combatType || '').toUpperCase() === 'PVP' && !options.encounter &&
        Array.isArray(players) && players.length === 2 && process.env.COMBAT_HUD_NODE !== '0' && process.env.PVP_HUD_NODE !== '0') {
        // ⚔️ PvP duel card: P1 hub bottom-left, P2 hub top-right (mirrored), no rank banner; falls back to the Go card.
        try {
            const nodePvp = await Promise.race([
                require('./combatCardNode').renderNodePvpCard(players, enemies, options, { buildPayload, generateCombatLayers }),
                new Promise((resolve) => setTimeout(() => resolve(null), NODE_CARD_BUDGET_MS)),
            ]);
            if (nodePvp && nodePvp.success) return nodePvp;
        } catch (hudErr) { console.warn('[CombatHud] node PvP card failed, using Go card:', hudErr.message); }
    }
    if (options.hud === 'v2' && !options.encounter && String(options.combatType || 'PVE').toUpperCase() !== 'PVP' &&
        process.env.COMBAT_HUD_NODE !== '0') {
        try {
            const node = await Promise.race([
                require('./combatCardNode').renderNodeCard(players, enemies, options, { buildPayload, generateCombatLayers }),
                new Promise((resolve) => setTimeout(() => resolve(null), NODE_CARD_BUDGET_MS)),
            ]);
            if (node && node.success) return node;
        } catch (hudErr) { console.warn('[CombatHud] node card failed, using Go card:', hudErr.message); }
    }
    try {
        const payload = buildPayload(players, enemies, options);
        // 💡 FIX 2026-08-03: Pass the action payload to the STATIC renderer
        // so it can draw the turn indicator (golden ellipse under the attacker).
        // The static renderer uses req.Action.AttackerSide + AttackerIndex.
        if (options.action) {
            payload.action = buildActionPayload(options.action);
        }
        // 💡 FIX 2026-08-04: bypassQueue for PvP duel images. Static PNGs render
        // in ~1-3s and should not wait behind slow GIF renders in _enqueue.
        const imageBuffer = options.bypassQueue
            ? await goService.generateCombatImageDirect(payload)
            : await goService.generateCombatImage(payload);
        return { success: true, buffer: imageBuffer, mimeType: sniffMediaMime(imageBuffer) };
    } catch (error) {
        console.error('❌ Combat image generation failed:', error.message);
        return { success: false, error: error.message };
    }
}

/**
 * Generate an animated MP4 combat video.
 * Falls back to static PNG on any error.
 *
 * @param {Array} players
 * @param {Array} enemies
 * @param {object} options - { ..., action: { attackerSide, attackerIndex, targetSide, targetIndex, skillName, element, vfx, damage, isCrit, missed, heal } }
 * @returns {Promise<{success: boolean, buffer: Buffer, mimeType: string}>}
 */
async function generateAnimatedCombatImage(players, enemies, options = {}) {
    try {
        const payload = buildPayload(players, enemies, options);
        payload.action = buildActionPayload(options.action);
        const videoBuffer = await goService.generateAnimatedCombat(payload);
        // The Go service returns MP4 on success, or a static image if it fell
        // back. Sniff the buffer magic bytes to determine which.
        const mimeType = sniffMediaMime(videoBuffer);
        return { success: true, buffer: videoBuffer, mimeType };
    } catch (error) {
        console.error('❌ Animated combat generation failed, falling back to static:', error.message);
        // 💡 #fec95a 2026-10-02: the static fallback MUST take the express
        // lane (bypassQueue). Load-test round 2 measured the old behavior:
        // the fallback queued behind the very animated renders that caused
        // it, starved at the 20s wait budget, and the user got NOTHING.
        // Direct statics render in ~1-3s solo / ~7s worst-case under flood.
        return await generateCombatImage(players, enemies, { ...options, bypassQueue: true });
    }
}

/**
 * 💡 VFX LAYERS (2026-10-26, owner VFX-alignment round): layered combat render
 * for the ultimate-video compositor. Returns { bg, sprites, focus, anchors, w, h }
 * where bg = scene WITHOUT combatants, sprites = transparent combatants overlay,
 * focus = the isolated target combatant (when focusSide given), anchors = exact
 * per-combatant feet rects in Go canvas space. ultimateFx draws ground fx
 * (summon circles, rifts, cracks) between bg and sprites, and air fx above.
 * Graceful: returns null on ANY failure so callers fall back to the plain base.
 *
 * @param {Array} players
 * @param {Array} enemies
 * @param {object} options - { combatType, summons, backgroundPath, rank, floor, hud, focusSide, focusIndex }
 */
// ⚡ Layers cache (2026-11-08 speed pass). In layers mode Go draws NO bars: HP only decides alive/dead, so the sprite/bg layers are identical for
// every turn of a fight until someone dies/joins. Keying on the payload with HP/energy collapsed to an alive flag turns every repeat turn into a
// 0ms hit instead of a 1-5s (10x slower box: 10-50s) Go render. In-flight identical requests share one promise. Kill switch: LAYERS_CACHE=0.
const _layerCache = new Map(); const LAYER_CACHE_MAX = 6, LAYER_CACHE_TTL = 6 * 60 * 1000;   // small on purpose: the boxes have ~1GB RAM
const _lowMem = () => process.memoryUsage().rss > (Number(process.env.LAYERS_CACHE_RSS_MB) || 620) * 1048576;
// callers (skillVfx) reassign layers.cuts/anchors: hand each caller its own shell + array copies so the cached entry stays pristine
const _cloneLayers = (r) => (r ? { ...r, anchors: (r.anchors || []).slice(), cuts: (r.cuts || []).slice() } : r);
function _layerKey(payload) {
    const alive = (u) => ({ ...u, hp: undefined, currentHP: (Number(u.currentHP) > 0 ? 1 : 0), maxHp: undefined, energy: undefined, maxEnergy: undefined });
    return JSON.stringify({ ...payload, players: payload.players.map(alive), enemies: payload.enemies.map(alive), summons: (payload.summons || []).map(alive) });
}
async function generateCombatLayers(players, enemies, options = {}) {
    let payload;
    try { payload = buildPayload(players, enemies, options); } catch (e) { return null; }
    payload.hud = String(options.hud || 'none');
    payload.vfx = 'layers';
    if (options.focusSide) { payload.focusSide = String(options.focusSide); payload.focusIndex = Math.floor(Number(options.focusIndex) || 0); }
    if (process.env.LAYERS_CACHE === '0') return _fetchCombatLayers(payload);
    const key = _layerKey(payload), now = Date.now(), hit = _layerCache.get(key);
    if (hit && now - hit.at < LAYER_CACHE_TTL) { _layerCache.delete(key); _layerCache.set(key, hit); return hit.p.then(_cloneLayers); }   // LRU touch (resolved or in-flight)
    if (_lowMem()) { _layerCache.clear(); return _fetchCombatLayers(payload); }   // memory pressure: serve uncached, drop everything held
    const p = _fetchCombatLayers(payload);
    const entry = { at: now, p }; _layerCache.set(key, entry);
    p.then((r) => { if (!r) _layerCache.delete(key); }, () => _layerCache.delete(key));
    while (_layerCache.size > LAYER_CACHE_MAX) _layerCache.delete(_layerCache.keys().next().value);
    return p.then(_cloneLayers);
}
async function _fetchCombatLayers(payload) {
    try {
        let body;
        const t0 = Date.now();
        try { body = await goService.generateCombatLayers(payload); }
        catch (e1) {
            // retry ONLY a fast failure (connection reset, 5xx). A timeout means the renderer is saturated: a second request just piles on and
            // pushes the whole command past the engine's 45s ceiling (owner 2026-11-08: solo start timing out at 47-59s on a loaded box).
            if (Date.now() - t0 > 3000 || /timeout|timed out|ECONNABORTED/i.test(String(e1 && e1.message))) throw e1;
            await new Promise((r) => setTimeout(r, 400)); body = await goService.generateCombatLayers(payload);
        }
        if (!body || !body.image || !body.sprites) return null;
        return require('./crowdLayout').relayout({
            success: true,
            w: Math.floor(Number(body.w) || 1024),
            h: Math.floor(Number(body.h) || 687),
            bg: Buffer.from(body.image, 'base64'),
            sprites: Buffer.from(body.sprites, 'base64'),
            focus: body.focus ? Buffer.from(body.focus, 'base64') : null,
            anchors: Array.isArray(body.anchors) ? body.anchors : [],
            // 💡 MULTI-TARGET (2026-10-26, owner: "grab the individual or
            // multiple enemy sprites and affect them"): per-combatant cutouts
            // from the Go renderer - each fighter isolated on transparent PNG
            // + its crop rect, so the video can tint/flash REAL sprites
            // instead of rectangle patches of the flattened frame.
            cuts: Array.isArray(body.cuts) ? body.cuts : [],
        }, payload);   // 🏛️ 3+ enemies: re-staged into staggered rows (crowdLayout.js; CROWD_LAYOUT=0 disables)
    } catch (error) {
        console.warn('⚠️ Combat layers generation failed (falling back to plain base):', error.message);
        return null;
    }
}

async function updateCombatImage(players, enemies, turnInfo, options = {}) {
    // 💡 FIX 2026-08-03: Always use the STATIC PNG path (not animated MP4).
    // Animated combat is disabled because the Go service on Box 2 (512MB RAM)
    // takes 6-27s per MP4 encode, exceeding the 10s Go service timeout.
    //
    // The action payload (options.action) is now passed to the static renderer
    // so it can draw the turn indicator (golden ellipse under the attacker).
    // Previously this was only used for the animated path, which is disabled.
    //
    // To re-enable animated combat: restore the old routing:
    //   if (turnInfo && turnInfo.action) {
    //       return await generateAnimatedCombatImage(players, enemies, { ...options, action: turnInfo.action });
    //   }
    return await generateCombatImage(players, enemies, options);
}

async function generateEndScreenImage(text, options = {}) {
    try {
        // 💡 2026-09-14: full payload for the redesigned victory/defeat
        // portrait card (WriteEndCard in the Go service). Legacy fields
        // (text/victory/gold/xp/items) unchanged; the player/enemy/rank/
        // floor/background/caption fields are optional enrichment.
        const payload = {
            text: String(text || ''),
            victory: Boolean(options.victory),
            gold: Math.floor(Number(options.gold) || 0),
            xp: Math.floor(Number(options.xp) || 0),
            items: String(options.items || ''),
            playerName: String(options.playerName || ''),
            playerClass: String(options.playerClass || ''),
            playerIndex: Math.floor(Number(options.playerIndex) || 0),
            playerLevel: Math.floor(Number(options.playerLevel) || 0),
            enemyName: String(options.enemyName || ''),
            enemyLevel: Math.floor(Number(options.enemyLevel) || 0),
            enemyIndex: Math.floor(Number(options.enemyIndex) || 0),
            enemyIsBoss: Boolean(options.enemyIsBoss),
            rank: String(options.rank || ''),
            floor: Math.floor(Number(options.floor) || 0),
            background: String(options.background || ''),
            caption: String(options.caption || ''),
            // 🔮 Go end card composites this above the hero (core_sprite.go)
            ...(() => { const c = coreSpriteFor(options.playerEntity); return c ? { coreSprite: c.sprite, coreGlow: c.glow || undefined } : {}; })()
        };
        // 💡 DUNGEON FAST-LANE (2026-10-20): honor bypassQueue so the victory/
        // defeat card skips the shared render semaphore (see combatIntegration).
        const imageBuffer = await goService.generateCombatEndScreen(
            payload,
            { bypassQueue: Boolean(options.bypassQueue) },
        );
        return { success: true, buffer: imageBuffer };
    } catch (error) {
        console.error('❌ End screen generation failed:', error.message);
        return { success: false, error: error.message };
    }
}

/**
 * Generate a hunting image card.
 * @param {object} data - { playerName, playerClass, biome, animal, animalSprite, item, itemRarity, xp, zeni, rank }
 * @returns {Promise<{success: boolean, buffer: Buffer}>}
 */
async function generateHuntCard(data = {}) {
    try {
        const imageBuffer = await goService.generateHuntCard(data);
        if (!imageBuffer) return { success: false, error: 'Go service returned null' };
        return { success: true, buffer: imageBuffer };
    } catch (error) {
        console.error('❌ Hunt card generation failed:', error.message);
        return { success: false, error: error.message };
    }
}

/**
 * ⏳ TIME-FREEZE DIM (Task 26-R2, owner 2026-10-27: "place the time freeze effect
 * which for the turns it's on everything but the players sprite should be dimmed
 * out color wise"): while the Chronomancer's Locked-in-Time status is active, the
 * TURN card is re-composited so the whole battlefield (frozen enemies included)
 * sinks under a cold blue dim — then every PLAYER-side fighter is pasted back at
 * full colour from the Go renderer's per-combatant cutouts, so the acting team
 * literally pops out of the frozen scene.
 *
 * Implementation: one extra express Go layers call (hud:"none") for the cutouts +
 * node-canvas recomposite. Anything that fails returns null and the caller sends
 * the normal undimmed card — the gameplay never waits on a cosmetic pass.
 *
 * @param {Array} players - the exact roster the card was rendered with
 * @param {Array} enemies - the exact roster the card was rendered with
 * @param {Buffer} cardBuffer - the flattened Go turn card
 * @param {object} goOpts - { combatType, rank, floor, backgroundPath, summons }
 * @returns {Promise<Buffer|null>} dimmed PNG or null (skip dim)
 */
async function applyTimeFreezeDim(players, enemies, cardBuffer, goOpts = {}) {
    try {
        const frozen = (enemies || []).some((e) => Array.isArray(e.statusEffects) &&
            e.statusEffects.some((s) => s && s.type === 'locked_in_time'));
        if (!frozen) return null;
        const layers = await Promise.race([
            generateCombatLayers(players, enemies, {
                combatType: String(goOpts.combatType || 'PVE'),
                rank: goOpts.rank,
                floor: goOpts.floor || 0,
                backgroundPath: goOpts.backgroundPath,
                summons: goOpts.summons || [],
                hud: 'none',
                bypassQueue: true,
            }),
            new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
        if (!layers || !layers.success || !Array.isArray(layers.cuts) || !layers.cuts.length) return null;
        const { createCanvas, loadImage } = require('canvas');
        const card = await loadImage(cardBuffer);
        const canvas = createCanvas(card.width, card.height);
        const g = canvas.getContext('2d');
        g.drawImage(card, 0, 0);
        // cold time-stop wash over EVERYTHING (HUD included — the UI reads as frozen too)
        g.fillStyle = 'rgba(22,44,88,0.45)';
        g.fillRect(0, 0, canvas.width, canvas.height);
        // faint frost vignette on the edges
        const vg = g.createRadialGradient(canvas.width / 2, canvas.height / 2, canvas.height * 0.35,
            canvas.width / 2, canvas.height / 2, canvas.height * 0.85);
        vg.addColorStop(0, 'rgba(120,190,255,0)');
        vg.addColorStop(1, 'rgba(120,190,255,0.18)');
        g.fillStyle = vg;
        g.fillRect(0, 0, canvas.width, canvas.height);
        // the acting team back at full colour, crisp — exactly their card pixels
        for (const cut of layers.cuts) {
            if (!cut || String(cut.side || '') !== 'player' || !cut.png) continue;
            try {
                const img = await loadImage(Buffer.from(cut.png, 'base64'));
                g.drawImage(img, Number(cut.x) || 0, Number(cut.y) || 0,
                    Math.max(4, Number(cut.w) || 0), Math.max(4, Number(cut.h) || 0));
            } catch (e) { /* one broken cutout never kills the card */ }
        }
        return canvas.toBuffer('image/png');
    } catch (error) {
        console.warn('⚠️ Time-freeze dim failed (normal card continues):', error.message);
        return null;
    }
}

module.exports = {
    coreSpriteFor,
    generateCombatImage,
    generateCombatLayers,
    generateAnimatedCombatImage,
    updateCombatImage,
    generateEndScreenImage,
    generateHuntCard,
    applyTimeFreezeDim,
    // Exported for testing
    _buildPayload: buildPayload,
    _generateCombatLayers: generateCombatLayers,
    _buildActionPayload: buildActionPayload
};
