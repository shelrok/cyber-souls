(() => {
  'use strict';

  // ---------------- CONFIG ----------------
  const TILE = 32;
  const MAP_W = 50;
  const MAP_H = 38;
  const VIEW_W = 25; // tiles
  const VIEW_H = 15; // tiles
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // ---------------- UTIL ----------------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => Math.random() * (b - a) + a;
  const irand = (a, b) => Math.floor(rand(a, b + 1));
  const now = () => performance.now();
  const dist = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const rectsOverlap = (a,b) => a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y;

  function uid() { return Math.random().toString(36).slice(2, 10); }

  // ---------------- INPUT ----------------
  const keys = {};
  const mouse = { x: 0, y: 0, down: false, worldX: 0, worldY: 0 };
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
    keys[e.key.toLowerCase()] = true;
    if (e.key.toLowerCase() === 'i') toggleInventory();
    if (e.key.toLowerCase() === 'h') useStim();
    if (e.key >= '1' && e.key <= '5') equipSlot(Number(e.key)-1);
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
    mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
  });
  canvas.addEventListener('mousedown', (e) => { if (e.button === 0) { mouse.down = true; playerAttack(); } });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  function consumeKey(...list) {
    for (const k of list) { if (keys[k]) { keys[k] = false; return true; } }
    return false;
  }

  // ---------------- WORLD / TILES ----------------
  // 0 floor, 1 wall, 2 neon floor, 3 hazard, 4 alley, 5 metal floor, 6 acid, 7 terminal floor marker
  const T = { FLOOR:0, WALL:1, NEON:2, HAZARD:3, ALLEY:4, METAL:5, ACID:6, TERMINAL:7 };
  let map = [];

  function makeMap() {
    map = Array.from({length: MAP_H}, () => Array(MAP_W).fill(T.FLOOR));
    for (let y=0;y<MAP_H;y++) for (let x=0;x<MAP_W;x++) {
      if (x===0||y===0||x===MAP_W-1||y===MAP_H-1) map[y][x] = T.WALL;
    }
    // buildings / walls blocks
    const blocks = [
      [2,2,10,6],[14,2,10,5],[27,2,9,7],[39,2,9,5],
      [2,10,6,8],[10,11,6,5],[18,9,6,10],[26,12,8,5],[36,9,6,7],[44,10,4,8],
      [2,21,9,5],[13,20,7,8],[22,21,10,6],[34,19,5,9],[41,20,7,7],
      [2,30,8,6],[12,30,10,6],[24,30,8,6],[35,31,6,5],[43,29,5,7]
    ];
    for (const [bx,by,bw,bh] of blocks) {
      for (let y=by;y<by+bh;y++) for (let x=bx;x<bx+bw;x++) {
        if (map[y] && map[y][x] !== undefined) map[y][x] = T.WALL;
      }
    }
    // carve rooms/corridors
    const carve = (x,y,w,h,t=T.FLOOR) => { for(let yy=y;yy<y+h;yy++) for(let xx=x;xx<x+w;xx++) if(map[yy]&&map[yy][xx]!==undefined) map[yy][xx]=t; };
    // main hub
    carve(3,7,8,3,T.NEON);
    carve(6,6,2,8,T.NEON);
    // corridors
    carve(11,7,16,2,T.ALLEY);
    carve(24,8,4,8,T.ALLEY);
    carve(27,15,10,2,T.ALLEY);
    carve(36,16,2,6,T.ALLEY);
    carve(20,18,16,2,T.ALLEY);
    carve(16,16,2,10,T.ALLEY);
    carve(8,18,8,2,T.ALLEY);
    carve(6,19,2,10,T.ALLEY);
    carve(7,28,16,2,T.ALLEY);
    carve(22,27,2,6,T.ALLEY);
    carve(23,32,14,2,T.ALLEY);
    carve(38,24,2,10,T.ALLEY);
    carve(39,24,6,2,T.ALLEY);
    carve(42,12,2,10,T.ALLEY);
    carve(30,5,8,2,T.ALLEY);
    // boss arena north-east
    carve(39,3,9,6,T.METAL);
    carve(43,8,2,4,T.METAL);
    // boss arena south
    carve(15,31,8,5,T.METAL);
    // acid/hazard pockets
    carve(30,23,3,2,T.ACID);
    carve(31,25,2,1,T.ACID);
    carve(19,13,2,2,T.HAZARD);
    carve(45,25,2,2,T.HAZARD);
    // open some doors in wall blocks
    const doors = [[6,10],[7,10],[20,9],[20,10],[28,12],[36,11],[42,10],[5,21],[16,20],[26,21],[37,19],[6,30],[16,30],[28,30],[38,31],[45,29],[24,2],[31,2],[43,2]];
    for (const [x,y] of doors) if (map[y] && map[y][x] !== undefined) map[y][x] = T.ALLEY;
    // terminal spots
    carve(5,7,1,1,T.TERMINAL);
    carve(28,16,1,1,T.TERMINAL);
    carve(17,33,1,1,T.TERMINAL);

    return map;
  }

  function tileAt(tx,ty){
    if (tx<0||ty<0||tx>=MAP_W||ty>=MAP_H) return T.WALL;
    return map[ty][tx];
  }
  function isSolid(tx,ty){
    const t = tileAt(tx,ty);
    return t === T.WALL;
  }
  function isHazard(tx,ty){
    const t = tileAt(tx,ty);
    return t === T.ACID || t === T.HAZARD;
  }

  // ---------------- DATA ----------------
  const WEAPONS = {
    pipe:      { id:'pipe',      name:'Труба',              type:'melee', dmg:10, range:26, arc:0.9,  cd:520, stamina:10, color:'#9aa7bd', desc:'Тяжёлая, но надёжная.' },
    blade:     { id:'blade',     name:'Неон-клинок',        type:'melee', dmg:14, range:30, arc:1.0,  cd:420, stamina:14, color:'#48f2ff', desc:'Быстрый клинок уличного самурая.' },
    katana:    { id:'katana',    name:'Арк-катана',         type:'melee', dmg:22, range:36, arc:0.95, cd:560, stamina:20, color:'#ff7af0', desc:'Режет жёстко, требует контроля энергии.' },
    hammer:    { id:'hammer',    name:'Шок-молот',          type:'melee', dmg:30, range:28, arc:1.15, cd:780, stamina:28, color:'#ffc857', desc:'Медленный, но сокрушительный.' },
    pistol:    { id:'pistol',    name:'Пульс-пистолет',     type:'ranged',dmg:12, range:220,arc:0.15, cd:360, stamina:8,  color:'#7dffb0', desc:'Дальний бой, слабый урон.' },
    smg:       { id:'smg',       name:'SMG "Шершень"',      type:'ranged',dmg:9,  range:190,arc:0.2,  cd:180, stamina:6,  color:'#8ad0ff', desc:'Скорострельный, прожорливый.' },
    rifle:     { id:'rifle',     name:'Рельс-карабин',      type:'ranged',dmg:24, range:300,arc:0.1,  cd:620, stamina:16, color:'#ff8f6a', desc:'Точный и опасный.' },
    bossBlade: { id:'bossBlade', name:'Клинок Оверзира',    type:'melee', dmg:34, range:40, arc:1.0,  cd:520, stamina:22, color:'#ff4fd8', desc:'Трофей босса. Сила корпуса охраны.' },
  };

  function makeWeapon(id) {
    const base = WEAPONS[id];
    return { ...base, uid: uid() };
  }

  // ---------------- STATE ----------------
  const state = {
    time: 0,
    camera: {x:0,y:0},
    log: [],
    pausedForModal: false,
    gameOver: false,
    victory: false,
    lastSaveTerminal: {x: 5, y: 7},
    discovered: new Set(),
  };

  const player = {
    x: 5*TILE + 8, y: 7*TILE + 8, w: 16, h: 16,
    speed: 120,
    dir: 0,
    hp: 100, maxHp: 100,
    st: 100, maxSt: 100,
    stRegen: 28,
    lvl: 1, xp: 0, xpNext: 40,
    credits: 0, stims: 1, shards: 0,
    inv: [],
    weaponId: null,
    attackCd: 0,
    dashCd: 0,
    dashTime: 0,
    dashVX: 0,
    dashVY: 0,
    invuln: 0,
    hurtCd: 0,
    lastHit: 0,
  };

  const enemies = [];
  const items = [];
  const projectiles = [];
  const particles = [];
  const terminals = [
    { x:5, y:7, name:'Терминал: Убежище', activated:true },
    { x:28, y:16, name:'Терминал: Рынок', activated:false },
    { x:17, y:33, name:'Терминал: Арена', activated:false },
  ];

  // ---------------- LOG / UI ----------------
  function log(msg, cls='') {
    state.log.unshift({msg, cls, t: now()});
    state.log = state.log.slice(0, 30);
    renderLog();
  }
  function renderLog() {
    const el = document.getElementById('log');
    el.innerHTML = state.log.map(e => `<p class="${e.cls}">${e.msg}</p>`).join('');
  }

  function showOverlay(title, text, btn='Продолжить', action=null) {
    document.getElementById('overlay-title').textContent = title;
    document.getElementById('overlay-text').textContent = text;
    document.getElementById('overlay-btn').textContent = btn;
    state.overlayAction = action;
    document.getElementById('overlay').classList.remove('hidden');
  }
  function hideOverlay() {
    document.getElementById('overlay').classList.add('hidden');
    state.overlayAction = null;
  }
  document.getElementById('overlay-btn').addEventListener('click', () => {
    const a = state.overlayAction;
    hideOverlay();
    if (a) a();
  });

  function updateHUD() {
    document.getElementById('hp-bar').style.width = (player.hp/player.maxHp*100)+'%';
    document.getElementById('st-bar').style.width = (player.st/player.maxSt*100)+'%';
    document.getElementById('hp-text').textContent = `${Math.ceil(player.hp)}/${player.maxHp}`;
    document.getElementById('st-text').textContent = `${Math.ceil(player.st)}/${player.maxSt}`;
    document.getElementById('lvl').textContent = player.lvl;
    document.getElementById('credits').textContent = player.credits;
    document.getElementById('stims').textContent = player.stims;
    document.getElementById('shards').textContent = player.shards;
    const w = getWeapon();
    document.getElementById('weapon-name').textContent = w ? w.name : 'Без оружия';
    document.getElementById('weapon-stats').textContent = w
      ? `Урон ${w.dmg} • ${w.type==='melee'?'Ближний бой':'Дальний бой'} • КД ${(w.cd/1000).toFixed(2)}с • EN ${w.stamina}`
      : '';
    document.getElementById('zone-name').textContent = 'Сектор: ' + zoneName();
    renderInventory();
  }

  function zoneName() {
    const tx = Math.floor((player.x+8)/TILE), ty = Math.floor((player.y+8)/TILE);
    if (tx >= 38 && ty <= 10) return 'Корпоративная крыша';
    if (ty >= 28 && tx <= 26) return 'Нижняя арена';
    if (tx >= 24 && tx <= 36 && ty >= 13 && ty <= 21) return 'Рынок неона';
    if (tx <= 12 && ty <= 12) return 'Убежище';
    if (ty >= 20) return 'Промзона';
    return 'Неоновые переулки';
  }

  function renderInventory() {
    const inv = document.getElementById('inventory');
    const full = document.getElementById('inventory-full');
    if (player.inv.length === 0) {
      inv.innerHTML = '<div class="inv-empty">Пусто. Найди оружие в городе.</div>';
    } else {
      inv.innerHTML = player.inv.map((w, i) => {
        const eq = w.uid === player.weaponId;
        return `<div class="inv-item ${eq?'equipped':''}">
          <div>
            <div class="inv-name">${i+1}. ${w.name}</div>
            <div class="inv-meta">${w.type==='melee'?'ближний':'дальний'} • урон ${w.dmg}</div>
          </div>
          <div class="inv-right">${eq?'[экип]':''}</div>
        </div>`;
      }).join('');
    }
    full.innerHTML = player.inv.map((w, i) => {
      const eq = w.uid === player.weaponId;
      return `<div class="inv-card ${eq?'equipped':''}" data-uid="${w.uid}">
        <div class="name">${i+1}. ${w.name}</div>
        <div class="type">${w.type==='melee'?'Ближний бой':'Дальний бой'} • ${w.desc || ''}</div>
        <div class="stats">Урон: ${w.dmg}<br/>Дальность: ${w.range}<br/>КД: ${(w.cd/1000).toFixed(2)}с<br/>Энергия: ${w.stamina}</div>
        <div class="eq">${eq?'Экипировано':''}</div>
      </div>`;
    }).join('') || '<div class="inv-empty">Инвентарь пуст.</div>';
    full.querySelectorAll('.inv-card').forEach(card => {
      card.addEventListener('click', () => {
        equipWeaponByUid(card.dataset.uid);
      });
    });
  }

  function toggleInventory() {
    const m = document.getElementById('inventory-modal');
    m.classList.toggle('hidden');
    state.pausedForModal = !m.classList.contains('hidden');
  }
  document.getElementById('inv-close').addEventListener('click', toggleInventory);
  document.getElementById('inventory-modal').addEventListener('click', (e) => {
    if (e.target.id === 'inventory-modal') toggleInventory();
  });

  function getWeapon() { return player.inv.find(w => w.uid === player.weaponId) || null; }
  function equipSlot(i) {
    const w = player.inv[i];
    if (w) equipWeaponByUid(w.uid);
  }
  function equipWeaponByUid(uidv) {
    const w = player.inv.find(x => x.uid === uidv);
    if (!w) return;
    player.weaponId = w.uid;
    log(`Экипировано: ${w.name}.`, 'loot');
    updateHUD();
  }

  // ---------------- ITEMS / LOOT ----------------
  function spawnItem(x,y,type,weaponId=null) {
    items.push({ x, y, w:14, h:14, type, weaponId, uid: uid(), bob: rand(0,Math.PI*2) });
  }
  function dropLoot(enemy) {
    if (enemy.boss) {
      spawnItem(enemy.x, enemy.y, 'weapon', enemy.dropWeapon || 'bossBlade');
      spawnItem(enemy.x+10, enemy.y+6, 'stim');
      player.credits += 80;
      log(`Босс повержен. Получены кредиты и трофей.`, 'loot');
      return;
    }
    const r = Math.random();
    if (r < 0.35) spawnItem(enemy.x, enemy.y, 'credits');
    else if (r < 0.55) spawnItem(enemy.x, enemy.y, 'stim');
    else if (r < 0.72) spawnItem(enemy.x, enemy.y, 'weapon', randomWeaponDrop());
    else if (r < 0.85) spawnItem(enemy.x, enemy.y, 'shard');
    // small chance extra
    if (Math.random() < 0.12) spawnItem(enemy.x+6, enemy.y+4, 'credits');
  }
  function randomWeaponDrop() {
    const pool = ['pipe','blade','pistol','smg','katana','hammer','rifle'];
    return pool[irand(0, pool.length-1)];
  }

  function pickupNearby() {
    const px = player.x+8, py = player.y+8;
    // terminal first
    for (const t of terminals) {
      const tx = t.x*TILE+16, ty = t.y*TILE+16;
      if (Math.hypot(px-tx, py-ty) < 28) { activateTerminal(t); return; }
    }
    // item
    let best = null, bestD = 999;
    for (const it of items) {
      const d = Math.hypot(px-(it.x+7), py-(it.y+7));
      if (d < 28 && d < bestD) { best = it; bestD = d; }
    }
    if (best) { pickupItem(best); return; }
    log('Рядом нечего использовать.', '');
  }

  function pickupItem(it) {
    const idx = items.indexOf(it);
    if (idx >= 0) items.splice(idx,1);
    if (it.type === 'credits') {
      const amount = irand(8, 18);
      player.credits += amount;
      log(`Подобрано: ${amount} кредитов.`, 'loot');
    } else if (it.type === 'stim') {
      player.stims += 1;
      log('Подобран стимпак.', 'loot');
    } else if (it.type === 'shard') {
      player.shards += 1;
      player.maxHp += 5;
      player.hp += 5;
      log('Найден осколок ядра: +5 макс. HP.', 'loot');
    } else if (it.type === 'weapon') {
      const w = makeWeapon(it.weaponId || 'pipe');
      // avoid duplicates? allow duplicates but it's ok; better skip duplicates by id to keep inventory clean
      if (player.inv.some(x => x.id === w.id)) {
        player.credits += 20;
        log(`Дубликат ${w.name} разобран на 20 кредитов.`, 'loot');
      } else {
        player.inv.push(w);
        if (!player.weaponId) player.weaponId = w.uid;
        log(`Подобрано оружие: ${w.name}.`, 'loot');
      }
    }
    updateHUD();
  }

  // ---------------- TERMINALS ----------------
  function activateTerminal(t) {
    t.activated = true;
    state.lastSaveTerminal = {x:t.x, y:t.y};
    player.hp = player.maxHp;
    player.st = player.maxSt;
    // respawn normal enemies
    for (const e of enemies) {
      if (!e.boss && !e.alive) {
        e.alive = true; e.hp = e.maxHp; e.x = e.spawnX; e.y = e.spawnY; e.alert = 0;
      }
    }
    log(`${t.name} активирован. HP/EN восстановлены. Враги вернулись.`, 'good');
    updateHUD();
  }

  // ---------------- COMBAT ----------------
  function playerAttack() {
    if (state.gameOver || state.pausedForModal || !document.getElementById('overlay').classList.contains('hidden')) return;
    const w = getWeapon();
    if (!w) { log('Нечем атаковать. Найди оружие.'); return; }
    if (player.attackCd > 0) return;
    if (player.st < w.stamina) { log('Не хватает энергии.', 'bad'); return; }
    player.st -= w.stamina;
    player.attackCd = w.cd;
    const aim = aimAngle();
    player.dir = aim;

    if (w.type === 'melee') {
      spawnSlash(player.x+8, player.y+8, aim, w.range, w.color);
      // hit enemies in arc
      for (const e of enemies) {
        if (!e.alive) continue;
        const dx = (e.x+e.w/2) - (player.x+8);
        const dy = (e.y+e.h/2) - (player.y+8);
        const d = Math.hypot(dx,dy);
        if (d > w.range + 10) continue;
        const ang = Math.atan2(dy,dx);
        let diff = Math.atan2(Math.sin(ang-aim), Math.cos(ang-aim));
        if (Math.abs(diff) <= w.arc/1.5) {
          damageEnemy(e, w.dmg, aim);
        }
      }
    } else {
      // ranged projectile
      const speed = 320;
      projectiles.push({
        owner:'player', x: player.x+8, y: player.y+8,
        vx: Math.cos(aim)*speed, vy: Math.sin(aim)*speed,
        dmg: w.dmg, life: 900, color: w.color, radius: 3
      });
      spawnMuzzle(player.x+8, player.y+8, aim, w.color);
    }
    updateHUD();
  }

  function aimAngle() {
    // aim toward mouse in world coords
    return Math.atan2(mouse.worldY - (player.y+8), mouse.worldX - (player.x+8));
  }

  function spawnSlash(x,y,ang,range,color) {
    particles.push({type:'slash', x,y,ang,range,color, life:120, max:120});
  }
  function spawnMuzzle(x,y,ang,color) {
    for (let i=0;i<5;i++) {
      particles.push({type:'spark', x:x+Math.cos(ang)*8, y:y+Math.sin(ang)*8,
        vx:Math.cos(ang+rand(-0.5,0.5))*rand(20,90), vy:Math.sin(ang+rand(-0.5,0.5))*rand(20,90),
        life:180, max:180, color});
    }
  }
  function spawnHit(x,y,color) {
    for (let i=0;i<7;i++) {
      const a = rand(0,Math.PI*2);
      particles.push({type:'spark', x,y, vx:Math.cos(a)*rand(20,80), vy:Math.sin(a)*rand(20,80), life:260, max:260, color});
    }
  }
  function spawnText(x,y,text,color) {
    particles.push({type:'text', x,y,text,color,life:700,max:700});
  }

  function damageEnemy(e, dmg, knockAng) {
    e.hp -= dmg;
    e.alert = 1;
    e.hurt = 120;
    e.x += Math.cos(knockAng) * 6;
    e.y += Math.sin(knockAng) * 6;
    spawnHit(e.x+e.w/2, e.y+e.h/2, '#ffd2e8');
    spawnText(e.x+e.w/2, e.y, `-${dmg}`, '#fff1a8');
    if (e.hp <= 0) {
      e.alive = false;
      player.xp += e.xp;
      player.credits += e.credits || 0;
      log(`Уничтожен: ${e.name} (+${e.xp} XP).`, 'good');
      dropLoot(e);
      checkLevelUp();
      if (e.boss) {
        if (e.id === 'warden') state.wardenDead = true;
        if (e.id === 'overseer') state.overseerDead = true;
        if (state.wardenDead && state.overseerDead) {
          state.victory = true;
          setTimeout(() => {
            showOverlay('СИСТЕМА ОСВОБОЖДЕНА', 'Ты уничтожил Оверзира и Стража арены.\nНеоновый район больше не под контролем корпорации.\n\nCyber Souls пройдена. Можно продолжить исследование.', 'Играть дальше', null);
          }, 500);
        }
      }
    }
    updateHUD();
  }

  function damagePlayer(dmg, sourceName) {
    if (player.invuln > 0 || state.gameOver) return;
    player.hp -= dmg;
    player.invuln = 350;
    spawnHit(player.x+8, player.y+8, '#ff8ca0');
    spawnText(player.x+8, player.y, `-${dmg}`, '#ff8ca0');
    log(`Урон от ${sourceName}: -${dmg} HP.`, 'bad');
    if (player.hp <= 0) {
      player.hp = 0;
      state.gameOver = true;
      updateHUD();
      showOverlay('ТЫ ПОГИБ', 'Сигнал потерян.\n\nВозвращение к последнему терминалу.\nКредиты частично утрачены.', 'Восстановиться', respawnPlayer);
    }
    updateHUD();
  }

  function respawnPlayer() {
    state.gameOver = false;
    player.hp = Math.max(40, Math.floor(player.maxHp * 0.7));
    player.st = player.maxSt;
    player.credits = Math.floor(player.credits * 0.75);
    player.x = state.lastSaveTerminal.x * TILE + 8;
    player.y = state.lastSaveTerminal.y * TILE + 8;
    player.invuln = 1000;
    // respawn non-boss enemies for a fair retry
    for (const e of enemies) {
      if (!e.boss) { e.alive = true; e.hp = e.maxHp; e.x=e.spawnX; e.y=e.spawnY; e.alert=0; }
    }
    log('Восстановление у терминала.', 'good');
    updateHUD();
  }

  function checkLevelUp() {
    let leveled = false;
    while (player.xp >= player.xpNext) {
      player.xp -= player.xpNext;
      player.lvl++;
      player.xpNext = Math.floor(player.xpNext * 1.45 + 20);
      player.maxHp += 10;
      player.maxSt += 6;
      player.hp = player.maxHp;
      player.st = player.maxSt;
      leveled = true;
    }
    if (leveled) {
      log(`Уровень повышен: ${player.lvl}.`, 'good');
      spawnText(player.x+8, player.y, 'LEVEL UP', '#7dffb0');
    }
  }

  function useStim() {
    if (state.gameOver || state.pausedForModal) return;
    if (player.stims <= 0) { log('Стимпаков нет.', 'bad'); return; }
    if (player.hp >= player.maxHp) { log('HP уже полное.'); return; }
    player.stims--;
    const heal = 45;
    player.hp = Math.min(player.maxHp, player.hp + heal);
    spawnText(player.x+8, player.y, `+${heal}`, '#7dffb0');
    log('Стимпак использован.', 'good');
    updateHUD();
  }

  // ---------------- ENEMIES ----------------
  function makeEnemy(def) {
    return {
      ...def,
      spawnX: def.x, spawnY: def.y,
      alive: true,
      hp: def.maxHp,
      attackCd: rand(0, 600),
      hurt: 0,
      alert: 0,
      dir: rand(0, Math.PI*2),
      wanderT: rand(300, 1200),
      strafe: Math.random() < 0.5 ? -1 : 1,
    };
  }

  function setupEnemies() {
    enemies.length = 0;
    const defs = [
      // street punks
      { id:'e1', name:'Уличный панк', type:'punk', x: 10*TILE, y: 8*TILE, w:16,h:16, maxHp:34, dmg:8, speed:58, range:18, xp:14, credits:6, aggro:150 },
      { id:'e2', name:'Уличный панк', type:'punk', x: 23*TILE, y: 9*TILE, w:16,h:16, maxHp:34, dmg:8, speed:58, range:18, xp:14, credits:6, aggro:150 },
      { id:'e3', name:'Уличный панк', type:'punk', x: 21*TILE, y: 18*TILE, w:16,h:16, maxHp:38, dmg:9, speed:60, range:18, xp:16, credits:7, aggro:160 },
      { id:'e4', name:'Уличный панк', type:'punk', x: 33*TILE, y: 17*TILE, w:16,h:16, maxHp:40, dmg:10, speed:62, range:18, xp:18, credits:8, aggro:160 },
      // drones
      { id:'d1', name:'Дрон-охранник', type:'drone', x: 30*TILE, y: 6*TILE, w:16,h:16, maxHp:28, dmg:10, speed:48, range:170, xp:18, credits:8, aggro:220, ranged:true },
      { id:'d2', name:'Дрон-охранник', type:'drone', x: 44*TILE, y: 14*TILE, w:16,h:16, maxHp:30, dmg:10, speed:48, range:180, xp:20, credits:9, aggro:220, ranged:true },
      { id:'d3', name:'Дрон-охранник', type:'drone', x: 12*TILE, y: 27*TILE, w:16,h:16, maxHp:30, dmg:10, speed:48, range:180, xp:20, credits:9, aggro:220, ranged:true },
      // heavy brutes
      { id:'b1', name:'Кибер-громила', type:'brute', x: 8*TILE, y: 26*TILE, w:18,h:18, maxHp:70, dmg:16, speed:42, range:22, xp:32, credits:14, aggro:150 },
      { id:'b2', name:'Кибер-громила', type:'brute', x: 31*TILE, y: 28*TILE, w:18,h:18, maxHp:75, dmg:17, speed:42, range:22, xp:34, credits:15, aggro:160 },
      { id:'b3', name:'Кибер-громила', type:'brute', x: 40*TILE, y: 22*TILE, w:18,h:18, maxHp:80, dmg:18, speed:44, range:22, xp:36, credits:16, aggro:170 },

      // bosses
      { id:'warden', name:'Страж Арены', type:'boss', boss:true, x: 18*TILE, y: 33*TILE, w:22,h:22, maxHp:220, dmg:20, speed:52, range:28, xp:120, credits:60, aggro:260, dropWeapon:'hammer' },
      { id:'overseer', name:'Оверзир MK-III', type:'boss2', boss:true, x: 43*TILE, y: 5*TILE, w:22,h:22, maxHp:280, dmg:18, speed:50, range:200, xp:180, credits:100, aggro:320, ranged:true, dropWeapon:'bossBlade' },
    ];
    for (const d of defs) enemies.push(makeEnemy(d));
  }

  function updateEnemies(dt) {
    for (const e of enemies) {
      if (!e.alive) continue;
      e.hurt = Math.max(0, e.hurt - dt);
      e.attackCd = Math.max(0, e.attackCd - dt);
      const px = player.x+8, py = player.y+8;
      const ex = e.x+e.w/2, ey = e.y+e.h/2;
      const d = Math.hypot(px-ex, py-ey);
      if (d < e.aggro) e.alert = 1;

      if (!e.alert) {
        // wander
        e.wanderT -= dt;
        if (e.wanderT <= 0) { e.dir = rand(0, Math.PI*2); e.wanderT = rand(500, 1400); }
        const nx = e.x + Math.cos(e.dir) * e.speed * 0.35 * (dt/1000);
        const ny = e.y + Math.sin(e.dir) * e.speed * 0.35 * (dt/1000);
        moveEntity(e, nx-e.x, ny-e.y);
        continue;
      }

      const ang = Math.atan2(py-ey, px-ex);
      e.dir = ang;

      if (e.ranged) {
        // keep distance
        const ideal = e.boss ? 150 : 120;
        let mx = 0, my = 0;
        if (d > ideal + 20) { mx = Math.cos(ang); my = Math.sin(ang); }
        else if (d < ideal - 30) { mx = -Math.cos(ang); my = -Math.sin(ang); }
        else {
          // strafe
          mx = Math.cos(ang + Math.PI/2) * e.strafe * 0.7;
          my = Math.sin(ang + Math.PI/2) * e.strafe * 0.7;
          if (Math.random() < 0.01) e.strafe *= -1;
        }
        moveEntity(e, mx * e.speed * (dt/1000), my * e.speed * (dt/1000));

        if (e.attackCd <= 0 && d < e.range && hasLineOfSight(ex,ey,px,py)) {
          enemyShoot(e, ang);
          e.attackCd = e.boss ? 900 : 1200;
        }
      } else {
        // melee chaser
        if (d > e.range - 2) {
          const mx = Math.cos(ang) * e.speed * (dt/1000);
          const my = Math.sin(ang) * e.speed * (dt/1000);
          moveEntity(e, mx, my);
        } else {
          // attack
          if (e.attackCd <= 0) {
            enemyMelee(e, ang);
            e.attackCd = e.boss ? 850 : 1000;
          }
        }
        // boss occasional dash/lunge
        if (e.boss && e.attackCd <= 200 && d < 110 && d > 35 && Math.random() < 0.01) {
          moveEntity(e, Math.cos(ang)*40, Math.sin(ang)*40);
        }
      }
    }
  }

  function enemyShoot(e, ang) {
    const speed = e.boss ? 220 : 170;
    const spread = e.boss ? 0.12 : 0.04;
    const shots = e.boss ? 3 : 1;
    for (let i=0;i<shots;i++) {
      const a = ang + (i - (shots-1)/2) * spread;
      projectiles.push({
        owner:'enemy', x:e.x+e.w/2, y:e.y+e.h/2,
        vx:Math.cos(a)*speed, vy:Math.sin(a)*speed,
        dmg: e.dmg, life: 1400, color: e.boss ? '#ff5fd8' : '#ff9a5f', radius: 3,
        source: e.name
      });
    }
  }

  function enemyMelee(e, ang) {
    // simple windup feel via quick slash particle
    particles.push({type:'slash', x:e.x+e.w/2, y:e.y+e.h/2, ang, range:e.range+10, color:'#ff6b86', life:120, max:120});
    const px = player.x+8, py = player.y+8;
    const ex = e.x+e.w/2, ey = e.y+e.h/2;
    const d = Math.hypot(px-ex, py-ey);
    const diff = Math.atan2(Math.sin(Math.atan2(py-ey,px-ex)-ang), Math.cos(Math.atan2(py-ey,px-ex)-ang));
    if (d < e.range + 14 && Math.abs(diff) < 0.9) {
      damagePlayer(e.dmg, e.name);
    }
  }

  // ---------------- MOVEMENT / COLLISION ----------------
  function canOccupy(x,y,w,h) {
    // check corners
    const pts = [
      [x,y],[x+w-1,y],[x,y+h-1],[x+w-1,y+h-1],
      [x+w/2,y],[x+w/2,y+h-1],[x,y+h/2],[x+w-1,y+h/2]
    ];
    for (const [px,py] of pts) {
      const tx = Math.floor(px / TILE);
      const ty = Math.floor(py / TILE);
      if (isSolid(tx,ty)) return false;
    }
    return true;
  }

  function moveEntity(ent, dx, dy) {
    let nx = ent.x + dx;
    let ny = ent.y + dy;
    if (canOccupy(nx, ent.y, ent.w, ent.h)) ent.x = nx;
    if (canOccupy(ent.x, ny, ent.w, ent.h)) ent.y = ny;
  }

  function hasLineOfSight(x1,y1,x2,y2) {
    const dx = x2-x1, dy = y2-y1;
    const d = Math.hypot(dx,dy);
    const steps = Math.ceil(d / 8);
    for (let i=1;i<steps;i++) {
      const t = i/steps;
      const tx = Math.floor((x1 + dx*t) / TILE);
      const ty = Math.floor((y1 + dy*t) / TILE);
      if (isSolid(tx,ty)) return false;
    }
    return true;
  }

  function updatePlayer(dt) {
    if (state.gameOver) return;
    player.attackCd = Math.max(0, player.attackCd - dt);
    player.dashCd = Math.max(0, player.dashCd - dt);
    player.invuln = Math.max(0, player.invuln - dt);
    player.dashTime = Math.max(0, player.dashTime - dt);

    // stamina regen
    if (player.dashTime <= 0 && player.attackCd < 100) {
      player.st = Math.min(player.maxSt, player.st + player.stRegen * (dt/1000));
    }

    let mx = 0, my = 0;
    if (keys['arrowup'] || keys['w'] || keys['ц']) my -= 1;
    if (keys['arrowdown'] || keys['s'] || keys['ы']) my += 1;
    if (keys['arrowleft'] || keys['a'] || keys['ф']) mx -= 1;
    if (keys['arrowright'] || keys['d'] || keys['в']) mx += 1;
    const len = Math.hypot(mx,my) || 1;
    mx /= len; my /= len;

    // dash
    if ((consumeKey('shift','k')) && player.dashCd <= 0 && player.st >= 20 && (mx !== 0 || my !== 0 || true)) {
      // dash in movement direction, else aim direction
      let dx = mx, dy = my;
      if (dx === 0 && dy === 0) { dx = Math.cos(player.dir); dy = Math.sin(player.dir); }
      const dl = Math.hypot(dx,dy) || 1;
      player.dashVX = dx/dl * 320;
      player.dashVY = dy/dl * 320;
      player.dashTime = 160;
      player.dashCd = 700;
      player.st -= 20;
      player.invuln = Math.max(player.invuln, 180);
      spawnDashTrail();
    }

    if (player.dashTime > 0) {
      moveEntity(player, player.dashVX * (dt/1000), player.dashVY * (dt/1000));
      if (Math.random() < 0.5) spawnDashTrail();
    } else if (mx !== 0 || my !== 0) {
      moveEntity(player, mx * player.speed * (dt/1000), my * player.speed * (dt/1000));
    }

    // aim
    const ang = aimAngle();
    if (!isNaN(ang)) player.dir = ang;

    // hazard damage
    const tx = Math.floor((player.x+8)/TILE);
    const ty = Math.floor((player.y+8)/TILE);
    if (isHazard(tx,ty)) {
      player.hazardT = (player.hazardT || 0) - dt;
      if (player.hazardT <= 0) {
        damagePlayer(6, 'опасная зона');
        player.hazardT = 600;
      }
    } else {
      player.hazardT = 0;
    }

    // interaction
    if (consumeKey('e', 'у')) pickupNearby();
    // attack via key
    if (keys['j'] || keys['о']) playerAttack();
  }

  function spawnDashTrail() {
    particles.push({type:'trail', x:player.x+8, y:player.y+8, life:180, max:180, color:'#48f2ff'});
  }

  // ---------------- PROJECTILES / PARTICLES ----------------
  function updateProjectiles(dt) {
    for (let i=projectiles.length-1;i>=0;i--) {
      const p = projectiles[i];
      p.life -= dt;
      p.x += p.vx * (dt/1000);
      p.y += p.vy * (dt/1000);
      const tx = Math.floor(p.x / TILE);
      const ty = Math.floor(p.y / TILE);
      if (p.life <= 0 || isSolid(tx,ty)) { projectiles.splice(i,1); continue; }

      if (p.owner === 'player') {
        let hit = false;
        for (const e of enemies) {
          if (!e.alive) continue;
          if (p.x > e.x && p.x < e.x+e.w && p.y > e.y && p.y < e.y+e.h) {
            damageEnemy(e, p.dmg, Math.atan2(p.vy,p.vx));
            projectiles.splice(i,1); hit = true; break;
          }
        }
        if (hit) continue;
      } else {
        const px = player.x+8, py = player.y+8;
        if (Math.hypot(p.x-px, p.y-py) < 9) {
          damagePlayer(p.dmg, p.source || 'враг');
          projectiles.splice(i,1);
          continue;
        }
      }
    }

    for (let i=particles.length-1;i>=0;i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.type === 'spark') { p.x += p.vx*(dt/1000); p.y += p.vy*(dt/1000); p.vx *= 0.96; p.vy *= 0.96; }
      if (p.type === 'text') { p.y -= 18*(dt/1000); }
      if (p.life <= 0) particles.splice(i,1);
    }
  }

  // ---------------- RENDER ----------------
  function updateCamera() {
    const viewW = VIEW_W * TILE;
    const viewH = VIEW_H * TILE;
    state.camera.x = clamp(player.x + 8 - viewW/2, 0, MAP_W*TILE - viewW);
    state.camera.y = clamp(player.y + 8 - viewH/2, 0, MAP_H*TILE - viewH);
    mouse.worldX = state.camera.x + mouse.x;
    mouse.worldY = state.camera.y + mouse.y;
  }

  function draw() {
    updateCamera();
    ctx.clearRect(0,0,canvas.width,canvas.height);

    const sx = Math.floor(state.camera.x / TILE);
    const sy = Math.floor(state.camera.y / TILE);
    const ex = Math.min(MAP_W, sx + VIEW_W + 2);
    const ey = Math.min(MAP_H, sy + VIEW_H + 2);

    for (let y=sy;y<ey;y++) {
      for (let x=sx;x<ex;x++) {
        drawTile(map[y][x], x*TILE - state.camera.x, y*TILE - state.camera.y, x, y);
      }
    }

    // terminals
    for (const t of terminals) {
      const px = t.x*TILE - state.camera.x;
      const py = t.y*TILE - state.camera.y;
      ctx.fillStyle = '#111a28';
      ctx.fillRect(px+6, py+4, 20, 22);
      ctx.fillStyle = t.activated ? '#48f2ff' : '#5b6f8f';
      ctx.fillRect(px+9, py+7, 14, 10);
      ctx.fillStyle = '#1d2a3d';
      ctx.fillRect(px+10, py+20, 12, 4);
      if (t.activated) {
        ctx.fillStyle = 'rgba(72,242,255,0.15)';
        ctx.fillRect(px+2, py+2, 28, 28);
      }
      // label when close
      const d = Math.hypot((player.x+8)-(t.x*TILE+16), (player.y+8)-(t.y*TILE+16));
      if (d < 40) {
        drawLabel(px+16, py-4, 'E терминал', '#9ff7ff');
      }
    }

    // items
    for (const it of items) {
      const px = it.x - state.camera.x;
      const py = it.y - state.camera.y + Math.sin(now()/220 + it.bob) * 2;
      if (it.type === 'credits') {
        ctx.fillStyle = '#1a2232'; ctx.fillRect(px+1,py+2,12,10);
        ctx.fillStyle = '#ffc857'; ctx.fillRect(px+3,py+4,8,6);
        ctx.fillStyle = '#7a5a18'; ctx.fillText('$', px+5, py+10);
      } else if (it.type === 'stim') {
        ctx.fillStyle = '#2a121a'; ctx.fillRect(px+3,py+1,8,12);
        ctx.fillStyle = '#ff5f7a'; ctx.fillRect(px+4,py+2,6,10);
        ctx.fillStyle = '#ffd8de'; ctx.fillRect(px+6,py+4,2,6);
        ctx.fillRect(px+4,py+6,6,2);
      } else if (it.type === 'shard') {
        ctx.fillStyle = '#4df2ff';
        ctx.fillRect(px+6,py+1,2,12); ctx.fillRect(px+3,py+5,8,4); ctx.fillRect(px+5,py+3,4,8);
      } else if (it.type === 'weapon') {
        ctx.fillStyle = '#1a1f2e'; ctx.fillRect(px,py,14,14);
        ctx.strokeStyle = '#7a8fb8'; ctx.strokeRect(px+0.5,py+0.5,13,13);
        ctx.fillStyle = (WEAPONS[it.weaponId]||{}).color || '#ddd';
        ctx.fillRect(px+3,py+8,8,2);
        ctx.fillRect(px+9,py+4,2,5);
      }
      const d = Math.hypot((player.x+8)-(it.x+7), (player.y+8)-(it.y+7));
      if (d < 30) drawLabel(px+7, py-4, itemLabel(it), '#ffe7a0');
    }

    // enemies
    for (const e of enemies) {
      if (!e.alive) continue;
      drawEnemy(e);
    }

    // player
    drawPlayer();

    // projectiles
    for (const p of projectiles) {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - state.camera.x - 2, p.y - state.camera.y - 2, 4, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect(p.x - state.camera.x - 1, p.y - state.camera.y - 1, 2, 2);
    }

    // particles
    for (const p of particles) {
      const a = clamp(p.life / p.max, 0, 1);
      if (p.type === 'slash') {
        ctx.save();
        ctx.globalAlpha = a * 0.8;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x-state.camera.x, p.y-state.camera.y, p.range*0.8, p.ang - 0.5, p.ang + 0.5);
        ctx.stroke();
        ctx.restore();
      } else if (p.type === 'spark') {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x-state.camera.x, p.y-state.camera.y, 2, 2);
        ctx.globalAlpha = 1;
      } else if (p.type === 'text') {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.text, p.x-state.camera.x, p.y-state.camera.y);
        ctx.globalAlpha = 1;
      } else if (p.type === 'trail') {
        ctx.globalAlpha = a * 0.4;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x-state.camera.x-6, p.y-state.camera.y-6, 12, 12);
        ctx.globalAlpha = 1;
      }
    }

    // vignette / aim line subtle
    drawCrosshair();

    // top-left tip
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(6, 6, 240, 16);
    ctx.fillStyle = '#9ad8ff';
    ctx.font = '10px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('Найди оружие, активируй терминалы, победи боссов', 10, 17);

    // boss bar
    const boss = enemies.find(e => e.boss && e.alive && Math.hypot((e.x-player.x),(e.y-player.y)) < 320);
    if (boss) {
      const w = 360, h = 12;
      const x = (canvas.width-w)/2, y = canvas.height - 28;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x-2,y-14,w+4,h+18);
      ctx.fillStyle = '#ffb3d8'; ctx.font = 'bold 10px monospace'; ctx.textAlign = 'center';
      ctx.fillText(boss.name.toUpperCase(), canvas.width/2, y-3);
      ctx.fillStyle = '#2a111a'; ctx.fillRect(x,y,w,h);
      ctx.fillStyle = '#ff4f8a'; ctx.fillRect(x,y,w*(boss.hp/boss.maxHp),h);
      ctx.strokeStyle = '#ff9ac0'; ctx.strokeRect(x,y,w,h);
    }
  }

  function itemLabel(it) {
    if (it.type === 'credits') return 'E кредиты';
    if (it.type === 'stim') return 'E стимпак';
    if (it.type === 'shard') return 'E осколок';
    if (it.type === 'weapon') return 'E ' + ((WEAPONS[it.weaponId]||{}).name || 'оружие');
    return 'E';
  }

  function drawLabel(x,y,text,color) {
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    const w = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - w/2 - 3, y - 8, w + 6, 10);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawTile(t, px, py, tx, ty) {
    // base
    let base = '#171d2a';
    if (t === T.ALLEY) base = '#1a2130';
    if (t === T.NEON) base = '#162235';
    if (t === T.METAL) base = '#1c2430';
    if (t === T.HAZARD) base = '#2a1f1a';
    if (t === T.ACID) base = '#16241a';
    if (t === T.TERMINAL) base = '#152033';
    ctx.fillStyle = base;
    ctx.fillRect(px,py,TILE,TILE);

    // grid lines
    ctx.strokeStyle = 'rgba(80,120,170,0.08)';
    ctx.strokeRect(px+0.5,py+0.5,TILE-1,TILE-1);

    if (t === T.WALL) {
      ctx.fillStyle = '#2b3448';
      ctx.fillRect(px,py,TILE,TILE);
      ctx.fillStyle = '#3a4660';
      ctx.fillRect(px+2,py+2,TILE-4,TILE-4);
      ctx.fillStyle = '#1d2434';
      ctx.fillRect(px+3,py+20, TILE-6, 4);
      // neon strip
      if ((tx+ty) % 4 === 0) {
        ctx.fillStyle = 'rgba(255,79,216,0.7)';
        ctx.fillRect(px+4, py+6, TILE-8, 2);
      } else if ((tx+ty) % 4 === 2) {
        ctx.fillStyle = 'rgba(72,242,255,0.6)';
        ctx.fillRect(px+4, py+10, TILE-8, 2);
      }
      return;
    }

    // floor details
    if ((tx*7 + ty*13) % 11 === 0) {
      ctx.fillStyle = 'rgba(120,160,220,0.08)';
      ctx.fillRect(px+10, py+10, 2, 2);
    }
    if (t === T.NEON) {
      ctx.fillStyle = 'rgba(72,242,255,0.10)';
      ctx.fillRect(px+2,py+14,TILE-4,2);
      if ((tx+ty)%2===0) { ctx.fillStyle = 'rgba(255,79,216,0.10)'; ctx.fillRect(px+14,py+2,2,TILE-4); }
    }
    if (t === T.ALLEY) {
      ctx.fillStyle = 'rgba(255,200,87,0.05)';
      ctx.fillRect(px+4,py+4,2,2);
    }
    if (t === T.METAL) {
      ctx.fillStyle = 'rgba(160,190,230,0.08)';
      ctx.fillRect(px+4,py+4,TILE-8,1);
      ctx.fillRect(px+4,py+16,TILE-8,1);
      ctx.fillRect(px+4,py+27,TILE-8,1);
    }
    if (t === T.HAZARD) {
      ctx.fillStyle = 'rgba(255,120,80,0.2)';
      ctx.fillRect(px,py,TILE,TILE);
      ctx.fillStyle = 'rgba(255,180,80,0.35)';
      for (let i=-TILE;i<TILE*2;i+=8) { ctx.fillRect(px+i, py, 4, TILE); }
      ctx.fillStyle = '#2a1f1a';
      ctx.globalAlpha = 0.35;
      for (let i=-TILE;i<TILE*2;i+=8) { ctx.fillRect(px+i+4, py, 4, TILE); }
      ctx.globalAlpha = 1;
    }
    if (t === T.ACID) {
      ctx.fillStyle = '#1c3a28';
      ctx.fillRect(px+1,py+1,TILE-2,TILE-2);
      ctx.fillStyle = 'rgba(120,255,120,0.25)';
      ctx.fillRect(px+3,py+3,TILE-6,TILE-6);
      ctx.fillStyle = 'rgba(170,255,120,0.35)';
      const s = Math.sin(now()/300 + tx*0.7 + ty)*2;
      ctx.fillRect(px+6+s, py+8, 6, 2);
      ctx.fillRect(px+16-s, py+18, 6, 2);
    }
    if (t === T.TERMINAL) {
      ctx.fillStyle = 'rgba(72,242,255,0.08)';
      ctx.fillRect(px+1,py+1,TILE-2,TILE-2);
    }
  }

  function drawPlayer() {
    const px = player.x - state.camera.x;
    const py = player.y - state.camera.y;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(px+2, py+13, 12, 4);

    const blink = player.invuln > 0 && Math.floor(now()/60)%2===0;
    if (!blink) {
      // body
      ctx.fillStyle = '#2f4f7a';
      ctx.fillRect(px+3, py+5, 10, 9);
      // legs
      ctx.fillStyle = '#24344f';
      ctx.fillRect(px+3, py+13, 4, 3);
      ctx.fillRect(px+9, py+13, 4, 3);
      // head
      ctx.fillStyle = '#d9bfaa';
      ctx.fillRect(px+4, py+1, 8, 5);
      // visor
      ctx.fillStyle = '#48f2ff';
      ctx.fillRect(px+5, py+3, 6, 2);
      // backpack
      ctx.fillStyle = '#394b66';
      ctx.fillRect(px+2, py+6, 2, 5);
    }

    // weapon indicator
    const w = getWeapon();
    if (w) {
      ctx.strokeStyle = w.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px+8, py+8);
      ctx.lineTo(px+8 + Math.cos(player.dir)*12, py+8 + Math.sin(player.dir)*12);
      ctx.stroke();
    }

    // hp bar
    ctx.fillStyle = '#000'; ctx.fillRect(px-1, py-5, 18, 3);
    ctx.fillStyle = '#7dff9a'; ctx.fillRect(px-1, py-5, 18*(player.hp/player.maxHp), 3);
  }

  function drawEnemy(e) {
    const px = e.x - state.camera.x;
    const py = e.y - state.camera.y;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(px+2, py+e.h-2, e.w-4, 4);

    const hurt = e.hurt > 0 && Math.floor(now()/40)%2===0;
    let body = '#7a4a5e';
    let accent = '#ff6b8f';
    if (e.type === 'drone') { body = '#5a667a'; accent = '#ffb36b'; }
    if (e.type === 'brute') { body = '#6a5a72'; accent = '#ff7a6a'; }
    if (e.type === 'boss') { body = '#7a2f4a'; accent = '#ff4f8a'; }
    if (e.type === 'boss2') { body = '#4a3a6a'; accent = '#ff4fd8'; }
    if (hurt) body = '#ffffff';

    // body
    ctx.fillStyle = body;
    ctx.fillRect(px+2, py+3, e.w-4, e.h-4);

    // details
    ctx.fillStyle = accent;
    if (e.type === 'drone') {
      ctx.fillRect(px+4, py+6, e.w-8, 3);
      ctx.fillRect(px+e.w/2-1, py+2, 2, e.h-4);
    } else if (e.boss) {
      ctx.fillRect(px+4, py+4, e.w-8, 2);
      ctx.fillRect(px+4, py+e.h-6, e.w-8, 2);
      ctx.fillStyle = '#ffd0e2';
      ctx.fillRect(px+6, py+7, 3, 3);
      ctx.fillRect(px+e.w-9, py+7, 3, 3);
    } else {
      ctx.fillRect(px+5, py+5, e.w-10, 2);
    }

    // weapon/eye
    ctx.fillStyle = '#111';
    if (e.type === 'drone') { ctx.fillStyle = '#ffe08a'; ctx.fillRect(px+e.w/2-2, py+e.h/2-1, 4, 2); }
    else { ctx.fillRect(px+5, py+6, 2, 2); ctx.fillRect(px+e.w-7, py+6, 2, 2); }

    // hp
    ctx.fillStyle = '#000'; ctx.fillRect(px, py-4, e.w, 3);
    ctx.fillStyle = e.boss ? '#ff4f8a' : '#a6ff7a';
    ctx.fillRect(px, py-4, e.w * clamp(e.hp/e.maxHp,0,1), 3);
  }

  function drawCrosshair() {
    const x = mouse.x, y = mouse.y;
    ctx.strokeStyle = 'rgba(72,242,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x-6,y); ctx.lineTo(x-2,y);
    ctx.moveTo(x+2,y); ctx.lineTo(x+6,y);
    ctx.moveTo(x,y-6); ctx.lineTo(x,y-2);
    ctx.moveTo(x,y+2); ctx.lineTo(x,y+6);
    ctx.stroke();
  }

  // ---------------- WORLD SETUP / LOOP ----------------
  function resetWorld(full=true) {
    makeMap();
    items.length = 0;
    projectiles.length = 0;
    particles.length = 0;
    setupEnemies();
    state.gameOver = false;
    state.victory = false;
    state.wardenDead = false;
    state.overseerDead = false;

    // starting loot
    spawnItem(7*TILE, 8*TILE, 'weapon', 'pipe');
    spawnItem(12*TILE, 7*TILE, 'weapon', 'pistol');
    spawnItem(26*TILE, 16*TILE, 'stim');
    spawnItem(33*TILE, 18*TILE, 'weapon', 'blade');
    spawnItem(9*TILE, 27*TILE, 'stim');
    spawnItem(36*TILE, 32*TILE, 'weapon', 'smg');
    spawnItem(41*TILE, 24*TILE, 'shard');
    spawnItem(24*TILE, 10*TILE, 'credits');
    spawnItem(15*TILE, 19*TILE, 'credits');

    // hidden/extra loot
    spawnItem(46*TILE, 6*TILE, 'weapon', 'rifle');
    spawnItem(18*TILE, 34*TILE, 'stim');

    if (full) {
      player.x = 5*TILE + 8; player.y = 7*TILE + 8;
      player.hp = player.maxHp = 100;
      player.st = player.maxSt = 100;
      player.lvl = 1; player.xp = 0; player.xpNext = 40;
      player.credits = 0; player.stims = 1; player.shards = 0;
      player.inv = [];
      player.weaponId = null;
      player.attackCd = 0; player.dashCd = 0; player.dashTime = 0; player.invuln = 0;
      state.lastSaveTerminal = {x:5,y:7};
      // give starter weapon in inventory for fairness
      const starter = makeWeapon('pipe');
      player.inv.push(starter);
      player.weaponId = starter.uid;
    }
  }

  function start() {
    resetWorld(true);
    updateHUD();
    log('Подключение к району выполнено.', 'good');
    log('Найди лучшее оружие и активируй терминалы.', '');
    log('Цель: уничтожить Стража Арены и Оверзира MK-III.', 'loot');

    showOverlay(
      'CYBER SOULS',
      'Неоновый район захвачен корпорацией.\n\nТвоя задача:\n• Исследуй сектор и собирай оружие\n• Активируй терминалы (точки сохранения/отдыха)\n• Победи двух боссов\n\nСовет: следи за энергией (EN), уклоняйся рывком и не дерись сразу с толпой.',
      'Войти в район',
      () => { log('Удачи, беглец.', 'good'); }
    );

    requestAnimationFrame(loop);
  }

  let last = performance.now();
  function loop(ts) {
    const dt = Math.min(50, ts - last);
    last = ts;

    const modalOpen = state.pausedForModal;
    const overlayOpen = !document.getElementById('overlay').classList.contains('hidden');

    if (!modalOpen && !overlayOpen) {
      updatePlayer(dt);
      updateEnemies(dt);
      updateProjectiles(dt);
      state.time += dt;
    } else {
      // still allow closing inventory with key handled by keydown event
      mouse.worldX = state.camera.x + mouse.x;
      mouse.worldY = state.camera.y + mouse.y;
    }

    draw();
    // HUD refresh at low cost
    if ((state.time|0) % 2 === 0) updateHUD();
    requestAnimationFrame(loop);
  }

  // expose for debug
  window.cyberSouls = { state, player, enemies, items };

  start();
})();
