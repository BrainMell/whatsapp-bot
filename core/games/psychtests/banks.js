'use strict';

const AGREE = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];
const FREQ = ['Never', 'Rarely', 'Sometimes', 'Often', 'Almost always'];

const SINS = [
  { id: 'pride', name: 'Pride', emoji: '🦚', pair: 'humility' },
  { id: 'envy', name: 'Envy', emoji: '🧿', pair: 'kindness' },
  { id: 'wrath', name: 'Wrath', emoji: '🔥', pair: 'patience' },
  { id: 'sloth', name: 'Sloth', emoji: '😴', pair: 'diligence' },
  { id: 'greed', name: 'Greed', emoji: '💰', pair: 'charity' },
  { id: 'gluttony', name: 'Gluttony', emoji: '🍔', pair: 'temperance' },
  { id: 'lust', name: 'Lust', emoji: '😈', pair: 'chastity' },
];
const VIRTUES = [
  { id: 'humility', name: 'Humility', emoji: '🐑', pair: 'pride' },
  { id: 'kindness', name: 'Kindness', emoji: '🤲', pair: 'envy' },
  { id: 'patience', name: 'Patience', emoji: '⏳', pair: 'wrath' },
  { id: 'diligence', name: 'Diligence', emoji: '🐝', pair: 'sloth' },
  { id: 'charity', name: 'Charity', emoji: '🎁', pair: 'greed' },
  { id: 'temperance', name: 'Temperance', emoji: '⚖️', pair: 'gluttony' },
  { id: 'chastity', name: 'Chastity', emoji: '😇', pair: 'lust' },
];

const SV_Q = {
  pride: ['I\'m quietly convinced I\'m better at most things than the people around me.', 'Admitting I was wrong costs me more than losing the argument would.'],
  envy: ['When a friend wins something I wanted, a small part of me stings.', 'I keep measuring what I have against what other people have.'],
  wrath: ['I hold on to anger long after an argument is over.', 'When someone crosses me, part of me wants them to feel it.'],
  sloth: ['I put things off until the very last minute.', 'Given the choice, I take the easy route even when the harder one is better.'],
  greed: ['I\'m never quite satisfied with what I already have.', 'I\'d rather keep what\'s mine than split it generously.'],
  gluttony: ['I keep going with things I enjoy (food, games, shows) well past "enough".', 'I find it very hard to say no to a second helping of anything good.'],
  lust: ['I\'m easily pulled in by temptation and attraction.', 'I chase thrills and passion over calm and steady.'],
  humility: ['I\'m quick to give other people credit.', 'I can laugh at myself and admit what I don\'t know.'],
  kindness: ['I go out of my way to be gentle with people.', 'I assume the best about people before I judge them.'],
  patience: ['I stay calm when things are slow or frustrating.', 'I can wait for a good outcome without forcing it.'],
  diligence: ['I finish what I start, even when it\'s boring.', 'I work steadily instead of in bursts of panic.'],
  charity: ['I give my time or money without expecting anything back.', 'I notice who needs help and step in.'],
  temperance: ['I can enjoy things in moderation without needing more.', 'I keep my impulses in check even when I\'m excited.'],
  chastity: ['I keep my desires and boundaries in line with my values.', 'I stay loyal to my commitments even when tempted otherwise.'],
};


const SV_X = {
  pride: ['I rarely feel like I need advice from anyone.', 'I like it when people notice how well I\'m doing.'],
  envy: ['Scrolling through other people\'s highlights leaves me feeling behind.', 'I find it hard to be fully happy for someone who has what I want.'],
  wrath: ['I snap at people faster than I\'d like to admit.', 'Being treated unfairly stays with me for days.'],
  sloth: ['I need a big push before I start anything difficult.', 'I\'d happily spend a whole free day doing nothing at all.'],
  greed: ['I feel uneasy when I don\'t have more saved or stored than I need.', 'If I find a bargain, I\'ll take as much as I can get.'],
  gluttony: ['I\'ve stayed up far too late bingeing something I loved.', 'When something is good, my first thought is "more".'],
  lust: ['I act on impulse when something exciting catches my eye.', 'I find it hard to hold back when I really want something.'],
  humility: ['I ask for help without feeling smaller for it.', 'I\'m happy to let someone else take the lead.'],
  kindness: ['I notice when someone is having a rough day and check in.', 'I forgive people quickly when they get it wrong.'],
  patience: ['Long queues and delays barely bother me.', 'I count to ten, for real, when I\'m frustrated.'],
  diligence: ['I keep a steady routine even when no one is checking.', 'I\'d rather do a task properly than quickly.'],
  charity: ['I share what I have before being asked.', 'Giving makes me happier than receiving.'],
  temperance: ['I can stop at one slice, one episode, one round.', 'I rarely feel the need to overdo things.'],
  chastity: ['I stay faithful to promises even when nobody would find out.', 'I keep a healthy distance from things that could pull me off course.'],
};

function svQuestions() {
  const out = [];
  for (const id of Object.keys(SV_Q)) for (const t of [...SV_Q[id], ...SV_X[id]]) out.push({ text: t, trait: id, dir: 1 });
  return out;
}

const SV_GAP = {
  pride: { sin: 'you back yourself first and ask questions later.', virtue: 'you\'d rather share the spotlight than hog it.' },
  envy: { sin: 'other people\'s wins sit a little too close to your skin.', virtue: 'a friend\'s good news lifts your day instead of spoiling it.' },
  wrath: { sin: 'the fuse is short and the memory is long.', virtue: 'you let the storm pass before you speak.' },
  sloth: { sin: 'the couch has a stronger pull on you than the to-do list.', virtue: 'when there\'s work to do, you simply sit down and do it.' },
  greed: { sin: 'enough is a moving target for you.', virtue: 'your hands open faster than your wallet clamps shut.' },
  gluttony: { sin: 'if it\'s good, you want all of it, now.', virtue: 'you know exactly when to push the plate away.' },
  lust: { sin: 'temptation gets a real vote in your decisions.', virtue: 'your self-control holds when it counts.' },
};

const SV_NOUN = { pride: 'Peacock', envy: 'Green-Eyed Cat', wrath: 'Ember', sloth: 'Dozing Cat', greed: 'Dragon', gluttony: 'Feaster', lust: 'Flame' };
const SV_ADJ = { humility: 'Humble', kindness: 'Gentle', patience: 'Serene', diligence: 'Tireless', charity: 'Generous', temperance: 'Measured', chastity: 'Steadfast' };

const POL_AXES = {
  econ: { name: 'Economy', lo: 'Equality-first', hi: 'Markets-first', loIcon: '🤝', hiIcon: '📈' },
  civ: { name: 'Society', lo: 'Liberty-first', hi: 'Order-first', loIcon: '🕊️', hiIcon: '🛡️' },
  cult: { name: 'Culture', lo: 'Progressive', hi: 'Traditional', loIcon: '🌱', hiIcon: '🏛️' },
  glob: { name: 'World', lo: 'Global-minded', hi: 'Nation-first', loIcon: '🌍', hiIcon: '🏠' },
};

const POL_Q = [
  { a: 'econ', d: -1, t: 'Governments should do more to narrow the gap between rich and poor.' },
  { a: 'civ', d: 1, t: 'A society works best when rules are clear and strictly enforced.' },
  { a: 'cult', d: -1, t: 'Social norms should keep evolving, even if that makes some people uncomfortable.' },
  { a: 'glob', d: -1, t: 'Big problems like climate or pandemics need countries to give up some independence to solve them.' },
  { a: 'econ', d: 1, t: 'Free markets, not government plans, are the best way to create prosperity.' },
  { a: 'civ', d: -1, t: 'People should be free to live as they choose, as long as they don\'t harm others.' },
  { a: 'cult', d: 1, t: 'Long-standing traditions deserve protection even when they look outdated.' },
  { a: 'glob', d: 1, t: 'A country should put its own citizens first when it makes policy.' },
  { a: 'econ', d: -1, t: 'Essential services like healthcare and education should be publicly provided.' },
  { a: 'civ', d: 1, t: 'Authorities should have broad powers to keep people safe, even at some cost to privacy.' },
  { a: 'cult', d: -1, t: 'Diversity of lifestyles and beliefs makes a society stronger.' },
  { a: 'glob', d: -1, t: 'Free movement of people and goods across borders benefits almost everyone.' },
  { a: 'econ', d: 1, t: 'Lower taxes and less regulation matter more than extra public spending.' },
  { a: 'civ', d: -1, t: 'Free speech should be protected even when the speech is offensive.' },
  { a: 'cult', d: 1, t: 'Religion and family values should have a central place in public life.' },
  { a: 'glob', d: 1, t: 'Strong borders and national identity matter more than international agreements.' },
  { a: 'econ', d: -1, t: 'Workers and unions need strong protection against powerful employers.' },
  { a: 'civ', d: 1, t: 'Respect for authority and discipline is something young people need to learn.' },
  { a: 'cult', d: -1, t: 'Questioning inherited beliefs is usually a sign of progress.' },
  { a: 'glob', d: -1, t: 'My loyalty to humanity as a whole is as strong as my loyalty to my country.' },
  { a: 'econ', d: 1, t: 'People who earn more have earned the right to keep more of it.' },
  { a: 'civ', d: -1, t: 'Governments tend to overreach, so their power should be tightly limited.' },
  { a: 'cult', d: 1, t: 'A shared national culture holds a society together better than many cultures side by side.' },
  { a: 'glob', d: 1, t: 'Local industries should be shielded from foreign competition.' },
];

const POL_X = [
  { a: 'econ', d: -1, t: 'Large fortunes should be taxed more heavily to fund opportunity for everyone.' },
  { a: 'econ', d: -1, t: 'Housing and utilities should not be left entirely to the market.' },
  { a: 'econ', d: 1, t: 'Private companies usually run things better than the state.' },
  { a: 'econ', d: 1, t: 'Welfare should be limited so people are encouraged to work.' },
  { a: 'civ', d: 1, t: 'Tougher punishments are the best way to cut crime.' },
  { a: 'civ', d: 1, t: 'Public order matters more than the right to protest.' },
  { a: 'civ', d: -1, t: 'Surveillance of ordinary citizens is rarely justified.' },
  { a: 'civ', d: -1, t: 'Personal choices about drugs and lifestyle are not the state\'s business.' },
  { a: 'cult', d: -1, t: 'Schools should teach children to challenge accepted ideas.' },
  { a: 'cult', d: -1, t: 'Changing gender and family norms are a healthy sign of progress.' },
  { a: 'cult', d: 1, t: 'Society was healthier when traditional roles were more widely shared.' },
  { a: 'cult', d: 1, t: 'Respect for religious heritage should shape public holidays and law.' },
  { a: 'glob', d: -1, t: 'Richer countries have a duty to help poorer ones.' },
  { a: 'glob', d: -1, t: 'International courts and bodies should be able to overrule national governments on human rights.' },
  { a: 'glob', d: 1, t: 'Immigration levels should be set firmly by what is best for current citizens.' },
  { a: 'glob', d: 1, t: 'Buying locally made goods should be encouraged over imports.' },
];

const POL_IDEOLOGIES = [
  { name: 'Democratic Socialist', v: { econ: -80, civ: -20, cult: -50, glob: -40 }, blurb: 'Prioritises shared ownership and strong public services, with broad personal freedoms.' },
  { name: 'Social Democrat', v: { econ: -45, civ: -10, cult: -30, glob: -30 }, blurb: 'Backs a market economy balanced by a generous welfare state and workers\' rights.' },
  { name: 'Progressive Liberal', v: { econ: -15, civ: -45, cult: -65, glob: -50 }, blurb: 'Champions individual rights, social change and international cooperation.' },
  { name: 'Classical Liberal', v: { econ: 40, civ: -50, cult: -15, glob: -35 }, blurb: 'Values personal liberty, open trade and limited government.' },
  { name: 'Libertarian', v: { econ: 75, civ: -80, cult: -10, glob: -10 }, blurb: 'Puts individual freedom and voluntary exchange above almost everything else.' },
  { name: 'Centrist', v: { econ: 0, civ: 0, cult: 0, glob: 0 }, blurb: 'Weighs each issue on its merits and distrusts firm ideological camps.' },
  { name: 'Market Conservative', v: { econ: 60, civ: 25, cult: 45, glob: 10 }, blurb: 'Favours free enterprise, low taxes, tradition and a firm rule of law.' },
  { name: 'Traditional Conservative', v: { econ: 25, civ: 45, cult: 75, glob: 30 }, blurb: 'Seeks to preserve established institutions, faith, family and community.' },
  { name: 'National Conservative', v: { econ: 10, civ: 50, cult: 65, glob: 70 }, blurb: 'Emphasises national identity, sovereignty and shared culture.' },
  { name: 'Populist Nationalist', v: { econ: -30, civ: 45, cult: 55, glob: 80 }, blurb: 'Stands for ordinary citizens against elites, with a strong national focus.' },
  { name: 'Communitarian', v: { econ: -35, civ: 35, cult: 40, glob: 15 }, blurb: 'Stresses community bonds, shared responsibility and a fair economy.' },
  { name: 'State Planner', v: { econ: -70, civ: 65, cult: 20, glob: 30 }, blurb: 'Trusts a strong state to organise the economy and keep order.' },
  { name: 'Strongman Pragmatist', v: { econ: 40, civ: 75, cult: 40, glob: 45 }, blurb: 'Values stability, order and decisive leadership above process.' },
  { name: 'Green Progressive', v: { econ: -55, civ: -35, cult: -70, glob: -70 }, blurb: 'Combines environmental urgency with social equality and global cooperation.' },
];

const MOOD_DIMS = [
  { id: 'mood', name: 'Mood', emoji: '🌧️' },
  { id: 'interest', name: 'Interest', emoji: '🎮' },
  { id: 'energy', name: 'Energy', emoji: '🔋' },
  { id: 'sleep', name: 'Sleep', emoji: '🌙' },
  { id: 'focus', name: 'Focus', emoji: '🎯' },
  { id: 'worth', name: 'Self-worth', emoji: '🪞' },
  { id: 'worry', name: 'Worry', emoji: '🌀' },
  { id: 'social', name: 'Connection', emoji: '🫂' },
];
const MOOD_Q = {
  mood: ['I\'ve felt down, flat or hopeless.', 'Little things have felt heavier than they should.'],
  interest: ['I\'ve lost interest in things I normally enjoy.', 'It has been hard to get excited about anything.'],
  energy: ['I\'ve felt tired or drained even after resting.', 'Small tasks have felt like they take huge effort.'],
  sleep: ['I\'ve had trouble falling or staying asleep, or I\'ve slept far too much.', 'I\'ve woken up feeling unrested.'],
  focus: ['I\'ve had trouble concentrating on school, work or conversations.', 'My mind keeps drifting and I lose my train of thought.'],
  worth: ['I\'ve been hard on myself or felt like a letdown.', 'I\'ve compared myself to others and felt I fall short.'],
  worry: ['I\'ve felt nervous, tense or unable to stop worrying.', 'My thoughts have been racing or looping on the same fears.'],
  social: ['I\'ve felt lonely or cut off from people.', 'I\'ve been avoiding friends or family more than usual.'],
};

const MOOD_X = {
  mood: ['I\'ve cried or felt close to it more than usual.', 'The days have felt grey even when nothing bad happened.'],
  interest: ['Hobbies and plans have felt like chores.', 'I\'ve stopped looking forward to things.'],
  energy: ['I\'ve needed extra time just to get going in the morning.', 'My body has felt heavy and slow.'],
  sleep: ['I\'ve lain awake with my mind running.', 'My sleep schedule has been all over the place.'],
  focus: ['I\'ve re-read the same thing several times without taking it in.', 'Making simple decisions has felt harder than usual.'],
  worth: ['I\'ve doubted whether I\'m good enough.', 'I\'ve been replaying my mistakes.'],
  worry: ['I\'ve felt on edge for no clear reason.', 'My shoulders or jaw have been tense a lot.'],
  social: ['I\'ve felt like no one really gets me.', 'I\'ve turned down invitations I would normally accept.'],
};

function moodQuestions() {
  const out = [];
  for (const d of MOOD_DIMS) for (const t of [...MOOD_Q[d.id], ...MOOD_X[d.id]]) out.push({ text: t, trait: d.id, dir: 1 });
  return out;
}

const TESTS = {
  sins: {
    id: 'sins', title: 'Sins & Virtues', emoji: '😇', scale: AGREE,
    blurb: 'Seven sins, seven virtues. Which side runs you?',
    intro: 'Answer how true each statement is for you. Go with your gut.',
    questions: svQuestions(),
  },
  politics: {
    id: 'politics', title: 'Political Spectrum', emoji: '🧭', scale: AGREE,
    blurb: 'Four axes, no party labels. Where do you land?',
    intro: 'Say how much you agree. There are no right answers, and the result is a rough sketch, not a verdict.',
    questions: [...POL_Q, ...POL_X].map((q) => ({ text: q.t, trait: q.a, dir: q.d })),
  },
  mood: {
    id: 'mood', title: 'Mood Check-In', emoji: '🫧', scale: FREQ,
    blurb: 'A gentle look at how the last two weeks have felt.',
    intro: 'Think about the **last two weeks** and how often each of these has been true. This is a check-in, not a diagnosis.',
    questions: moodQuestions(),
  },
};

function shuffle(a) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

function draw(kind) {
  const pool = TESTS[kind].questions;
  const picked = [];
  if (kind === 'politics') {
    const groups = {};
    for (const q of pool) (groups[q.trait + q.dir] = groups[q.trait + q.dir] || []).push(q);
    for (const g of Object.values(groups)) picked.push(...shuffle(g).slice(0, 3));
  } else {
    const groups = {};
    for (const q of pool) (groups[q.trait] = groups[q.trait] || []).push(q);
    for (const g of Object.values(groups)) picked.push(...shuffle(g).slice(0, 2));
  }
  return shuffle(picked);
}

module.exports = { draw, TESTS, SINS, VIRTUES, SV_GAP, SV_NOUN, SV_ADJ, POL_AXES, POL_IDEOLOGIES, MOOD_DIMS };
