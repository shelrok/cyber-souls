'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const RedisKV = require('./redis-client');

const PORT = process.env.PORT || 8080;
const REDIS_URL = process.env.REDIS_URL || '';
const redis = REDIS_URL ? new RedisKV(REDIS_URL) : null;
const TICK_HZ = 20;
const SNAPSHOT_HZ = 10;
const TILE = 32;
const MAP_W = 60;
const MAP_H = 42;
const MAX_PLAYERS = 4;
const WORLD_W = MAP_W * TILE;
const WORLD_H = MAP_H * TILE;
const PLAYER_SPEED = 120;
const DASH_SPEED = 330;
const DASH_TIME = 160;
const DASH_COOLDOWN = 750;
const ATTACK_ANIM_MELEE = 240;
const ATTACK_ANIM_RANGED = 150;

// Room-wide narrative state. Kept on the server so co-op players see the same story.
const BOSS_STORY = {
  warden: {
    title: 'СТРАЖ АРЕНЫ',
    quote: '«Песок помнит каждого, кто не вернулся с арены».',
    core: 'Ядро Арены',
    defeat: 'Ядро Арены вырвано из корпуса Стража. Южный сектор обесточен.',
  },
  overseer: {
    title: 'ОВЕРЗИР MK-III',
    quote: '«Район — это актив. Жители — это расходники».',
    core: 'Корп-ядро',
    defeat: 'Оверзир падает с крыши. Корп-ядро транслирует украденные воспоминания района.',
  },
  phantom: {
    title: 'ФАНТОМ-СЕТКА',
    quote: '«Я не умирала. Я просто стала резервной копией».',
    core: 'Ядро Сети',
    defeat: 'Фантом рассыпается на глитчи. Последнее ядро свободно.',
  },
};

const TERMINAL_LORE = {
  t1: 'Терминал «Убежище»: «Бегуны! Корпор закрыл район. Три Стража держат ядра питания. Без них отсюда не выйти».',
  t2: 'Терминал «Рынок»: «Они переписывают души на сервера. Если увидишь свой силуэт без тебя — беги».',
  t3: 'Терминал «Арена»: «Страж Арены не спит уже двенадцать лет. Его топор питается страхом зрителей».',
  t4: 'Терминал «Крыша»: «Оверзир слушает только Корпор. Сними его — и дождь в районе впервые станет чистым».',
};

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));
app.get('/healthz', (_req, res) => res.status(200).json({ ok: true, rooms: rooms.size, redis: !!(redis && redis.ready), ts: Date.now() }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

/** @type {Map<string, any>} */
const rooms = new Map();

function now() { return Date.now(); }
function clamp(v,a,b){ return Math.max(a, Math.min(b,v)); }
function rand(a,b){ return Math.random()*(b-a)+a; }
function irand(a,b){ return Math.floor(rand(a,b+1)); }
function uid(){ return Math.random().toString(36).slice(2,10); }
function dist(a,b){ return Math.hypot(a.x-b.x,a.y-b.y); }
function choice(arr){ return arr[Math.floor(Math.random()*arr.length)]; }
function cleanName(s){
  s = String(s||'').replace(/[^\p{L}\p{N}_\- ]/gu,'').trim().slice(0,16);
  return s || 'Runner';
}
function roomCode(raw){
  const s = String(raw||'').toLowerCase().replace(/[^a-z0-9_-]/g,'').slice(0,16);
  return s || 'lobby';
}

const WEAPONS = {
  pipe:      { id:'pipe', name:'Труба', type:'melee', dmg:10, range:28, arc:1.0, cd:520, stamina:10, rarity:'common' },
  blade:     { id:'blade', name:'Неон-клинок', type:'melee', dmg:14, range:32, arc:1.0, cd:420, stamina:14, rarity:'common' },
  katana:    { id:'katana', name:'Арк-катана', type:'melee', dmg:22, range:38, arc:0.95, cd:560, stamina:20, rarity:'rare' },
  hammer:    { id:'hammer', name:'Шок-молот', type:'melee', dmg:30, range:30, arc:1.15, cd:780, stamina:28, rarity:'rare' },
  pistol:    { id:'pistol', name:'Пульс-пистолет', type:'ranged', dmg:12, range:240, cd:360, stamina:8, rarity:'common', projSpeed:340 },
  smg:       { id:'smg', name:'SMG "Шершень"', type:'ranged', dmg:9, range:200, cd:170, stamina:6, rarity:'common', projSpeed:360 },
  rifle:     { id:'rifle', name:'Рельс-карабин', type:'ranged', dmg:24, range:320, cd:620, stamina:16, rarity:'rare', projSpeed:420 },
  railgun:   { id:'railgun', name:'РЕЛЬСОТРОН MK-II', type:'ranged', dmg:68, range:620, cd:900, stamina:32, rarity:'boss', pierce:2, projectile:'rail' },
  wardenAxe: { id:'wardenAxe', name:'Топор Стража', type:'melee', dmg:34, range:40, arc:1.1, cd:700, stamina:24, rarity:'boss' },
  overseerBlade:{ id:'overseerBlade', name:'Клинок Оверзира', type:'melee', dmg:36, range:42, arc:1.0, cd:520, stamina:22, rarity:'boss' },
  phantomDaggers:{ id:'phantomDaggers', name:'Фантомные клинки', type:'melee', dmg:20, range:30, arc:1.3, cd:300, stamina:12, rarity:'boss' },
};
const ARMORS = {
  jacket:   { id:'jacket', name:'Кожаная куртка', def:2, rarity:'common' },
  guard:    { id:'guard', name:'Охранный бронежилет', def:5, rarity:'rare' },
  corp:     { id:'corp', name:'Корп-броня', def:8, rarity:'rare' },
};
const IMPLANTS = {
  reflex: { id:'reflex', name:'Имплант рефлексов', effect:'stamina', value:15, rarity:'rare' },
  vital:  { id:'vital', name:'Витальный имплант', effect:'hp', value:20, rarity:'rare' },
};

function cloneWeapon(id){ const b=WEAPONS[id]; return b ? { uid:uid(), kind:'weapon', ...b } : null; }
function cloneArmor(id){ const b=ARMORS[id]; return b ? { uid:uid(), kind:'armor', ...b } : null; }
function cloneImplant(id){ const b=IMPLANTS[id]; return b ? { uid:uid(), kind:'implant', ...b } : null; }

function makeMap() {
  const T = { FLOOR:0, WALL:1, NEON:2, HAZARD:3, ALLEY:4, METAL:5, ACID:6, TERMINAL:7 };
  const map = Array.from({length: MAP_H}, () => Array(MAP_W).fill(T.FLOOR));
  for (let y=0;y<MAP_H;y++) for (let x=0;x<MAP_W;x++) if (x===0||y===0||x===MAP_W-1||y===MAP_H-1) map[y][x]=T.WALL;
  const blocks = [
    [2,2,10,7],[14,2,10,5],[27,2,9,7],[39,2,10,6],[51,2,7,6],
    [2,12,7,8],[11,12,7,5],[20,10,8,10],[30,12,8,6],[40,10,7,8],[49,11,9,8],
    [2,23,9,6],[13,22,8,8],[23,22,10,7],[35,22,6,9],[43,22,8,7],[53,21,5,9],
    [2,32,9,8],[13,32,10,8],[25,32,9,8],[36,33,8,7],[46,31,12,9]
  ];
  for (const [bx,by,bw,bh] of blocks) for (let y=by;y<by+bh;y++) for (let x=bx;x<bx+bw;x++) if (map[y] && map[y][x]!==undefined) map[y][x]=T.WALL;
  const carve=(x,y,w,h,t=T.FLOOR)=>{ for(let yy=y;yy<y+h;yy++) for(let xx=x;xx<x+w;xx++) if(map[yy]&&map[yy][xx]!==undefined) map[yy][xx]=t; };
  // Hub / spawn
  carve(3,8,8,4,T.NEON); carve(6,6,2,10,T.NEON);
  carve(10,9,12,2,T.ALLEY); carve(21,9,4,8,T.ALLEY); carve(25,15,10,2,T.ALLEY);
  // west alleys
  carve(6,18,2,10,T.ALLEY); carve(7,27,14,2,T.ALLEY); carve(16,18,2,10,T.ALLEY);
  // center market
  carve(24,18,12,2,T.ALLEY); carve(30,13,2,6,T.ALLEY); carve(36,18,6,2,T.ALLEY);
  carve(41,18,2,8,T.ALLEY); carve(35,26,10,2,T.ALLEY);
  // east / boss corridors
  carve(44,14,10,2,T.ALLEY); carve(53,15,2,10,T.ALLEY); carve(45,25,9,2,T.ALLEY);
  carve(52,8,2,8,T.ALLEY);
  // south arena
  carve(14,34,10,5,T.METAL); carve(24,35,2,4,T.ALLEY); carve(28,36,8,2,T.ALLEY);
  // north boss arena
  carve(40,3,9,6,T.METAL); carve(44,9,2,4,T.METAL);
  // phantom room: west door must cut through the whole outer wall,
  // otherwise the boss sits in a sealed box and cannot be reached.
  carve(49,33,8,6,T.METAL); carve(46,35,4,2,T.ALLEY); carve(49,30,2,3,T.ALLEY);
  // hazards
  carve(31,24,3,2,T.ACID); carve(18,14,2,2,T.HAZARD); carve(45,28,2,2,T.HAZARD); carve(38,36,2,2,T.ACID);
  // doors/openings
  const doors=[[6,12],[20,10],[31,12],[41,10],[50,11],[6,23],[16,22],[27,22],[38,22],[46,22],[54,21],[6,32],[17,32],[29,32],[39,33],[49,31],[28,2],[44,2],[52,2]];
  for (const [x,y] of doors) if (map[y]&&map[y][x]!==undefined) map[y][x]=T.ALLEY;
  // terminal pads
  for (const [x,y] of [[5,8],[29,16],[18,36],[44,5]]) { if(map[y]) map[y][x]=T.TERMINAL; }
  return { map, T };
}

function isSolid(map, tx,ty){
  if (tx<0||ty<0||tx>=MAP_W||ty>=MAP_H) return true;
  return map[ty][tx] === 1; // WALL
}
function isHazardTile(map, tx,ty){
  if (tx<0||ty<0||tx>=MAP_W||ty>=MAP_H) return false;
  const t = map[ty][tx];
  return t === 3 || t === 6; // HAZARD / ACID
}

function createPlayer(name, spawn) {
  return {
    id: uid(),
    name: cleanName(name),
    x: spawn.x, y: spawn.y, w:16, h:16,
    dir: 0,
    hp: 100, maxHp: 100,
    st: 100, maxSt: 100,
    lvl: 1, xp: 0, xpNext: 50,
    credits: 0,
    stims: 1,
    shards: 0,
    str: 0, dex: 0,
    inv: [cloneWeapon('pipe')],
    weaponUid: null,
    armor: null,
    implant: null,
    shield: false,
    attackCd: 0,
    dashCd: 0,
    dashTime: 0,
    dashVx: 0, dashVy: 0,
    rollDir: 0,
    attackAnim: 0,
    attackDur: 0,
    attackKind: null,
    attackDir: 0,
    vx: 0, vy: 0,
    invuln: 0,
    dead: false,
    blood: null, // {x,y,credits}
    spawn: { ...spawn },
    input: {
      up:false, down:false, left:false, right:false,
      mx:0, my:0,
      aimX:spawn.x, aimY:spawn.y,
      dash:false, attack:false, block:false,
    },
    lastSeen: now(),
    score: { kills:0, bossKills:0, deaths:0 },
  };
}

function getWeapon(p){ return p.inv.find(w => w.uid === p.weaponUid) || p.inv.find(w => w.kind==='weapon') || null; }
function ensureWeapon(p){ if (!getWeapon(p) && p.inv.length) { const w=p.inv.find(i=>i.kind==='weapon'); if(w) p.weaponUid=w.uid; } if (getWeapon(p)) p.weaponUid = getWeapon(p).uid; }
function totalDef(p){ return (p.armor?.def||0) + (p.lvl>1 ? Math.floor((p.lvl-1)*0.3) : 0); }
function maxHpFor(p){ return 100 + (p.lvl-1)*10 + (p.str*6) + (p.implant?.effect==='hp'?p.implant.value:0); }
function maxStFor(p){ return 100 + (p.lvl-1)*5 + (p.dex*4) + (p.implant?.effect==='stamina'?p.implant.value:0); }

function createRoom(code){
  const { map } = makeMap();
  const room = {
    code,
    map,
    createdAt: now(),
    lastActive: now(),
    players: new Map(), // id -> player
    sockets: new Map(), // id -> ws
    enemies: [],
    items: [],
    projectiles: [],
    effects: [],
    chests: [],
    ghosts: [],
    terminals: [
      { id:'t1', x:5, y:8, name:'Терминал: Убежище', active:true },
      { id:'t2', x:29, y:16, name:'Терминал: Рынок', active:false },
      { id:'t3', x:18, y:36, name:'Терминал: Арена', active:false },
      { id:'t4', x:44, y:5, name:'Терминал: Крыша', active:false },
    ],
    chat: [],
    tick: 0,
    story: {
      version: 1,
      total: 3,
      cores: 0,
      defeated: [],
      ending: false,
      startedAt: now(),
    },
  };
  seedRoom(room);
  return room;
}

// ---------- Redis room persistence ----------
function serializeRoom(room){
  return JSON.stringify({
    v: 1,
    savedAt: now(),
    enemies: room.enemies,
    items: room.items,
    chests: room.chests,
    terminals: room.terminals,
    ghosts: room.ghosts,
    chat: room.chat.slice(-20),
    story: room.story,
  });
}

async function saveRoom(room){
  if (!redis || !redis.ready) return;
  try {
    await redis.set(`cs:room:${room.code}`, serializeRoom(room));
    await redis.sadd('cs:rooms', room.code);
  } catch (err) {
    console.warn('redis save failed:', err.message);
  }
}

async function restoreRooms(){
  if (!redis) return;
  const codes = await redis.smembers('cs:rooms');
  for (const code of codes || []) {
    try {
      const raw = await redis.get(`cs:room:${code}`);
      if (!raw) continue;
      const data = JSON.parse(raw);
      const room = createRoom(code);
      if (Array.isArray(data.enemies)) room.enemies = data.enemies;
      if (Array.isArray(data.items)) room.items = data.items;
      if (Array.isArray(data.chests)) room.chests = data.chests;
      if (Array.isArray(data.terminals)) room.terminals = data.terminals;
      if (Array.isArray(data.ghosts)) room.ghosts = data.ghosts;
      if (Array.isArray(data.chat)) room.chat = data.chat;
      if (data.story && typeof data.story === 'object') {
        const defeated = Array.isArray(data.story.defeated) ? data.story.defeated : [];
        const cores = clamp(Math.max(Number(data.story.cores) || 0, defeated.length), 0, 3);
        room.story = {
          ...room.story,
          ...data.story,
          defeated,
          cores,
          ending: !!data.story.ending || cores >= room.story.total,
        };
      }
      room.players = new Map();
      room.sockets = new Map();
      room.lastActive = now();
      rooms.set(code, room);
      console.log(`Redis: restored room ${code}`);
    } catch (err) {
      console.warn(`redis restore failed for ${code}:`, err.message);
    }
  }
}

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.players.size > 0) saveRoom(room);
  }
}, 5000).unref();

function makeEnemy(def){
  return {
    ...def,
    uid: uid(),
    spawnX:def.x, spawnY:def.y,
    alive:true,
    hp:def.maxHp,
    attackCd: rand(200,800),
    hurt:0,
    alert:0,
    wanderT: rand(300,1200),
    dir: rand(0,Math.PI*2),
    strafe: Math.random()<0.5?-1:1,
    phase:1,
    telegraph:0,
    telegraphType:null,
    telegraphAngle:0,
  };
}

function seedRoom(room){
  room.enemies = [
    makeEnemy({id:'p1',name:'Уличный панк',type:'punk',x:12*TILE,y:10*TILE,w:16,h:16,maxHp:36,dmg:8,speed:58,range:20,xp:16,credits:7,aggro:170}),
    makeEnemy({id:'p2',name:'Уличный панк',type:'punk',x:23*TILE,y:10*TILE,w:16,h:16,maxHp:36,dmg:8,speed:58,range:20,xp:16,credits:7,aggro:170}),
    makeEnemy({id:'p3',name:'Уличный панк',type:'punk',x:22*TILE,y:20*TILE,w:16,h:16,maxHp:40,dmg:9,speed:60,range:20,xp:18,credits:8,aggro:170}),
    makeEnemy({id:'d1',name:'Дрон-охранник',type:'drone',x:32*TILE,y:9*TILE,w:16,h:16,maxHp:30,dmg:10,speed:48,range:180,xp:20,credits:9,aggro:240,ranged:true}),
    makeEnemy({id:'d2',name:'Дрон-охранник',type:'drone',x:47*TILE,y:15*TILE,w:16,h:16,maxHp:32,dmg:10,speed:50,range:190,xp:22,credits:10,aggro:250,ranged:true}),
    makeEnemy({id:'d3',name:'Дрон-охранник',type:'drone',x:13*TILE,y:28*TILE,w:16,h:16,maxHp:32,dmg:10,speed:50,range:190,xp:22,credits:10,aggro:240,ranged:true}),
    makeEnemy({id:'b1',name:'Кибер-громила',type:'brute',x:9*TILE,y:27*TILE,w:18,h:18,maxHp:80,dmg:17,speed:42,range:24,xp:36,credits:15,aggro:170}),
    makeEnemy({id:'b2',name:'Кибер-громила',type:'brute',x:35*TILE,y:27*TILE,w:18,h:18,maxHp:85,dmg:18,speed:42,range:24,xp:38,credits:16,aggro:170}),
    makeEnemy({id:'s1',name:'Снайпер Корп',type:'sniper',x:52*TILE,y:13*TILE,w:16,h:16,maxHp:38,dmg:18,speed:40,range:320,xp:30,credits:14,aggro:340,ranged:true,sniper:true}),
    makeEnemy({id:'s2',name:'Снайпер Корп',type:'sniper',x:41*TILE,y:24*TILE,w:16,h:16,maxHp:38,dmg:18,speed:40,range:320,xp:30,credits:14,aggro:340,ranged:true,sniper:true}),
    // bosses
    makeEnemy({id:'warden',name:'Страж Арены',type:'boss',boss:true,x:18*TILE,y:35*TILE,w:24,h:24,maxHp:320,dmg:22,speed:54,range:30,xp:160,credits:90,aggro:320,dropWeapon:'wardenAxe'}),
    makeEnemy({id:'overseer',name:'Оверзир MK-III',type:'boss2',boss:true,x:44*TILE,y:5*TILE,w:24,h:24,maxHp:360,dmg:20,speed:48,range:220,xp:200,credits:120,aggro:360,ranged:true,dropWeapon:'overseerBlade'}),
    makeEnemy({id:'phantom',name:'Фантом-Сетка',type:'boss3',boss:true,x:53*TILE,y:35*TILE,w:22,h:22,maxHp:280,dmg:18,speed:72,range:26,xp:180,credits:110,aggro:300,dropWeapon:'phantomDaggers'}),
  ];
  room.items = [];
  const dropWeapon=(x,y,id)=>{ const w=cloneWeapon(id); if(w) room.items.push({uid:uid(),x,y,w:14,h:14,kind:'weapon',...w}); };
  const dropArmor=(x,y,id)=>{ const a=cloneArmor(id); if(a) room.items.push({uid:uid(),x,y,w:14,h:14,kind:'armor',...a}); };
  const dropImplant=(x,y,id)=>{ const i=cloneImplant(id); if(i) room.items.push({uid:uid(),x,y,w:14,h:14,kind:'implant',...i}); };
  const dropStim=(x,y)=>room.items.push({uid:uid(),x,y,w:14,h:14,kind:'stim',id:'stim',name:'Стимпак',count:1,rarity:'common'});
  const dropCredits=(x,y,amt=irand(8,18))=>room.items.push({uid:uid(),x,y,w:14,h:14,kind:'credits',id:'credits',name:'Кредиты',amount:amt,rarity:'common'});
  dropWeapon(7*TILE,9*TILE,'pistol');
  dropStim(25*TILE,16*TILE);
  dropWeapon(33*TILE,18*TILE,'blade');
  dropStim(10*TILE,27*TILE);
  dropWeapon(35*TILE,34*TILE,'smg');
  dropArmor(41*TILE,24*TILE,'guard');
  dropCredits(15*TILE,20*TILE);
  dropCredits(24*TILE,10*TILE);
  dropWeapon(48*TILE,14*TILE,'rifle');
  dropStim(20*TILE,37*TILE);
  dropImplant(46*TILE,7*TILE,'reflex');
  dropArmor(52*TILE,34*TILE,'jacket');
  dropStim(33*TILE,26*TILE);
  dropCredits(28*TILE,30*TILE);
  dropWeapon(5*TILE,20*TILE,'katana');
  // chests
  room.chests = [
    {uid:uid(),x:26*TILE+8,y:9*TILE+8,w:16,h:16,opened:false,loot:{kind:'armor',...cloneArmor('corp')}},
    {uid:uid(),x:6*TILE+8,y:32*TILE+8,w:16,h:16,opened:false,loot:{kind:'weapon',...cloneWeapon('hammer')}},
    {uid:uid(),x:54*TILE+8,y:36*TILE+8,w:16,h:16,opened:false,loot:{kind:'implant',...cloneImplant('vital')}},
  ];
}

function getRoom(code){ const c = roomCode(code); if(!rooms.has(c)) rooms.set(c, createRoom(c)); return rooms.get(c); }
function roomSpawn(room){ const t = room.terminals.find(x=>x.active) || room.terminals[0]; return {x:t.x*TILE+8, y:t.y*TILE+8}; }

function broadcast(room, msg){
  const data = JSON.stringify(msg);
  for (const [pid, ws] of room.sockets) {
    if (ws.readyState === 1) ws.send(data);
  }
}
function send(ws, msg){ if (ws.readyState===1) ws.send(JSON.stringify(msg)); }

function sys(room, text){
  room.chat.push({type:'sys', text, t: now()});
  if (room.chat.length > 60) room.chat.shift();
}
function pushEffect(room, kind, data){ room.effects.push({kind, ...data, t: now()}); if(room.effects.length>120) room.effects.shift(); }

function canOccupy(room, x,y,w,h){
  const pts=[[x,y],[x+w-1,y],[x,y+h-1],[x+w-1,y+h-1],[x+w/2,y],[x+w/2,y+h-1],[x,y+h/2],[x+w-1,y+h/2]];
  for (const [px,py] of pts){ const tx=Math.floor(px/TILE), ty=Math.floor(py/TILE); if (isSolid(room.map,tx,ty)) return false; }
  return true;
}
function moveEntity(room, ent, dx,dy){
  let nx = ent.x + dx, ny = ent.y + dy;
  if (canOccupy(room,nx,ent.y,ent.w,ent.h)) ent.x = nx;
  if (canOccupy(room,ent.x,ny,ent.w,ent.h)) ent.y = ny;
  ent.x = clamp(ent.x, 2, WORLD_W-ent.w-2); ent.y = clamp(ent.y,2,WORLD_H-ent.h-2);
}
function hasLOS(room,x1,y1,x2,y2){
  const dx=x2-x1, dy=y2-y1; const d=Math.hypot(dx,dy); const steps=Math.ceil(d/8);
  for(let i=1;i<steps;i++){ const t=i/steps; const tx=Math.floor((x1+dx*t)/TILE); const ty=Math.floor((y1+dy*t)/TILE); if(isSolid(room.map,tx,ty)) return false; }
  return true;
}

function awardXp(p, amount){
  p.xp += amount;
  let leveled=false;
  while(p.xp >= p.xpNext){
    p.xp -= p.xpNext; p.lvl++; p.xpNext = Math.floor(p.xpNext*1.45 + 25); leveled=true;
  }
  if (leveled){ p.maxHp = maxHpFor(p); p.maxSt = maxStFor(p); p.hp = p.maxHp; p.st = p.maxSt; }
  return leveled;
}

function addItemToPlayer(p, item){
  // stack simples
  if (item.kind==='stim'){ p.stims += item.count||1; return {ok:true,msg:`Стимпак +${item.count||1}`}; }
  if (item.kind==='credits'){ p.credits += item.amount||0; return {ok:true,msg:`+${item.amount||0} кредитов`}; }
  // equipment
  if (item.kind==='weapon' && p.inv.some(i=>i.kind==='weapon' && i.id===item.id)) {
    p.credits += 25; return {ok:true,msg:`Дубликат ${item.name} разобран (+25)`};
  }
  p.inv.push(item);
  if (item.kind==='weapon' && !getWeapon(p)) p.weaponUid=item.uid;
  return {ok:true,msg:`Получено: ${item.name}`};
}

function makeLootFromEnemy(e){
  const drops=[];
  if (e.boss) {
    drops.push({kind:'weapon', ...cloneWeapon(e.dropWeapon)});
    drops.push({kind:'stim', count:1});
    drops.push({kind:'credits', amount: 40 + irand(0,30)});
    if (e.id==='phantom') drops.push({kind:'implant', ...cloneImplant('vital')});
    // Railgun: guaranteed from Overseer (its signature weapon), rare from Phantom.
    if (e.id === 'overseer') {
      drops.push({kind:'weapon', ...cloneWeapon('railgun')});
    } else if (e.id === 'phantom' && Math.random() < 0.35) {
      drops.push({kind:'weapon', ...cloneWeapon('railgun')});
    }
    return drops;
  }
  const r=Math.random();
  if (r<0.35) drops.push({kind:'credits', amount: irand(8,18)});
  else if (r<0.55) drops.push({kind:'stim', count:1});
  else if (r<0.72) {
    const wid = choice(['pipe','blade','pistol','smg','katana','hammer','rifle']);
    drops.push({kind:'weapon', ...cloneWeapon(wid)});
  } else if (r<0.85) drops.push({kind:'armor', ...cloneArmor(choice(['jacket','guard','corp']))});
  else drops.push({kind:'credits', amount: irand(10,22)});
  if (Math.random()<0.12) drops.push({kind:'credits', amount: irand(5,12)});
  return drops;
}

function spawnRoomItem(room, x,y, drop){
  const it = { uid:uid(), x: x+rand(-8,8), y:y+rand(-8,8), w:14,h:14, ...drop };
  if (!it.kind) it.kind = drop.type || 'credits';
  room.items.push(it);
}

function applyDamageToPlayer(room, p, dmg, source){
  if (!p || p.dead || p.invuln>0) return;
  let final = Math.max(1, dmg - totalDef(p));
  if (p.shield && p.st > 0) { final = Math.max(1, Math.floor(final*0.45)); p.st = Math.max(0, p.st - Math.floor(dmg*0.5)); }
  p.hp -= final;
  p.invuln = 300;
  pushEffect(room,'hit',{x:p.x+8,y:p.y+8,color:'#ff6b8a',text:`-${final}`});
  if (p.hp <= 0) {
    p.hp = 0; p.dead = true; p.score.deaths++;
    const lost = Math.floor(p.credits * 0.25);
    p.credits -= lost;
    p.blood = {x:p.x, y:p.y, credits: lost, owner:p.id, t: now(), name:p.name};
    sys(room, `${p.name} погиб (${source}). Потеряно ${lost} кредитов.`);
    pushEffect(room,'death',{x:p.x+8,y:p.y+8});
  }
}

function damageEnemy(room, sourcePlayer, e, dmg, knockAng=0){
  if (!e.alive) return;
  e.hp -= dmg;
  e.alert = 1;
  e.hurt = 120;
  if (knockAng) { e.x += Math.cos(knockAng)*6; e.y += Math.sin(knockAng)*6; }
  pushEffect(room,'hit',{x:e.x+e.w/2,y:e.y+e.h/2,color:'#ffd8a0',text:`-${dmg}`});
  if (e.hp <= 0){
    e.alive = false;
    for (const p of room.players.values()){
      if (p.dead) continue;
      // reward all nearby/active players to encourage coop
      const leveled = awardXp(p, e.boss ? Math.floor(e.xp/Math.max(1,room.players.size)) : (dist(p,e)<500 ? e.xp : Math.floor(e.xp*0.4)));
      p.credits += e.boss ? Math.floor((e.credits||0)/Math.max(1,room.players.size)) : (dist(p,e)<500 ? (e.credits||0) : 0);
      if (leveled) {
        pushEffect(room,'text',{x:p.x+8,y:p.y,text:'LEVEL UP',color:'#7dffb0'});
        pushEffect(room,'levelup',{x:p.x+8,y:p.y+8,level:p.lvl});
      }
    }
    if (sourcePlayer) sourcePlayer.score.kills++;
    if (e.boss && sourcePlayer) sourcePlayer.score.bossKills++;
    const drops = makeLootFromEnemy(e);
    for (const d of drops) spawnRoomItem(room, e.x+e.w/2, e.y+e.h/2, d);
    sys(room, `${e.name} уничтожен.` + (e.boss ? ' Босс повержен!' : ''));
    if (e.boss) {
      pushEffect(room,'bossdown',{x:e.x,y:e.y,name:e.name});
      // Co-op story progression: every boss releases one district core.
      room.story = room.story || { version:1, total:3, cores:0, defeated:[], ending:false, startedAt:now() };
      if (!room.story.defeated.includes(e.id)) {
        room.story.defeated.push(e.id);
        room.story.cores = clamp(room.story.defeated.length, 0, room.story.total);
        const lore = BOSS_STORY[e.id];
        if (lore) {
          sys(room, `Ядро получено: ${lore.core}. ${lore.defeat}`);
          pushEffect(room,'text',{x:e.x+e.w/2,y:e.y-16,text:`ЯДРО: ${lore.core.toUpperCase()}`,color:'#ffd36a'});
        }
        if (room.story.cores >= room.story.total) {
          room.story.ending = true;
          sys(room, 'Все три ядра собраны. Район просыпается: корпоративная сеть падает.');
          pushEffect(room,'text',{x:e.x+e.w/2,y:e.y-32,text:'РАЙОН СВОБОДЕН',color:'#7dffb0'});
        }
      }
    }
  }
}

function rectHit(ax,ay, bx,by,bw,bh){ return ax>=bx && ax<=bx+bw && ay>=by && ay<=by+bh; }

function handlePlayerAction(room, p, msg){
  if (p.dead) {
    // The dead player can still choose to respawn at the last terminal.
    if (msg.type === 'respawn') respawnPlayer(room, p);
    return;
  }
  if (msg.type === 'input') {
    const inp = msg.input || {};
    p.input.up = !!inp.up; p.input.down = !!inp.down; p.input.left = !!inp.left; p.input.right = !!inp.right;
    // Analog sticks (touch) take priority over digital keyboard axes.
    const hasAnalog = Number.isFinite(inp.mx) || Number.isFinite(inp.my);
    p.input.mx = hasAnalog
      ? clamp(Number(inp.mx) || 0, -1, 1)
      : (p.input.right ? 1 : 0) - (p.input.left ? 1 : 0);
    p.input.my = hasAnalog
      ? clamp(Number(inp.my) || 0, -1, 1)
      : (p.input.down ? 1 : 0) - (p.input.up ? 1 : 0);
    if (Number.isFinite(inp.aimX)) p.input.aimX = clamp(inp.aimX, 0, WORLD_W);
    if (Number.isFinite(inp.aimY)) p.input.aimY = clamp(inp.aimY, 0, WORLD_H);
    p.input.block = !!inp.block;
    if (inp.dash) p.input.dashQueued = true;
    if (inp.attack) p.input.attackQueued = true;
    if (inp.interact) p.input.interactQueued = true;
    if (inp.useStim) p.input.stimQueued = true;
  } else if (msg.type === 'chat') {
    const text = String(msg.text||'').replace(/[<>]/g,'').trim().slice(0,120);
    if (text) { room.chat.push({type:'chat', name:p.name, text, t: now()}); if(room.chat.length>60) room.chat.shift(); }
  } else if (msg.type === 'equip') {
    const uidv = String(msg.uid||'');
    const it = p.inv.find(i=>i.uid===uidv);
    if (!it) return;
    if (it.kind==='weapon') { p.weaponUid = it.uid; }
    else if (it.kind==='armor') { p.armor = it; p.maxHp = maxHpFor(p); p.hp = Math.min(p.hp, p.maxHp); }
    else if (it.kind==='implant') { p.implant = it; p.maxHp = maxHpFor(p); p.maxSt = maxStFor(p); p.hp=Math.min(p.hp,p.maxHp); p.st=Math.min(p.st,p.maxSt); }
  } else if (msg.type === 'unequip') {
    if (msg.slot==='armor') { p.armor=null; p.maxHp=maxHpFor(p); p.hp=Math.min(p.hp,p.maxHp); }
    if (msg.slot==='implant') { p.implant=null; p.maxHp=maxHpFor(p); p.maxSt=maxStFor(p); p.hp=Math.min(p.hp,p.maxHp); p.st=Math.min(p.st,p.maxSt); }
  } else if (msg.type === 'upgrade') {
    const stat = String(msg.stat||'');
    const cost = 30 + p.lvl*20;
    if (p.credits < cost) return;
    if (!['str','dex','vit'].includes(stat)) return;
    p.credits -= cost;
    p.lvl += 1;
    if (stat==='str') p.str++;
    if (stat==='dex') { p.dex++; p.maxSt += 5; }
    if (stat==='vit') { p.maxHp += 15; p.hp += 15; }
    p.maxHp = maxHpFor(p); p.maxSt = maxStFor(p);
    sys(room, `${p.name} улучшает ${stat.toUpperCase()}.`);
  } else if (msg.type === 'upgradeWeapon') {
    const w = getWeapon(p);
    if (!w) return;
    const lv = w.upgradeLv || 0;
    const cost = 40 + lv*35;
    if (p.credits < cost) return;
    p.credits -= cost;
    w.upgradeLv = lv + 1;
    w.dmg = Math.round((w.dmg||5) * 1.12 + 1);
    if (w.cd) w.cd = Math.max(120, Math.round(w.cd * 0.97));
    sys(room, `${p.name} улучшил оружие ${w.name} до +${w.upgradeLv}.`);
  } else if (msg.type === 'respawn') {
    if (p.dead) respawnPlayer(room,p);
  } else if (msg.type === 'restore') {
    // restore limited progress from client localStorage (soft trust, validated)
    const d = msg.data || {};
    if (p._restored) return;
    p._restored = true;
    const lvl = clamp(Number(d.lvl)||1,1,30);
    const str = clamp(Number(d.str)||0,0,30);
    const dex = clamp(Number(d.dex)||0,0,30);
    const credits = clamp(Number(d.credits)||0,0,5000);
    const stims = clamp(Number(d.stims)||1,0,20);
    p.lvl = lvl; p.str = str; p.dex = dex; p.credits = credits; p.stims = Math.max(p.stims, stims);
    p.maxHp = maxHpFor(p); p.maxSt = maxStFor(p); p.hp = p.maxHp; p.st = p.maxSt;
    // restore inventory items by known IDs only
    const inv = Array.isArray(d.inv) ? d.inv.slice(0,24) : [];
    for (const it of inv) {
      if (!it || typeof it !== 'object') continue;
      if (it.kind==='weapon' && WEAPONS[it.id] && !p.inv.some(x=>x.kind==='weapon'&&x.id===it.id)) p.inv.push(cloneWeapon(it.id));
      if (it.kind==='armor' && ARMORS[it.id]) { const a=cloneArmor(it.id); if(a && !p.inv.some(x=>x.kind==='armor'&&x.id===it.id)) p.inv.push(a); }
      if (it.kind==='implant' && IMPLANTS[it.id]) { const im=cloneImplant(it.id); if(im && !p.inv.some(x=>x.kind==='implant'&&x.id===it.id)) p.inv.push(im); }
    }
    if (d.weaponId && WEAPONS[d.weaponId]) { const w=p.inv.find(x=>x.kind==='weapon'&&x.id===d.weaponId); if(w) p.weaponUid=w.uid; }
    for (const it of inv){ if(it.kind==='weapon' && WEAPONS[it.id] && Number.isFinite(it.upgradeLv)){ const w=p.inv.find(x=>x.kind==='weapon'&&x.id===it.id); if(w){ const lv=clamp(it.upgradeLv|0,0,10); for(let i=0;i<lv;i++){ w.upgradeLv=(w.upgradeLv||0)+1; w.dmg=Math.round((w.dmg||5)*1.12+1); if(w.cd) w.cd=Math.max(120,Math.round(w.cd*0.97)); } } } }
    if (d.armorId && ARMORS[d.armorId]) { const a=p.inv.find(x=>x.kind==='armor'&&x.id===d.armorId); if(a) p.armor=a; }
    if (d.implantId && IMPLANTS[d.implantId]) { const im=p.inv.find(x=>x.kind==='implant'&&x.id===d.implantId); if(im) p.implant=im; }
    p.maxHp = maxHpFor(p); p.maxSt = maxStFor(p); p.hp = Math.min(p.hp,p.maxHp); p.st=Math.min(p.st,p.maxSt);
    sys(room, `${p.name} синхронизировал прогресс.`);
  }
}

function respawnPlayer(room,p){
  const spawn = room.terminals.find(t=>t.active) || room.terminals[0];
  p.dead=false; p.hp=Math.max(40, Math.floor(p.maxHp*0.7)); p.st=p.maxSt; p.invuln=1200;
  p.x = spawn.x*TILE+8; p.y=spawn.y*TILE+8; p.blood=null;
  p.dashTime=0; p.attackCd=0;
  sys(room, `${p.name} вернулся к терминалу.`);
}

function useStim(room,p){
  if (p.dead || p.stims<=0 || p.hp>=p.maxHp) return;
  p.stims--; const heal=45; p.hp=Math.min(p.maxHp,p.hp+heal);
  pushEffect(room,'text',{x:p.x+8,y:p.y,text:`+${heal}`,color:'#7dffb0'});
}

function tryPickupOrTerminal(room,p){
  // bloodstain
  for (const other of room.players.values()){
    if (other.blood && Math.hypot((p.x+8)-(other.blood.x+8),(p.y+8)-(other.blood.y+8)) < 28){
      const amount = other.blood.credits||0;
      if (amount>0){ p.credits += amount; pushEffect(room,'text',{x:p.x+8,y:p.y,text:`+${amount}c`,color:'#ffc857'}); }
      other.blood.credits = 0;
      sys(room, `${p.name} забрал потерянные кредиты.`);
      return;
    }
  }
  // terminal
  for (const t of room.terminals){
    const tx=t.x*TILE+16, ty=t.y*TILE+16;
    if (Math.hypot((p.x+8)-tx,(p.y+8)-ty) < 30){
      activateTerminal(room,t,p);
      return;
    }
  }
  // chest
  for (const c of room.chests){
    if (c.opened) continue;
    if (Math.hypot((p.x+8)-(c.x+8),(p.y+8)-(c.y+8)) < 28){
      c.opened = true;
      const loot = {...c.loot, uid: uid()};
      const res = addItemToPlayer(p, loot);
      sys(room, `${p.name} открыл контейнер: ${res.msg}`);
      ensureWeapon(p);
      return;
    }
  }
  // item
  let best=null,bd=999;
  for (const it of room.items){ const d=Math.hypot((p.x+8)-(it.x+7),(p.y+8)-(it.y+7)); if (d<28 && d<bd){best=it;bd=d;} }
  if (best){
    room.items = room.items.filter(i=>i.uid!==best.uid);
    const res = addItemToPlayer(p,best);
    sys(room, `${p.name}: ${res.msg}`);
    ensureWeapon(p);
  }
}

function activateTerminal(room,t,p){
  t.active = true;
  room.players.forEach(pl => { if(!pl.dead){ pl.hp = pl.maxHp; pl.st = pl.maxSt; pl.spawn = {x:t.x*TILE+8,y:t.y*TILE+8}; } });
  // respawn normal enemies
  for (const e of room.enemies){ if(!e.boss){ e.alive=true; e.hp=e.maxHp; e.x=e.spawnX; e.y=e.spawnY; e.alert=0; e.telegraph=0; } }
  sys(room, `${p.name} активировал ${t.name}. Комната отдохнула, враги вернулись.`);
  if (TERMINAL_LORE[t.id]) sys(room, TERMINAL_LORE[t.id]);
  pushEffect(room,'text',{x:t.x*TILE+16,y:t.y*TILE,text:'TERMINAL',color:'#48f2ff'});
}

function playerAttack(room,p){
  if (p.dead || p.attackCd>0) return;
  const w = getWeapon(p);
  if (!w) return;
  const staminaCost = w.stamina + Math.max(0, Math.floor((w.dmg-12)*0.2)) - Math.floor(p.dex*0.5);
  const cost = Math.max(4, staminaCost);
  if (p.st < cost) return;
  p.st -= cost;
  p.attackCd = w.cd - Math.min(120, p.dex*8);
  const ang = Math.atan2(p.input.aimY - (p.y+8), p.input.aimX - (p.x+8));
  p.dir = ang;
  // Railgun needs a longer windup so the client can play charge → jolt.
  if (w.id === 'railgun')        p.attackDur = 400;
  else if (w.type === 'melee')   p.attackDur = ATTACK_ANIM_MELEE;
  else                           p.attackDur = ATTACK_ANIM_RANGED;
  p.attackAnim = p.attackDur;
  p.attackKind = w.type;
  p.attackDir = ang;

  const bonus = p.str * 2;

  if (w.type === 'melee'){
    pushEffect(room,'slash',{x:p.x+8,y:p.y+8,ang,range:w.range,color:w.rarity==='boss'?'#ff4fd8':'#9be7ff'});
    for (const e of room.enemies){
      if (!e.alive) continue;
      const ex=e.x+e.w/2, ey=e.y+e.h/2;
      const dx=ex-(p.x+8), dy=ey-(p.y+8);
      const d=Math.hypot(dx,dy);
      if (d > w.range + e.w*0.4) continue;
      const a=Math.atan2(dy,dx);
      const diff=Math.atan2(Math.sin(a-ang), Math.cos(a-ang));
      if (Math.abs(diff) <= (w.arc||1.0)/1.5){
        damageEnemy(room,p,e, w.dmg + bonus, ang);
      }
    }
  } else if (w.id === 'railgun') {
    // ---- Railgun: instant raycast, no projectile ----------------------
    const sx = p.x + 8, sy = p.y + 8;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const maxLen = w.range;
    const hits = [];
    for (const e of room.enemies) {
      if (!e.alive) continue;
      const ex = e.x + e.w/2, ey = e.y + e.h/2;
      const relx = ex - sx, rely = ey - sy;
      const along = relx*dx + rely*dy;                // distance along ray
      if (along < 0 || along > maxLen) continue;
      const perp = Math.abs(-relx*dy + rely*dx);      // perpendicular distance
      if (perp > Math.max(e.w, e.h) * 0.7) continue;  // ray half-width
      hits.push({ e, dist: along });
    }
    hits.sort((a,b) => a.dist - b.dist);

    // Base pierce (2) → hits 3 targets; each upgrade adds one more.
    const pierceTotal = (w.pierce || 2) + 1 + (w.upgradeLv || 0);
    const dmg = w.dmg + Math.floor(p.dex * 1.5);
    let remaining = pierceTotal;
    let endX = sx + dx * maxLen;
    let endY = sy + dy * maxLen;
    for (const { e, dist } of hits) {
      if (remaining-- <= 0) break;
      damageEnemy(room, p, e, dmg, ang);
      // Beam visually stops at the last hit for readability.
      endX = sx + dx * dist;
      endY = sy + dy * dist;
    }

    // Beam effect sent once; client keeps it on screen for `duration` ms.
    pushEffect(room, 'rail', {
      x1: sx, y1: sy, x2: endX, y2: endY,
      color: '#7ff6ff',
      duration: 200,
    });
    pushEffect(room,'muzzle',{x:sx,y:sy,ang,color:'#7ff6ff'});
  } else {
    // ---- Other ranged (pistol/smg/rifle) — unchanged ------------------
    const speed = w.projSpeed || 320;
    room.projectiles.push({
      uid: uid(), kind: 'player', weaponId: w.id,
      owner:'player', ownerId:p.id, x:p.x+8, y:p.y+8,
      vx:Math.cos(ang)*speed, vy:Math.sin(ang)*speed,
      dmg:w.dmg + Math.floor(p.dex*1.5), life:1000,
      color:'#7dffb0', source:p.name,
    });
    pushEffect(room,'muzzle',{x:p.x+8,y:p.y+8,ang,color:'#7dffb0'});
  }
}

function doDash(room,p){
  if (p.dead || p.dashCd>0 || p.st < 20 || p.dashTime>0) return;
  let dx = p.input.mx;
  let dy = p.input.my;
  if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08){ dx=Math.cos(p.dir); dy=Math.sin(p.dir); }
  const l=Math.hypot(dx,dy)||1;
  p.dashVx = (dx/l)*DASH_SPEED; p.dashVy=(dy/l)*DASH_SPEED;
  p.rollDir = Math.atan2(dy, dx);
  p.dashTime = DASH_TIME; p.dashCd = DASH_COOLDOWN; p.st -= 20;
  p.invuln = Math.max(p.invuln, DASH_TIME + 10);
  pushEffect(room,'dash',{x:p.x+8,y:p.y+8,ang:p.rollDir,color:'#6fdcff'});
}

function updatePlayers(room, dt){
  for (const p of room.players.values()){
    if (p.dead) continue;
    p.attackCd = Math.max(0, p.attackCd-dt);
    p.dashCd = Math.max(0, p.dashCd-dt);
    p.dashTime = Math.max(0, p.dashTime-dt);
    p.attackAnim = Math.max(0, p.attackAnim-dt);
    p.invuln = Math.max(0, p.invuln-dt);

    p.shield = !!p.input.block && p.st > 0 && p.dashTime<=0;

    const regen = 28 + p.dex*1.2;
    if (p.dashTime<=0 && p.attackCd < 120 && !p.shield) p.st = Math.min(p.maxSt, p.st + regen*(dt/1000));
    if (p.shield) p.st = Math.max(0, p.st - 10*(dt/1000));

    // queued actions
    if (p.input.stimQueued){ p.input.stimQueued=false; useStim(room,p); }
    if (p.input.interactQueued){ p.input.interactQueued=false; tryPickupOrTerminal(room,p); }
    if (p.input.dashQueued){ p.input.dashQueued=false; doDash(room,p); }
    if (p.input.attackQueued){ p.input.attackQueued=false; playerAttack(room,p); }

    let mx = Number.isFinite(p.input.mx) ? p.input.mx : 0;
    let my = Number.isFinite(p.input.my) ? p.input.my : 0;
    let mag = Math.hypot(mx,my);
    if (mag > 1) { mx/=mag; my/=mag; mag=1; }
    const speedMul = p.shield ? 0.55 : 1;
    if (p.dashTime>0) {
      moveEntity(room,p,p.dashVx*(dt/1000), p.dashVy*(dt/1000));
    } else if (mag > 0.03) {
      moveEntity(room,p,mx*PLAYER_SPEED*speedMul*(dt/1000), my*PLAYER_SPEED*speedMul*(dt/1000));
    }

    // hazard
    const tx=Math.floor((p.x+8)/TILE), ty=Math.floor((p.y+8)/TILE);
    if (isHazardTile(room.map,tx,ty)){
      p.hazardT = (p.hazardT||0)-dt;
      if (p.hazardT<=0){ applyDamageToPlayer(room,p,7,'опасная зона'); p.hazardT=650; }
    } else p.hazardT=0;

    // aim
    const ang=Math.atan2(p.input.aimY-(p.y+8), p.input.aimX-(p.x+8));
    if (Number.isFinite(ang)) p.dir = ang;
  }
}

function nearestPlayer(room, e){
  let best=null, bd=Infinity;
  for (const p of room.players.values()){
    if (p.dead) continue;
    const d = Math.hypot((p.x+8)-(e.x+e.w/2), (p.y+8)-(e.y+e.h/2));
    if (d < bd){ bd=d; best=p; }
  }
  return {p:best,d:bd};
}

function enemyShoot(room,e,ang,count=1,spread=0.1,speed=190,dmg=e.dmg){
  for(let i=0;i<count;i++){
    const a = ang + (i-(count-1)/2)*spread;
    room.projectiles.push({
      uid: uid(), kind: 'enemy', weaponId: null,
      owner:'enemy', ownerId:e.uid,
      x:e.x+e.w/2, y:e.y+e.h/2,
      vx:Math.cos(a)*speed, vy:Math.sin(a)*speed,
      dmg, life:1400, color:e.boss?'#ff5fd8':'#ff9a5f', source:e.name,
    });
  }
}

function updateEnemies(room,dt){
  for (const e of room.enemies){
    if (!e.alive) continue;
    e.hurt=Math.max(0,e.hurt-dt);
    e.attackCd=Math.max(0,e.attackCd-dt);
    e.telegraph=Math.max(0,e.telegraph-dt);

    const {p, d} = nearestPlayer(room,e);
    if (!p) continue;
    if (d < e.aggro) e.alert=1;
    const px=p.x+8, py=p.y+8, ex=e.x+e.w/2, ey=e.y+e.h/2;
    const ang=Math.atan2(py-ey,px-ex);

    if (e.boss){
      const hpRatio = e.hp/e.maxHp;
      e.phase = hpRatio < 0.4 ? 3 : (hpRatio < 0.7 ? 2 : 1);
    }

    if (e.telegraphType && e.telegraph<=0){
      // execute telegraphed attack
      if (e.telegraphType==='slam'){
        pushEffect(room,'slam',{x:ex,y:ey,r:52});
        for (const pl of room.players.values()){
          if (pl.dead) continue;
          const dd=Math.hypot((pl.x+8)-ex,(pl.y+8)-ey);
          if (dd < 52) applyDamageToPlayer(room,pl,e.dmg+6,e.name);
        }
      } else if (e.telegraphType==='dash'){
        const a=e.telegraphAngle;
        e.x += Math.cos(a)*90; e.y += Math.sin(a)*90;
        pushEffect(room,'slash',{x:ex,y:ey,ang:a,range:90,color:'#ff6b86'});
        for (const pl of room.players.values()){
          if (pl.dead) continue;
          const dd=Math.hypot((pl.x+8)-(e.x+e.w/2),(pl.y+8)-(e.y+e.h/2));
          if (dd < 30) applyDamageToPlayer(room,pl,e.dmg+4,e.name);
        }
      } else if (e.telegraphType==='burst'){
        enemyShoot(room,e,e.telegraphAngle, e.phase>=2?8:6, Math.PI*2/(e.phase>=2?8:6), 170, e.dmg-4);
      }
      e.telegraphType=null;
      e.attackCd = e.boss ? 700 : 900;
      continue;
    }

    if (!e.alert){
      e.wanderT -= dt;
      if (e.wanderT<=0){ e.dir=rand(0,Math.PI*2); e.wanderT=rand(500,1400); }
      moveEntity(room,e, Math.cos(e.dir)*e.speed*0.35*(dt/1000), Math.sin(e.dir)*e.speed*0.35*(dt/1000));
      continue;
    }

    e.dir = ang;

    if (e.ranged){
      const ideal = e.boss ? 150 : (e.sniper ? 220 : 120);
      let mx=0,my=0;
      if (d > ideal+20){ mx=Math.cos(ang); my=Math.sin(ang); }
      else if (d < ideal-30){ mx=-Math.cos(ang); my=-Math.sin(ang); }
      else { mx=Math.cos(ang+Math.PI/2)*e.strafe*0.7; my=Math.sin(ang+Math.PI/2)*e.strafe*0.7; if(Math.random()<0.01) e.strafe*=-1; }
      moveEntity(room,e,mx*e.speed*(dt/1000), my*e.speed*(dt/1000));

      if (e.attackCd<=0 && d < e.range && hasLOS(room,ex,ey,px,py)){
        if (e.boss && e.type==='boss2'){
          // overseer patterns
          const roll=Math.random();
          if (roll < 0.25 && e.phase>=2){
            e.telegraphType='burst'; e.telegraph=500; e.telegraphAngle=ang; pushEffect(room,'warn',{x:ex,y:ey,r:34,color:'#ff4fd8'});
          } else {
            enemyShoot(room,e,ang, e.phase>=3?5:(e.phase>=2?3:1), 0.12, 220, e.dmg);
            e.attackCd = e.phase>=3 ? 650 : 900;
          }
        } else {
          enemyShoot(room,e,ang, e.sniper?1:1, 0.05, e.sniper?280:180, e.dmg);
          e.attackCd = e.sniper ? 1400 : 1200;
        }
      }
    } else {
      if (d > e.range-2){
        moveEntity(room,e, Math.cos(ang)*e.speed*(dt/1000), Math.sin(ang)*e.speed*(dt/1000));
      } else {
        if (e.attackCd<=0){
          if (e.boss && Math.random() < (e.phase>=2?0.45:0.25)){
            // telegraphed slam/dash
            if (Math.random() < 0.5){
              e.telegraphType='slam'; e.telegraph=550; pushEffect(room,'warn',{x:ex,y:ey,r:52,color:'#ff8a6a'});
            } else {
              e.telegraphType='dash'; e.telegraph=420; e.telegraphAngle=ang; pushEffect(room,'line',{x:ex,y:ey,ang,range:100,color:'#ff8a6a'});
            }
          } else {
            pushEffect(room,'slash',{x:ex,y:ey,ang,range:e.range+10,color:'#ff6b86'});
            if (d < e.range+14) applyDamageToPlayer(room,p,e.dmg,e.name);
            e.attackCd = e.boss ? (e.phase>=3?650:850) : 1000;
          }
        }
      }
      // phantom boss blink
      if (e.type==='boss3' && e.phase>=2 && e.attackCd===0 && Math.random()<0.01){
        e.x = clamp(e.spawnX + rand(-120,120), 40, WORLD_W-40);
        e.y = clamp(e.spawnY + rand(-90,90), 40, WORLD_H-40);
        pushEffect(room,'text',{x:e.x+8,y:e.y,text:'PHASE SHIFT',color:'#b388ff'});
        e.attackCd = 500;
      }
    }
  }
}

function updateProjectiles(room,dt){
  for (let i=room.projectiles.length-1;i>=0;i--){
    const p=room.projectiles[i];
    p.life -= dt;
    p.x += p.vx*(dt/1000);
    p.y += p.vy*(dt/1000);
    const tx=Math.floor(p.x/TILE), ty=Math.floor(p.y/TILE);
    if (p.life<=0 || isSolid(room.map,tx,ty)){ room.projectiles.splice(i,1); continue; }
    if (p.owner==='player'){
      let hit=false;
      for (const e of room.enemies){
        if(!e.alive) continue;
        if (p.x>=e.x && p.x<=e.x+e.w && p.y>=e.y && p.y<=e.y+e.h){
          const src = room.players.get(p.ownerId);
          damageEnemy(room, src, e, p.dmg, Math.atan2(p.vy,p.vx));
          room.projectiles.splice(i,1); hit=true; break;
        }
      }
      if (hit) continue;
    } else {
      for (const pl of room.players.values()){
        if (pl.dead) continue;
        if (Math.hypot(p.x-(pl.x+8), p.y-(pl.y+8)) < 10){ applyDamageToPlayer(room,pl,p.dmg,p.source||'враг'); room.projectiles.splice(i,1); break; }
      }
    }
  }
  // cleanup effects age (client also animates, but keep small)
  const cutoff = now() - 1500;
  room.effects = room.effects.filter(e => e.t > cutoff);
}

function snapshot(room){
  const cutoff = now() - 3*60*1000;
  room.ghosts = (room.ghosts||[]).filter(g=>g.t>cutoff).slice(-10);
  return {
    type:'state',
    t: now(),
    room: room.code,
    map: { w: MAP_W, h: MAP_H, tile: TILE },
    terminals: room.terminals.map(t=>({id:t.id,x:t.x,y:t.y,name:t.name,active:t.active})),
    players: Array.from(room.players.values()).map(p=>({
      id:p.id,name:p.name,x:p.x,y:p.y,vx:p.vx||0,vy:p.vy||0,dir:p.dir,hp:p.hp,maxHp:p.maxHp,st:p.st,maxSt:p.maxSt,
      lvl:p.lvl,xp:p.xp,xpNext:p.xpNext,credits:p.credits,stims:p.stims,shards:p.shards,
      str:p.str,dex:p.dex,dead:p.dead,shield:p.shield,
      dash:p.dashTime>0, dashTime:p.dashTime||0, dashDur:DASH_TIME, dashCd:p.dashCd||0, rollDir:p.rollDir||0,
      atk:p.attackAnim||0, atkDur:p.attackDur||0, atkDir:p.attackDir||0, atkKind:p.attackKind||null, atkCd:p.attackCd||0,
      invuln:p.invuln>0,
      weapon: getWeapon(p) ? {id:getWeapon(p).id,name:getWeapon(p).name,type:getWeapon(p).type,rarity:getWeapon(p).rarity,dmg:getWeapon(p).dmg,range:getWeapon(p).range,stamina:getWeapon(p).stamina,cd:getWeapon(p).cd,upgradeLv:getWeapon(p).upgradeLv||0} : null,
      armor: p.armor ? {id:p.armor.id,name:p.armor.name,def:p.armor.def} : null,
      implant: p.implant ? {id:p.implant.id,name:p.implant.name} : null,
      inv: p.inv.map(i=>({uid:i.uid,kind:i.kind,id:i.id,name:i.name,rarity:i.rarity||'common',dmg:i.dmg,def:i.def,type:i.type,cd:i.cd,stamina:i.stamina,range:i.range,desc:i.desc,effect:i.effect,value:i.value,upgradeLv:i.upgradeLv||0})),
      weaponUid:p.weaponUid,
      blood: p.blood ? {x:p.blood.x,y:p.blood.y,credits:p.blood.credits} : null,
      score:p.score,
    })),
    enemies: room.enemies.filter(e=>e.alive || e.boss).map(e=>({
      uid:e.uid,id:e.id,name:e.name,type:e.type,x:e.x,y:e.y,vx:e.vx||0,vy:e.vy||0,w:e.w,h:e.h,hp:e.hp,maxHp:e.maxHp,alive:e.alive,boss:!!e.boss,phase:e.phase||1,hurt:e.hurt>0,alert:!!e.alert,dir:e.dir||0,telegraph:e.telegraph>0?e.telegraphType:null,telegraphAngle:e.telegraphAngle||0
    })),
    items: room.items.map(i=>({uid:i.uid,x:i.x,y:i.y,kind:i.kind,id:i.id,name:i.name,weaponId:i.weaponId,rarity:i.rarity||'common',amount:i.amount,count:i.count})),
    chests: room.chests.map(c=>({uid:c.uid,x:c.x,y:c.y,opened:c.opened})),
    ghosts: (room.ghosts||[]).map(g=>({name:g.name,x:g.x,y:g.y})),
    projectiles: room.projectiles.map(p=>({uid:p.uid,x:p.x,y:p.y,vx:p.vx,vy:p.vy,color:p.color,owner:p.owner,kind:p.kind})),
    effects: room.effects.slice(-40),
    chat: room.chat.slice(-30),
    story: room.story || null,
  };
}

function tickRoom(room, dt){
  const dtSec = dt / 1000;
  // Remember positions so snapshots can carry real velocity for client interpolation.
  for (const p of room.players.values()) { p._px = p.x; p._py = p.y; }
  for (const e of room.enemies) { e._px = e.x; e._py = e.y; }

  updatePlayers(room,dt);
  updateEnemies(room,dt);
  updateProjectiles(room,dt);

  if (dtSec > 0) {
    for (const p of room.players.values()) {
      p.vx = (p.x - p._px) / dtSec;
      p.vy = (p.y - p._py) / dtSec;
    }
    for (const e of room.enemies) {
      e.vx = (e.x - e._px) / dtSec;
      e.vy = (e.y - e._py) / dtSec;
    }
  }
  room.tick++;
}

setInterval(() => {
  const dt = 1000 / TICK_HZ;
  for (const room of rooms.values()) {
    if (room.players.size === 0 && now() - room.lastActive > 5*60*1000) {
      rooms.delete(room.code);
      if (redis && redis.ready) { redis.del(`cs:room:${room.code}`).catch(()=>{}); redis.srem('cs:rooms', room.code).catch(()=>{}); }
      continue;
    }
    tickRoom(room, dt);
  }
}, 1000 / TICK_HZ).unref();

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.players.size === 0) continue;
    const snap = snapshot(room);
    const data = JSON.stringify(snap);
    for (const ws of room.sockets.values()) {
      if (ws.readyState === 1) ws.send(data);
    }
    room.effects = []; // sent once
  }
}, 1000 / SNAPSHOT_HZ).unref();

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const code = roomCode(url.searchParams.get('room') || 'lobby');
  const room = getRoom(code);
  if (room.players.size >= MAX_PLAYERS) {
    send(ws, {type:'error', message:'Комната заполнена (макс 4 игрока).'});
    ws.close();
    return;
  }
  const name = cleanName(url.searchParams.get('name') || `Runner-${irand(10,99)}`);
  const p = createPlayer(name, roomSpawn(room));
  p.kind = 'player';
  // mark inv kinds
  p.inv = p.inv.map(i => ({...i, kind:'weapon'}));
  ensureWeapon(p);

  room.players.set(p.id, p);
  room.sockets.set(p.id, ws);
  room.lastActive = now();
  ws._playerId = p.id; ws._roomCode = room.code;

  sys(room, `${p.name} подключился к комнате ${room.code}.`);
  send(ws, {type:'welcome', playerId:p.id, room:room.code, map:{w:MAP_W,h:MAP_H,tile:TILE,tiles:room.map}, name:p.name});
  send(ws, {type:'chat', chat: room.chat.slice(-30) });

  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString('utf8')); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const room2 = rooms.get(ws._roomCode);
    const pl = room2 && room2.players.get(ws._playerId);
    if (!room2 || !pl) return;
    room2.lastActive = now();
    handlePlayerAction(room2, pl, msg);
  });

  ws.on('close', () => {
    const room2 = rooms.get(ws._roomCode);
    if (!room2) return;
    const pl = room2.players.get(ws._playerId);
    room2.sockets.delete(ws._playerId);
    if (pl) {
      // keep a ghost/corpse marker for a while
      room2.ghosts.push({id:pl.id,name:pl.name,x:pl.x,y:pl.y,t:now(),credits:pl.blood?.credits||0});
      room2.players.delete(ws._playerId);
      sys(room2, `${pl.name} отключился. Остался призрак.`);
    }
    room2.lastActive = now();
    if (room2.players.size === 0) saveRoom(room2);
  });
});

async function boot(){
  if (redis) {
    try {
      await redis.connect(4000);
      await restoreRooms();
      console.log('Redis connected for room persistence');
    } catch (err) {
      console.warn('Redis unavailable, running in-memory:', err.message);
    }
  }
  server.listen(PORT, () => {
    console.log(`Cyber Souls server listening on ${PORT}`);
  });
}

if (require.main === module) {
  boot();
}

module.exports = {
  app, server, wss, rooms,
  makeMap,
  createRoom,
  createPlayer,
  tickRoom,
  snapshot,
  damageEnemy,
  handlePlayerAction,
  BOSS_STORY,
  TERMINAL_LORE,
  constants: { TILE, MAP_W, MAP_H, WORLD_W, WORLD_H, PLAYER_SPEED, DASH_TIME, DASH_SPEED },
};
