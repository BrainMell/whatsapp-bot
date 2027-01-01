#!/usr/bin/env node
'use strict';

// Isolated visual prototype only. No production renderer or game state is changed.
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('canvas');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(__dirname, 'render_out');
const OUT = path.join(OUT_DIR, '25d_dungeon_prototype.png');
const W = 1280;
const H = 720;

const candidates = {
  background: [
    path.join(ROOT, 'core/rpgasset/environment/forest.png'),
    path.join(ROOT, 'core/rpgasset/environment/spark_1.png'),
    path.join(ROOT, 'core/rpgasset/backgrounds/forest.png'),
    path.resolve(ROOT, '../Bot_genaration/assets/rpgasset/backgrounds/forest.png'),
    path.join(ROOT, 'core/rpgasset/environment/cards/forest.jpg'),
  ],
  player: [
    path.join(ROOT, 'core/rpgasset/characters/clean/Fighter1.png'),
    path.join(ROOT, 'core/rpgasset/characters/Fighter1.png'),
    path.join(ROOT, 'assets/rpgasset/characters/Fighter1.png'),
  ],
  enemy: [
    path.join(ROOT, 'core/rpgasset/enemies/fire (5).png'),
    path.join(ROOT, 'assets/rpgasset/enemies/fire (5).png'),
    path.resolve(ROOT, '../Bot_genaration/assets/rpgasset/enemies/fire (5).png'),
  ],
};

async function firstImage(paths, label) {
  for (const p of paths) {
    if (!fs.existsSync(p)) continue;
    try { return { image: await loadImage(p), path: p }; } catch (_) {}
  }
  throw new Error(label + ' asset not found. Checked:\n' + paths.map(p => '  - ' + p).join('\n'));
}

function cover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function contain(ctx, img, x, y, w, h) {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + h - dh, dw, dh);
}

function ellipse(ctx, x, y, rx, ry, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawGrass(ctx, seed, yBase, count, colorA, colorB, scale = 1) {
  let n = seed >>> 0;
  const rnd = () => {
    n = (n * 1664525 + 1013904223) >>> 0;
    return n / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const x = rnd() * W;
    const h = (12 + rnd() * 34) * scale;
    const lean = (rnd() - 0.5) * 24 * scale;
    ctx.strokeStyle = rnd() > 0.5 ? colorA : colorB;
    ctx.lineWidth = 1.2 + rnd() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, yBase + rnd() * 8);
    ctx.quadraticCurveTo(x + lean * 0.25, yBase - h * 0.55, x + lean, yBase - h);
    ctx.stroke();
  }
}

function drawFoliage(ctx) {
  // Atmospheric middle-distance tree trunks and canopy silhouettes.
  for (const t of [
    { x: 65, y: 95, w: 42, h: 420, c: '#172d25' },
    { x: 1150, y: 75, w: 55, h: 450, c: '#142a22' },
    { x: 1010, y: 160, w: 25, h: 320, c: '#1b3829' },
  ]) {
    ctx.fillStyle = t.c;
    ctx.fillRect(t.x, t.y, t.w, t.h);
  }
  const canopies = [
    [55, 120, 180, '#183c2a'], [170, 80, 145, '#214a31'],
    [1090, 100, 190, '#173a28'], [1220, 180, 150, '#214a31'],
    [990, 125, 115, '#285337'],
  ];
  for (const [x, y, r, c] of canopies) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

async function main() {
  const [bg, player, enemy] = await Promise.all([
    firstImage(candidates.background, 'Forest background'),
    firstImage(candidates.player, 'Player'),
    firstImage(candidates.enemy, 'Enemy'),
  ]);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Existing forest art is the base. Layers below create a side-view stage.
  cover(ctx, bg.image, 0, 0, W, H);

  // Distant haze and a gentle colour grade keep silhouettes readable.
  const haze = ctx.createLinearGradient(0, 120, 0, 560);
  haze.addColorStop(0, 'rgba(12,28,22,0.08)');
  haze.addColorStop(1, 'rgba(10,25,18,0.46)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, W, H);

  drawFoliage(ctx);

  // Ground plane with a soft transition rather than a flat polygon strip.
  const ground = ctx.createLinearGradient(0, 470, 0, H);
  ground.addColorStop(0, 'rgba(48,72,39,0.30)');
  ground.addColorStop(0.22, 'rgba(35,57,31,0.80)');
  ground.addColorStop(1, 'rgba(18,34,24,0.98)');
  ctx.fillStyle = ground;
  ctx.fillRect(0, 465, W, H - 465);

  // A distant path gives the scene perspective and a sense of traversable space.
  ctx.fillStyle = 'rgba(133,119,78,0.42)';
  ctx.beginPath();
  ctx.moveTo(500, 460);
  ctx.lineTo(760, 460);
  ctx.lineTo(1110, 720);
  ctx.lineTo(160, 720);
  ctx.closePath();
  ctx.fill();

  // Ground contact shadows, then existing game sprites.
  ellipse(ctx, 330, 608, 105, 20, 'rgba(0,0,0,0.48)');
  ellipse(ctx, 930, 608, 115, 22, 'rgba(0,0,0,0.48)');
  contain(ctx, player.image, 235, 285, 190, 325);
  contain(ctx, enemy.image, 835, 275, 205, 335);

  // Foreground grasses add depth without hiding the combat silhouettes.
  drawGrass(ctx, 8137, 690, 240, 'rgba(85,132,61,0.95)', 'rgba(146,158,74,0.9)', 1.15);
  drawGrass(ctx, 4401, 515, 90, 'rgba(77,117,55,0.72)', 'rgba(128,145,66,0.7)', 0.55);

  // Sparse fireflies / pollen motes.
  for (let i = 0; i < 34; i++) {
    const x = (i * 197 + 73) % W;
    const y = 160 + ((i * 83) % 390);
    ctx.fillStyle = 'rgba(232,220,142,0.58)';
    ctx.beginPath();
    ctx.arc(x, y, i % 4 === 0 ? 2.2 : 1.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Prototype label, deliberately separate from the production battle HUD.
  ctx.fillStyle = 'rgba(8,14,12,0.72)';
  ctx.fillRect(28, 26, 330, 70);
  ctx.strokeStyle = 'rgba(198,178,117,0.8)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(28.5, 26.5, 329, 69);
  ctx.fillStyle = '#eadcb4';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('WILDWOOD / E-RANK', 48, 57);
  ctx.fillStyle = 'rgba(234,220,180,0.78)';
  ctx.font = '13px sans-serif';
  ctx.fillText('2.5D ENVIRONMENT STUDY', 48, 79);

  fs.writeFileSync(OUT, canvas.toBuffer('image/png'));
  console.log('Saved:', OUT);
  console.log('Background:', bg.path);
  console.log('Player:', player.path);
  console.log('Enemy:', enemy.path);
}

main().catch(err => {
  console.error('[25d prototype]', err.message);
  process.exitCode = 1;
});
