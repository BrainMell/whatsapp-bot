const axios = require("axios");

// SHOOB CF FIX (2026-12-18, Task 61): the local-ffmpeg fallback downloads card media
// directly - shoob's Cloudflare challenges datacenter IPs even with a browser UA
// (probe-verified 2026-12-18: direct+ChromeUA=403). Route shoob URLs through the
// WARP SOCKS proxy, same pattern as cardSystem.shoobAxiosGet. Graceful direct fallback.
let _shoobSocksAgents = null;
function shoobSocksAgents(url) {
  if (!/shoob\.gg/i.test(String(url))) return {};
  const proxy = process.env.SHOOB_SOCKS_PROXY;
  if (!proxy) return {};
  if (!_shoobSocksAgents) {
    try {
      const { SocksProxyAgent } = require("socks-proxy-agent");
      _shoobSocksAgents = { httpAgent: new SocksProxyAgent(proxy), httpsAgent: new SocksProxyAgent(proxy) };
      console.log(`[GoService] shoob fallback downloads routed via ${proxy} (Cloudflare challenge bypass)`);
    } catch (e) {
      console.error("[GoService] socks-proxy-agent unavailable - fetching direct:", e.message);
      _shoobSocksAgents = {};
    }
  }
  return _shoobSocksAgents;
}

// 💡 FIX 2026-07-26 (INVESTIGATION.md):
// The Go service URL resolution was silently falling back to 127.0.0.1:7860
// when GO_IMAGE_SERVICE_URL was unset. This made every image command fail
// with ECONNREFUSED, but because goService.* methods catch their own errors
// and return null, the failure was invisible - callers silently fell through
// to text-only paths or hung on await forever. 12 prior "ROOT CAUSE" commits
// chased symptoms (sharp, Baileys, LID, contextInfo) without ever checking
// whether the Go service was actually reachable.
//
// Now: if GO_IMAGE_SERVICE_URL is unset, scream about it at startup so the
// operator knows immediately. The default stays 127.0.0.1:7860 because that
// IS the correct value when the Go service is co-located on Oracle - but
// the default should never be relied upon silently.
const _DEFAULT_GO_URL = "http://127.0.0.1:7860";
const _explicitGoUrl = process.env.GO_IMAGE_SERVICE_URL;
if (!_explicitGoUrl && !global._goUrlWarned) {
  global._goUrlWarned = true;
  console.error("⚠️  [GoService] GO_IMAGE_SERVICE_URL is NOT SET in the environment.");
  console.error("    Falling back to default: " + _DEFAULT_GO_URL);
  console.error("    This only works if the Go service (bot-generation-go) is running on the same host.");
  console.error("    If image commands fail, verify: curl -s -m 5 " + _DEFAULT_GO_URL + "/health");
}

// 💡 Module-level health cache for isHealthy() - avoids hitting the Go service
// more than once per 60s. When the service is down, this prevents every
// image-gen call from wasting 10s on axios timeouts.
const _healthCache = { value: null, expiresAt: 0 };

// 💡 FIX 2026-10-09 (owner: "long gif animations show just one frame, e.g. the
// S-tier Broly vs Gogeta"): the cards DB stores cardr API URLs with ?size=400
// (a few ?size=100). Shoob serves a STATIC 1-frame preview for size <= 400
// (measured: 400 -> 144KB / 1 frame; 500 -> 32MB / 349 frames / ~14s full
// animation). Upgrading to size=500 (smallest full-animation size) fixes every
// animated card conversion. CDN direct files (*.webm / *.gif) pass through.
const _CARDR_PATH_RE = /api\.shoob\.gg\/site\/api\/cardr\//;
const _CARDR_SIZE_RE = /\?size=\d+/;
function _normalizeShoobCardrURL(raw) {
  const url = String(raw || "");
  if (!_CARDR_PATH_RE.test(url)) return url;
  const m = url.match(_CARDR_SIZE_RE);
  if (m) {
    const n = parseInt(m[0].slice("?size=".length), 10);
    if (n >= 500) return url; // already a full-animation size
    return url.replace(_CARDR_SIZE_RE, "?size=500");
  }
  return `${url}?size=500`;
}

// ── Rule34 pure helpers (module-level for offline QA) ─────────────────────
// booru tag syntax: lowercase, spaces → underscores, strip junk chars
function toBooruTag(query) {
  return (query || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_()\-.,]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}
// keep still-image posts only, best-scored first, capped
const R34_IMAGE_EXT = /\.(jpg|jpeg|png)$/i;
function pickR34Images(posts, count = 10) {
  return (Array.isArray(posts) ? posts : [])
    .filter((p) => p && typeof p.file_url === "string" && R34_IMAGE_EXT.test(p.file_url))
    .sort((a, b) => (parseInt(b.score) || 0) - (parseInt(a.score) || 0))
    .slice(0, count)
    .map((p) => p.file_url);
}

class GoImageService {
  constructor(overrideUrl = null) {
    this.baseUrl = overrideUrl || _explicitGoUrl || _DEFAULT_GO_URL;

    // 💡 FIX 2026-07-26 (CRITICAL):
    // this.client MUST be created BEFORE this.healthCheck() is called.
    // The previous code called this.healthCheck() at line 36, but
    // this.client wasn't set until line 50. Inside healthCheck(),
    // `this.client.get(...)` threw `TypeError: Cannot read properties of
    // undefined (reading 'get')` - which was caught and returned null,
    // making it look like the Go service was unreachable when it was
    // actually fine. This was the root cause of ALL the "Health: null"
    // logs. The Go service was never down; the healthCheck code was broken.
    // 💡 PERF 2026-09-14 (owner: "image cards should feel instant"):
    // keep-alive HTTP agents. Every card used to open a fresh TCP connection
    // to the Go service (and tear it down after) - on the Box1→Box2 VCN hop
    // that added tens of ms per card plus TIME_WAIT socket churn under load.
    // A shared keepAlive agent reuses warm connections; combined with the
    // Go-side asset/font caches and fmt=jpeg this is the cheap half of the
    // latency win (no behavioral change otherwise).
    const http = require('http');
    const keepAliveAgent = new http.Agent({
      keepAlive: true,
      keepAliveMsecs: 30000,
      maxSockets: 8,
      maxFreeSockets: 4,
    });

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 120000, // 120s timeout for browser ops (scrapes, GIFs)
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      httpAgent: keepAliveAgent,
      httpsAgent: keepAliveAgent, // harmless for http:// URLs, useful if the URL is ever https
    });

    // 💡 PERF PATCH 2026-07-27:
    // The previous queue was a single chained Promise - every "heavy" op
    // (combat image, card GIF, burn GIF, chess board, ludo board, TTT,
    // boss splash, convert) ran strictly one at a time. If two users
    // ran `.jk coll` simultaneously, the second waited for the first to
    // finish (10-15s) before even starting - visible as doubled response
    // latency under load.
    //
    // New implementation: a counting semaphore with CONCURRENCY=3 slots.
    // The Go service on Oracle (0.1 CPU, 954MB RAM) already tolerates
    // concurrent requests - `generateCardGrid` and `generateEconomyCard`
    // bypass the queue entirely and have been running concurrently in
    // production for months with no Go-service OOM. So 3 concurrent slots
    // is a conservative bump that roughly halves image-command latency
    // under multi-user load without risking the Go service's RAM.
  this._concurrency = parseInt(process.env.GO_SERVICE_CONCURRENCY, 10) || 6; // 💡 2026-10-02: 3 -> 6 (#fec95a load test)
    this._activeOps = 0;
    this._waiters = [];
    // 💡 #fec95a 2026-10-02 (load-test round 2): animated (ffmpeg) combat
    // renders are the heaviest op on this 2-core box. Measured: 10
    // simultaneous animated renders thrash both cores, pushing individual
    // encodes past the 60s axios timeout AND starving the queued static
    // fallbacks behind them (4/20 users ended with NO image in the mixed
    // wave). Animated renders now run through a DEDICATED semaphore
    // (default 2, GO_ANIMATED_CONCURRENCY) instead of _enqueue, and give
    // up after GO_ANIMATED_WAIT_MS (default 15s) so the caller falls back
    // to the static express lane early - in interactive combat a fast PNG
    // beats a slow MP4.
    this._animMax = parseInt(process.env.GO_ANIMATED_CONCURRENCY, 10) || 2;
    this._animWaitMs = parseInt(process.env.GO_ANIMATED_WAIT_MS, 10) || 15000;
    this._animActive = 0;
    this._animWaiters = [];
    if (!global.goServiceInitialized) {
      global.goServiceInitialized = true;
      console.log(`📡 [GoService] Using Base URL: ${this.baseUrl} (concurrency=${this._concurrency})`);
      // Startup health check - confirms Go service is reachable on boot.
      // Uses a SHORT 5s timeout (not the 120s axios default) so a dead
      // Go service doesn't hang the boot log for 2 minutes.
      // Now that this.client is set before this call, it actually works.
      this.healthCheck()
        .then((h) => {
          if (h) {
            console.log("[GoService] Health: ✅", JSON.stringify(h));
          } else {
            console.error("[GoService] Health: ❌ null (service unreachable at " + this.baseUrl + ")");
            console.error("    Image commands (.char/.coll/.deck/.bal/combat) will FAIL silently.");
            console.error("    Fix: ssh into Oracle, run: cd ~/bot_generation && pm2 restart bot-generation-go");
            console.error("    Then verify: curl -s -m 5 " + this.baseUrl + "/health");
          }
        })
        .catch((e) => console.error("[GoService] Health FAIL:", e.message));
    }
  }

  /*
   * Helper to queue heavy operations with a concurrency limit.
   *
   * 💡 PERF PATCH 2026-07-27:
   * Replaced the single-chained-Promise queue with a counting semaphore.
   * Up to `_concurrency` (3) operations may run in parallel; the (N+1)th
   * waits in `_waiters` until a slot frees up. This halves multi-user
   * image-command latency on Oracle without risking Go-service OOM
   * (the Go service already tolerates concurrent requests - see comment
   * on `generateCardGrid` which bypasses this queue).
   *
   * Each op still gets its own try/catch - one failure doesn't poison
   * the queue (a previous bug fixed in 2026-07-26 by ensuring the catch
   * chain always resolved). The semaphore implementation here preserves
   * that property: resolve/reject happens on the caller's promise, and
   * the slot-release happens in `finally` regardless of outcome.
   */
  async _enqueue(op, opts = {}) {
    const waitBudget = opts.waitMs || 8000;
    const priority = !!opts.priority;
    return new Promise((resolve, reject) => {
      // 💡 FIX 2026-08-03: Queue wait timeout.
      // If all 3 concurrency slots are busy with 10s timeouts, a 4th request
      // would wait 30s+ in the queue before even starting - and the outer
      // command timeout (45s) would fire, leaving the request orphaned.
      // Now: if we wait > 8s in the queue just to START, reject immediately
      // so the caller can fall back to text-only. The op itself still has
      // its own axios timeout (10s for combat, etc).
      let queueTimer = null;
      let started = false;
      const run = async () => {
        if (started) return;
        started = true;
        if (queueTimer) clearTimeout(queueTimer);
        this._activeOps++;
        try {
          const result = await op();
          resolve(result);
        } catch (err) {
          reject(err);
        } finally {
          this._activeOps--;
          // If anyone is waiting, hand off our slot to the next waiter.
          if (this._waiters.length > 0) {
            const next = this._waiters.shift();
            next();
          }
        }
      };
      if (this._activeOps < this._concurrency) {
        run();
      } else {
        // Queue wait timeout - if we don't get a slot within the wait
        // budget, reject so the caller can fall back gracefully instead
        // of hanging the outer command for 45s.
        // 💡 2026-10-02 LOAD-TEST FIX (#fec95a): 24 simultaneous users with
        // animated (ffmpeg) renders in the mix starved static combat
        // renders past the fixed 8s budget (measured: 13/20 success).
        // Combat ops now get (a) FRONT-OF-QUEUE priority and (b) a 20s
        // budget; bulk renders keep 8s. Concurrency raised 3 -> 6
        // (GO_SERVICE_CONCURRENCY env; Go RSS peaked 259MB of ~400MB
        // available during the 24-user flood - measured safe).
        queueTimer = setTimeout(() => {
          if (started) return;
          // Remove our `run` from the waiters list so it doesn't fire later.
          const idx = this._waiters.indexOf(run);
          if (idx !== -1) this._waiters.splice(idx, 1);
          reject(new Error(`GoService queue timeout (${Math.round(waitBudget / 1000)}s wait for slot)`));
        }, waitBudget);
        if (priority) this._waiters.unshift(run);
        else this._waiters.push(run);
      }
    });
  }

  async healthCheck() {
    // 💡 FIX: use a SHORT 5s timeout. The axios client default is 120s,
    // which means a dead Go service hangs healthCheck for 2 full minutes.
    // Health checks should be fast - if it doesn't respond in 5s, it's down.
    try {
      const res = await this.client.get("/health", { timeout: 5000 });
      return res.data;
    } catch (error) {
      // 💡 FIX 2026-07-26: log the ACTUAL error, not just "null". The
      // deploy's curl + axios + node-http tests ALL succeed, but the bot's
      // axios healthCheck returns null. We need to see the exact error.
      console.error(`[GoService] healthCheck ERROR:`);
      console.error(`  code: ${error.code || 'N/A'}`);
      console.error(`  message: ${error.message}`);
      console.error(`  syscall: ${error.syscall || 'N/A'}`);
      console.error(`  errno: ${error.errno || 'N/A'}`);
      console.error(`  address: ${error.address || 'N/A'}`);
      console.error(`  port: ${error.port || 'N/A'}`);
      if (error.response) {
        console.error(`  response status: ${error.response.status}`);
        console.error(`  response data: ${JSON.stringify(error.response.data).slice(0, 200)}`);
      }
      if (error.request) {
        console.error(`  request method: ${error.request.method || 'N/A'}`);
        console.error(`  request path: ${error.request.path || 'N/A'}`);
      }
      return null;
    }
  }

  /*
   * Cached health check - returns true/false without hitting the Go service
   * more than once per 60s. Used to gate image-gen calls so commands don't
   * waste 10s on axios timeouts when the service is known-down.
   *
   * 💡 FIX 2026-08-05: Prevents cascading timeouts when Go service is down.
   * Without this, every image-gen call waits its full timeout (10-30s)
   * even when the service has been down for minutes.
   */
  async isHealthy() {
    const now = Date.now();
    if (now < _healthCache.expiresAt) {
      return _healthCache.value;
    }
    const h = await this.healthCheck();
    _healthCache.value = !!h;
    _healthCache.expiresAt = now + 60000; // cache for 60s
    return _healthCache.value;
  }

  /*
   * Generate Combat Image
   */
  async generateCombatImage(data) {
    return this._enqueue(async () => {
      const startTime = Date.now();
      try {
        // 💡 2026-09-15 PERF: fmt=jpeg - combat scenes were the largest PNGs
        // in the bot (1-3MB); JPEG q90 cuts WhatsApp upload time accordingly.
        // Canvas is opaque (baked background), so no alpha is lost.
        const response = await this.client.post("/api/combat?fmt=jpeg&q=93", data, {
          responseType: "arraybuffer",
          timeout: 10000, // 💡 FIX: was 5000ms - too aggressive, caused recurring
                          // "GoService Combat Error: timeout of 5000ms exceeded".
                          // The Go service on Render (0.1 CPU) can take 6-8s for
                          // complex combat scenes with multiple combatants. 10s
                          // gives enough headroom while still falling back to
                          // text-only if the service is truly unresponsive.
        });
        const buf = Buffer.from(response.data);
        console.log(`[GoService] Combat image: ${buf.length} bytes in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);
        return buf;
      } catch (error) {
        console.error("GoService Combat Error:", error.message);
        throw error;
      }
    }, { priority: true, waitMs: 20000 }); // 💡 #fec95a: interactive combat jumps the queue
  }

  /*
   * Generate Combat Image (DIRECT - bypasses _enqueue)
   *
   * 💡 FIX 2026-08-04: PvP duel images are static PNGs (fast ~1-3s render).
   * Routing them through _enqueue caused them to stall behind slow GIF
   * renders in the 3-slot queue - the roster/detail GIF calls already
   * bypass _enqueue (they take 8-15s), and when 3 of those were in flight,
   * a duel PNG waited up to 8s in the queue and then hit the 5s race
   * timeout in acceptChallenge, falling back to text-only.
   *
   * A static PNG is lighter than any GIF, so bypassing the queue is safe.
   * This mirrors the generateSummonRosterGIF / generateSummonDetailGIF
   * pattern: direct axios POST with an explicit timeout.
   *
   * Used by PvP acceptChallenge + handlePvPAction turn images.
   */
  async generateCombatImageDirect(data) {
    const startTime = Date.now();
    try {
      const axios = require('axios');
      const baseURL = this.client.defaults.baseURL;
      const response = await axios.post(baseURL + '/api/combat?fmt=jpeg&q=93', data, {
        responseType: 'arraybuffer',
        // 💡 #fec95a 2026-10-02: 10s -> 20s. This is also the animated->static
        // FALLBACK lane now; under a 20-user flood direct statics measured up
        // to ~7s when animated renders saturate the CPU - 10s was too tight.
        timeout: 20000,
        headers: { 'Content-Type': 'application/json' },
      });
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      const buffer = Buffer.from(response.data);
      console.log(`[GoService] Combat image (direct): ${buffer.length} bytes in ${elapsed}s`);
      return buffer;
    } catch (error) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.error(`[GoService] Combat image (direct) FAILED after ${elapsed}s:`, error.message);
      throw error;
    }
  }

  /*
   * 💡 VFX LAYERS (2026-10-26, owner: "summons circle under the player / army
   * of dead hole under the monster but heads over / translucent rectangle
   * where the monster was / spell origins not on the players"): layered combat
   * render for the ultimate-video compositor. The Go service responds with a
   * JSON payload: scene WITHOUT combatants (jpeg), a transparent combatants
   * overlay (png), the isolated focus combatant (png) and exact per-combatant
   * feet anchors. Direct axios call (same pattern as generateCombatImageDirect
   * - ultimate casts already bypass the queue with bypassQueue:true).
   */
  async generateCombatLayers(data) {
    const startTime = Date.now();
    try {
      const axios = require('axios');
      const baseURL = this.client.defaults.baseURL;
      const response = await axios.post(baseURL + '/api/combat?fmt=jpeg&q=93', data, {
        responseType: 'json',
        timeout: Math.max(8000, Number(process.env.LAYERS_TIMEOUT_MS) || 12000),   // bounded: 25s + retry pushed solo starts past the 45s command ceiling
        headers: { 'Content-Type': 'application/json' },
      });
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      const body = response.data;
      const ok = body && typeof body === 'object' && body.image && body.sprites;
      console.log(`[GoService] Combat layers: ok=${!!ok} in ${elapsed}s`);
      if (!ok) throw new Error('layers: malformed response');
      return body;
    } catch (error) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.error(`[GoService] Combat layers FAILED after ${elapsed}s:`, error.message);
      throw error;
    }
  }

  /*
   * Animated-render semaphore (dedicated; does NOT use _enqueue slots).
   * Throws on wait-budget expiry so the caller falls back to the static
   * express lane early instead of queueing behind stalled encodes.
   */
  _animAcquire() {
    if (this._animActive < this._animMax) {
      this._animActive++;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this._animWaiters.indexOf(waiter);
        if (idx !== -1) this._animWaiters.splice(idx, 1);
        reject(new Error(`animated throttle: no render slot within ${Math.round(this._animWaitMs / 1000)}s`));
      }, this._animWaitMs);
      const waiter = () => {
        clearTimeout(timer);
        this._animActive++;
        resolve();
      };
      this._animWaiters.push(waiter);
    });
  }

  _animRelease() {
    this._animActive = Math.max(0, this._animActive - 1);
    if (this._animWaiters.length > 0) {
      const next = this._animWaiters.shift();
      next();
    }
  }

  /*
   * Generate ANIMATED Combat Video (MP4) - NEW 2026-07-29
   * Renders a 12-frame animation as an MP4 with VFX overlays, sprite reactions,
   * HP interpolation, and defeated fade-out. Falls back to static PNG on failure.
   * Payload extends generateCombatImage with an `action` field.
   *
   * 💡 #fec95a 2026-10-02: was routed through _enqueue (1 of 6 shared slots
   * + 25s queue-wait). Measured under a 20-user flood: 10 simultaneous
   * ffmpeg encodes thrash 2 CPU cores -> 60s axios timeouts, and the
   * shared queue stayed blocked so static fallbacks starved too. Now:
   * dedicated 2-slot animated semaphore + direct axios call. Exceeding the
   * semaphore wait budget throws fast -> caller falls back to static.
   */
  async generateAnimatedCombat(data) {
    await this._animAcquire();
    try {
      const axios = require('axios');
      const baseURL = this.client.defaults.baseURL;
      const response = await axios.post(baseURL + "/api/combat/animated", data, {
        responseType: "arraybuffer",
        timeout: 60000, // MP4 encoding via ffmpeg can take 10-30s on slow CPU
        headers: { 'Content-Type': 'application/json' },
      });
      return Buffer.from(response.data);
    } catch (error) {
      console.error("GoService Animated Combat Error:", error.message);
      throw error;
    } finally {
      this._animRelease();
    }
  }

  /*
   * Generate a dedicated summon-card effect as a real GIF. No MP4 transcode.
   *
   * ⚡ 2026-11-08 SUMMON GIF CACHE (owner forwarded the Claude hand-off note:
   * "The summon GIF takes 17-35s to render on the Go side. A per-card cache would
   * make repeat summons instant"): disk + in-flight cache in front of the Go render,
   * the same proven pattern as convertCardImage's _cardConvCache. KEY = sha1 over the
   * FULL canonical request (cardId + the whole CombatRequest this endpoint receives):
   * the rendered frames BAKE IN the target's HP-drain animation, the caster's HP/energy
   * bars, every sprite and the damage flash — so only a pixel-identical combat state may
   * hit the cache. A coarser per-card key would serve another fight's HP bars, sprites
   * and names, and we don't ship fake pixels. What this buys: repeat summons in the SAME
   * state are instant (disk survives restarts), concurrent identical requests share ONE
   * render instead of stacking on the render semaphore, and QA/retest loops stop paying
   * 17-35s every time. Cache is version-stamped (bump SUMMON_GIF_CACHE_VERSION when the
   * Go art changes) and size-capped (evict-oldest). Kill switch: SUMMON_GIF_CACHE=0.
   */
  async generateSummonCardGIF(data) {
    if (!data || !data.cardId || !data.action) {
      throw new TypeError("Summon-card GIF requires cardId and combat action data");
    }
    if (String(process.env.SUMMON_GIF_CACHE || "") === "0") {
      return this._renderSummonCardGIFRemote(data);
    }
    const crypto = require("crypto");
    const fs = require("fs");
    const path = require("path");
    if (!global._summonGifCache) {
      global._summonGifCache = {
        dir: path.resolve(process.cwd(), "tmp", "summongif"),
        inflight: new Map(), // cachePath -> Promise<Buffer>
        hits: 0,
        misses: 0,
        // keep the directory under ~200MB by evicting oldest files first
        // (GIFs are ~1.4MB → ~140 states cached; the legacy trio is ifrit/leviathan/shiva)
        evictOld(dirPath) {
          try {
            const files = fs
              .readdirSync(dirPath)
              .filter((f) => f.endsWith(".gif"))
              .map((f) => {
                const p = path.join(dirPath, f);
                const st = fs.statSync(p);
                return { p, size: st.size, mtime: st.mtimeMs };
              });
            let total = files.reduce((s, f) => s + f.size, 0);
            const CAP = 200 * 1024 * 1024;
            if (total <= CAP) return;
            files.sort((a, b) => a.mtime - b.mtime);
            for (const f of files) {
              if (total <= CAP) break;
              try {
                fs.unlinkSync(f.p);
                total -= f.size;
              } catch {}
            }
          } catch {}
        },
      };
      try {
        fs.mkdirSync(global._summonGifCache.dir, { recursive: true });
      } catch {}
    }
    const cs = global._summonGifCache;
    const keySrc = JSON.stringify({ v: 2, cardId: data.cardId, req: data });
    const cachePath = path.join(cs.dir, crypto.createHash("sha1").update(keySrc).digest("hex") + ".gif");

    // 1) disk cache hit -> instant (GIF magic re-checked so a corrupt file never ships)
    try {
      const st = fs.statSync(cachePath);
      if (st.size > 1024) {
        const buf = fs.readFileSync(cachePath);
        const sig = buf.length >= 6 ? buf.subarray(0, 6).toString("ascii") : "";
        if (buf.length > 1024 && (sig === "GIF87a" || sig === "GIF89a")) {
          cs.hits++;
          console.log(`[GoService] summon GIF cache HIT: ${buf.length}B instant (${cs.hits}H/${cs.misses}M)`);
          return buf;
        }
      }
    } catch {}

    // 2) in-flight dedupe -> concurrent identical requests share ONE render
    if (cs.inflight.has(cachePath)) {
      console.log("[GoService] summon GIF cache: joining in-flight render");
      return cs.inflight.get(cachePath);
    }

    const t0 = Date.now();
    const job = (async () => {
      const gif = await this._renderSummonCardGIFRemote(data);
      try {
        fs.writeFileSync(cachePath, gif);
        cs.evictOld(cs.dir);
      } catch {}
      cs.misses++;
      console.log(
        `[GoService] summon GIF cache MISS: rendered ${gif.length}B in ${((Date.now() - t0) / 1000).toFixed(1)}s (${cs.hits}H/${cs.misses}M)`,
      );
      return gif;
    })();
    cs.inflight.set(cachePath, job);
    try {
      return await job;
    } finally {
      cs.inflight.delete(cachePath);
    }
  }

  /*
   * The uncached remote render (90s ceiling — the GIF needs 17-35s+ server-side;
   * the old 18s client timeout aborted before the GIF ever existed).
   */
  async _renderSummonCardGIFRemote(data) {
    await this._animAcquire();
    try {
      const response = await this.client.post("/api/combat/summon-card.gif", data, {
        responseType: "arraybuffer",
        timeout: 90000,
        headers: { "Content-Type": "application/json" },
      });
      const gif = Buffer.from(response.data);
      const signature = gif.length >= 6 ? gif.subarray(0, 6).toString("ascii") : "";
      if (signature !== "GIF87a" && signature !== "GIF89a") {
        throw new Error("Go summon-card renderer did not return a valid GIF");
      }
      return gif;
    } finally {
      this._animRelease();
    }
  }

  /*
   * Generate Hunt Card - NEW 2026-07-29
   * Renders a hunting result image card (player + animal + loot).
   * Payload: { playerName, playerClass, biome, animal, animalSprite, item, itemRarity, xp, zeni, rank }
   */
  async generateHuntCard(data) {
    return this._enqueue(async () => {
      try {
        // 💡 2026-09-14 PERF: fmt=jpeg (see generatePortraitCard)
        const response = await this.client.post("/api/hunt/card?fmt=jpeg&q=93", data, {
          responseType: "arraybuffer",
          timeout: 10000,
        });
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Hunt Card Error:", error.message);
        return null; // non-fatal - caller falls back to text
      }
    });
  }

  /*
   * 💡 2026-09-15 PERF: thumbFromBuffer - WhatsApp preview thumbnail via the
   * Go service's POST /api/thumb. The old jimp path (pure-JS full-image
   * decode) measured 400-900ms per image on Box 1's CPU, paid inline on EVERY
   * image send; the Go endpoint does the same work in ~10-20ms on localhost.
   * Returns a ≤120px JPEG Buffer, or null on ANY failure (caller falls back
   * to jimp - this must never throw).
   */
  async thumbFromBuffer(imageBuffer) {
    try {
      if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length < 64) return null;
      const response = await this.client.post("/api/thumb", imageBuffer, {
        responseType: "arraybuffer",
        timeout: 2000, // localhost render is ~10-20ms; 2s covers a cold CPU
        headers: { "Content-Type": "application/octet-stream" },
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
      });
      const buf = Buffer.from(response.data);
      if (buf.length < 50) return null; // jpegThumb is ~2-3KB when healthy
      return buf;
    } catch (error) {
      return null; // silent - jimp fallback handles it
    }
  }

  /*
   * Generate Combat End Screen
   * 💡 UPDATED 2026-07-29: Now accepts a richer payload {text, victory, gold, xp, items}
   * for the new gradient + rewards panel end screen. The text-only path is still
   * supported as a fallback (just pass {text}).
   */
  async generateCombatEndScreen(payload, opts = {}) {
    // Backward-compat: accept a plain string
    if (typeof payload === 'string') payload = { text: payload };
    // 💡 2026-09-14 PERF: fmt=jpeg - the end cards render ~800KB-1MB as PNG;
    // JPEG q90 is 4-6x smaller so WhatsApp upload (the dominant latency)
    // drops accordingly. Callers must send mimetype image/jpeg.
    // 💡 DUNGEON FAST-LANE (2026-10-20): opts.bypassQueue posts DIRECT to the
    // endpoint (same pattern as generateCombatImageDirect) so a dungeon's
    // victory/defeat card never waits behind slow GIF renders in _enqueue.
    // Mirrors the PvP express-lane rationale: static renders are 1-3s jobs.
    if (opts.bypassQueue) {
      const startTime = Date.now();
      try {
        const axios = require('axios');
        const baseURL = this.client.defaults.baseURL;
        const response = await axios.post(baseURL + '/api/combat/endscreen?fmt=jpeg&q=93', payload, {
          responseType: 'arraybuffer',
          timeout: 20000,
          headers: { 'Content-Type': 'application/json' },
        });
        const buffer = Buffer.from(response.data);
        console.log(`[GoService] Combat endscreen (direct): ${buffer.length} bytes in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);
        return buffer;
      } catch (error) {
        console.error('[GoService] Combat endscreen (direct) FAILED:', error.message);
        throw error;
      }
    }
    return this._enqueue(async () => {
      try {
        const response = await this.client.post(
          "/api/combat/endscreen?fmt=jpeg&q=93",
          payload,
          {
            responseType: "arraybuffer",
            timeout: 10000,
          },
        );
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Combat EndScreen Error:", error.message);
        throw error;
      }
    });
  }

  /*
   * Generate Boss Splash Screen (new - Phase 0 of RPG expansion)
   * Renders a full-screen boss intro image with sprite, name, flavor text,
   * tier-colored background. Returns PNG buffer.
   * Payload: { name, spriteFilename, flavorText, tier }
   * tier: "S" | "SS" | "SSS" | "TRIAL" | "DRAGON" | "RAID"
   */
  async generateBossSplash(data) {
    return this._enqueue(async () => {
      try {
        // 💡 2026-09-15 PERF: fmt=jpeg (see generateCombatImage)
        const response = await this.client.post(
          "/api/combat/splash?fmt=jpeg&q=93",
          data,
          {
            responseType: "arraybuffer",
            timeout: 10000,
          },
        );
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Boss Splash Error:", error.message);
        return null; // non-fatal - splash is optional
      }
    });
  }

  /* Chess board-theme / piece-set preview sheet (2026-11-13) */
  async generateChessThemes(data) {
    return this._enqueue(async () => {
      const response = await this.client.post("/api/chess/themes?fmt=jpeg", data, { responseType: "arraybuffer", timeout: 15000 });
      return Buffer.from(response.data);
    });
  }

  /* Chess Elo leaderboard image (2026-11-13) */
  async generateChessLeaderboard(data) {
    return this._enqueue(async () => {
      const response = await this.client.post("/api/chess/leaderboard?fmt=jpeg", data, { responseType: "arraybuffer", timeout: 15000 });
      return Buffer.from(response.data);
    });
  }

  /*
   * Generate Chess Board
   */
  async generateChessBoard(data) {
    return this._enqueue(async () => {
      try {
        const response = await this.client.post("/api/chess?fmt=jpeg", data, {
          responseType: "arraybuffer",
          timeout: 10000, // 💡 FIX 2026-08-05: was missing - inherited 120s default
        });
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Chess Error:", error.message);
        throw error;
      }
    });
  }

  /*
   * Render Ludo Board
   */
  async renderLudoBoard(data, pfpUrls = {}) {
    return this._enqueue(async () => {
      try {
        if (data.players && pfpUrls) {
          data.players = data.players.map((p) => ({
            ...p,
            pfpUrl: p.pfpUrl || pfpUrls[p.jid] || "",
          }));
        }
        const response = await this.client.post("/api/ludo?fmt=jpeg", data, {
          responseType: "arraybuffer",
          timeout: 15000,
        });
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Ludo Error:", error.message);
        throw error;
      }
    });
  }

  /*
   * Render Tic-Tac-Toe Board
   */
  async renderTicTacToeBoard(data) {
    return this._enqueue(async () => {
      try {
        const response = await this.client.post("/api/ttt?fmt=jpeg", data, {
          responseType: "arraybuffer",
          timeout: 10000, // 💡 FIX 2026-08-05: was missing - inherited 120s default
        });
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService TTT Error:", error.message);
        throw error;
      }
    });
  }

  /*
   * Render Tic-Tac-Toe Leaderboard
   */
  async renderTicTacToeLeaderboard(scores) {
    return this._enqueue(async () => {
      try {
        const response = await this.client.post(
          "/api/ttt/leaderboard?fmt=jpeg",
          { scores },
          {
            responseType: "arraybuffer",
          },
        );
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService TTT Leaderboard Error:", error.message);
        throw error;
      }
    });
  }

  /*
   * Generate Card Collection/Deck Grid (static PNG, same style as eShop)
   * Uses /api/cards/grid endpoint - no GIF/MP4, just a 4×4 PNG grid.
   * Works on 500MB/0.1CPU servers (sequential downloads, NearestNeighbor).
   */
  async generateCardGrid(imageUrls, title) {
    try {
      const response = await this.client.post(
        "/api/cards/grid",
        {
          images: imageUrls,
          title: title,
        },
        {
          responseType: "arraybuffer",
          // 💡 FIX 2026-07-26: was 60000 (60s). When the Go service is
          // unreachable or slow, this 60s hang blocks the message handler
          // for a full minute, backing up the entire bot (user saw 80s
          // pong response times). 15s is enough for the grid to render
          // on a working Go service (typical: 2-5s for 12 cards). If it
          // takes longer than 15s, something is wrong and we should bail
          // to the text fallback immediately.
          timeout: 15000,
        },
      );
      const buf = Buffer.from(response.data);
      if (buf.length < 100) return null;
      return buf;
    } catch (error) {
      console.error("GoService Card Grid Error:", error.message);
      return null;
    }
  }


  /*
   * Generate Card Collection/Deck GIF
   */
  async generateCardGif(imageUrls, title) {
    return this._enqueue(async () => {
      try {
        const response = await this.client.post(
          "/api/cards/gif",
          {
            images: imageUrls,
            title: title,
          },
          {
            responseType: "arraybuffer",
            timeout: 15000, // 💡 FIX 2026-08-05: was missing - inherited 120s default
          },
        );
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Card GIF Error:", error.message);
        return null;
      }
    });
  }



  /*
   * Generate Card Burning GIF
   */
  async generateBurnGif(imageUrl) {
    return this._enqueue(async () => {
      try {
        const response = await this.client.post(
          "/api/cards/burn",
          {
            imageUrl: imageUrl,
          },
          {
            responseType: "arraybuffer",
            // 💡 FIX 2026-10-08 (owner: "the card burn animation never worked"):
            // the Go pipeline now actually renders (card download + screen-blend
            // + x264 on Box2's throttled CPU) — a fresh render takes ~7-15s.
            // The old 10s timeout aborted mid-render on ANY slow fetch.
            timeout: 60000,
          },
        );
        return Buffer.from(response.data);
      } catch (error) {
        console.error("GoService Card Burn Error:", error.message);
        return null;
      }
    });
  }

  /*
   * Convert Card Image (animated card URL -> 800x800 MP4 for WhatsApp)
   *
   * 💡 FIX 2026-10-08 (owner: "some cards wouldn't show their gifs, especially
   * the higher grade cards" + "coll and deck: some animated cards don't
   * animate"):
   *   Measured on prod: a 19MB T6 .gif takes ~9.4s end-to-end (3.5s download
   *   + 5.9s ffmpeg) and a 5.4MB .webm ~7.3s - the old 10s client timeout
   *   failed on ANY bigger/slower asset, so the caller fell back to a STATIC
   *   image (or a raw .webm sent as image/jpeg, which WhatsApp can't render).
   *   Fixes, in order of impact:
   *   1. timeout 10s -> 90s (covers the observed 40MB shoob GIF ceiling).
   *   2. DISK CACHE keyed by sha1(url) under tmp/cardconvert/ - cards repeat
   *      constantly (spawns, coll views, deck views), so the expensive
   *      conversion happens once per URL EVER, not once per view. Survives
   *      restarts. Capped at ~400MB (oldest evicted).
   *   3. IN-FLIGHT DEDUP - concurrent coll/deck/spawn views of the same card
   *      share one conversion promise instead of stampeding the Go service.
   *   4. LOCAL FFMPEG FALLBACK - if the Go service itself fails (down/500),
   *      run the exact same download+ffmpeg pipeline locally (ffmpeg is
   *      installed on this box for the Go service anyway) instead of giving
   *      up and letting callers send raw .webm bytes as image/jpeg.
   */
  async convertCardImage(imageUrl) {
    const crypto = require("crypto");
    const fs = require("fs");
    const path = require("path");
    const os = require("os");

    // 💡 FIX 2026-10-09 (owner: "long gif animations show just one frame, e.g.
    // the S-tier Broly vs Gogeta"): the cards DB stores cardr API URLs with
    // ?size=400. Shoob serves a STATIC 1-frame preview for size <= 400
    // (measured: 400 -> 144KB/1 frame; 500 -> 32MB/349 frames/~14s), so every
    // conversion from those URLs produced a static MP4. Upgrade to size=500
    // BEFORE the cache-key hash so fresh keys are used and the stale
    // static-preview cache entries can never be hit again. Mirrors the same
    // normalization added to the Go service (/api/cards/convert).
    imageUrl = _normalizeShoobCardrURL(imageUrl);

    // ── helpers (module-level cache of closures to avoid re-creating) ──
    if (!global._cardConvCache) {
      global._cardConvCache = {
        dir: path.resolve(process.cwd(), "tmp", "cardconvert"),
        inflight: new Map(), // url -> Promise<Buffer>
        // keep the directory under ~400MB by evicting oldest files first
        evictOld(dirPath) {
          try {
            const files = fs
              .readdirSync(dirPath)
              .filter((f) => f.endsWith(".mp4"))
              .map((f) => {
                const p = path.join(dirPath, f);
                const st = fs.statSync(p);
                return { p, size: st.size, mtime: st.mtimeMs };
              });
            let total = files.reduce((s, f) => s + f.size, 0);
            const CAP = 400 * 1024 * 1024;
            if (total <= CAP) return;
            files.sort((a, b) => a.mtime - b.mtime);
            for (const f of files) {
              if (total <= CAP) break;
              try {
                fs.unlinkSync(f.p);
                total -= f.size;
              } catch {}
            }
          } catch {}
        },
      };
      try {
        fs.mkdirSync(global._cardConvCache.dir, { recursive: true });
      } catch {}
    }
    const cacheState = global._cardConvCache;

    const cachePath = path.join(
      cacheState.dir,
      crypto.createHash("sha1").update("alpha4|" + String(imageUrl)).digest("hex") + ".mp4",
    );

    // 1) disk cache hit -> instant
    try {
      const st = fs.statSync(cachePath);
      if (st.size > 1024) {
        const buf = fs.readFileSync(cachePath);
        if (buf.length > 1024) return buf;
      }
    } catch {}

    // 2) in-flight dedup -> concurrent views share one conversion
    if (cacheState.inflight.has(imageUrl)) {
      return cacheState.inflight.get(imageUrl);
    }

    const job = this._enqueue(async () => {
      // 3) Go service convert (90s covers 40MB assets end-to-end)
      try {
        const response = await this.client.post(
          "/api/cards/convert",
          { imageUrl: imageUrl },
          {
            responseType: "arraybuffer",
            timeout: 90000,
          },
        );
        const buf = Buffer.from(response.data);
        if (buf.length > 1024) {
          try {
            fs.writeFileSync(cachePath, buf);
            cacheState.evictOld(cacheState.dir);
          } catch {}
          return buf;
        }
        throw new Error(`suspiciously small convert output (${buf.length}B)`);
      } catch (error) {
        console.error(
          "GoService Card Convert Error:",
          error.message,
          "- trying local ffmpeg fallback",
        );
      }

      // 4) local ffmpeg fallback: same pipeline as pkg/cards/convert.go
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cardconv_"));
      try {
        const inputPath = path.join(tmpDir, "input");
        const dl = await axios.get(String(imageUrl), {
          responseType: "arraybuffer",
          timeout: 30000,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
          },
          ...shoobSocksAgents(imageUrl),
          maxContentLength: Infinity,
        });
        fs.writeFileSync(inputPath, Buffer.from(dl.data));

        const outputPath = path.join(tmpDir, "output.mp4");
        await new Promise((resolve, reject) => {
          require("child_process").execFile(
            "ffmpeg",
            [
              "-i", inputPath,
              "-filter_complex",
              "[0:v]fps=12,scale=800:800:force_original_aspect_ratio=decrease,format=rgba[fg];color=c=0x0f1017:s=800x800:r=12[bg];[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p",
              "-c:v", "libx264",
              "-pix_fmt", "yuv420p",
              "-preset", "ultrafast",
              "-crf", "24",
              "-movflags", "+faststart",
              "-y", outputPath,
            ],
            { timeout: 75000 },
            (err, _stdout, stderr) => {
              if (err) reject(new Error(`local ffmpeg failed: ${String(stderr).slice(-300)}`));
              else resolve();
            },
          );
        });
        const buf = fs.readFileSync(outputPath);
        if (buf.length > 1024) {
          try {
            fs.writeFileSync(cachePath, buf);
            cacheState.evictOld(cacheState.dir);
          } catch {}
          console.log(
            `[GoService] local ffmpeg fallback OK: ${buf.length}B cached for ${String(imageUrl).slice(-40)}`,
          );
          return buf;
        }
        return null;
      } catch (localErr) {
        console.error("[GoService] local ffmpeg fallback failed:", localErr.message);
        return null;
      } finally {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch {}
      }
    }).finally(() => {
      cacheState.inflight.delete(imageUrl);
    });

    cacheState.inflight.set(imageUrl, job);
    return job;
  }

  /*
   * Image search v2 (2026-12-30, owner voice note: "images are broken — every
   * result is completely different from what you search"). The Go browser
   * scraper stopped seeing Pinterest (login wall) and its generic fallback
   * served unrelated junk for niche queries (live: "ye ziyun tales of demons
   * and gods" -> NPR/ABC news photos; "kaguya shinomiya chibi" -> actor
   * headshots). New chain, every source query-scoped:
   *   1. Bing Images async endpoint — murl extraction with cookie-jar
   *      warm-up (organic results; 25/25 relevant on live probe from box2)
   *   2. Openverse API — keyless, CC images, reliable JSON
   *   3. legacy Go /api/scrape/pinterest — kept as last resort
   */
  async _bingImageJar(force = false) {
    if (this._bingJar != null && !force) return this._bingJar;
    try {
      const r = await axios.get("https://www.bing.com/", {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" },
        timeout: 8000,
        maxRedirects: 5,
      });
      const set = Array.isArray(r.headers["set-cookie"]) ? r.headers["set-cookie"] : [];
      this._bingJar = set.map((c) => String(c).split(";")[0]).filter(Boolean).join("; ");
    } catch (_e) {
      this._bingJar = this._bingJar || "";
    }
    return this._bingJar;
  }

  // 🔍 relevance gate (owner voice note 2026-12-30: "every result is
  // completely different from what you actually search for"). Anti-bot
  // engines serve structurally-perfect DECOY result sets (live from box2:
  // eFootball tiles for a kaguya query, Kanye photos for "ye ziyun") — every
  // source's results must echo the query's significant words in url/title
  // before we trust them. Decoy sets echo nothing and get rejected; an
  // honest "no results" beats a confidently wrong image.
  static _sigTokens(query) {
    const STOP = new Set(["the","and","for","that","with","from","this","anime","wallpaper","wallpapers","picture","pictures","image","images","photo","photos","pic","pics","official","video","hd","full","free","download","background","backgrounds","art","fanart","phone","desktop","iphone","android"]);
    return String(query || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
  }

  static _pick(list, n) {
    const pool = list.slice(0, Math.max(n, Math.min(list.length, n * 3)));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, n);
  }

  static _hitsIn(text, tokens) {
    const t = String(text || "").toLowerCase();
    let n = 0;
    for (const tok of tokens) if (t.includes(tok)) n++;
    return n;
  }

  async _bingImageSearch(query, count) {
    const jar = await this._bingImageJar();
    const resp = await axios.get("https://www.bing.com/images/async", {
      params: { q: query, first: 0, count: Math.max(35, count * 5), mmasync: 1 },
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
        ...(jar ? { Cookie: jar } : {}),
      },
      timeout: 15000,
      maxRedirects: 5,
    });
    const html = String(resp.data || "");
    const out = [];
    const seen = new Set();
    const unescape = (s) => s
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
    const tileRe = /class="iusc"[^>]*?m="([^"]+)"/g;
    let tile;
    while ((tile = tileRe.exec(html)) !== null) {
      let murl = "", title = "";
      try {
        const obj = JSON.parse(unescape(tile[1]));
        murl = String(obj.murl || "");
        title = String(obj.t || "");
      } catch (_e) {
        const un = unescape(tile[1]);
        const mm = un.match(/"murl":"(https?:[^"]{15,300})"/);
        if (mm) murl = mm[1];
        const tt = un.match(/"t":"([^"]{3,200})"/);
        if (tt) title = tt[1];
      }
      if (!/^https?:\/\//.test(murl) || seen.has(murl)) continue;
      seen.add(murl);
      out.push({ url: murl, title });
    }
    if (!out.length) {
      const re = /murl&quot;:&quot;(https?:[^&\\"]{15,300})/g;
      let mch;
      while ((mch = re.exec(html)) !== null) {
        const u = mch[1];
        if (!seen.has(u)) { seen.add(u); out.push({ url: u, title: "" }); }
      }
    }
    return out;
  }

  async _anilistImages(query, count, tokens) {
    const gql = "https://graphql.anilist.co";
    // AniList search is literal — "kaguya shinomiya chibi" finds nothing
    // while "kaguya shinomiya" finds the exact character (live 2026-12-30).
    // Try progressively reduced candidates; gate every hit against the FULL
    // query's significant tokens so fuzzy candidates stay relevant.
    const cands = [query];
    if (tokens.length >= 2) cands.push(tokens.slice(0, 2).join(" "));
    if (tokens.length >= 1) cands.push(tokens[0]);
    const seen = new Set();
    const hits = [];
    let lastErr = null;
    for (const candRaw of cands) {
      if (hits.length >= count) break;
      const cand = String(candRaw || "").trim();
      if (!cand || seen.has(cand)) continue;
      seen.add(cand);
      const reduced = cand !== String(query || "").trim();
      try {
        const r = await axios.post(gql, {
          query: `query($s:String){Page(perPage:${count}){characters(search:$s){name{full} image{large}}}}`,
          variables: { s: cand },
        }, {
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          timeout: 15000,
        });
        const chars = (r.data && r.data.data && r.data.data.Page && r.data.data.Page.characters) || [];
        for (const c of chars) {
          const url = c && c.image && c.image.large;
          const name = (c && c.name && c.name.full) || "";
          if (!url || !name) continue;
          if (this.constructor._hitsIn(name, tokens) < 1) continue;
          if (hits.includes(url)) continue;
          hits.push(url);
          if (hits.length >= count) break;
        }
        if (hits.length) {
          console.log(`[GoService] anilist characters (cand="${cand.slice(0, 50)}"): ${hits.length} gated hit(s)`);
          continue;
        }
        // characters empty — try series covers with the same candidate
        const r2 = await axios.post(gql, {
          query: `query($s:String){Page(perPage:${count}){media(search:$s){title{romaji english} coverImage{extraLarge large}}}}`,
          variables: { s: cand },
        }, {
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          timeout: 15000,
        });
        const media = (r2.data && r2.data.data && r2.data.data.Page && r2.data.data.Page.media) || [];
        for (const mm of media) {
          const title = (mm && mm.title && (mm.title.english || mm.title.romaji)) || "";
          const url = mm && mm.coverImage && (mm.coverImage.extraLarge || mm.coverImage.large);
          if (!url || !title) continue;
          if (!reduced && this.constructor._hitsIn(title, tokens) < 1) continue;
          if (hits.includes(url)) continue;
          hits.push(url);
          if (hits.length >= count) break;
        }
        if (hits.length) console.log(`[GoService] anilist media (cand="${cand.slice(0, 50)}"): ${hits.length} hit(s)`);
      } catch (e) {
        lastErr = e;
        console.error(`[GoService] anilist search failed for "${cand.slice(0, 40)}":`, e.message);
      }
    }
    if (!hits.length && lastErr) console.error("[GoService] anilist all candidates failed:", lastErr.message);
    return hits;
  }

  async searchPinterest(query, count = 10) {
    const q = String(query || "").trim();
    const n = Math.max(1, Math.min(30, parseInt(count, 10) || 10));
    const tokens = this.constructor._sigTokens(q);
    const need = tokens.length ? Math.min(tokens.length, 2) : 0;
    // 1) Bing Images async — organic when Bing isn't in decoy mode
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const tiles = await this._bingImageSearch(q, n);
        const good = tiles.filter((t) => this.constructor._hitsIn(t.url + " " + t.title, tokens) >= need);
        if (good.length) {
          console.log(`[GoService] image search (bing a${attempt}): ${good.length}/${tiles.length} passed gate for "${q.slice(0, 60)}"`);
          const picked = this.constructor._pick(good.map((t) => t.url), n);
          return { images: picked, count: picked.length };
        }
        console.log(`[GoService] bing a${attempt}: ${tiles.length} tiles, 0 passed gate for "${q.slice(0, 60)}" — ${attempt === 0 ? "retrying with fresh jar" : "next source"}`);
      } catch (e) {
        console.error("[GoService] bing image search failed:", e.message);
      }
      try { await this._bingImageJar(true); } catch (_e2) {}
    }
    // 2) AniList — characters, then series covers (honest keyless API)
    try {
      const urls = await this._anilistImages(q, n, tokens);
      if (urls.length) {
        console.log(`[GoService] image search (anilist): ${urls.length} results for "${q.slice(0, 60)}"`);
        const picked = this.constructor._pick(urls, n);
        return { images: picked, count: picked.length };
      }
    } catch (e) {
      console.error("[GoService] anilist search failed:", e.message);
    }
    // 3) Openverse — keyless JSON API
    try {
      const r = await axios.get("https://api.openverse.org/v1/images/", {
        params: { q: q, page_size: Math.max(6, n) },
        headers: { "User-Agent": "wa-bot-image-search/1.0" },
        timeout: 15000,
      });
      const items = (r.data && r.data.results) || [];
      const good = items
        .filter((it) => it && it.url && /^https?:\/\//.test(String(it.url)))
        .filter((it) => this.constructor._hitsIn((it.title || "") + " " + it.url, tokens) >= need);
      if (good.length) {
        console.log(`[GoService] image search (openverse): ${good.length} results for "${q.slice(0, 60)}"`);
        const picked = this.constructor._pick(good.map((it) => it.url), n);
        return { images: picked, count: picked.length };
      }
    } catch (e) {
      console.error("[GoService] openverse search failed:", e.message);
    }
    // 4) legacy Go browser scrape — last resort, still gated
    try {
      const response = await this.client.get("/api/scrape/pinterest", {
        params: { query, count },
      });
      const images = (response.data && response.data.images) || [];
      const good = images.filter((u) => this.constructor._hitsIn(String(u || ""), tokens) >= need);
      if (good.length) {
        console.log(`[GoService] image search (go-scrape): ${good.length} results for "${q.slice(0, 60)}"`);
        const picked = this.constructor._pick(good, n);
        return { images: picked, count: picked.length };
      }
    } catch (error) {
      console.error("GoService Pinterest Error:", error.message);
    }
    console.log(`[GoService] image search: all sources empty/ungated for "${q.slice(0, 60)}"`);
    return { images: [], count: 0 }
  }

  /*
   * Rule34 search — DIRECT rule34.xxx JSON API (2026-10-12 rewire).
   * The old Go-service/Browserless scrape route is dead (expired token +
   * rule34.xxx is now Cloudflare-challenged for HTML, and the dapi JSON API
   * REQUIRES account API keys — verified live from box egress: plain calls
   * return 200 "Missing authentication").
   * Env: R34_API_KEY + R34_USER_ID (free: rule34.xxx account → settings → API key).
   * Return shape preserved: { images: [url...], count } (+ needsKey flag).
   * Pure helpers (toBooruTag / pickR34Images) are module-level for offline QA.
   */
  async searchRule34(query, count = 10) {
    const key = (process.env.R34_API_KEY || "").trim();
    const uid = (process.env.R34_USER_ID || "").trim();
    if (!key || !uid) {
      return {
        images: [], count: 0, needsKey: true,
        error: "rule34.xxx API key not configured (R34_API_KEY / R34_USER_ID)",
      };
    }
    try {
      const tags = toBooruTag(query);
      if (!tags) return { images: [], count: 0 };
      // over-fetch so score filtering still leaves enough
      const limit = Math.min(50, Math.max(count * 4, 12));
      const url =
        `https://api.rule34.xxx/index.php?page=dapi&s=post&q=${encodeURIComponent(tags)}` +
        `&limit=${limit}&json=1&api_key=${encodeURIComponent(key)}&user_id=${encodeURIComponent(uid)}`;
      const response = await axios.get(url, { timeout: 15000 });
      const posts = Array.isArray(response.data) ? response.data : [];
      const images = pickR34Images(posts, count);
      return { images, count: images.length };
    } catch (error) {
      const status = error.response?.status;
      console.error("Rule34 API Error:", status || "", error.message);
      // 401/403 → key invalid/expired; surface as needsKey so the UI hints setup
      if (status === 401 || status === 403) {
        return { images: [], count: 0, needsKey: true, error: "rule34.xxx rejected the configured API key" };
      }
      return { images: [], count: 0 };
    }
  }

  /*
   * Powerscale Search - returns list of matching characters
   */
  async searchPowerscale(query) {
    try {
      console.log(`[GoService] Powerscale search for: ${query}`);
      const response = await this.client.get(`/api/scrape/powerscale`, {
        params: { query },
      });
      console.log(
        `[GoService] Powerscale search:`,
        JSON.stringify(response.data),
      );
      return response.data;
    } catch (error) {
      console.error("GoService Powerscale Search Error:", error.message);
      if (error.response)
        console.error("Body:", JSON.stringify(error.response.data));
      return null;
    }
  }

  /*
   * Powerscale Fetch - scrapes specific character page after user selects
   */
  async fetchPowerscalePage(pageUrl) {
    try {
      console.log(`[GoService] Powerscale fetch: ${pageUrl}`);
      const response = await this.client.get(`/api/scrape/powerscale/fetch`, {
        params: { url: pageUrl },
        timeout: 60000,
      });
      console.log(
        `[GoService] Powerscale fetch:`,
        JSON.stringify(response.data),
      );
      return response.data;
    } catch (error) {
      console.error("GoService Powerscale Fetch Error:", error.message);
      if (error.response)
        console.error("Body:", JSON.stringify(error.response.data));
      return null;
    }
  }

  /*
   * PornPics Scrape (Go Service - Browser Based)
   */
  async searchPornPics(query, count = 10) {
    try {
      const response = await this.client.get("/api/scrape/pornpics", {
        params: { query, count },
      });
      return response.data;
    } catch (error) {
      console.error("GoService PornPics Error:", error.message);
      return { images: [], count: 0 };
    }
  }

  // P28 (quiz box-offload): Jikan theme-song lists via the Go service.
  // Node->Jikan is CDN-blocked on some networks (measured 504 x5 on Box 1
  // while curl and Go pass); the service also caches lists for 24h.
  async getThemeSongs(animeId) {
    const base = process.env.GO_AUDIO_SERVICE_URL || this.baseUrl;
    try {
      const r = await axios.get(base + "/api/scrape/themes", {
        params: { mal_id: String(animeId) },
        timeout: 20000,
      });
      if (r.data && Array.isArray(r.data.openings)) {
        return { openings: r.data.openings, endings: r.data.endings || [] };
      }
      return null;
    } catch {
      return null;
    }
  }

  /*
   * YouTube Audio Info & direct URL (Go Service)
   */
  async getAudioInfo(query, opts = {}) {
    // 💡 FIX (tester issue 5268cb): every failure (service down, timeout,
    // empty search) collapsed to null, so the bot always said "No results
    // found or service unavailable" and testers could not tell whether the
    // query or the service was at fault. Now: one retry for transient
    // network errors, and the failure REASON is surfaced to the caller.
    const base = process.env.GO_AUDIO_SERVICE_URL || this.baseUrl;
    // P25 (quiz box-offload): optional server-side clip. When the caller passes
    // { clipSeconds, clipBitrate }, the service trims the mp3 itself and points
    // audioURL at the clip (response gains clipped/clipSeconds/fullBytes).
    // Callers WITHOUT opts get the exact legacy response shape.
    const params = { query };
    if (opts && Number.isInteger(opts.clipSeconds) && opts.clipSeconds > 0) {
      params.clip_seconds = String(opts.clipSeconds);
      if (opts.clipBitrate) params.clip_bitrate = String(opts.clipBitrate);
    }
    const attempt = async () => {
      const response = await axios.get(base + "/api/scrape/audio", {
        params,
        // 💡 OWNER SPEC §3 (2026-09-28): per-call budget. Quiz audio builders
        // pass timeoutMs: 120000 (the Go service self-budgets ~95s on the
        // YouTube branch) - the old hardcoded 180s x1 retry meant one dead
        // candidate could burn 6 minutes of a 5-minute section budget.
        timeout: Math.max(30000, parseInt(opts.timeoutMs, 10) || 180000),
      });
      return response.data;
    };
    // 2026-09-14 audio v3: 180s budget per attempt (see note above).
    // 💡 OWNER SPEC §3: quiz callers pass noRetry - the Go chain already
    // retries internally, so a Node-side retry just doubles the per-candidate
    // budget and overshoots the section deadline.
    try {
      return await attempt();
    } catch (error) {
      const status = error && error.response ? error.response.status : null;
      const transient = !status || status >= 500 || error.code === 'ECONNABORTED' || error.code === 'ECONNRESET';
      if (transient && !opts.noRetry) {
        try {
          console.warn(`[GoService] Audio transient failure (${error.message}), retrying once...`);
          return await attempt();
        } catch (retryError) {
          console.error("GoService Audio Info Error (retry):", retryError.message);
          return { error: 'service_unreachable', detail: retryError.message };
        }
      }
      console.error("GoService Audio Info Error:", error.message);
      return { error: 'service_unreachable', detail: error.message };
    }
  }

  /*
   * Anikai Best Match Watch Link (Go Service)
   */
  async getAnikaiLink(title) {
    try {
      const response = await this.client.get("/api/scrape/anikai", {
        params: { title },
      });
      return response.data.watchLink;
    } catch (error) {
      console.error("GoService Anikai Error:", error.message);
      return null;
    }
  }

  /*
   * Anime Corner News (Go Service)
   */
  async getAnimeNews() {
    try {
      const response = await this.client.get("/api/scrape/news");
      return response.data.articles || [];
    } catch (error) {
      console.error("GoService AnimeNews Error:", error.message);
      return [];
    }
  }

  /*
   * Search Stickers (Klipy)
   */
  async searchStickers(query, count = 10) {
    try {
      const response = await this.client.get("/api/scrape/stickers", {
        params: { query, count },
      });
      return response.data;
    } catch (error) {
      console.error("GoService Sticker Error:", error.message);
      return { stickers: [], count: 0 };
    }
  }

  /*
   * Generate Economy Card Image
   * Returns a beautiful PNG buffer of the user's balance card
   */
  async generateEconomyCard(data) {
    const startTime = Date.now();
    try {
      // 💡 2026-09-15 PERF: fmt=jpeg (see generateCombatImage)
      const response = await this.client.post("/api/cards/economy?fmt=jpeg", data, {
        responseType: "arraybuffer",
        timeout: 10000,
      });
      const buf = Buffer.from(response.data);
      console.log(`[GoService] Economy card: ${buf.length} bytes in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);
      // Validate buffer (PNG header check + minimum size)
      if (buf.length < 100) return null;
      return buf;
    } catch (error) {
      console.error("GoService Economy Card Error:", error.message);
      return null;
    }
  }

  /*
   * Generate Transaction Card Image
   */
  async generateTransactionCard(data) {
    const startTime = Date.now();
    try {
      // 💡 2026-09-15 PERF: fmt=jpeg (see generateCombatImage)
      const response = await this.client.post("/api/cards/transaction?fmt=jpeg", data, {
        responseType: "arraybuffer",
        timeout: 10000,
      });
      const buf = Buffer.from(response.data);
      console.log(`[GoService] Transaction card: ${buf.length} bytes in ${((Date.now() - startTime) / 1000).toFixed(2)}s`);
      if (buf.length < 100) return null;
      return buf;
    } catch (error) {
      console.error("GoService Transaction Card Error:", error.message);
      return null;
    }
  }

  /*
   * Generate PORTRAIT event card (600x1000) - NEW 2026-09-12
   * Same lamoot parchment family as craft/hunt/fish/decree, but portrait
   * orientation. kind: "DUEL" (pvp result) | "QUEST" (dungeon tally).
   * Payload: {kind, nickname, caption, sealText, ledger[{label,value}],
   *           players[{name,xp,zeni}], winnerClass, winnerIndex,
   *           loserClass, loserIndex}
   * Returns PNG buffer or null (callers fall back to text).
   */
  async generatePortraitCard(data) {
    try {
      // 💡 2026-09-14 PERF: fmt=jpeg (q90) - 4-6x smaller than PNG for the
      // parchment family, cutting WhatsApp upload time. Callers send it
      // with mimetype image/jpeg.
      const response = await this.client.post("/api/cards/portrait?fmt=jpeg", data, {
        responseType: "arraybuffer",
        timeout: 10000,
      });
      const buf = Buffer.from(response.data);
      if (buf.length < 100) return null;
      return buf;
    } catch (error) {
      console.error("GoService Portrait Card Error:", error.message);
      return null;
    }
  }

  /*
   * Generate Profile Card Image
   */
  async generateProfileCard(data) {
    try {
      // 💡 2026-09-14 PERF: fmt=jpeg (see generatePortraitCard)
      const response = await this.client.post("/api/cards/profile?fmt=jpeg", data, {
        responseType: "arraybuffer",
        timeout: 10000,
      });
      const buf = Buffer.from(response.data);
      if (buf.length < 100) return null;
      return buf;
    } catch (error) {
      console.error("GoService Profile Card Error:", error.message);
      return null;
    }
  }

  /**
   * Generate the eShop deck image (4x4 grid of event card images).
   * Calls the Go Image Service's /api/cards/eshop endpoint.
   * Returns a PNG buffer, or null on failure.
   */
  async generateEShopDeck(data) {
    try {
      const response = await this.client.post("/api/cards/eshop", data, {
        responseType: "arraybuffer",
        timeout: 30000, // 30s - needs to fetch up to 16 card images
      });
      const buf = Buffer.from(response.data);
      if (buf.length < 100) return null;
      return buf;
    } catch (error) {
      console.error("GoService eShop Deck Error:", error.message);
      return null;
    }
  }

  /**
   * Generate a TRUE hybrid grid MP4 - animated cards cycle in place,
   * static cards stay still, grid layout preserved (540×1080).
   *
   * Added 2026-07-27 per benchmark results showing Mode D (true hybrid via
   * ffmpeg) is the right architecture for `.jk coll --anim` / `.jk deck --anim`.
   *
   * Benchmark on Oracle (0.1 OCPU, 954MB RAM):
   *   8s @ 15fps: 3.3s render, 34 KB output, 0 MB RAM delta (SWEET SPOT)
   *
   * Returns an MP4 buffer, or null on failure (callers should fall back
   * to the static generateCardGrid() in that case).
   *
   * @param {Array<{url, animated, name, tier}>} images - same shape as generateCardGrid,
   *   but the `animated` field is now honored (T6/S/Event cards should be marked animated:true)
   * @param {string} title - currently unused by the Go renderer, kept for API symmetry
   * @param {object} opts - { duration: seconds, fps: framerate }, defaults to 8s @ 15fps
   */
  async generateHybridGrid(images, title, opts = {}) {
    try {
      const duration = opts.duration || 5;
      // 💡 AUDIT FIX 2026-08-01 (Round 2): raised default fps from 10 to 15.
      // 10fps looks choppy. 15fps is the sweet spot (20fps doubles render
      // time with marginal gain). Matches the onboarding doc's note.
      const fps = opts.fps || 15;
      const response = await this.client.post(
        "/api/cards/hybrid-grid",
        { images, title, duration, fps },
        {
          responseType: "arraybuffer",
          // 💡 FIX 2026-09-10: was 45s. With the 5MB GIF cap raised (real
          // shoob GIFs run up to ~40MB), heavy decks legitimately take
          // 60-90s to download + composite. Timing out here meant the bot
          // fell back to a STATIC grid - i.e. the exact "animated cards
          // render as stills" bug. 150s covers the observed worst case
          // (12 heavy GIFs ≈ 200MB CDN-side ≈ 70s + render).
          timeout: 150000,
        },
      );
      const buf = Buffer.from(response.data);
      if (buf.length < 100) return null;
      // 💡 The hybrid endpoint may return either:
      //   - video/mp4 (when ≥1 card is animated - the styled static grid + GIF overlays)
      //   - image/png (when NO cards are animated - just the styled static grid)
      // The caller needs to know which so it can send as { video } or { image }.
      const contentType = response.headers['content-type'] || '';
      return { buffer: buf, contentType };
    } catch (error) {
      console.error("GoService Hybrid Grid Error:", error.message);
      return null;
    }
  }
}

// 💡 PERF PATCH 2026-07-27 (singleton):
// Previously every module did `const goService = new GoImageService()` at the
// top of the file. There were 12 such callsites (engine.js x2, rpgCommands,
// shopCommands, repairCommands, cardSystem, combatImageGenerator, chess, ttt,
// ludo, news, powerscale). Each one created:
//   - Its own axios client (with its own connection pool - ~5-10 TCP sockets)
//   - Its own _enqueue queue (independent concurrency=3 cap per instance)
//   - Its own startup healthCheck log line
// Net effect: 12 × (~3-5 MB) = ~40-60 MB of duplicate state, AND the
// concurrency=3 cap was effectively 3×12=36 concurrent requests to the Go
// service (could overwhelm it under load - the cap was meant to be a
// GLOBAL limit, not per-instance).
//
// Fix: export a single shared instance. All callsites now do:
//   const goService = require('../utils/goImageService');
// instead of:
//   const GoImageService = require('../utils/goImageService');
//   const goService = new GoImageService();
//
// The class is still exported as `.GoImageService` for tests that construct
// their own instance with a custom overrideUrl.
const _sharedInstance = new GoImageService();

// ⚡ 2026-11-09 GENERIC STATIC-RENDER MEMO (speed pass "cover everything").
// Pure-payload Go endpoints (boss splash, end screen, economy/transaction/portrait/
// profile cards, eShop deck, board images) return the SAME pixels for the SAME JSON.
// Wrap them with: content hash of the payload -> Buffer, in-flight dedupe (concurrent
// identical requests share ONE render), short TTL and a byte cap with oldest-first
// eviction. Only non-null Buffers are cached; each caller gets its own Buffer copy so
// nobody can mutate a shared one. Dimensions/quality untouched: identical bytes out.
// Kill switch: GO_STATIC_MEMO=0. Tunables: GO_STATIC_MEMO_TTL_MS (120000),
// GO_STATIC_MEMO_MB (24). Not applied to animated/layers endpoints (own caches).
(function installStaticMemo() {
  if (process.env.GO_STATIC_MEMO === '0') return;
  const crypto = require('crypto');
  const TTL = Math.max(5000, Number(process.env.GO_STATIC_MEMO_TTL_MS) || 120000);
  const MAX = Math.max(4, Number(process.env.GO_STATIC_MEMO_MB) || 24) * 1048576;
  const store = new Map();   // key -> {buf, at}
  const inflight = new Map();
  let bytes = 0;
  const evict = () => {
    const now = Date.now();
    for (const [k, v] of store) if (now - v.at > TTL) { bytes -= v.buf.length; store.delete(k); }
    for (const [k, v] of store) { if (bytes <= MAX) break; bytes -= v.buf.length; store.delete(k); }
  };
  const NAMES = ['generateBossSplash', 'generateCombatEndScreen', 'generateEconomyCard',
    'generateTransactionCard', 'generatePortraitCard', 'generateProfileCard',
    'generateEShopDeck', 'generateChessBoard', 'renderTicTacToeBoard',
    'renderTicTacToeLeaderboard', 'generateCardGrid', 'generateHuntCard'];
  for (const name of NAMES) {
    const orig = GoImageService.prototype[name];
    if (typeof orig !== 'function') continue;
    GoImageService.prototype[name] = function memoized(...args) {
      let key;
      try { key = name + ':' + crypto.createHash('sha1').update(JSON.stringify(args)).digest('hex'); }
      catch (_) { return orig.apply(this, args); }
      const hit = store.get(key);
      if (hit && Date.now() - hit.at <= TTL) return Promise.resolve(Buffer.from(hit.buf));
      if (inflight.has(key)) return inflight.get(key).then(b => (Buffer.isBuffer(b) ? Buffer.from(b) : b));
      const p = Promise.resolve(orig.apply(this, args)).then(b => {
        if (Buffer.isBuffer(b) && b.length > 100 && b.length < MAX / 4) {
          store.set(key, { buf: b, at: Date.now() }); bytes += b.length; evict();
        }
        return b;
      }).finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p.then(b => (Buffer.isBuffer(b) ? Buffer.from(b) : b));
    };
  }
})();

module.exports = _sharedInstance;
module.exports.GoImageService = GoImageService;
module.exports.getShared = () => _sharedInstance;
module.exports._normalizeShoobCardrURL = _normalizeShoobCardrURL; // QA hook
module.exports.toBooruTag = toBooruTag; // QA hook (rule34 rewire 2026-10-12)
module.exports.pickR34Images = pickR34Images; // QA hook

// 💡 Manual reload support (`<prefix> reloadservers`): drop the 60s isHealthy()
// memo so the next image command re-probes the Go service immediately after a
// reload/restart instead of trusting a pre-reload cached verdict.
function resetHealthCache() {
  _healthCache.value = null;
  _healthCache.expiresAt = 0;
}
module.exports.resetHealthCache = resetHealthCache;
