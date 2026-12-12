# Coin tiers + awaken gate audit (2026-12-12) - DEALT WITH

## Findings
1. Awaken gate leak: gate in core/engine.js only ran for registered users, and profile/me/whois/cardstyle were not in RPG_GATED. Unregistered or unawakened players could open char/profile and got no awaken prompt.
2. Everything priced in gold: balances are stored in bronze, but gold was 100 bronze, and shop prices are the old zeni numbers (median item 15,000; COMMON median 580). Anything >= 100 rendered as gold.
3. Drops: reward amounts are the same units as shop prices (bronze), so relative balance is unchanged. With the new tiers they land sensibly: trash mobs 10-200b, mid enemies/bosses 1-30s, abyss/raid/world bosses 1g+ (raid 1st = 5g, consolation 50s).

## Fixes
- economy.js: COIN_SILVER=100, COIN_GOLD=10000 (gold = high tier). No stored balances change.
- coinCard.js / endCardNode.js now call economy.splitCoins (no duplicated 100/10 math).
- coinCommands.js + engine.js: gate applies to everyone not awakened; unregistered get register-then-awaken text; profile/me/whois/cardstyle/setdefaultcard gated.

## Shop display after fix
50 -> 50b | 580 -> 5s 80b | 3,000 -> 30s | 18,000 -> 1g 80s | 76,000 -> 7g 60s | 1.1M -> 110g

## Open / not touched
- Stocks, loans, investments, guild bank loans still use the zeni wallet (not RPG coins).
- Go service untouched (it receives pre-formatted text).
- Existing balances (migrated up to 100k bronze) now display as at most 10g.
