# Skill audit, damage and energy balance (companion to SKILL_AUDIT_2026-12-04.md, which covers SP costs, prerequisites and duplicates)

Measured from `skillTree.js` (damageMultiplier / energyCost / cooldown / skillPointCost at max level). No numbers were changed:
combat resolution reads these arrays directly, so changes need the owner's sign-off per skill.

## Findings
1. **Tier does not scale damage.** Median max-level multiplier: T1 2.80, T2 2.80, T3 3.80, T4 7.50. T1 and T2 are identical; damage per energy falls from 0.214 (T1) to 0.066 (T3), so T3 is the *worst* value tier.
2. **Zero-energy damage skills.** `ZENMASTER.perfect_strike` (3.0-4.6x, 0 energy, cd 1) and `ZENMASTER.one_with_universe` (6-8x to ALL, 0 energy, cd 2). Every other damage skill costs energy; these never run dry.
3. **Statistical outliers (>2 sigma power index within tier):** KAGE `shadow_assassination` 9.5x/15e, MONK `ki_blast` 7.5x/12e, ZENMASTER `serene_impact` 9.5x/15e (AOE + stun), NECROMANCER `corpse_explosion` 12.5x/24e, CHRONOMANCER `temporal_rift` 12.5x/41e, TEMPLAR `judgment_strike` 9.5x/24e. Several are "tier 1/2" skills of evolved classes gated at level 30+, which is why they look high next to starter skills; the tier label, not the numbers, is probably the inconsistency.
4. **Tier labels vs gates.** Evolved classes' first skills are tier 1 but gated at level 30 (WARLORD `tactical_strike`, LICH `phylactery`, SAINT `sainthood`, ...). Rank/tier gating in `learnSkill` keys off `tier`, so these dodge the T3/T4 rank locks.
5. **Same-name different-id duplicates:** Mana Shield (`spell_shield` / `mana_shield`), Death Bolt (`death_bolt` / `death_bolt_asc`), Nature's Wrath (`natures_wrath` / `natures_wrath_asc`). Players can own both; they also appear as two Sigils.
6. **Point costs.** Starter skills cost 40-75 SP in total (FIGHTER `slash` 50, `cleave` 75), which is why the Core resonance discount (-20%) is noticeable.
7. **199 of 249 skills have no `effect()` function**, they use the `effects`/array form; any future automated balancing must read both shapes (`getSkillEffect` handles it).

## Recommended (needs owner decision)
- Give the two zero-energy skills an energy cost (suggest 35 and 60) or an HP cost.
- Re-tier evolved-class openers to T2/T3 so rank gates apply, or add a `requiredRank`.
- Flatten T3 DPE: raise T3 multipliers ~15% or cut energy ~20%.
- Merge the three duplicate pairs (migrate ids via `migrateRemovedSkills`).

## Applied 2026-12-05
- Cut 31 skills (249 -> 218, 12.4%): the three duplicate pairs (`spell_shield`, `death_bolt_asc`, `natures_wrath_asc`) plus 28 overlapping or filler skills (`thorn_armor`, `emp`, `mocking_tune`, `wing_clipper`, `ancient_blood`, `piercing_shout`, `empyreal_ward`, `pressure_point`, `force_field`, `poison_needle`, `eternal_slumber`, `treasure_hunt`, `whirlwind_kick`, `shadow_clone`, `kunai_storm`, `soul_shield`, `whirlwind_blade`, `daimyo_authority`, `sacred_ground`, `temporal_shield`, `golden_barrier`, `serenade_of_peace`, `void_barrier`, `wide_cleave`, `ethereal_dodge`, `death_aura`, `mana_surge`, `healing_bloom`). All are in `REMOVED_SKILL_IDS`; owners are refunded their spent SP and the skill is unequipped by `migrateRemovedSkills`.
- Class-depth monotonicity: base and max damage multipliers of third-stage classes are now at or above every second-stage class at the same tier (`BALANCE_OVERRIDES`). Second-stage outliers were capped (MAGE `fireball`/`frost_bolt`/`lightning_bolt`, MONK `ki_blast`, NECROMANCER `corpse_explosion`, CHRONOMANCER `temporal_rift`, ELEMENTALIST `elemental_cataclysm`, WARLOCK `soul_harvest`, BERSERKER `dimensional_slash`); weak third-stage skills were raised.
- ZENMASTER `perfect_strike` now costs 35 energy and `one_with_universe` 60.

## Follow-up review 2026-12-05 (starter -> evolved floors)
- The first rebalance enforced evolved -> ascended only. A re-check found 15 more cases where a higher-class skill was weaker than a lower-class one (ROGUE vs SCOUT `backstab`/`shadow_step`, MAGE `blizzard`/`mana_drain` vs APPRENTICE, NECROMANCER `plague`, DRAGONSLAYER `scale_breaker` vs FIGHTER `execute`, ELEMENTALIST `chain_lightning`, WARLOCK `hellfire`, ARCHMAGE `arcane_rain`, AVATAR `elemental_nova`, VIRTUOSO `crescendo`, ...). `BALANCE_SCALES` in `skillTree.js` now fixes them (every higher-class damage skill >= 108% of its lower-class counterpart at base and max level) and caps starter outliers (APPRENTICE `meteor` 5.5x -> 2.5x base, SCOUT `assassinate` 4.0x -> 2.5x, ACOLYTE `divine_judgment` 3.0x -> 2.5x). Re-run check: 0 violations.
- Known harmless leftover: `MAGE.mana_drain` and `BERSERKER.dimensional_slash` still list `arcane_missiles` / `warcry` (removed 2026-11-10) as `prerequisite`; the field is not enforced at learn time.
