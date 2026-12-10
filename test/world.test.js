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

test('clearing all three sectors collects six cores and ends the story', () => {
  const room = game.createRoom('story-unit');
  const player = game.createPlayer('Hero', { x: 168, y: 264 });
  player.weaponUid = player.inv[0].uid;
  room.players.set(player.id, player);

  const kill = (bossId) => {
    const boss = room.enemies.find((e) => e.id === bossId);
    assert.ok(boss && boss.boss, `${bossId} is seeded in ${room.sector}`);
    boss.hp = 1;
    game.damageEnemy(room, player, boss, 50);
    assert.equal(boss.alive, false, `${bossId} dies`);
  };

  // Sector 1: three district bosses. The sector gate opens but the run is not over.
  for (const bossId of ['warden', 'overseer', 'phantom']) kill(bossId);
  assert.equal(room.story.cores, 3);
  assert.equal(room.story.ending, false);
  assert.ok(room.gate && room.gate.active, 'sector 1 elevator opens');
  assert.equal(room.gate.x, game.SECTORS[0].exit[0] * game.constants.TILE);
  assert.equal(room.gate.y, game.SECTORS[0].exit[1] * game.constants.TILE);
  assert.ok(player.score.bossKills >= 1);

  // Sector 2: the spire.
  assert.equal(game.advanceLevel(room), true);
  assert.equal(room.level, 2);
  assert.equal(room.sector, 'CORP SPIRE');
  for (const bossId of ['sentinel', 'architect']) kill(bossId);
  assert.equal(room.story.cores, 5);
  assert.equal(room.story.ending, false);
  assert.ok(room.gate && room.gate.active, 'sector 2 elevator opens');

  // Sector 3: the vault and the final boss.
  assert.equal(game.advanceLevel(room), true);
  assert.equal(room.level, 3);
  assert.equal(room.sector, 'NET VAULT');
  kill('oracle');

  assert.equal(room.story.cores, 6);
  assert.equal(room.story.total, 6);
  assert.equal(room.story.ending, true);
  assert.equal(game.advanceLevel(room), false, 'the final sector has no exit');
  assert.ok(room.items.some((i) => i.kind === 'weapon' && i.rarity === 'boss'), 'boss weapons drop');
  assert.ok(room.items.some((i) => i.kind === 'weapon' && i.id === 'railgun'), 'bosses drop the railgun');
});

test('every sector seeds reachable bosses, terminals and loot', () => {
  for (let level = 1; level <= game.SECTORS.length; level++) {
    const sector = game.sectorFor(level);
    const { map } = game.makeMap(level);
    const start = sector.spawn;
    const queue = [start];
    const reachable = new Set([start.join(',')]);
    while (queue.length) {
      const [x, y] = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        const key = `${nx},${ny}`;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        if (reachable.has(key) || map[ny][nx] === 1) continue;
        reachable.add(key);
        queue.push([nx, ny]);
      }
    }
    assert.ok(reachable.size > 200, `sector ${level} has a sizeable walkable area`);

    const room = game.createRoom(`sector-${level}`, level);
    const checkTile = (label, tx, ty) => {
      assert.notEqual(map[ty][tx], 1, `${label} in sector ${level} is not a wall`);
      assert.ok(reachable.has(`${tx},${ty}`), `${label} in sector ${level} is reachable`);
    };
    for (const t of room.terminals) checkTile(`terminal ${t.id}`, t.x, t.y);
    for (const e of room.enemies) {
      checkTile(`enemy ${e.id}`, Math.floor((e.x + e.w / 2) / game.constants.TILE), Math.floor((e.y + e.h / 2) / game.constants.TILE));
      assert.ok(exactFree(room, e.x, e.y, e.w, e.h), `enemy ${e.id} in sector ${level} starts on a free footprint`);
    }
    for (const it of room.items) {
      checkTile(`item ${it.kind}`, Math.floor((it.x + 7) / game.constants.TILE), Math.floor((it.y + 7) / game.constants.TILE));
    }
    if (sector.exit) checkTile('elevator', sector.exit[0], sector.exit[1]);
    assert.ok(room.items.some((it) => it.kind === 'weapon' && it.id === 'railgun'), `sector ${level} has a railgun lying on the map`);

    const bossIds = room.enemies.filter((e) => e.boss).map((e) => e.id);
    assert.deepEqual(bossIds, sector.bosses, `sector ${level} seeds its boss roster`);
  }
});

function exactFree(room, x, y, w, h) {
  if (x < 0 || y < 0 || x + w > game.constants.WORLD_W || y + h > game.constants.WORLD_H) return false;
  const T = game.constants.TILE;
  const x0 = Math.floor(x / T), x1 = Math.floor((x + w - 0.001) / T);
  const y0 = Math.floor(y / T), y1 = Math.floor((y + h - 0.001) / T);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!room.map[ty] || room.map[ty][tx] === 1) return false;
    }
  }
  return true;
}

test('an actor trapped inside geometry is recovered to free floor', () => {
  const room = game.createRoom('unstuck-unit');
  const boss = room.enemies.find((e) => e.id === 'warden');
  const T = game.constants.TILE;
  // (3,3) is inside the first building block on the district map.
  boss.x = 3 * T;
  boss.y = 3 * T;
  assert.equal(exactFree(room, boss.x, boss.y, boss.w, boss.h), false, 'fixture starts inside a wall');

  assert.equal(game.unstuckEntity(room, boss), true, 'recovery reports a move');
  assert.ok(exactFree(room, boss.x, boss.y, boss.w, boss.h), 'recovered boss stands on floor');
  assert.equal(game.unstuckEntity(room, boss), false, 'already-free boss is left alone');

  // Players have a spawn object instead of spawnX/spawnY, so recovery must
  // fall back to that safely instead of producing NaN coordinates.
  const player = game.createPlayer('Trapped', { x: 168, y: 264 });
  player.x = 3 * T;
  player.y = 3 * T;
  assert.equal(game.unstuckEntity(room, player), true);
  assert.ok(exactFree(room, player.x, player.y, player.w, player.h));
});

test('damage knockback never pushes an enemy into a wall', () => {
  const room = game.createRoom('knockback-unit');
  const player = game.createPlayer('Hitter', { x: 168, y: 264 });
  room.players.set(player.id, player);
  const T = game.constants.TILE;

  // Find a floor tile with a wall directly to the right.
  let anchor = null;
  for (let y = 1; y < MAP_H - 1 && !anchor; y++) {
    for (let x = 1; x < MAP_W - 1; x++) {
      if (room.map[y][x] !== 1 && room.map[y][x + 1] === 1) { anchor = { x, y }; break; }
    }
  }
  assert.ok(anchor, 'map has a floor tile next to a wall');

  const enemy = room.enemies.find((e) => !e.boss);
  enemy.x = (anchor.x + 1) * T - enemy.w;
  enemy.y = anchor.y * T + 4;
  assert.ok(exactFree(room, enemy.x, enemy.y, enemy.w, enemy.h), 'fixture is flush against the wall on free floor');
  const beforeX = enemy.x;
  enemy.hp = enemy.maxHp;

  game.damageEnemy(room, player, enemy, 1, 0.0001); // push to the right, into the wall
  assert.equal(enemy.x, beforeX, 'blocked knockback leaves x untouched');
  assert.ok(exactFree(room, enemy.x, enemy.y, enemy.w, enemy.h), 'enemy never enters geometry');
});

test('boss relocation always lands on free floor, never inside a wall', () => {
  const room = game.createRoom('teleport-unit', 1);
  const free = (x, y, w, h) => {
    const { map } = room;
    const points = [
      [x, y], [x + w - 1, y], [x, y + h - 1], [x + w - 1, y + h - 1],
      [x + w / 2, y], [x + w / 2, y + h - 1], [x, y + h / 2], [x + w - 1, y + h / 2],
    ];
    return points.every(([px, py]) => {
      const tx = Math.floor(px / game.constants.TILE);
      const ty = Math.floor(py / game.constants.TILE);
      return map[ty] && map[ty][tx] !== 1;
    });
  };
  // Ask for a known wall block (2,2 .. 11,8 on the district map).
  const spot = game.findFreeSpot(room, 3 * game.constants.TILE, 3 * game.constants.TILE, 24, 24);
  assert.ok(spot, 'finder returns a fallback spot');
  assert.ok(free(spot.x, spot.y, 24, 24), 'fallback footprint is free');

  // A boss-sized body scoring the whole map must always find floor.
  for (let i = 0; i < 40; i++) {
    const s = game.findFreeSpot(room, Math.random() * game.constants.WORLD_W, Math.random() * game.constants.WORLD_H, 24, 24);
    assert.ok(s && free(s.x, s.y, 24, 24), 'random relocation lands on free floor');
  }
});

test('stepping on the open elevator advances the room and broadcasts the new map', () => {
  const room = game.createRoom('elevator-unit');
  const player = game.createPlayer('Rider', { x: 168, y: 264 });
  room.players.set(player.id, player);
  const exit = game.SECTORS[0].exit;
  room.gate = { active: true, x: exit[0] * game.constants.TILE, y: exit[1] * game.constants.TILE };
  player.x = room.gate.x + 12;
  player.y = room.gate.y + 14;

  const messages = [];
  room.sockets.set('fake', {
    readyState: 1,
    send(raw) { messages.push(JSON.parse(raw)); },
  });

  game.handlePlayerAction(room, player, { type: 'input', input: { interact: true } });
  game.tickRoom(room, 20);

  assert.equal(room.level, 2);
  assert.equal(room.sector, 'CORP SPIRE');
  assert.equal(player.x, game.SECTORS[1].spawn[0] * game.constants.TILE + 8);
  assert.ok(player.invuln > 0, 'transition grants brief invulnerability');
  const levelMsg = messages.find((m) => m.type === 'level');
  assert.ok(levelMsg, 'level message is broadcast');
  assert.equal(levelMsg.level, 2);
  assert.equal(levelMsg.map.tiles.length, MAP_H);
  assert.equal(levelMsg.map.tiles[0].length, MAP_W);
  assert.ok(levelMsg.story, 'story travels with the new sector');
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

test('a dead player can restart the whole run from sector one', () => {
  const room = game.createRoom('restart-unit', 2);
  const player = game.createPlayer('Restarter', { x: 168, y: 264 });
  player.weaponUid = player.inv[0].uid;
  room.players.set(player.id, player);
  room.story.cores = 5;
  room.story.defeated = ['warden', 'overseer', 'phantom', 'sentinel', 'architect'];
  room.level = 2;
  player.dead = true;
  player.hp = 0;
  player.lvl = 7;
  player.credits = 999;
  player.stims = 4;
  player.inv.push({ ...player.inv[0], uid: 'extra-gun' });

  const messages = [];
  room.sockets.set('fake-restart', {
    readyState: 1,
    send(raw) { messages.push(JSON.parse(raw)); },
  });

  // Restart must be accepted before the generic dead-player early return.
  game.handlePlayerAction(room, player, { type: 'restart' });

  assert.equal(room.level, 1);
  assert.equal(room.sector, 'NEON DISTRICT');
  assert.equal(room.story.cores, 0);
  assert.equal(room.story.ending, false);
  assert.ok(room.enemies.some((e) => e.id === 'warden'), 'district bosses are seeded again');
  assert.equal(player.dead, false);
  assert.equal(player.hp, player.maxHp);
  assert.equal(player.lvl, 1);
  assert.equal(player.credits, 0);
  assert.equal(player.stims, 1);
  assert.equal(player.inv.length, 1);
  assert.equal(player.inv[0].id, 'pipe');
  assert.ok(exactFree(room, player.x, player.y, player.w, player.h), 'player spawns on free floor');

  const levelMsg = messages.find((m) => m.type === 'level');
  assert.ok(levelMsg, 'restart broadcasts a fresh level');
  assert.equal(levelMsg.level, 1);
  assert.equal(levelMsg.restart, true);
  assert.equal(levelMsg.map.tiles.length, MAP_H);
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
  assert.equal(snap.story.total, 6);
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
