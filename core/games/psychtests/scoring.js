'use strict';

const { SINS, VIRTUES, SV_GAP, SV_NOUN, SV_ADJ, POL_AXES, POL_IDEOLOGIES, MOOD_DIMS } = require('./banks');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function sumBy(test, answers) {
  const sums = {};
  const counts = {};
  test.questions.forEach((q, i) => {
    const a = answers[i];
    if (!a) return;
    sums[q.trait] = (sums[q.trait] || 0) + (q.dir === -1 ? 6 - a : a);
    counts[q.trait] = (counts[q.trait] || 0) + 1;
  });
  return { sums, counts };
}

function scoreSins(test, answers) {
  const { sums, counts } = sumBy(test, answers);
  const pct = {};
  for (const t of [...SINS, ...VIRTUES]) pct[t.id] = Math.round(((sums[t.id] - counts[t.id]) / (counts[t.id] * 4)) * 100);
  const top = (arr) => arr.reduce((b, t) => (pct[t.id] > pct[b.id] ? t : b), arr[0]);
  const sin = top(SINS);
  const virtue = top(VIRTUES);
  let gap = null;
  for (const s of SINS) {
    const v = VIRTUES.find((x) => x.id === s.pair);
    const d = pct[v.id] - pct[s.id];
    if (!gap || Math.abs(d) > Math.abs(gap.d)) gap = { sin: s, virtue: v, d };
  }
  const title = `The ${SV_ADJ[virtue.id]} ${SV_NOUN[sin.id]}`;
  const winner = gap.d >= 0 ? gap.virtue : gap.sin;
  const loser = gap.d >= 0 ? gap.sin : gap.virtue;
  const flavour = gap.d >= 0 ? SV_GAP[gap.sin.id].virtue : SV_GAP[gap.sin.id].sin;
  const text = `Your strongest sin is ${sin.name} (${pct[sin.id]}%) and your strongest virtue is ${virtue.name} (${pct[virtue.id]}%). Of the seven opposing pairs, your widest gap is ${winner.name.toLowerCase()} (${pct[winner.id]}%) over ${loser.name.toLowerCase()} (${pct[loser.id]}%): ${flavour}`;
  return { kind: 'sins', pct, sin, virtue, gap, title, text };
}

function scorePolitics(test, answers) {
  const sum = { econ: 0, civ: 0, cult: 0, glob: 0 };
  const n = { econ: 0, civ: 0, cult: 0, glob: 0 };
  test.questions.forEach((q, i) => {
    const a = answers[i];
    if (!a) return;
    sum[q.trait] += (a - 3) * q.dir;
    n[q.trait] += 1;
  });
  const v = {};
  for (const k of Object.keys(sum)) v[k] = Math.round(clamp((sum[k] / (n[k] * 2)) * 100, -100, 100));
  const ranked = POL_IDEOLOGIES.map((id) => ({
    id,
    dist: Math.sqrt(Object.keys(v).reduce((acc, k) => acc + (v[k] - id.v[k]) ** 2, 0)),
  })).sort((a, b) => a.dist - b.dist);
  const best = ranked[0].id;
  const second = ranked[1].id;
  const words = (k) => {
    const ax = POL_AXES[k];
    const m = Math.abs(v[k]);
    if (m < 12) return `balanced on ${ax.name.toLowerCase()}`;
    const side = v[k] < 0 ? ax.lo : ax.hi;
    return `${m >= 55 ? 'strongly ' : m >= 30 ? '' : 'slightly '}${side.toLowerCase()}`;
  };
  const text = `Your answers sit closest to *${best.name}*: ${best.blurb} You came out ${words('econ')} on the economy, ${words('civ')} on society, ${words('cult')} on culture and ${words('glob')} on the wider world. Runner-up: ${second.name}.`;
  return { kind: 'politics', v, best, second, title: best.name, text };
}

function scoreMood(test, answers) {
  const { sums, counts } = sumBy(test, answers);
  const pct = {};
  for (const d of MOOD_DIMS) pct[d.id] = Math.round(((sums[d.id] - counts[d.id]) / (counts[d.id] * 4)) * 100);
  const overall = Math.round(MOOD_DIMS.reduce((a, d) => a + pct[d.id], 0) / MOOD_DIMS.length);
  const ranked = [...MOOD_DIMS].sort((a, b) => pct[b.id] - pct[a.id]);
  let band;
  let msg;
  if (overall < 25) { band = 'Light'; msg = 'Things look fairly steady. Keep doing whatever is working for you.'; }
  else if (overall < 45) { band = 'Mild'; msg = 'A few areas are carrying some weight. Small habits like sleep, movement and time with people you like can help.'; }
  else if (overall < 65) { band = 'Noticeable'; msg = 'Quite a lot is weighing on you right now. It would be a good time to talk to someone you trust, and to be gentle with yourself.'; }
  else { band = 'Heavy'; msg = 'The last two weeks sound really heavy. Please consider talking to someone you trust or a health professional soon. You deserve support, and reaching out is a strong move.'; }
  const tips = {
    mood: 'Say how you feel out loud to one person today.', interest: 'Pick one small thing you used to enjoy and do it for ten minutes.',
    energy: 'Water, a short walk and real food beat pushing through.', sleep: 'A fixed wake-up time and no phone in bed helps more than people expect.',
    focus: 'Work in short blocks of 20 minutes with real breaks.', worth: 'Write down three things you did okay today. Plain facts only.',
    worry: 'Write the worry down, then write the very next small step.', social: 'Send one message to someone you haven\'t talked to in a while.',
  };
  const lines = ranked.slice(0, 2).map((d) => `${d.emoji} ${d.name}: ${tips[d.id]}`);
  const title = `${band} strain`;
  const text = `Overall load: ${overall}% (${band.toLowerCase()}). ${msg}`;
  return { kind: 'mood', pct, overall, band, ranked, title, text, tips: lines };
}

function score(test, answers) {
  if (test.id === 'sins') return scoreSins(test, answers);
  if (test.id === 'politics') return scorePolitics(test, answers);
  return scoreMood(test, answers);
}

module.exports = { score };
