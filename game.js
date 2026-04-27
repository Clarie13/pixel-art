const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const W = 512, H = 288;
const GRAVITY = 0.5;
const JUMP_FORCE = -11;
const MOVE_SPEED = 3;
const PLAYER_W = 32, PLAYER_H = 48;
const GROUND_Y = H - 70;
const GROUND_H = 70;
const WORLD_W  = 2200;

// ── Load raw images ───────────────────────────────────────
function loadImg(src) {
  const i = new Image();
  i.src = 'assets/sprites/' + src;
  return i;
}

const rawAssets = {
  bg:     loadImg('background.png'),
  ground: loadImg('tile_ground.png'),
  idle:   loadImg('player_idle.png'),
  run1:   loadImg('player_run1.png'),
  run2:   loadImg('player_run2.png'),
};

const assets = { bg: null, ground: null, idle: null, run1: null, run2: null };

// ── Remove black bg + auto-crop ───────────────────────────
function processSprite(img, threshold = 30) {
  const tmp = document.createElement('canvas');
  tmp.width = img.naturalWidth; tmp.height = img.naturalHeight;
  const t = tmp.getContext('2d');
  t.drawImage(img, 0, 0);
  const d = t.getImageData(0, 0, tmp.width, tmp.height);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i] < threshold && px[i+1] < threshold && px[i+2] < threshold) px[i+3] = 0;
  }
  t.putImageData(d, 0, 0);
  let minX = tmp.width, minY = tmp.height, maxX = 0, maxY = 0;
  for (let y = 0; y < tmp.height; y++) {
    for (let x = 0; x < tmp.width; x++) {
      if (d.data[(y * tmp.width + x) * 4 + 3] > 10) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1; out.height = maxY - minY + 1;
  out.getContext('2d').drawImage(tmp, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

let loadedCount = 0;
const rawList = Object.values(rawAssets);
function onImageLoad() {
  loadedCount++;
  if (loadedCount < rawList.length) return;
  assets.bg     = rawAssets.bg;
  assets.ground = processSprite(rawAssets.ground);
  assets.idle   = processSprite(rawAssets.idle);
  assets.run1   = processSprite(rawAssets.run1);
  assets.run2   = processSprite(rawAssets.run2);
}
rawList.forEach(img => {
  if (img.complete && img.naturalWidth > 0) onImageLoad();
  else {
    img.addEventListener('load', onImageLoad);
    img.addEventListener('error', () => console.error('Failed to load:', img.src));
  }
});

// ── Player ───────────────────────────────────────────────
const player = {
  x: 60, y: GROUND_Y - PLAYER_H,
  vx: 0, vy: 0,
  onGround: false,
  facing: 1,
  legAngle: 0,
  animFrame: 0,
  animTimer: 0,
};

// ── Health ───────────────────────────────────────────────
let health       = 3;
let invincible   = 0;   // invincibility frames after hit
const INV_FRAMES = 90;  // 1.5 seconds at 60fps

// ── Level data ───────────────────────────────────────────
const platforms = [
  { x: 220,  y: GROUND_Y - 75,  w: 110, h: 16 },
  { x: 390,  y: GROUND_Y - 115, w: 100, h: 16 },
  { x: 560,  y: GROUND_Y - 75,  w: 110, h: 16 },
  { x: 730,  y: GROUND_Y - 130, w: 90,  h: 16 },
  { x: 900,  y: GROUND_Y - 85,  w: 120, h: 16 },
  { x: 1090, y: GROUND_Y - 115, w: 100, h: 16 },
  { x: 1280, y: GROUND_Y - 75,  w: 110, h: 16 },
  { x: 1470, y: GROUND_Y - 100, w: 100, h: 16 },
  { x: 1680, y: GROUND_Y - 130, w: 120, h: 16 },
  { x: 1900, y: GROUND_Y - 85,  w: 110, h: 16 },
];

const coins = [
  ...platforms.map(p => ({ x: p.x + p.w / 2 - 8, y: p.y - 28, collected: false })),
  { x: 140,  y: GROUND_Y - 35, collected: false },
  { x: 320,  y: GROUND_Y - 35, collected: false },
  { x: 650,  y: GROUND_Y - 35, collected: false },
  { x: 850,  y: GROUND_Y - 35, collected: false },
  { x: 1200, y: GROUND_Y - 35, collected: false },
  { x: 1600, y: GROUND_Y - 35, collected: false },
  { x: 2000, y: GROUND_Y - 35, collected: false },
];

// ── Enemies ──────────────────────────────────────────────
// Each enemy patrols within [patrolLeft, patrolRight] on the ground or a platform
const ENEMY_W = 28, ENEMY_H = 28;
const ENEMY_SPEED = 1;

function makeEnemy(x, y, patrolLeft, patrolRight) {
  return {
    x, y: y - ENEMY_H,
    vx: -ENEMY_SPEED,
    patrolLeft, patrolRight,
    dead: false,
    squishTimer: 0,  // counts down after being stomped before removal
  };
}

// Enemies on the ground and on some platforms
const enemies = [
  makeEnemy(300,  GROUND_Y, 230,  420),
  makeEnemy(700,  GROUND_Y, 500,  780),
  makeEnemy(1050, GROUND_Y, 900, 1150),
  makeEnemy(1400, GROUND_Y, 1200, 1550),
  makeEnemy(1800, GROUND_Y, 1650, 2000),
  // Platform enemies
  makeEnemy(platforms[0].x + 20, platforms[0].y, platforms[0].x,     platforms[0].x + platforms[0].w),
  makeEnemy(platforms[2].x + 30, platforms[2].y, platforms[2].x,     platforms[2].x + platforms[2].w),
  makeEnemy(platforms[4].x + 20, platforms[4].y, platforms[4].x,     platforms[4].x + platforms[4].w),
  makeEnemy(platforms[6].x + 40, platforms[6].y, platforms[6].x,     platforms[6].x + platforms[6].w),
  makeEnemy(platforms[8].x + 20, platforms[8].y, platforms[8].x,     platforms[8].x + platforms[8].w),
];

const FLAG_X     = WORLD_W - 120;
let score        = 0;
let cameraX      = 0;
let gameState    = 'playing'; // 'playing' | 'win' | 'dead'
const totalCoins = coins.length;

// ── Input ────────────────────────────────────────────────
const keys = {};
document.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['Space','ArrowUp','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();
  if ((gameState === 'win' || gameState === 'dead') && e.code === 'KeyR') restartGame();
});
document.addEventListener('keyup', e => keys[e.code] = false);

function restartGame() {
  player.x = 60; player.y = GROUND_Y - PLAYER_H;
  player.vx = 0; player.vy = 0; player.onGround = false;
  cameraX = 0; score = 0; health = 3; invincible = 0;
  gameState = 'playing';
  coins.forEach(c => c.collected = false);
  // Restore all enemies
  enemies.length = 0;
  enemies.push(
    makeEnemy(300,  GROUND_Y, 230,  420),
    makeEnemy(700,  GROUND_Y, 500,  780),
    makeEnemy(1050, GROUND_Y, 900, 1150),
    makeEnemy(1400, GROUND_Y, 1200, 1550),
    makeEnemy(1800, GROUND_Y, 1650, 2000),
    makeEnemy(platforms[0].x + 20, platforms[0].y, platforms[0].x, platforms[0].x + platforms[0].w),
    makeEnemy(platforms[2].x + 30, platforms[2].y, platforms[2].x, platforms[2].x + platforms[2].w),
    makeEnemy(platforms[4].x + 20, platforms[4].y, platforms[4].x, platforms[4].x + platforms[4].w),
    makeEnemy(platforms[6].x + 40, platforms[6].y, platforms[6].x, platforms[6].x + platforms[6].w),
    makeEnemy(platforms[8].x + 20, platforms[8].y, platforms[8].x, platforms[8].x + platforms[8].w),
  );
}

// ── Physics ───────────────────────────────────────────────
function resolveRect(obj, rect) {
  const ol = obj.x, or_ = obj.x + PLAYER_W, ot = obj.y, ob = obj.y + PLAYER_H;
  const rl = rect.x, rr = rect.x + rect.w, rt = rect.y, rb = rect.y + rect.h;
  if (or_ <= rl || ol >= rr || ob <= rt || ot >= rb) return false;
  const overlapLeft   = or_ - rl, overlapRight  = rr - ol;
  const overlapTop    = ob - rt,  overlapBottom = rb - ot;
  const minH = Math.min(overlapLeft, overlapRight);
  const minV = Math.min(overlapTop,  overlapBottom);
  if (minV < minH) {
    if (overlapTop < overlapBottom) { obj.y = rt - PLAYER_H; obj.vy = 0; obj.onGround = true; }
    else { obj.y = rb; obj.vy = Math.max(obj.vy, 0); }
  } else {
    obj.x = overlapLeft < overlapRight ? rl - PLAYER_W : rr;
    obj.vx = 0;
  }
  return true;
}

// ── Update ───────────────────────────────────────────────
function update() {
  if (gameState !== 'playing') return;

  const goLeft  = keys['ArrowLeft']  || keys['KeyA'];
  const goRight = keys['ArrowRight'] || keys['KeyD'];
  const doJump  = keys['Space'] || keys['ArrowUp'] || keys['KeyW'];

  if (goLeft)       { player.vx = -MOVE_SPEED; player.facing = -1; }
  else if (goRight) { player.vx =  MOVE_SPEED; player.facing =  1; }
  else              { player.vx *= 0.7; }

  if (doJump && player.onGround) { player.vy = JUMP_FORCE; player.onGround = false; }

  player.vy += GRAVITY;
  if (player.vy > 14) player.vy = 14;
  player.x += player.vx;
  player.x = Math.max(0, Math.min(player.x, WORLD_W - PLAYER_W));
  player.y += player.vy;
  player.onGround = false;

  resolveRect(player, { x: -100, y: GROUND_Y, w: WORLD_W + 200, h: 200 });
  for (const p of platforms) resolveRect(player, p);

  if (player.y > H + 80) {
    // Fell in pit — lose a heart
    takeDamage();
    player.x = 60; player.y = GROUND_Y - PLAYER_H;
    player.vx = 0; player.vy = 0; cameraX = 0;
  }

  // Coin pickup
  for (const c of coins) {
    if (!c.collected &&
        player.x + PLAYER_W > c.x && player.x < c.x + 16 &&
        player.y + PLAYER_H > c.y && player.y < c.y + 16) {
      c.collected = true; score += 100;
    }
  }

  // ── Enemy update ─────────────────────────────────────
  if (invincible > 0) invincible--;

  for (const e of enemies) {
    if (e.dead) {
      e.squishTimer--;
      continue;
    }

    // Patrol movement
    e.x += e.vx;
    if (e.x <= e.patrolLeft)  { e.x = e.patrolLeft;  e.vx =  ENEMY_SPEED; }
    if (e.x + ENEMY_W >= e.patrolRight) { e.x = e.patrolRight - ENEMY_W; e.vx = -ENEMY_SPEED; }

    // ── Enemy ↔ Player collision ──────────────────────
    const ex = e.x, ey = e.y, ew = ENEMY_W, eh = ENEMY_H;
    const px = player.x, py = player.y, pw = PLAYER_W, ph = PLAYER_H;

    const overlapX = px + pw > ex && px < ex + ew;
    const overlapY = py + ph > ey && py < ey + eh;

    if (overlapX && overlapY) {
      // Check if player is stomping from above:
      //   player bottom was above enemy top last frame AND player is falling
      const playerBottom   = py + ph;
      const enemyTop       = ey;
      const stompThreshold = 10; // pixels of overlap allowed from top

      if (player.vy > 0 && playerBottom - player.vy <= enemyTop + stompThreshold) {
        // STOMP — kill enemy
        e.dead = true;
        e.squishTimer = 30;         // show squish for 0.5s then remove
        player.vy = JUMP_FORCE * 0.6; // small bounce
        score += 200;
      } else if (invincible === 0) {
        // Side / bottom hit — player takes damage
        takeDamage();
        // Knock player away from enemy
        player.vx = (px < ex ? -4 : 4);
        player.vy = -5;
      }
    }
  }

  // Remove fully-expired squished enemies
  for (let i = enemies.length - 1; i >= 0; i--) {
    if (enemies[i].dead && enemies[i].squishTimer <= 0) enemies.splice(i, 1);
  }

  // Reach flag = win
  if (player.x + PLAYER_W >= FLAG_X) gameState = 'win';

  // Animation
  if (Math.abs(player.vx) > 0.3 && player.onGround) player.legAngle += 0.2;
  else if (!player.onGround) player.legAngle += 0.06;
  player.animTimer++;
  if (player.animTimer >= 8) { player.animFrame ^= 1; player.animTimer = 0; }

  // Camera
  const target = player.x - W / 2 + PLAYER_W / 2;
  cameraX += (target - cameraX) * 0.12;
  cameraX = Math.max(0, Math.min(cameraX, WORLD_W - W));
}

function takeDamage() {
  if (invincible > 0) return;
  health--;
  invincible = INV_FRAMES;
  if (health <= 0) { health = 0; gameState = 'dead'; }
}

// ── Draw: Background ─────────────────────────────────────
function drawBackground() {
  if (assets.bg) {
    const bw = assets.bg.naturalWidth, bh = assets.bg.naturalHeight;
    const scale = H / bh, sw = bw * scale;
    const offset = -(cameraX * 0.35) % sw;
    ctx.drawImage(assets.bg, offset,      0, sw, H);
    ctx.drawImage(assets.bg, offset + sw, 0, sw, H);
    if (offset + sw * 2 < W) ctx.drawImage(assets.bg, offset + sw * 2, 0, sw, H);
  } else {
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, '#4EC5F1'); sky.addColorStop(1, '#87DDFF');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, GROUND_Y);
  }
}

// ── Draw: Ground ─────────────────────────────────────────
function drawGround() {
  if (assets.ground) {
    const gw = assets.ground.width, gh = assets.ground.height;
    const tileW = Math.round(gw * (GROUND_H / gh));
    const count = Math.ceil(W / tileW) + 2;
    const offsetX = -(cameraX % tileW);
    for (let i = 0; i < count; i++) ctx.drawImage(assets.ground, offsetX + i * tileW, GROUND_Y, tileW, GROUND_H);
  } else {
    ctx.fillStyle = '#3dbb2a'; ctx.fillRect(0, GROUND_Y, W, 16);
    ctx.fillStyle = '#8B4513'; ctx.fillRect(0, GROUND_Y + 16, W, GROUND_H - 16);
  }
}

// ── Draw: Platforms ──────────────────────────────────────
function drawPlatforms() {
  for (const p of platforms) {
    const sx = p.x - cameraX;
    if (sx + p.w < 0 || sx > W) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(sx + 4, p.y + p.h + 2, p.w, 5);
    if (assets.ground) {
      const gw = assets.ground.width, gh = assets.ground.height;
      const tw = Math.max(1, Math.round(gw * (p.h / gh)));
      ctx.save(); ctx.beginPath(); ctx.rect(sx, p.y, p.w, p.h); ctx.clip();
      for (let i = 0; i < Math.ceil(p.w / tw) + 1; i++)
        ctx.drawImage(assets.ground, sx + i * tw, p.y, tw, p.h);
      ctx.restore();
    } else {
      ctx.fillStyle = '#8B4513'; ctx.fillRect(sx, p.y + 5, p.w, p.h - 5);
      ctx.fillStyle = '#3dbb2a'; ctx.fillRect(sx, p.y, p.w, 6);
    }
  }
}

// ── Draw: Coins ──────────────────────────────────────────
function drawCoins() {
  const t = Date.now() * 0.004;
  for (const c of coins) {
    if (c.collected) continue;
    const sx = c.x - cameraX;
    if (sx < -20 || sx > W + 20) continue;
    const bob = Math.sin(t + c.x * 0.05) * 2;
    ctx.fillStyle = '#ffaa00'; ctx.beginPath(); ctx.arc(sx+8, c.y+8+bob, 9, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#FFD700'; ctx.beginPath(); ctx.arc(sx+8, c.y+8+bob, 6, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#fff8aa'; ctx.beginPath(); ctx.arc(sx+6, c.y+6+bob, 2, 0, Math.PI*2); ctx.fill();
  }
}

// ── Draw: Enemies ─────────────────────────────────────────
function drawEnemies() {
  for (const e of enemies) {
    const sx = e.x - cameraX;
    if (sx + ENEMY_W < -20 || sx > W + 20) continue;

    if (e.dead) {
      // Squished flat version
      ctx.save();
      ctx.translate(sx + ENEMY_W / 2, e.y + ENEMY_H);
      // Body squished
      ctx.fillStyle = '#8B4513';
      ctx.beginPath(); ctx.ellipse(0, 0, ENEMY_W / 2 + 2, 5, 0, 0, Math.PI * 2); ctx.fill();
      // Eyes X
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('✕', -5, -2);
      ctx.fillText('✕',  5, -2);
      ctx.textAlign = 'left';
      ctx.restore();
      continue;
    }

    const sy = e.y;
    const facing = e.vx > 0 ? 1 : -1;
    const walk = Math.sin(Date.now() * 0.01) * 2; // leg wobble

    ctx.save();
    ctx.translate(sx + ENEMY_W / 2, 0);
    ctx.scale(facing, 1);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(0, sy + ENEMY_H + 2, 12, 4, 0, 0, Math.PI * 2); ctx.fill();

    // Legs
    ctx.fillStyle = '#5C3317';
    ctx.fillRect(-10 + walk, sy + ENEMY_H - 7, 8, 7);
    ctx.fillRect(  2 - walk, sy + ENEMY_H - 7, 8, 7);

    // Body — round mushroom shape
    ctx.fillStyle = '#8B4513';
    ctx.beginPath();
    ctx.ellipse(0, sy + ENEMY_H - 12, 13, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cap (darker top)
    ctx.fillStyle = '#5a2800';
    ctx.beginPath();
    ctx.ellipse(0, sy + ENEMY_H - 18, 14, 9, 0, 0, Math.PI);
    ctx.fill();

    // Cap highlight spots
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.ellipse(-4, sy + ENEMY_H - 21, 3, 2, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 5, sy + ENEMY_H - 19, 2, 1.5, 0.2, 0, Math.PI * 2); ctx.fill();

    // Eyes
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(-4, sy + ENEMY_H - 13, 3.5, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 4, sy + ENEMY_H - 13, 3.5, 4, 0, 0, Math.PI * 2); ctx.fill();

    // Pupils (angry angle toward player)
    ctx.fillStyle = '#1a0000';
    ctx.beginPath(); ctx.ellipse(-3.5, sy + ENEMY_H - 12, 2, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse( 4.5, sy + ENEMY_H - 12, 2, 2.5, 0, 0, Math.PI * 2); ctx.fill();

    // Angry eyebrows
    ctx.strokeStyle = '#1a0000'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-7, sy + ENEMY_H - 18); ctx.lineTo(-1, sy + ENEMY_H - 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo( 7, sy + ENEMY_H - 18); ctx.lineTo( 1, sy + ENEMY_H - 16); ctx.stroke();

    ctx.restore();
  }
}

// ── Draw: Flag ───────────────────────────────────────────
function drawFlag() {
  const sx = FLAG_X - cameraX;
  if (sx < -20 || sx > W + 20) return;
  ctx.fillStyle = '#888'; ctx.fillRect(sx, GROUND_Y - 110, 5, 110);
  const wave = Math.sin(Date.now() * 0.006) * 4;
  ctx.fillStyle = '#E53935';
  ctx.beginPath();
  ctx.moveTo(sx + 5, GROUND_Y - 110);
  ctx.lineTo(sx + 35 + wave, GROUND_Y - 96);
  ctx.lineTo(sx + 5, GROUND_Y - 82);
  ctx.fill();
  ctx.fillStyle = '#555'; ctx.fillRect(sx - 8, GROUND_Y - 4, 22, 8);
}

// ── Draw: Player ─────────────────────────────────────────
function drawPlayer() {
  // Flash when invincible
  if (invincible > 0 && Math.floor(invincible / 5) % 2 === 0) return;

  let frame;
  if (!player.onGround)                frame = assets.run1;
  else if (Math.abs(player.vx) > 0.3)  frame = player.animFrame ? assets.run1 : assets.run2;
  else                                  frame = assets.idle;

  if (!frame) { drawPlayerCode(); return; }

  const fw = frame.width, fh = frame.height;
  const scale = Math.min(PLAYER_W / fw, PLAYER_H / fh);
  const dw = Math.round(fw * scale), dh = Math.round(fh * scale);
  const sx = player.x - cameraX + (PLAYER_W - dw) / 2;
  const sy = player.y + (PLAYER_H - dh);

  ctx.save();
  if (player.facing === -1) {
    ctx.translate(sx + dw, sy); ctx.scale(-1, 1);
    ctx.drawImage(frame, 0, 0, dw, dh);
  } else {
    ctx.drawImage(frame, sx, sy, dw, dh);
  }
  ctx.restore();
}

function drawPlayerCode() {
  const sx = player.x - cameraX, sy = player.y;
  const leg = player.legAngle, jumping = !player.onGround;
  ctx.save();
  ctx.translate(sx + PLAYER_W / 2, 0); ctx.scale(player.facing, 1);
  const ox = -PLAYER_W / 2;
  const legSwing = jumping ? 0.45 : Math.sin(leg) * 0.45;
  ctx.save(); ctx.translate(ox+14, sy+30); ctx.rotate(-legSwing);
  ctx.fillStyle='#29ABE2'; ctx.fillRect(-5,0,10,18); ctx.fillStyle='#5C3317'; ctx.fillRect(-6,16,13,6); ctx.restore();
  ctx.save(); ctx.translate(ox+18, sy+30); ctx.rotate(legSwing);
  ctx.fillStyle='#29ABE2'; ctx.fillRect(-5,0,10,18); ctx.fillStyle='#5C3317'; ctx.fillRect(-6,16,13,6); ctx.restore();
  ctx.fillStyle='#1565C0'; ctx.fillRect(ox+8,sy+16,22,16);
  ctx.fillStyle='#1976D2'; ctx.fillRect(ox+10,sy+17,9,13);
  const armSwing = jumping ? -0.5 : Math.sin(leg+Math.PI)*0.35;
  ctx.fillStyle='#D2855A';
  ctx.save(); ctx.translate(ox+9,sy+19);  ctx.rotate(armSwing);  ctx.fillRect(-3,0,7,12); ctx.restore();
  ctx.save(); ctx.translate(ox+22,sy+19); ctx.rotate(-armSwing); ctx.fillRect(-3,0,7,12); ctx.restore();
  ctx.fillStyle='#D2855A'; ctx.fillRect(ox+14,sy+10,9,7);
  ctx.beginPath(); ctx.arc(ox+18,sy+8,9,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#3a1f00'; ctx.beginPath(); ctx.arc(ox+21,sy+7,1.5,0,Math.PI*2); ctx.fill();
  ctx.strokeStyle='#3a1f00'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.arc(ox+19,sy+10,3,0.1,Math.PI-0.1); ctx.stroke();
  ctx.fillStyle='#6B2020'; ctx.fillRect(ox+7,sy+1,24,4); ctx.fillRect(ox+11,sy-7,16,10);
  ctx.fillStyle='#4a1515'; ctx.fillRect(ox+11,sy+1,16,2);
  ctx.fillStyle='#8B3030'; ctx.fillRect(ox+12,sy-6,6,4);
  ctx.restore();
}

// ── Draw: HUD (score + hearts) ───────────────────────────
function drawHUD() {
  // Score bar
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(6, 6, 160, 24);
  ctx.fillStyle = '#FFD700';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(`SCORE: ${score}  COINS: ${coins.filter(c=>c.collected).length}/${totalCoins}`, 12, 23);

  // Hearts
  const heartSize = 18;
  const heartX = W - 10 - 3 * (heartSize + 4);
  const heartY = 10;

  for (let i = 0; i < 3; i++) {
    const x = heartX + i * (heartSize + 4);
    drawHeart(x, heartY, heartSize, i < health);
  }
}

function drawHeart(x, y, size, filled) {
  const s = size / 2;
  ctx.save();
  ctx.translate(x + s, y + s);

  if (filled) {
    // Red filled heart
    ctx.fillStyle = '#e53935';
    ctx.strokeStyle = '#b71c1c';
  } else {
    // Empty grey heart
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  }

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.4);
  ctx.bezierCurveTo(-s * 1.1,  -s * 0.3,  -s * 1.3, -s * 1.2,  0,         -s * 0.6);
  ctx.bezierCurveTo( s * 1.3,  -s * 1.2,   s * 1.1, -s * 0.3,  0,          s * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Shine on filled hearts
  if (filled) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.3, -s * 0.3, s * 0.25, s * 0.15, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// ── Draw: Game Over screen ───────────────────────────────
function drawDeadScreen() {
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#1a0000';
  ctx.strokeStyle = '#e53935';
  ctx.lineWidth = 3;
  roundRect(W/2 - 140, H/2 - 80, 280, 170, 12);
  ctx.fill(); ctx.stroke();

  // Broken hearts
  ctx.font = '22px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e53935';
  ctx.fillText('💔  GAME OVER  💔', W/2, H/2 - 42);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px monospace';
  ctx.fillText(`SCORE: ${score}`, W/2, H/2 - 10);

  const got = coins.filter(c => c.collected).length;
  ctx.fillStyle = '#FFD700';
  ctx.font = '13px monospace';
  ctx.fillText(`COINS: ${got} / ${totalCoins}`, W/2, H/2 + 18);

  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '12px monospace';
  ctx.fillText('press  R  to try again', W/2, H/2 + 52);
  ctx.textAlign = 'left';
}

// ── Draw: Win screen ─────────────────────────────────────
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x+r, y); ctx.lineTo(x+w-r, y);
  ctx.quadraticCurveTo(x+w, y, x+w, y+r);
  ctx.lineTo(x+w, y+h-r);
  ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
  ctx.lineTo(x+r, y+h);
  ctx.quadraticCurveTo(x, y+h, x, y+h-r);
  ctx.lineTo(x, y+r);
  ctx.quadraticCurveTo(x, y, x+r, y);
  ctx.closePath();
}

function drawWinScreen() {
  ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0,0,W,H);
  ctx.fillStyle = '#1a1a2e'; ctx.strokeStyle = '#FFD700'; ctx.lineWidth = 3;
  roundRect(W/2-140, H/2-80, 280, 170, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#FFD700'; ctx.font = '28px monospace'; ctx.textAlign = 'center';
  ctx.fillText('★  YOU WIN!  ★', W/2, H/2-42);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 15px monospace';
  ctx.fillText(`FINAL SCORE: ${score}`, W/2, H/2-10);
  const got = coins.filter(c=>c.collected).length;
  ctx.fillStyle = '#FFD700'; ctx.font = '13px monospace';
  ctx.fillText(`COINS: ${got} / ${totalCoins}`, W/2, H/2+18);
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '12px monospace';
  ctx.fillText('press  R  to play again', W/2, H/2+52);
  ctx.textAlign = 'left';
}

// ── Game loop ─────────────────────────────────────────────
function loop() {
  ctx.clearRect(0, 0, W, H);
  update();
  drawBackground();
  drawGround();
  drawPlatforms();
  drawCoins();
  drawFlag();
  drawEnemies();
  drawPlayer();
  drawHUD();
  if (gameState === 'win')  drawWinScreen();
  if (gameState === 'dead') drawDeadScreen();
  requestAnimationFrame(loop);
}

loop();