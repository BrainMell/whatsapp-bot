// ===============================================
// POWERSCALE.JS - VS Battles powerscale flow
// 2026-10-18 REWRITE (owner brief: better output style, working character
// image, reliable per-category feat lookups):
//   .j powerscale <name>              -> fancy card + character image
//   .j powerscale speed <name>        -> pick list first, then SPEED FEATS card
//   .j powerscale goku speed          -> same, category after the name
//   .j power scale <name>             -> spaced typo now routes here too
//   reply a number                     -> pick character (or switch after card)
// Data: MediaWiki API direct parse (vsbFeats) - full justifications + calc
// links; Go service kept only as search fallback. Images relayed via wsrv.nl
// because static.wikia 403-blocks both boxes (see vsbFeats.js header).
// ===============================================

const goService = require("./goImageService");
const vsb = require("./vsbFeats");

// single-token alias per category for footers/usage ("attack potency" -> ap)
const CATEGORY_SHORT = {
    Tier: "tier",
    "Attack Potency": "ap",
    Speed: "speed",
    Durability: "dur",
    Stamina: "stam",
    Range: "range",
    "Striking Strength": "strike",
    "Lifting Strength": "lift",
    Intelligence: "intel",
    "Standard Equipment": "gear",
    Weaknesses: "weak",
    "Powers and Abilities": "hax",
    "Notable Techniques": "techniques",
    Key: "key",
};

// Pending interactions: chatId -> session
const pendingSelections = new Map();
const SELECTION_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

const SEP = "━━━━━━━━━━━━━━━━━━━━";
const LINE_LIMIT = 3500; // hard cap for any text body (WhatsApp-safe)

function now() {
    return Date.now();
}

function touch(session) {
    session.timestamp = now();
}

function clearPending(chatId, owner) {
    const key = owner ? `${chatId}|${owner}` : chatId;
    pendingSelections.delete(key);
}

function armAutoClear(key) {
    setTimeout(() => {
        const s = pendingSelections.get(key);
        if (s && now() - s.timestamp >= SELECTION_TIMEOUT_MS - 1000) {
            pendingSelections.delete(key);
        }
    }, SELECTION_TIMEOUT_MS);
}

// ---------- formatting helpers ----------

function clip(s, n) {
    const t = String(s || "").trim();
    if (t.length <= n) return t;
    return `${t.slice(0, n - 1).trimEnd()}…`;
}

function fmtName(data) {
    return data.name || "Unknown";
}

function shortUrl(u) {
    return String(u || "").replace(/^https?:\/\/(www\.)?/, "");
}

// one stat line for the full card: "🏃 *Speed:* Massively FTL+ (+4 feats)"
function statLine(label, entries) {
    if (!entries || !entries.length) return null;
    const e = entries[0];
    const icon = vsb.CATEGORY_ICONS[label] || "▫️";
    const short = label === "Attack Potency" ? "AP" : label === "Standard Equipment" ? "Gear" : label === "Intelligence" ? "Intel" : label === "Striking Strength" ? "Striking" : label === "Lifting Strength" ? "Lifting" : label;
    const extras = [];
    if (e.feats && e.feats.length) extras.push(`+${e.feats.length} feat${e.feats.length > 1 ? "s" : ""}`);
    if (e.calcs && e.calcs.length) extras.push(`${e.calcs.length} calc${e.calcs.length > 1 ? "s" : ""}`);
    const more = entries.length > 1 ? ` · ${entries.length - 1} more variant${entries.length - 1 > 1 ? "s" : ""}` : "";
    const extra = extras.length ? ` _(${extras.join(", ")})_` : "";
    return `${icon} *${short}:* ${clip(e.rating || e.text, 120)}${extra}${more}`;
}

const FULL_CARD_ORDER = [
    "Tier",
    "Attack Potency",
    "Speed",
    "Durability",
    "Striking Strength",
    "Lifting Strength",
    "Stamina",
    "Range",
    "Intelligence",
    "Standard Equipment",
    "Weaknesses",
];

/**
 * Full card - compact (used as image caption)
 */
function formatFullCard(data) {
    const lines = [];
    lines.push(`⚖️ *POWER SCALE*`);
    lines.push(`*${fmtName(data)}*`);
    lines.push(SEP);
    const shown = [];
    for (const label of FULL_CARD_ORDER) {
        const entries = data.stats.get(label);
        const line = statLine(label, entries);
        if (line) {
            lines.push(line);
            shown.push(label);
        }
    }
    if (data.keyLine) lines.push(`🧩 *Keys:* ${clip(data.keyLine, 90)}`);
    if (!shown.length) lines.push(`_No standard stat block found on this page._`);
    lines.push(SEP);
    lines.push(`🔗 ${shortUrl(data.pageUrl)}`);
    lines.push(`_💡 .${global.__PS_PREFIX || "j"} powerscale speed ${clip(fmtName(data), 30)} → speed feats_`);
    return lines.join("\n");
}

/**
 * Full detail message - the meat (sent as text right after the caption)
 */
function formatFullDetail(data) {
    const lines = [];
    lines.push(`📜 *${fmtName(data).toUpperCase()} — FULL STATS*`);
    lines.push("");
    for (const label of FULL_CARD_ORDER) {
        const entries = data.stats.get(label);
        if (!entries || !entries.length) continue;
        const icon = vsb.CATEGORY_ICONS[label] || "▫️";
        const e = entries[0];
        lines.push(`${icon} *${label}*${entries[0].variant ? ` _(${clip(entries[0].variant, 40)})_` : ""}`);
        lines.push(clip(e.rating || e.text, 400));
        for (const f of (e.feats || []).slice(0, 4)) lines.push(`  • ${clip(f, 220)}`);
        for (const c of (e.calcs || []).slice(0, 2)) lines.push(`  📄 calc: ${clip(c.title, 90)}`);
        lines.push("");
        if (lines.join("\n").length > LINE_LIMIT) {
            lines.push(`_…truncated — reply a category name like_ *speed* _for a focused dump_`);
            break;
        }
    }
    if (data.summary) lines.push(`📖 _${clip(data.summary, 300)}_`);
    return lines.join("\n").slice(0, LINE_LIMIT);
}

/**
 * Category deep-dive: ALL variants of one category with feats + calcs
 */
function formatCategoryCard(data, category) {
    const entries = data.stats.get(category) || [];
    const icon = vsb.CATEGORY_ICONS[category] || "🔎";
    const lines = [];
    lines.push(`${icon} *${category.toUpperCase()} — ${fmtName(data).toUpperCase()}*`);
    lines.push(SEP);
    if (!entries.length) {
        lines.push(`_No *${category}* stat found on this page._`);
        // 💡 no slice: with 13 possible categories, truncating at 8 hid real
        // stats (owner saw "Available: Tier · Speed · …" while Intelligence
        // existed but was cut). FULL_CARD_ORDER caps the list at 13 anyway.
        const near = data.categories.filter((c) => FULL_CARD_ORDER.includes(c));
        if (near.length) {
            lines.push("");
            lines.push(`_Available stats:_ ${near.join(" · ")}`);
        }
        lines.push(SEP);
        lines.push(`🔗 ${shortUrl(data.pageUrl)}`);
        return lines.join("\n");
    }
    const show = entries.slice(0, 3);
    show.forEach((e, i) => {
        if (i > 0) lines.push("");
        if (entries.length > 1) lines.push(`*${e.variant || `Variant ${i + 1}`}*`);
        lines.push(`${icon} *Rating:* ${clip(e.rating || e.text, 350)}`);
        const feats = e.feats || [];
        if (feats.length) {
            lines.push(`*Feats:*`);
            feats.slice(0, 5).forEach((f) => lines.push(`• ${clip(f, 230)}`));
        }
        (e.calcs || []).slice(0, 2).forEach((c) => lines.push(`📄 calc: ${clip(c.title, 90)}`));
    });
    if (entries.length > show.length) {
        lines.push("");
        lines.push(`_+${entries.length - show.length} more variant(s) not shown._`);
    }
    lines.push(SEP);
    // quick-menu of other categories present
    const others = FULL_CARD_ORDER.filter((c) => c !== category && data.stats.has(c));
    if (others.length) {
        lines.push(`_Other stats:_ ${others.map((c) => `*${CATEGORY_SHORT[c] || c.toLowerCase()}*`).join(" · ")}`);
        lines.push(`_e.g._ *.${global.__PS_PREFIX || "j"} powerscale ${CATEGORY_SHORT[others[0]] || others[0].toLowerCase()} ${clip(fmtName(data), 28)}*`);
    }
    return lines.join("\n").slice(0, LINE_LIMIT);
}

/**
 * Search results list (kept from the old flow, restyled)
 */
function formatListMessage(query, characters, category) {
    const lines = [];
    lines.push(`🔍 *${characters.length} match${characters.length > 1 ? "es" : ""} for "${clip(query, 40)}"*`);
    if (category) lines.push(`_category locked: *${category}* — pick a character to see their ${category.toLowerCase()}_`);
    lines.push("");
    characters.slice(0, 10).forEach((c) => lines.push(`*${c.id}.* ${clip(c.name, 60)}`));
    lines.push("");
    lines.push(`_Reply with a *number* (1-${Math.min(characters.length, 10)}) within 5 minutes._`);
    return lines.join("\n");
}

// ---------- data resolution (MW first, Go fallback) ----------

async function searchWithFallback(query) {
    // 💡 DISTINCTION (2026-10-18): "both sources THREW" (network down / infra
    // broken) is NOT "zero matches" — the old code merged them, so a dead
    // network told users "check the spelling". Both-throws now throws a tagged
    // error → runPowerscaleCommand catch → "lookup failed, try again" (and the
    // searching session is cleaned up there).
    const errors = [];
    try {
        const chars = await vsb.searchCharacters(query, 10);
        if (chars && chars.length) return chars;
    } catch (e) {
        errors.push(`MW: ${e.message}`);
        console.log(`[Powerscale] MW search failed (${e.message}), trying Go service`);
    }
    try {
        const data = await goService.searchPowerscale(query);
        if (data && data.characters && data.characters.length) return data.characters;
    } catch (e) {
        errors.push(`Go: ${e.message}`);
        console.log(`[Powerscale] Go search failed too: ${e.message}`);
    }
    if (errors.length >= 2) {
        const err = new Error(`both search sources failed: ${errors.join("; ")}`);
        err.searchDown = true;
        throw err;
    }
    return [];
}

async function parseWithFallback(character) {
    // primary: direct MediaWiki parse (feats + reliable, no 60s hangs)
    try {
        const data = await vsb.parseCharacter(character.url);
        if (data && data.stats && data.stats.size > 0) return data;
        if (data && data.isVerse) return data; // verse page: handled gracefully by caller
    } catch (e) {
        console.log(`[Powerscale] MW parse failed (${e.message}), trying Go service`);
    }
    // fallback: Go service (no feats, but better than nothing)
    try {
        const go = await goService.fetchPowerscalePage(character.url);
        if (go && go.stats) {
            const stats = new Map();
            for (const [k, v] of Object.entries(go.stats)) {
                if (v) stats.set(k, [{ variant: "", text: String(v), rating: String(v), feats: [], calcs: [] }]);
            }
            return {
                name: go.name,
                pageUrl: go.pageUrl || character.url,
                imageUrl: go.imageUrl,
                imageUrls: [],
                summary: go.summary || "",
                keyLine: "",
                stats,
                categories: [...stats.keys()],
                isVerse: false,
            };
        }
    } catch (e) {
        console.log(`[Powerscale] Go fetch failed too: ${e.message}`);
    }
    return null;
}

// ---------- entry: run the whole command ----------

/**
 * Handle ".j powerscale ..." end-to-end (search/list/auto-pick/card/image).
 * @param {Object} ctx { sock, chatId, msgKey, raw, botMarker, prefix }
 * @returns {Promise<void>}
 */
async function runPowerscaleCommand(ctx) {
    const { sock, chatId, msgKey, botMarker } = ctx;
    const owner = ctx.owner;
    const key = owner ? `${chatId}|${owner}` : chatId;
    global.__PS_PREFIX = String(ctx.prefix || "j").replace(/^\./, "");
    const react = (t) => sock.sendMessage(chatId, { react: { text: t, key: msgKey } }).catch(() => {});

    // 💡 2026-10-26 (owner): "cosmology" is a sub-search marker (two-level
    // flow: verse page list -> general overview vs specific parts); "profile"
    // routes into the Fandom character-profile mode (charProfile.js —
    // infobox basic info, not VS Battles stats). Lazy require: charProfile
    // pulls vsbFeats too, and a top-level cycle would be fragile.
    const meta = vsb.splitCategory(ctx.raw);
    const { category, featsOverview, query } = meta;
    if (meta.profileMode) {
        const prof = require("./charProfile");
        return prof.runCharProfileCommand(ctx);
    }
    const cosmology = !!meta.cosmology;

    if (!query) {
        return sendUsageCard(sock, chatId, botMarker);
    }

    // 💡 RACE FIX (2026-10-18, owner incident log): Mellow typed "1" 2s BEFORE
    // the 10-match list even landed (search takes ~15-19s). The old flow only
    // armed the pick session when the list was sent, so early numbers fell
    // through to the legacy cached-search branch (or nowhere) — silent death.
    // Arm a "searching" session NOW: numbers typed mid-search are BUFFERED in
    // the session and auto-applied when the results arrive.
    pendingSelections.set(key, {
        phase: "searching",
        category: category || null,
        cosmology,
        query,
        timestamp: now(),
    });
    armAutoClear(key);

    await react("🔍");
    await sock.sendMessage(chatId, {
        text: `${botMarker}${cosmology ? "🌌 *VS Battles Cosmology*" : "🔍 *VS Battles*"} — searching _"${clip(query, 40)}"_${category ? ` · category *${category}*` : ""}…`,
    });

    let result;
    try {
        result = cosmology
            ? await resolveCosmologyFlow(query)
            : await resolveFlow(query, category, featsOverview);
    } catch (err) {
        console.error("[Powerscale] resolveFlow failed:", err.message);
        pendingSelections.delete(key); // searching session gone — stop swallowing numbers
        await react("❌");
        return sock.sendMessage(chatId, { text: `${botMarker}❌ VS Battles lookup failed — try again in a moment.` });
    }

    if (!result.success) {
        pendingSelections.delete(key); // searching session gone — stop swallowing numbers
        await react("❌");
        return sock.sendMessage(chatId, { text: `${botMarker}❌ ${result.error}` });
    }

    if (result.mode === "list") {
        // register pick session so numeric replies select a character
        // (MUTATE the searching session in place — a bufferedPick may already
        // be sitting on it; a fresh .set() would drop it)
        const session = pendingSelections.get(key);
        if (session && session.phase === "searching") {
            session.phase = "pick";
            session.characters = result.characters;
            session.cosmology = cosmology || undefined;
            session.pickedId = 0;
            session.timestamp = now();
        } else {
            pendingSelections.set(key, {
                phase: "pick",
                characters: result.characters,
                cosmology: cosmology || undefined,
                category: category || null,
                query,
                pickedId: 0,
                timestamp: now(),
            });
            armAutoClear(key);
        }

        // 💡 RACE FIX: a number typed while the search was running now applies
        // instantly — the user already chose, skip the list entirely.
        const sess = pendingSelections.get(key);
        const bp = sess && sess.bufferedPick;
        if (bp) {
            delete sess.bufferedPick;
            const pickResult = await handlePowerscaleSelection(chatId, String(bp), owner);
            if (pickResult && pickResult.success) {
                console.log(`[Powerscale] buffered pick applied: chat=${chatId} n=${bp} query="${query}"`);
                await react("⚖️");
                await sendCard(sock, chatId, botMarker, pickResult);
                await react("✅");
                return;
            }
            // out-of-range/failed buffered pick → show the list + a note
            console.log(`[Powerscale] buffered pick invalid: chat=${chatId} n=${bp} — falling back to list`);
            await react("📋");
            const note = pickResult && pickResult.error ? `\n\n_Your earlier reply *${bp}*: ${pickResult.error}_` : "";
            return sock.sendMessage(chatId, { text: `${botMarker}${result.message}${note}` });
        }

        await react("📋");
        return sock.sendMessage(chatId, { text: `${botMarker}${result.message}` });
    }

    // mode === "card" — remember the search so numeric replies can switch
    // characters while the session is fresh ("picked #1 — reply 2-9 ...")
    if (result.characters && result.characters.length > 1) {
        pendingSelections.set(key, {
            phase: "view",
            characters: result.characters,
            data: result.data,
            category: category || null,
            query,
            pickedId: result.pickedId || 1,
            timestamp: now(),
        });
        armAutoClear(key);
    }

    // 💡 COSMOLOGY auto-pick (2026-10-26): single unambiguous cosmology page
    // skipped the level-1 list, so the session is still phase "searching" —
    // transition it to "cosmo-parts" NOW or the overview/parts numbers would
    // land on a stale searching session and be buffered into silence.
    if (result.mode === "card" && result.cosmoData) {
        const sess = pendingSelections.get(key);
        if (sess && sess.phase === "searching") {
            sess.phase = "cosmo-parts";
            sess.cosmology = true;
            sess.cosmoPages = result.characters;
            sess.cosmoData = result.cosmoData;
            sess.pickedId = result.pickedId || 1;
            sess.timestamp = now();
        }
    }

    await react("⚖️");
    await sendCard(sock, chatId, botMarker, result);
    await react("✅");
}

async function sendUsageCard(sock, chatId, botMarker) {
    const lines = [
        "⚖️ *POWERSCALE*",
        SEP,
        `*powerscale <name>* — full stat card + image`,
        `*powerscale speed <name>* — speed feats (pick from matches first)`,
        `*powerscale cosmology <verse>* — cosmology deep-dive:`,
        `  pick the verse page, then reply *1* for the general`,
        `  overview or *2+* for specific parts (realms, gods, planes)`,
        `*powerscale profile <name>* — fandom character profile`,
        "",
        `*Categories:* tier · ap · speed · dur · strike · lift · stam · range · intel · gear · weakness · hax · techniques`,
        `_category can go before OR after the name_`,
        `_spaced_ *power scale <name>* _works too_`,
        SEP,
        `🔗 vsbattles.fandom.com`,
    ];
    return sock.sendMessage(chatId, { text: `${botMarker}${lines.join("\n")}` });
}

/**
 * Resolve a query into: list mode, or a ready card.
 */

// ---------- whole-article flow (2026-11-02, owner) ----------
// A search hit that is NOT a character profile (concept / mechanic / verse /
// item article, e.g. "Conceptual Energy (Dragon Ball)") used to answer with
// "no standard stat block". Now the WHOLE article is pulled: header bubble
// + the text split into ~3.3k-char parts on paragraph boundaries (cap 10
// parts, link for the rest).
const ARTICLE_CHUNK = 3300;
const ARTICLE_MAX_CHUNKS = 10;
function chunkArticle(text) {
    const chunks = [];
    let cur = "";
    const flush = () => { if (cur.trim()) chunks.push(cur.trim()); cur = ""; };
    for (const para of String(text).split(/\n{2,}/)) {
        let p = para;
        while (p.length > ARTICLE_CHUNK) {
            let cut = p.lastIndexOf(". ", ARTICLE_CHUNK);
            if (cut < ARTICLE_CHUNK * 0.5) cut = p.lastIndexOf("\n", ARTICLE_CHUNK);
            if (cut < ARTICLE_CHUNK * 0.5) cut = ARTICLE_CHUNK;
            else cut += 1;
            if (cur) flush();
            chunks.push(p.slice(0, cut).trim());
            p = p.slice(cut).trim();
        }
        if (!p) continue;
        if (cur && cur.length + p.length + 2 > ARTICLE_CHUNK) flush();
        cur += (cur ? "\n\n" : "") + p;
    }
    flush();
    return chunks;
}
async function buildArticleResult(characters, title, pickedId) {
    const art = await vsb.parseFullArticle(title).catch(() => null);
    if (!art) return null;
    const all = chunkArticle(art.text);
    const chunks = all.slice(0, ARTICLE_MAX_CHUNKS);
    const lines = [`📖 *${clip(cosmoDisplayName(art.name).toUpperCase(), 70)}*`, SEP,
        `_Article page (not a character profile) — full text below${all.length > chunks.length ? `, first ${chunks.length} of ${all.length} parts` : ""}._`,
        `🔗 ${shortUrl(art.pageUrl)}`];
    return {
        success: true, mode: "card", name: art.name, pageUrl: art.pageUrl,
        imageUrl: art.imageUrl, imageUrls: [], characters, pickedId: pickedId || 1,
        category: null, message: lines.join("\n"), detail: null, autoPickHint: null,
        articleChunks: chunks,
    };
}
const isArticleData = (d) => !!(d && d.isVerse && !(d.stats && d.stats.size));

async function resolveFlow(query, category, featsOverview) {
    const characters = await searchWithFallback(query);
    if (!characters.length) {
        return { success: false, error: `No VS Battles results for "${clip(query, 40)}". Check the spelling?` };
    }

    // Mellow rule (2026-10-18): NEVER auto-pick when several characters match —
    // category/feats queries included ("randomly selecting a character won't
    // work, which is why we had that system in the first place"). Always show
    // the numbered pick list; the ONLY auto-pick case is a single result.
    const autoPick = characters.length === 1;

    if (!autoPick) {
        return { success: true, mode: "list", message: formatListMessage(query, characters, category), characters };
    }

    const top = characters[0]; // single result — the only auto-pick case
    const data = await parseWithFallback(top);
    if (!data) {
        return { success: false, error: `Found *${top.name}* but the page parse failed. Try another result: reply 1-${characters.length}.` };
    }
    if (isArticleData(data)) {
        const art = await buildArticleResult(characters, top.name, top.id);
        if (art) return art;
    }
    return buildCardResult({ characters, data, category: category || null, featsOverview, pickedId: top.id });
}

// ---------- cosmology two-level flow (2026-10-26, owner) ----------
// Level 1: numbered list of cosmology pages for the verse.
// Level 2: after a pick, a SECOND menu — "1" = general overview (page lead),
// "2+" = specific parts (h2/h3 sections, deep-dived one reply at a time).
// The session stays alive in phase "cosmo-parts" so the user can keep
// hopping between overview and parts without re-searching.

// headers read badly with the raw "User blog:Author: Title" — strip the
// author prefix for display (the full title is kept in data.name for parses)
function cosmoDisplayName(name) {
    return String(name || "").replace(/^User blog:[^:]+:\s*/i, "");
}

async function resolveCosmologyFlow(query) {
    const pages = await vsb.searchCosmologyPages(query, 10);
    if (!pages.length) {
        return { success: false, error: `No cosmology pages for "${clip(query, 40)}" on VS Battles. Try another verse spelling?` };
    }
    // single unambiguous page -> skip the first list (same auto-pick rule)
    if (pages.length === 1) {
        const data = await vsb.parsePageWithSections(pages[0].title);
        if (!data) {
            return { success: false, error: `Found *${pages[0].name}* but the page parse failed. Try again in a moment.` };
        }
        return buildCosmoMenuResult(pages, data, 1);
    }
    return { success: true, mode: "list", message: formatCosmologyList(query, pages), characters: pages, cosmology: true };
}

function formatCosmologyList(query, pages) {
    const lines = [];
    lines.push(`🌌 *${pages.length} cosmolog${pages.length > 1 ? "ies" : "y"} for "${clip(query, 40)}"*`);
    lines.push("");
    pages.slice(0, 10).forEach((p) => {
        lines.push(`*${p.id}.* ${clip(p.name, 70)}${p.isBlog ? "  _blog_" : ""}`);
        if (p.snippet) lines.push(`    _${clip(p.snippet, 130)}_`);
    });
    lines.push("");
    lines.push(`_Reply with a *number* (1-${Math.min(pages.length, 10)}) — then choose the *general overview* or *specific parts*._`);
    return lines.join("\n");
}

/** Level-2 menu: overview vs specific parts. */
function buildCosmoMenuResult(pages, data, pickedId) {
    const lines = [];
    lines.push(`🌌 *COSMOLOGY — ${clip(cosmoDisplayName(data.name).toUpperCase(), 60)}*`);
    lines.push(SEP);
    lines.push(`*Choose your view:*`);
    lines.push(`*1.* 🌍 General overview`);
    data.sections.forEach((s, i) => {
        lines.push(`*${i + 2}.* ${s.level === 3 ? "└ " : ""}${clip(s.line, 64)}`);
    });
    lines.push(SEP);
    lines.push(`🔗 ${shortUrl(data.pageUrl)}`);
    lines.push(`_Reply a number — *1* for the general overview, *2+* for specific parts._`);
    return {
        success: true,
        mode: "card",
        name: data.name,
        pageUrl: data.pageUrl,
        imageUrl: data.imageUrl,
        imageUrls: [],
        characters: pages,
        pickedId: pickedId || 1,
        category: null,
        cosmoData: data, // lets runPowerscaleCommand arm the parts session on auto-pick
        message: lines.join("\n").slice(0, LINE_LIMIT),
        detail: null,
        autoPickHint: null,
    };
}

/** "General overview" — the page lead + what parts exist. */
function buildCosmoOverviewResult(pages, data, pickedId) {
    const lines = [];
    lines.push(`🌍 *COSMOLOGY OVERVIEW — ${clip(cosmoDisplayName(data.name).toUpperCase(), 60)}*`);
    lines.push(SEP);
    if (data.overview) {
        lines.push(clip(data.overview, 1700));
    } else {
        lines.push(`_This page has no lead paragraph — dive into a specific part below._`);
    }
    if (data.sections.length) {
        lines.push("");
        lines.push(`*Specific parts — reply:*`);
        data.sections.slice(0, 8).forEach((s, i) => {
            lines.push(`*${i + 2}.* ${s.level === 3 ? "└ " : ""}${clip(s.line, 60)}`);
        });
        if (data.sections.length > 8) {
            lines.push(`_…and ${data.sections.length - 8} more (numbers 10-${data.sections.length + 1})_`);
        }
    }
    lines.push(SEP);
    lines.push(`🔗 ${shortUrl(data.pageUrl)}`);
    return {
        success: true,
        mode: "card",
        name: data.name,
        pageUrl: data.pageUrl,
        imageUrl: data.imageUrl,
        imageUrls: [],
        characters: pages,
        pickedId: pickedId || 1,
        category: null,
        message: lines.join("\n").slice(0, LINE_LIMIT),
        detail: null,
        autoPickHint: null,
    };
}

/** One specific part (h2/h3 subtree). */
function buildCosmoSectionResult(pages, data, sec, secData, pickedId) {
    const lines = [];
    lines.push(`🗺️ *${clip(sec.line, 70).toUpperCase()} — ${clip(cosmoDisplayName(data.name).toUpperCase(), 50)}*`);
    lines.push(SEP);
    lines.push(clip(secData.text, 2400));
    lines.push(SEP);
    lines.push(`_reply *1* for the general overview · *2-${data.sections.length + 1}* for other parts_`);
    return {
        success: true,
        mode: "card",
        name: data.name,
        pageUrl: data.pageUrl,
        imageUrl: null,
        imageUrls: [],
        characters: pages,
        pickedId: pickedId || 1,
        category: null,
        message: lines.join("\n").slice(0, LINE_LIMIT),
        detail: null,
        autoPickHint: null,
    };
}

/**
 * Build { mode:'card', ... } payload from parsed data.
 * featsOverview=true -> compact menu card listing which stats exist.
 */
function buildCardResult({ characters, data, category, featsOverview, pickedId }) {
    const base = {
        success: true,
        mode: "card",
        name: data.name,
        pageUrl: data.pageUrl,
        imageUrl: data.imageUrl,
        imageUrls: data.imageUrls,
        characters,
        pickedId: pickedId || 1,
        category: category || null,
        autoPickHint:
            characters.length > 1
                ? `_picked #${pickedId || 1} — reply *2-${Math.min(characters.length, 10)}* for another match_`
                : null,
    };
    if (featsOverview || (data.isVerse && (!category || !data.stats.has(category)))) {
        const lines = [];
        lines.push(`⚖️ *${fmtName(data).toUpperCase()}*${data.isVerse ? " _ (no standard stat block — verse/item page)_" : ""}`);
        lines.push(SEP);
        const cats = FULL_CARD_ORDER.filter((c) => data.stats.has(c));
        if (cats.length) {
            lines.push(`*Stats on this page:*`);
            for (const c of cats) {
                const e = data.stats.get(c)[0];
                lines.push(`${vsb.CATEGORY_ICONS[c] || "▫️"} *${c}:* ${clip(e.rating || e.text, 100)}`);
            }
            lines.push("");
            lines.push(`_Drill in:_ *powerscale ${cats[0].split(" ")[0].toLowerCase()} ${clip(fmtName(data), 28)}*`);
        } else if (data.summary) {
            lines.push(`📖 ${clip(data.summary, 500)}`);
        } else {
            lines.push(`_Nothing powerscale-shaped on this page._`);
        }
        lines.push(SEP);
        lines.push(`🔗 ${shortUrl(data.pageUrl)}`);
        base.message = lines.join("\n").slice(0, LINE_LIMIT);
        base.detail = null;
        return base;
    }
    if (category) {
        base.message = formatCategoryCard(data, category);
        base.detail = null;
        base.data = data;
        return base;
    }
    base.message = formatFullCard(data);
    base.detail = formatFullDetail(data);
    base.data = data;
    return base;
}

// ---------- card sender (image via relay chain) ----------

async function sendArticleChunks(sock, chatId, botMarker, result) {
    const chunks = result.articleChunks || [];
    for (let i = 0; i < chunks.length; i++) {
        await sock.sendMessage(chatId, { text: `${botMarker}${chunks.length > 1 ? `_(${i + 1}/${chunks.length})_\n` : ""}${chunks[i]}` });
        if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 700));
    }
}

async function sendCard(sock, chatId, botMarker, result) {
    let imagePayload = null;
    const candidates = [result.imageUrl, ...(result.imageUrls || [])].filter(Boolean).slice(0, 3);
    for (const url of candidates) {
        const got = await vsb.fetchImageBuffer(url, 640);
        if (got) {
            imagePayload = got;
            break;
        }
    }

    // WA caption cap is 1024 chars - compact the caption when the card is long.
    // 💡 2026-10-26: cosmo/profile cards carry no .data stat map — when they
    // overflow next to an image, the FULL message follows as a text bubble
    // (the old compact path just swallowed everything past 1000 chars).
    let caption = `${botMarker}${result.message}`;
    let followUpText = null;
    if (imagePayload && caption.length > 1000) {
        followUpText = !result.data || !result.data.stats ? result.message : null;
        caption = compactCaption(result, botMarker);
    }
    if (imagePayload) {
        try {
            await sock.sendMessage(chatId, { image: imagePayload.buffer, caption });
            if (result.detail) {
                await sock.sendMessage(chatId, { text: `${botMarker}${result.detail}` });
            } else if (followUpText) {
                await sock.sendMessage(chatId, { text: `${botMarker}${followUpText}`.slice(0, 3500) });
            }
            await sendArticleChunks(sock, chatId, botMarker, result);
            if (result.autoPickHint) {
                await sock.sendMessage(chatId, { text: `${botMarker}${result.autoPickHint}` });
            }
            return;
        } catch (e) {
            console.log(`[Powerscale] image send failed (${e.message}) - falling back to text`);
        }
    }
    // text-only (image unavailable or send failed)
    const text = result.detail
        ? `${result.message}\n${SEP}\n${result.detail}`
        : result.message;
    await sock.sendMessage(chatId, { text: `${botMarker}${text}`.slice(0, 6000) });
    await sendArticleChunks(sock, chatId, botMarker, result);
    if (result.autoPickHint) {
        await sock.sendMessage(chatId, { text: `${botMarker}${result.autoPickHint}` });
    }
}

// short caption used when the full card doesn't fit next to an image
function compactCaption(result, botMarker) {
    const data = result.data;
    // cosmology / profile results carry no .data stat map — compact header +
    // link; the full card rides as the follow-up text (sendCard handles it)
    if (!data || !data.stats) {
        const firstLine = String(result.message || "").split("\n")[0] || "⚖️";
        const link = result.pageUrl ? `\n🔗 ${shortUrl(result.pageUrl)}` : "";
        return `${botMarker}${firstLine}${link}`.slice(0, 1000);
    }
    const lines = [];
    lines.push("⚖️ *POWER SCALE*");
    lines.push(`*${fmtName(data)}*`);
    lines.push(SEP);
    for (const label of ["Tier", "Attack Potency", "Speed", "Durability"]) {
        const e = (data.stats.get(label) || [])[0];
        if (e) {
            const icon = vsb.CATEGORY_ICONS[label] || "▫️";
            const short = label === "Attack Potency" ? "AP" : label;
            lines.push(`${icon} *${short}:* ${clip(e.rating || e.text, 100)}`);
        }
    }
    lines.push(SEP);
    lines.push("💬 full stat block in the next message");
    return `${botMarker}${lines.join("\n")}`.slice(0, 1000);
}

// ---------- numeric selection flow ----------

/**
 * Numeric reply router.
 *  - phase "pick": user picked a character from the search list
 *  - phase "view": user wants a DIFFERENT character from the last search
 * @returns {Promise<Object|null>} null when no pending session
 */
async function handlePowerscaleSelection(chatId, selection, owner) {
    const key = owner ? `${chatId}|${owner}` : chatId;
    const session = pendingSelections.get(key);
    if (!session) return null;

    if (now() - session.timestamp > SELECTION_TIMEOUT_MS) {
        clearPending(chatId, owner);
        return { success: false, error: "Selection timed out — search again!" };
    }
    touch(session);

    const idx = parseInt(selection, 10);

    // 💡 COSMOLOGY level-2 (2026-10-26): "1" = general overview, "2+" = one
    // specific part. Runs BEFORE the generic 1-10 range check because the
    // parts menu can legitimately hold up to 15 entries while the level-1
    // page list that spawned it had fewer.
    if (session.phase === "cosmo-parts") {
        const max = Math.min((session.cosmoData.sections.length || 0) + 1, 15);
        if (isNaN(idx) || idx < 1 || idx > max) {
            return { success: false, error: `Pick a number between 1 and ${max}.` };
        }
        if (idx === 1) {
            return buildCosmoOverviewResult(session.cosmoPages, session.cosmoData, session.pickedId);
        }
        const sec = session.cosmoData.sections[idx - 2];
        const secData = await vsb.parseSectionText(session.cosmoData.name, sec.index).catch(() => null);
        if (!secData || !secData.text) {
            return { success: false, error: `*${clip(sec.line, 50)}* came back empty — pick another part.` };
        }
        return buildCosmoSectionResult(session.cosmoPages, session.cosmoData, sec, secData, session.pickedId);
    }

    if (isNaN(idx) || idx < 1 || idx > Math.min(session.characters ? session.characters.length : 10, 10)) {
        // searching session: characters not known yet — validate range 1-10 only
        if (session.phase === "searching") {
            const n = parseInt(selection, 10);
            if (!isNaN(n) && n >= 1 && n <= 10) {
                session.bufferedPick = n;
                session.timestamp = now();
                console.log(`[Powerscale] pick buffered (search in flight): chat=${chatId} n=${n}`);
                return { success: true, mode: "buffered" };
            }
        }
        return {
            success: false,
            error: `Pick a number between 1 and ${Math.min(session.characters ? session.characters.length : 10, 10)}.`,
        };
    }

    // 💡 RACE FIX: a number typed while the search was still running lands
    // here when the results are NOT in yet — hold it on the session; the
    // list branch of runPowerscaleCommand applies it the moment they land.
    if (session.phase === "searching") {
        session.bufferedPick = idx;
        session.timestamp = now();
        console.log(`[Powerscale] pick buffered (search in flight): chat=${chatId} n=${idx}`);
        return { success: true, mode: "buffered" };
    }

    const chosen = session.characters[idx - 1];
    session.pickedId = idx;
    console.log(`[Powerscale] numeric pick: chat=${chatId} n=${idx} phase=${session.phase} -> "${chosen.name}"`);

    // 💡 COSMOLOGY level-1 pick (2026-10-26): the chosen entry is a cosmology
    // PAGE (not a character) — parse lead + sections, drop the session into
    // phase "cosmo-parts" and send the overview-vs-parts menu.
    if (session.cosmology) {
        const data = await vsb.parsePageWithSections(chosen.title).catch(() => null);
        if (!data) {
            console.log(`[Powerscale] cosmology page parse FAILED: chat=${chatId} n=${idx} "${chosen.title}"`);
            return { success: false, error: `Failed to parse *${chosen.name}*. Try another number.` };
        }
        session.phase = "cosmo-parts";
        session.cosmoPages = session.characters;
        session.cosmoData = data;
        session.timestamp = now();
        console.log(`[Powerscale] cosmology page picked: chat=${chatId} "${chosen.title}" (${data.sections.length} parts)`);
        return buildCosmoMenuResult(session.cosmoPages, data, idx);
    }

    // already showing this exact character? just re-prompt category usage
    if (session.phase === "view" && session.data && !session.data.isVerse && session.data.name === chosen.name) {
        return { success: true, mode: "card", ...buildCardResult(session) };
    }

    const data = await parseWithFallback(chosen);
    if (!data) {
        console.log(`[Powerscale] numeric pick parse FAILED: chat=${chatId} n=${idx} "${chosen.name}"`);
        return { success: false, error: `Failed to parse *${chosen.name}*. Try another number.` };
    }
    session.phase = "view";
    session.data = data;
    session.name = chosen.name;
    if (isArticleData(data)) {
        const art = await buildArticleResult(session.characters, chosen.name, idx);
        if (art) return art;
    }
    return buildCardResult({ characters: session.characters, data, category: session.category, pickedId: idx });
}

function hasPendingSelection(chatId, owner) {
    const key = owner ? `${chatId}|${owner}` : chatId;
    const s = pendingSelections.get(key);
    if (!s) return false;
    if (now() - s.timestamp > SELECTION_TIMEOUT_MS) {
        pendingSelections.delete(key);
        return false;
    }
    return true;
}

module.exports = {
    getPowerScale,
    handlePowerscaleSelection,
    hasPendingSelection,
    runPowerscaleCommand,
    buildCardResult,
    sendCard,
    resolveFlow,
    // cosmology two-level flow (internals exposed for QA)
    resolveCosmologyFlow,
    formatCosmologyList,
    buildCosmoMenuResult,
    buildCosmoOverviewResult,
    buildCosmoSectionResult,
    // internals exposed for QA
    pendingSelections,
    SELECTION_TIMEOUT_MS,
    // legacy stubs (other modules may require these)
    searchVSB,
    scrapeVSBPage,
    formatPowerScale,
};

// ---------- legacy API (kept compatible) ----------

async function getPowerScale(characterName, chatId) {
    const key = chatId;
    try {
        const { category, featsOverview, query } = vsb.splitCategory(characterName);
        const q = query || characterName;
        if (!q) return { success: false, error: "Usage: powerscale <name>" };

        const characters = await searchWithFallback(q);
        if (!characters.length) {
            return { success: false, error: `No results found for "${characterName}"` };
        }
        pendingSelections.set(key, {
            phase: "pick",
            characters,
            category: category || null,
            query: q,
            timestamp: now(),
        });
        armAutoClear(key);
        return { success: true, message: formatListMessage(q, characters, category), isPending: true };
    } catch (error) {
        console.error("[Powerscale] Search failed:", error.message);
        return { success: false, error: error.message };
    }
}

async function searchVSB(name) {
    return [{ name, url: "" }];
}
async function scrapeVSBPage(url) {
    return {};
}
function formatPowerScale(name, stats, url) {
    return "";
}
