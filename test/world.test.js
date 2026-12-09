'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../server');

const { MAP_W, MAP_H } = game.constants;

function reachableFromSpawn(map) {
  const start = [5, 8];
  const queue = [start];
  const seen = new Set([start.join(',')]);
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (seen.has(key) || map[ny][nx] === 1) continue;
      seen.add(key);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

test('all terminals and bosses are reachable from the spawn terminal', () => {
  const { map } = game.makeMap();
  const reachable = reachableFromSpawn(map);
  const points = {
    spawn: [5, 8],
    marketTerminal: [29, 16],
    arenaTerminal: [18, 36],
    roofTerminal: [44, 5],
    warden: [18, 35],
    overseer: [44, 5],
    phantom: [53, 35],
  };
  for (const [name, [x, y]] of Object.entries(points)) {
    assert.notEqual(map[y][x], 1, `${name} must be walkable`);
    assert.ok(reachable.has(`${x},${y}`), `${name} must be reachable from spawn`);
  }
});

test('phantom vault has more than one entrance and no sealed wall', () => {
  const { map } = game.makeMap();
  // West door: x46..49, y35..36. North door: x49..50, y30..32.
  for (let x = 46; x <= 49; x++) {
    for (let y = 35; y <= 36; y++) assert.notEqual(map[y][x], 1, `west door ${x},${y}`);
  }
  for (let x = 49; x <= 50; x++) {
    for (let y = 30; y <= 32; y++) assert.notEqual(map[y][x], 1, `north door ${x},${y}`);
  }
});

test('seeded loot, chests, enemies and terminals start on reachable floor', () => {
  const { map } = game.makeMap();
  const room = game.createRoom('spawns-unit');
  const reachable = reachableFromSpawn(map);
  const safe = (x, y) => {
    const t = map[y] && map[y][x];
    return t !== undefined && t !== 1 && t !== 3 && t !== 6;
  };
  const assertSpot = (label, x, y, w = 0, h = 0) => {
    const tx = Math.floor((x + w / 2) / game.constants.TILE);
    const ty = Math.floor((y + h / 2) / game.constants.TILE);
    assert.ok(safe(tx, ty), `${label} must be on safe floor (${tx},${ty})`);
    assert.ok(reachable.has(`${tx},${ty}`), `${label} must be reachable (${tx},${ty})`);
  };

  for (const item of room.items) assertSpot(`item ${item.kind}:${item.id}`, item.x, item.y, item.w, item.h);
  for (const chest of room.chests) assertSpot(`chest ${chest.loot.id}`, chest.x, chest.y, chest.w, chest.h);
  for (const enemy of room.enemies) assertSpot(`enemy ${enemy.id}`, enemy.x, enemy.y, enemy.w, enemy.h);
  for (const terminal of room.terminals) assertSpot(`terminal ${terminal.id}`, terminal.x * game.constants.TILE, terminal.y * game.constants.TILE, 32, 32);
});

test('killing the three bosses completes the co-op story', () => {
  const room = game.createRoom('story-unit');
  const player = game.createPlayer('Hero', { x: 168, y: 264 });
  player.weaponUid = player.inv[0].uid;
  room.players.set(player.id, player);

  for (const bossId of ['warden', 'overseer', 'phantom']) {
    const boss = room.enemies.find((e) => e.id === bossId);
    assert.ok(boss && boss.boss, `${bossId} is seeded`);
    boss.hp = 1;
    game.damageEnemy(room, player, boss, 50);
    assert.equal(boss.alive, false, `${bossId} dies`);
  }

  assert.equal(room.story.cores, 3);
  assert.equal(room.story.defeated.length, 3);
  assert.equal(room.story.ending, true);
  assert.ok(player.score.bossKills >= 1);
  assert.ok(room.items.some((i) => i.kind === 'weapon' && i.rarity === 'boss'), 'boss weapons drop');
});

test('a dead player can respawn at a terminal', () => {
  const room = game.createRoom('respawn-unit');
  const player = game.createPlayer('Dead', { x: 168, y: 264 });
  room.players.set(player.id, player);

  player.dead = true;
  player.hp = 0;
  player.x = 500;
  player.y = 300;
  assert.notEqual(player.x, 168);
  game.handlePlayerAction(room, player, { type: 'respawn' });

  assert.equal(player.dead, false);
  assert.ok(player.hp > 0);
  assert.ok(room.terminals.some((t) => t.active && player.x === t.x * game.constants.TILE + 8));
});

test('room snapshot carries story, animation and interpolation fields', () => {
  const room = game.createRoom('unit-test');
  const player = game.createPlayer('Test', { x: 168, y: 264 });
  player.weaponUid = player.inv[0].uid;
  room.players.set(player.id, player);
  const snap = game.snapshot(room);

  assert.equal(snap.type, 'state');
  assert.equal(snap.map.w, MAP_W);
  assert.equal(snap.map.h, MAP_H);
  assert.ok(snap.story, 'story state is present');
  assert.equal(snap.story.cores, 0);
  assert.equal(snap.story.total, 3);
  assert.equal(snap.story.ending, false);
  assert.ok(snap.enemies.some((e) => e.id === 'phantom'), 'phantom boss is seeded');
  for (const e of snap.enemies) {
    assert.equal(typeof e.vx, 'number');
    assert.equal(typeof e.vy, 'number');
    assert.ok('telegraphAngle' in e);
  }
  for (const p of snap.players) {
    for (const field of ['dashTime', 'dashDur', 'dashCd', 'atk', 'atkDur', 'atkDir', 'atkCd', 'vx', 'vy']) {
      assert.ok(field in p, `player snapshot field ${field}`);
    }
  }
});

test('railgun restores, pierces lined-up enemies and emits rail + level-up effects', () => {
  const room = game.createRoom('railgun-unit');
  const player = game.createPlayer('Railer', { x: 168, y: 264 });
  room.players.set(player.id, player);

  // Railgun is a boss weapon, so exercise the validated restore path clients use.
  game.handlePlayerAction(room, player, {
    type: 'restore',
    data: {
      lvl: 1, str: 0, dex: 0,
      inv: [{ kind: 'weapon', id: 'railgun' }],
      weaponId: 'railgun',
    },
  });
  assert.ok(player.inv.some((i) => i.kind === 'weapon' && i.id === 'railgun'), 'railgun restored');
  assert.ok(player.weaponUid, 'railgun equipped');

  // Two targets on the same ray: base pierce should hit both.
  room.enemies = [
    { uid: 'rail-a', id: 'punk', name: 'Punk A', type: 'punk', x: 268, y: 256, w: 16, h: 16, hp: 50, maxHp: 50, alive: true, xp: 60, credits: 0, boss: false },
    { uid: 'rail-b', id: 'punk', name: 'Punk B', type: 'punk', x: 368, y: 256, w: 16, h: 16, hp: 50, maxHp: 50, alive: true, xp: 0, credits: 0, boss: false },
  ];
  player.st = player.maxSt;
  game.handlePlayerAction(room, player, { type: 'input', input: { aimX: 300, aimY: 264, attack: true } });
  game.tickRoom(room, 20);

  assert.equal(room.enemies[0].alive, false, 'first target dies');
  assert.equal(room.enemies[1].alive, false, 'second target dies from pierce');
  assert.ok(room.effects.some((e) => e.kind === 'rail'), 'rail beam effect emitted');
  assert.ok(room.effects.some((e) => e.kind === 'levelup'), 'level-up burst emitted');
});
