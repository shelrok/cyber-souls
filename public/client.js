(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const mini = document.getElementById('minimap');
  const mctx = mini.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  mctx.imageSmoothingEnabled = false;

  const Art = window.CyberArt;
  const qs = new URLSearchParams(location.search);
  const TILE = 32;
  const PLAYER_SPEED = 120;
  const DASH_TIME = 160;
  const DASH_SPEED = 330;
  const INPUT_MS = 50;
  const INTERP_DELAY = 110;
  const STORY_KEY = 'cs_story_seen_';
  // 2:1 isometric projection. World coordinates stay top-down pixels; only
  // the renderer and the movement/aim mapping know about the isometric view.
  const ISO_X = 0.625;
  const ISO_Y = 0.3125;
  const WALL_H = 18;

  const STORY = {
    intro: {
      title: 'NEON DISTRICT // ПРОБУЖДЕНИЕ',
      text:
        'Ты просыпаешься в районе, который корпорация стёрла с карт.\n\n' +
        'Шесть Стражей удерживают ядра питания в трёх секторах: NEON DISTRICT, ' +
        'CORP SPIRE и NET VAULT. Без всех шести ядер сеть не падёт.\n\n' +
        'WASD / стик — движение. ЛКМ / ATK — атака. Shift / ROLL — кувырок с неуязвимостью. ' +
        'ПКМ / BLOCK — щит. E — действие. Ищи терминалы, лифты и ядра.',
    },
    chapters: [
      'ПРОБУЖДЕНИЕ',
      'ПЕРВОЕ ЯДРО',
      'ОХОТА НА КОРПОР',
      'КРЫША РАЙОНА',
      'КОРП-ШПИЛЬ',
      'СЕТЕВОЕ ХРАНИЛИЩЕ',
      'ПОСЛЕДНИЙ СИГНАЛ',
    ],
    objectives: [
      'NEON DISTRICT: уничтожь трёх Стражей района. Первый — Страж Арены на южной арене.',
      'Ядро Арены получено. Оверзир MK-III ждёт на северной крыше.',
      'Два ядра собраны. Фантом-Сетка прячется в юго-восточном хранилище.',
      'Сектор зачищен. Лифт открыт — спустись в КОРП-ШПИЛЬ к Сентинелу-9.',
      'Сентинел-9 пал. Архитектор собирает армию в южном зале чертежей.',
      'Шпиль зачищен. Лифт ведёт в СЕТЕВОЕ ХРАНИЛИЩЕ. Оракул ждёт в центральном хранилище.',
      'Все шесть ядер собраны. Сеть падает — район свободен.',
    ],
    bosses: {
      warden: {
        title: 'СТРАЖ АРЕНЫ',
        quote: '«Песок помнит каждого, кто не вернулся с арены».',
        lore: 'Последний чемпион южной арены. Его топор питается страхом зрителей.',
        hint: 'NEON DISTRICT // южная арена',
      },
      overseer: {
        title: 'ОВЕРЗИР MK-III',
        quote: '«Район — это актив. Жители — это расходники».',
        lore: 'Корпоративный надзиратель на северной крыше. Стреляет залпами сгустков.',
        hint: 'NEON DISTRICT // северная крыша',
      },
      phantom: {
        title: 'ФАНТОМ-СЕТКА',
        quote: '«Я не умирала. Я просто стала резервной копией».',
        lore: 'Сетевой призрак в юго-восточном хранилище. Исчезает и бьёт двумя клинками.',
        hint: 'NEON DISTRICT // юго-восточное хранилище',
      },
      sentinel: {
        title: 'СЕНТИНЕЛ-9',
        quote: '«Протокол: ни один бегун не покидает Корп-Шпиль».',
        lore: 'Первый Страж шпиля. Разгоняется через зал щитов, ломая укрытия.',
        hint: 'CORP SPIRE // зал щитов',
      },
      architect: {
        title: 'АРХИТЕКТОР',
        quote: '«Я построил этот город. Я же его и перестрою».',
        lore: 'Вызывает дронов из стен и простреливает зал чертежей веером разрядов.',
        hint: 'CORP SPIRE // зал чертежей',
      },
      oracle: {
        title: 'ОРАКУЛ СЕТИ',
        quote: '«Твоё будущее уже сохранено. Осталось только загрузить его».',
        lore: 'Финальный Страж в центральном хранилище. Телепортируется, вызывает копии и бьёт по площади.',
        hint: 'NET VAULT // центральное хранилище',
      },
    },
    ending: {
      title: 'РАЙОН СВОБОДЕН',
      text:
        'Шесть ядер в твоих руках. Корпоративная сеть падает, неон снова принадлежит улицам.\n\n' +
        'Терминалы просыпаются один за другим: NEON DISTRICT, CORP SPIRE, NET VAULT. ' +
        'Последний сигнал Оракула гаснет, и впервые за двенадцать лет дождь над районом чистый.\n\n' +
        'Спасибо, что дошёл до конца. Кооп остаётся открыт — помоги друзьям собрать свои ядра.',
    },
  };

  const SECTOR_TITLES = {
    1: 'NEON DISTRICT',
    2: 'CORP SPIRE',
    3: 'NET VAULT',
  };

  const state = {
    ws: null,
    connected: false,
    playerId: null,
    room: (qs.get('room') || localStorage.getItem('cs_room') || 'lobby').toLowerCase(),
    name: localStorage.getItem('cs_name') || ('Runner-' + Math.floor(Math.random() * 900 + 100)),
    map: { w: 60, h: 42, tile: 32, tiles: null },
    level: 1,
    sector: 'NEON DISTRICT',
    gate: null,
    me: null,
    players: [],
    enemies: [],
    items: [],
    chests: [],
    terminals: [],
    projectiles: [],
    effects: [],
    ghosts: [],
    chat: [],
    snapshots: [],
    keys: {},
    mouse: { x: 480, y: 270, worldX: 0, worldY: 0, down: false, right: false },
    touch: {
      enabled: false, stickActive: false, mx: 0, my: 0, block: false, attackHeld: false,
      lastAimX: 0, lastAimY: 0, targetUid: null,
    },
    cam: { x: 0, y: 0 },
    pred: null,
    lastPredInput: 0,
    lastSend: 0,
    lastAutoAttack: 0,
    lastFrame: 0,
    lastHp: null,
    story: null,
    storyEndingShown: false,
    bossSeen: new Set(),
    introShown: false,
    overlay: null,
    invOpen: false,
    storyOpen: false,
    typing: false,
    lastSave: 0,
    lastInvSignature: '',
    lastChatKeys: new Set(),
    hurtFlash: 0,
    shake: { t: 0, mag: 0 },
    renderShake: { x: 0, y: 0 },
    _restoredOnce: false,
    // Railgun beam trails and level-up bursts are client-side transient state.
    // The server sends one-shot effects; we keep them on screen for their
    // declared duration and drop them after.
    railBeams: [],
    levelBursts: [],
  };

  const byId = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => performance.now();
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => Math.random() * (b - a) + a;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function lerpAngle(a, b, t) {
    let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  // ---------------------------------------------------------------------------
  // Isometric projection helpers
  // ---------------------------------------------------------------------------
  function isoPoint(wx, wy) {
    return { x: (wx - wy) * ISO_X, y: (wx + wy) * ISO_Y };
  }

  function worldToScreen(wx, wy) {
    const p = isoPoint(wx, wy);
    return { x: p.x - state.cam.x, y: p.y - state.cam.y };
  }

  function screenToWorld(sx, sy) {
    const u = (sx + state.cam.x) / ISO_X;
    const v = (sy + state.cam.y) / ISO_Y;
    return { x: (u + v) / 2, y: (v - u) / 2 };
  }

  // World direction angle -> screen direction angle. Used for sprites, weapon
  // aim, slashes and dash trails so they line up with the projected ground.
  function isoAngle(a) {
    const c = Math.cos(a || 0);
    const s = Math.sin(a || 0);
    return Math.atan2((c + s) * ISO_Y, (c - s) * ISO_X);
  }

  function hashString(s) {
    s = String(s || 'x');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967295;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------
  function saveLocal(force = false) {
    const t = now();
    if (!force && t - state.lastSave < 1500) return;
    state.lastSave = t;
    localStorage.setItem('cs_name', state.name);
    localStorage.setItem('cs_room', state.room);
    const me = state.me;
    if (!me) return;
    try {
      localStorage.setItem('cs_progress', JSON.stringify({
        lvl: me.lvl, xp: me.xp, xpNext: me.xpNext, credits: me.credits, stims: me.stims,
        str: me.str, dex: me.dex, inv: me.inv, weaponUid: me.weaponUid,
        armor: me.armor, implant: me.implant, maxHp: me.maxHp, maxSt: me.maxSt,
      }));
    } catch { /* storage can be full or disabled */ }
  }

  function loadProgress() {
    try { return JSON.parse(localStorage.getItem('cs_progress') || 'null'); } catch { return null; }
  }

  // ---------------------------------------------------------------------------
  // Small UI helpers
  // ---------------------------------------------------------------------------
  function showOverlay(title, text, btn = 'Ок', action = null) {
    byId('overlay-title').textContent = title;
    byId('overlay-text').textContent = text;
    byId('overlay-btn').textContent = btn;
    // The restart option is offered after finishing the campaign (and while
    // dead, where the overlay is not used but the button stays hidden).
    byId('overlay-restart').classList.toggle('hidden', !state.story?.ending);
    state.overlay = action;
    byId('overlay').classList.remove('hidden');
  }
  function hideOverlay() {
    byId('overlay').classList.add('hidden');
    state.overlay = null;
  }
  byId('overlay-btn').addEventListener('click', () => {
    const a = state.overlay;
    hideOverlay();
    if (a) a();
  });

  function setNetStatus(text, ok) {
    const el = byId('net-status');
    el.textContent = text;
    el.style.color = ok ? '#7dffb0' : '#ff9ab0';
  }

  function addLog(text, cls = '') {
    const box = byId('log');
    const p = document.createElement('p');
    if (cls) p.className = cls;
    p.textContent = text;
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
    while (box.children.length > 80) box.removeChild(box.firstChild);
  }

  function updateInvite() {
    const canonicalHost = 'cyber-souls.95.165.105.224.nip.io';
    const host = location.hostname;
    const bareIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    const origin = (bareIp || host === canonicalHost)
      ? `https://${canonicalHost}`
      : location.origin;
    byId('invite-link').value = `${origin}${location.pathname}?room=${encodeURIComponent(state.room)}`;
  }
  byId('copy-link').addEventListener('click', async () => {
    updateInvite();
    try {
      await navigator.clipboard.writeText(byId('invite-link').value);
      addLog('Ссылка скопирована.', 'good');
    } catch {
      byId('invite-link').select();
      document.execCommand('copy');
      addLog('Ссылка скопирована.', 'good');
    }
  });

  // ---------------------------------------------------------------------------
  // Networking
  // ---------------------------------------------------------------------------
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws?room=${encodeURIComponent(state.room)}&name=${encodeURIComponent(state.name)}`;
    const ws = new WebSocket(url);
    state.ws = ws;
    setNetStatus('подключение...', false);

    ws.addEventListener('open', () => {
      state.connected = true;
      setNetStatus('онлайн', true);
      byId('room-label').textContent = 'Комната: ' + state.room;
      byId('room-code').textContent = state.room;
      byId('p-name').textContent = state.name;
      updateInvite();
      saveLocal(true);
    });
    ws.addEventListener('close', () => {
      state.connected = false;
      state.snapshots = [];
      // Drop transient effects so a stale beam/burst does not survive reconnect.
      state.railBeams = [];
      state.levelBursts = [];
      setNetStatus('отключено (переподключение...)', false);
      setTimeout(connect, 1200);
    });
    ws.addEventListener('error', () => setNetStatus('ошибка сети', false));
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      handleMsg(msg);
    });
  }

  function send(msg) {
    if (state.ws && state.ws.readyState === 1) state.ws.send(JSON.stringify(msg));
  }

  function handleMsg(msg) {
    if (msg.type === 'welcome') {
      state.playerId = msg.playerId;
      state.room = msg.room;
      state.map = msg.map;
      state.level = msg.level || 1;
      state.sector = msg.sector || SECTOR_TITLES[state.level] || 'NEON DISTRICT';
      if (msg.story) state.story = msg.story;
      byId('room-code').textContent = msg.room;
      byId('room-label').textContent = 'Комната: ' + msg.room;
      state.name = msg.name || state.name;
      localStorage.setItem('cs_name', state.name);
      localStorage.setItem('cs_room', state.room);
      updateInvite();
      addLog(`Подключено к комнате ${msg.room} как ${msg.name}.`, 'good');
      maybeShowIntro();
    } else if (msg.type === 'state') {
      applyState(msg);
    } else if (msg.type === 'level') {
      // The server swapped the whole tile grid for the next sector. Drop stale
      // interpolation snapshots and reset the camera so the first frame after
      // the transition is stable.
      state.map = msg.map;
      state.level = msg.level || state.level;
      state.sector = msg.sector || SECTOR_TITLES[state.level] || state.sector;
      if (msg.title) state.sectorTitle = msg.title;
      if (msg.story) state.story = msg.story;
      state.gate = null;
      state.snapshots = [];
      state.bossSeen.clear();
      state.cam.ready = false;
      state.pred = null;
      state.lastHp = null;
      state.hurtFlash = 0;
      if (msg.restart) {
        state.storyEndingShown = false;
        state._restoredOnce = true;
        try { localStorage.removeItem('cs_progress'); } catch { /* ignore */ }
        addLog('Новая игра: район, сектора и боссы сброшены.', 'good');
        showOverlay('НОВАЯ ИГРА', `${state.sector}\n\nРайон снова под контролем корпорации. Шесть Стражей ждут.`, 'ВПЕРЁД');
        return;
      }
      addLog(`Сектор ${state.level}: ${state.sector}.`, 'good');
      showOverlay(
        `СЕКТОР ${state.level}`,
        `${state.sector}\n\n${msg.title || ''}\n\nНовые Стражи, новые улицы. Найди терминалы и ядра.`,
        'ВПЕРЁД'
      );
    } else if (msg.type === 'chat') {
      state.chat = msg.chat || [];
      renderChat();
    } else if (msg.type === 'error') {
      addLog(msg.message || 'Ошибка', 'bad');
      showOverlay('Ошибка', msg.message || 'Ошибка подключения', 'Ок');
    }
  }

  function applyState(msg) {
    const rt = now();
    const prevMe = state.me;
    state.players = msg.players || [];
    state.enemies = msg.enemies || [];
    state.items = msg.items || [];
    state.chests = msg.chests || [];
    state.terminals = msg.terminals || [];
    state.projectiles = msg.projectiles || [];
    state.chat = msg.chat || [];
    state.ghosts = msg.ghosts || [];
    if (msg.story) state.story = msg.story;
    if (msg.level) state.level = msg.level;
    if (msg.sector) state.sector = msg.sector;
    if ('gate' in msg) state.gate = msg.gate;

    state.snapshots.push({
      rt,
      players: state.players,
      enemies: state.enemies,
      projectiles: state.projectiles,
    });
    while (state.snapshots.length > 32 || (state.snapshots.length > 2 && rt - state.snapshots[0].rt > 3200)) {
      state.snapshots.shift();
    }

    if (msg.effects && msg.effects.length) {
      for (const e of msg.effects) spawnEffect(e);
    }

    state.me = state.players.find((p) => p.id === state.playerId) || null;

    // Damage feedback before the HUD is repainted.
    if (state.me) {
      if (state.lastHp != null && state.me.hp < state.lastHp - 0.01) {
        state.hurtFlash = Math.min(0.6, state.hurtFlash + 0.33);
        addShake(4.5, 180);
      }
      state.lastHp = state.me.hp;
    }

    if (state.me && !state._restoredOnce) {
      state._restoredOnce = true;
      const prog = loadProgress();
      if (prog) {
        send({
          type: 'restore',
          data: {
            lvl: prog.lvl, str: prog.str, dex: prog.dex, credits: prog.credits,
            stims: prog.stims,
            inv: (prog.inv || []).map((i) => ({ kind: i.kind, id: i.id, upgradeLv: i.upgradeLv })),
            weaponId: (prog.inv || []).find((i) => i.uid === prog.weaponUid)?.id || null,
            armorId: prog.armor?.id || null,
            implantId: prog.implant?.id || null,
          },
        });
      }
    }

    syncPrediction(state.me, prevMe);
    maybeBossIntro();
    maybeShowStoryEnding();
    renderHud();
    renderPlayers();
    renderChat();
    renderStory();
    saveLocal();
  }

  // ---------------------------------------------------------------------------
  // Story UI
  // ---------------------------------------------------------------------------
  function defeatedSet() {
    return new Set(state.story?.defeated || []);
  }

  function storyTotal() {
    const bossCount = Object.keys(STORY.bosses).length;
    return Math.max(bossCount, Number(state.story?.total) || bossCount);
  }

  function storyCores() {
    return clamp(Number(state.story?.cores) || 0, 0, storyTotal());
  }

  function renderStory() {
    const cores = storyCores();
    const total = storyTotal();
    // Chapters advance by sector; objectives advance one per collected core.
    const chapter = state.story?.ending ? 6
      : state.level >= 3 ? 5
      : state.level === 2 ? 4
      : Math.min(3, cores);
    const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
    const sectorName = state.sector || SECTOR_TITLES[state.level] || SECTOR_TITLES[1];
    const chapterText = `Сектор ${state.level || 1}: ${sectorName} // Глава ${numerals[chapter]} — ${STORY.chapters[chapter]}`;
    const objective = state.story?.ending
      ? STORY.objectives[STORY.objectives.length - 1]
      : STORY.objectives[Math.min(cores, STORY.objectives.length - 1)];
    byId('story-chapter').textContent = chapterText;
    byId('story-objective').textContent = objective;

    const defeated = defeatedSet();
    const bossIds = Object.keys(STORY.bosses);
    const dotWrap = byId('story-cores');
    dotWrap.innerHTML = bossIds.map((id, i) => {
      const filled = defeated.has(id) || i < cores;
      const current = !filled && i === cores && !state.story?.ending;
      return `<span class="core-dot ${filled ? 'filled' : ''} ${current ? 'current' : ''}" title="${esc(STORY.bosses[id].title)}"></span>`;
    }).join('') + `<span class="core-label">${cores}/${total} ядер</span>`;

    // Compact in-canvas tracker used when the sidebar is hidden on phones.
    byId('game-story-chapter').textContent = chapterText;
    byId('game-story-objective').textContent = objective;
    byId('game-story-cores').textContent = `${cores}/${total} ядер`;

    renderChronicle();
  }

  function renderChronicle() {
    if (!state.storyOpen) return;
    const defeated = defeatedSet();
    const entries = [];
    entries.push(`<div class="story-entry"><b>ТРИ СЕКТОРА // ШЕСТЬ ЯДЕР</b><div>NEON DISTRICT, CORP SPIRE и NET VAULT отключены от корпоративной сети. Шесть Стражей удерживают ядра питания. Терминалы сохранили последние сообщения жителей.</div></div>`);
    for (const [id, b] of Object.entries(STORY.bosses)) {
      const done = defeated.has(id);
      entries.push(`<div class="story-entry boss-entry ${done ? 'done' : ''}">
        <span class="status">${done ? 'ПОВЕРЖЕН' : 'АКТИВЕН'}</span>
        <b>${esc(b.title)}</b>
        <div class="story-hint">${esc(b.hint)}</div>
        <div class="story-quote">${esc(b.quote)}</div>
        <div>${esc(b.lore)}</div>
      </div>`);
    }
    if (state.story?.ending) {
      entries.push(`<div class="story-entry done"><b>ФИНАЛ // РАЙОН СВОБОДЕН</b><div>Все шесть ядер собраны. Корпоративная сеть падает, терминалы просыпаются, а дождь над районом впервые становится чистым.</div></div>`);
    }
    byId('story-body').innerHTML = entries.join('');
  }

  function toggleStory(force) {
    state.storyOpen = force == null ? !state.storyOpen : !!force;
    byId('story-modal').classList.toggle('hidden', !state.storyOpen);
    if (state.storyOpen) renderChronicle();
  }
  byId('chronicle-btn').addEventListener('click', () => toggleStory(true));
  byId('story-close').addEventListener('click', () => toggleStory(false));
  function requestRestart() {
    if (!state.connected) return;
    if (!window.confirm('Начать заново? Все сектора, боссы и прогресс персонажей в этой комнате будут сброшены.')) return;
    send({ type: 'restart' });
    toggleStory(false);
    toggleInventory(false);
    hideOverlay();
  }
  document.querySelectorAll('.restart-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); requestRestart(); });
  });
  const gameStory = byId('game-story');
  gameStory.addEventListener('click', () => toggleStory(true));
  gameStory.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleStory(true);
    }
  });
  byId('story-modal').addEventListener('click', (e) => {
    if (e.target.id === 'story-modal') toggleStory(false);
  });

  function maybeShowIntro() {
    if (state.introShown) return;
    state.introShown = true;
    const key = STORY_KEY + state.room;
    let seen = false;
    try { seen = localStorage.getItem(key) === '1'; } catch { /* ignore */ }
    if (seen) return;
    try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
    showOverlay(STORY.intro.title, STORY.intro.text, 'В РАЙОН');
  }

  let bossBannerTimer = 0;
  function showBossBanner(boss) {
    const kicker = byId('boss-banner-kicker');
    if (kicker) kicker.textContent = `ТРЕВОГА // СЕКТОР ${state.level || 1}`;
    byId('boss-banner-title').textContent = boss.title;
    byId('boss-banner-quote').textContent = boss.quote;
    const el = byId('boss-banner');
    el.classList.remove('hidden');
    clearTimeout(bossBannerTimer);
    bossBannerTimer = setTimeout(() => el.classList.add('hidden'), 4200);
  }

  function maybeBossIntro() {
    const focus = state.pred || state.me;
    if (!focus) return;
    const fx = focus.x + 8;
    const fy = focus.y + 8;
    for (const e of state.enemies) {
      if (!e.boss || !e.alive || state.bossSeen.has(e.id)) continue;
      if (Math.hypot((e.x + e.w / 2) - fx, (e.y + e.h / 2) - fy) > 460) continue;
      state.bossSeen.add(e.id);
      const story = STORY.bosses[e.id];
      if (story) {
        showBossBanner(story);
        addLog(`${story.title}: ${story.quote}`, 'bad');
      }
      break;
    }
  }

  function maybeShowStoryEnding() {
    if (!state.story?.ending || state.storyEndingShown) return;
    state.storyEndingShown = true;
    showOverlay(STORY.ending.title, STORY.ending.text, 'Остаться в районе');
    addLog('Все шесть ядер собраны. Район свободен.', 'good');
  }

  // ---------------------------------------------------------------------------
  // HUD
  // ---------------------------------------------------------------------------
  function renderChat() {
    const fresh = [];
    const seen = state.lastChatKeys;
    for (const m of state.chat) {
      const key = `${m.t || 0}:${m.type}:${m.name || ''}:${m.text || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(m);
    }
    while (seen.size > 200) seen.delete(seen.values().next().value);
    for (const m of fresh) {
      if (m.type === 'chat') addLog(`${m.name}: ${m.text}`, '');
      else addLog(m.text, '');
    }
  }

  function renderHud() {
    const me = state.me;
    if (!me) return;
    byId('p-name').textContent = me.name;
    byId('hp-bar').style.width = clamp(me.hp / me.maxHp * 100, 0, 100) + '%';
    byId('st-bar').style.width = clamp(me.st / me.maxSt * 100, 0, 100) + '%';
    byId('hp-text').textContent = `${Math.ceil(me.hp)}/${me.maxHp}`;
    byId('st-text').textContent = `${Math.ceil(me.st)}/${me.maxSt}`;
    byId('lvl').textContent = me.lvl;
    byId('credits').textContent = me.credits;
    byId('stims').textContent = me.stims;
    byId('attrs').textContent = `${me.str || 0}/${me.dex || 0}`;
    byId('weapon-name').textContent = me.weapon
      ? `${me.weapon.name}${me.weapon.upgradeLv ? ` +${me.weapon.upgradeLv}` : ''} (${me.weapon.dmg || '?'})`
      : 'Без оружия';
    const armor = me.armor ? me.armor.name : 'без брони';
    const imp = me.implant ? me.implant.name : 'без импланта';
    byId('equip-stats').textContent = `${armor} • ${imp}` + (me.weapon ? ` • ${me.weapon.type === 'melee' ? 'ближний' : 'дальний'}` : '');
    byId('touch-respawn').classList.toggle('hidden', !me.dead);
    byId('touch-restart').classList.toggle('hidden', !me.dead);
    byId('mv-hp').style.width = clamp(me.hp / me.maxHp * 100, 0, 100) + '%';
    byId('mv-st').style.width = clamp(me.st / me.maxSt * 100, 0, 100) + '%';
    byId('mv-lvl').textContent = `Lv.${me.lvl}`;
    byId('mv-stim').textContent = `✚ ${me.stims}`;
    byId('mv-credits').textContent = `¤ ${me.credits}`;
    renderInventory(me);
  }

  function renderPlayers() {
    const box = byId('players-list');
    box.innerHTML = state.players.map((p) => {
      const me = p.id === state.playerId ? ' (ты)' : '';
      const dead = p.dead ? ' <span class="muted">[погиб]</span>' : '';
      return `<div class="player-row"><span class="dot"></span><span>${esc(p.name)}${me}${dead}</span><span class="muted">${Math.ceil(p.hp)}/${p.maxHp}</span></div>`;
    }).join('');
  }

  const KIND_RU = { weapon: 'оружие', armor: 'броня', implant: 'имплант', stim: 'стимпак', credits: 'кредиты' };
  function kindRu(k) { return KIND_RU[k] || k || 'предмет'; }
  function rarityColor(r) { return Art.rarityColor(r); }

  function itemIcon(it) {
    if (!it) return '❔';
    if (it.kind === 'credits') return '¤';
    if (it.kind === 'stim') return '✚';
    if (it.kind === 'armor') return '🛡';
    if (it.kind === 'implant') return '⌬';
    if (it.kind === 'weapon') {
      if (it.type === 'ranged' || Art.RANGED_IDS.has(it.id)) return '⌖';
      return '⚔';
    }
    return '◆';
  }

  function invSignature(me) {
    const inv = (me.inv || []).map((i) => `${i.uid}:${i.upgradeLv || 0}`).join('|');
    return `${me.lvl}|${me.weaponUid}|${me.armor?.id || ''}|${me.implant?.id || ''}|${inv}`;
  }

  function renderInventory(me, force = false) {
    const sig = invSignature(me);
    if (!force && sig === state.lastInvSignature) return;
    state.lastInvSignature = sig;
    renderInventory._last = now();

    const items = me.inv || [];
    const box = byId('inventory');
    if (!items.length) box.innerHTML = '<div class="inv-empty">Пусто</div>';
    else {
      box.innerHTML = items.slice(0, 6).map((it, i) => {
        const eq = (it.kind === 'weapon' && me.weaponUid === it.uid)
          || (it.kind === 'armor' && me.armor && me.armor.id === it.id)
          || (it.kind === 'implant' && me.implant && me.implant.id === it.id);
        return `<div class="inv-item ${eq ? 'equipped' : ''}">
          <div class="inv-left"><span class="ico">${itemIcon(it)}</span><div><div class="inv-name">${i + 1}. ${esc(it.name)}${it.upgradeLv ? ` +${it.upgradeLv}` : ''}</div><div class="inv-meta">${esc(kindRu(it.kind))}${it.dmg ? ` • урон ${it.dmg}` : ''}${it.def ? ` • защ ${it.def}` : ''}</div></div></div>
          <div class="inv-right">${eq ? '[экип]' : ''}</div>
        </div>`;
      }).join('');
    }

    const full = byId('inventory-full');
    full.innerHTML = items.map((it, i) => {
      const eq = (it.kind === 'weapon' && me.weaponUid === it.uid)
        || (it.kind === 'armor' && me.armor && me.armor.id === it.id)
        || (it.kind === 'implant' && me.implant && me.implant.id === it.id);
      const stats = it.kind === 'weapon'
        ? `Урон: ${it.dmg}${it.upgradeLv ? ` (+${it.upgradeLv})` : ''}<br/>Дальность: ${it.range}<br/>КД: ${(it.cd / 1000).toFixed(2)}с<br/>Стамина: ${it.stamina}`
        : it.kind === 'armor' ? `Защита: ${it.def}`
        : it.kind === 'implant' ? `Эффект: ${it.effect} +${it.value}`
        : 'Расходник';
      return `<div class="inv-card ${eq ? 'equipped' : ''}" data-uid="${it.uid}" style="border-left:3px solid ${rarityColor(it.rarity)}">
        <div class="inv-card-top"><span class="ico big">${itemIcon(it)}</span><div><div class="name">${i + 1}. ${esc(it.name)}${it.upgradeLv ? ` +${it.upgradeLv}` : ''}</div><div class="type">${esc(kindRu(it.kind))} ${it.rarity ? `• ${esc(it.rarity)}` : ''}</div></div></div>
        <div class="stats">${stats}</div>
        <div class="eq">${eq ? 'Экипировано' : 'Клик — экипировать'}</div>
      </div>`;
    }).join('') || '<div class="inv-empty">Инвентарь пуст.</div>';

    full.querySelectorAll('.inv-card').forEach((card) => {
      card.onclick = () => send({ type: 'equip', uid: card.dataset.uid });
    });

    const cost = 30 + (me.lvl || 1) * 20;
    const w = me.weapon;
    const wCost = w ? (40 + ((w.upgradeLv || 0) * 35)) : 0;
    byId('upgrade-cost').textContent = `Прокачка стата: ${cost} кр.` + (w ? ` • Оружие: ${wCost} кр.` : '');
  }

  function toggleInventory(force) {
    state.invOpen = force == null ? !state.invOpen : !!force;
    byId('inventory-modal').classList.toggle('hidden', !state.invOpen);
    if (state.invOpen && state.me) renderInventory(state.me, true);
  }
  byId('inv-close').addEventListener('click', () => toggleInventory(false));
  byId('inventory-modal').addEventListener('click', (e) => { if (e.target.id === 'inventory-modal') toggleInventory(false); });
  byId('open-inv-btn').addEventListener('click', () => toggleInventory(true));
  document.querySelectorAll('[data-upgrade]').forEach((btn) => btn.addEventListener('click', () => {
    send({ type: 'upgrade', stat: btn.dataset.upgrade });
  }));
  byId('upgrade-weapon').addEventListener('click', () => send({ type: 'upgradeWeapon' }));

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  function readMoveInput() {
    let mx = 0, my = 0;
    if (state.touch.enabled && state.touch.stickActive) {
      mx = state.touch.mx;
      my = state.touch.my;
    } else {
      const k = state.keys;
      mx = (k['arrowright'] || k['d'] || k['в'] ? 1 : 0) - (k['arrowleft'] || k['a'] || k['ф'] ? 1 : 0);
      my = (k['arrowdown'] || k['s'] || k['ы'] ? 1 : 0) - (k['arrowup'] || k['w'] || k['ц'] ? 1 : 0);
    }
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    // Screen-space intent (W = up on screen) -> world axes. In the isometric
    // view world +X goes down-right and world +Y goes down-left, so a screen
    // right/up vector is a 45° world direction.
    const wx = (mx + my) * Math.SQRT1_2;
    const wy = (my - mx) * Math.SQRT1_2;
    return { mx: wx, my: wy };
  }

  function findAutoTarget() {
    const me = state.pred || state.me;
    if (!me) return null;
    const fx = me.x + 8, fy = me.y + 8;
    let best = null, bd = 560;
    for (const e of state.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot((e.x + e.w / 2) - fx, (e.y + e.h / 2) - fy);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function getAimPoint() {
    if (state.touch.enabled) {
      const target = findAutoTarget();
      if (target) {
        state.touch.targetUid = target.uid;
        return { x: target.x + target.w / 2, y: target.y + target.h / 2 };
      }
      state.touch.targetUid = null;
      const me = state.pred || state.me;
      const mv = readMoveInput();
      if (me && Math.hypot(mv.mx, mv.my) > 0.08) {
        state.touch.lastAimX = me.x + 8 + mv.mx * 120;
        state.touch.lastAimY = me.y + 8 + mv.my * 120;
      } else if (me && !state.touch.lastAimX) {
        state.touch.lastAimX = me.x + 8 + Math.cos(me.dir || 0) * 100;
        state.touch.lastAimY = me.y + 8 + Math.sin(me.dir || 0) * 100;
      }
      return { x: state.touch.lastAimX || 0, y: state.touch.lastAimY || 0 };
    }
    return screenToWorld(state.mouse.x, state.mouse.y);
  }

  function currentInput(extra = {}) {
    const move = readMoveInput();
    const aim = getAimPoint();
    if (state.touch.enabled) {
      state.touch.lastAimX = aim.x;
      state.touch.lastAimY = aim.y;
    }
    return {
      up: move.my < -0.08,
      down: move.my > 0.08,
      left: move.mx < -0.08,
      right: move.mx > 0.08,
      mx: move.mx,
      my: move.my,
      aimX: aim.x,
      aimY: aim.y,
      dash: !!extra.dash,
      attack: !!extra.attack,
      interact: !!extra.interact,
      useStim: !!extra.useStim,
      block: !!(state.mouse.right || state.touch.block),
    };
  }

  function sendInput(extra = {}) {
    send({ type: 'input', input: currentInput(extra) });
  }

  function actionAttack() {
    if (!state.me || state.me.dead) return;
    const aim = getAimPoint();
    const me = state.pred || state.me;
    const w = state.me.weapon;
    const kind = w && w.type === 'melee' ? 'melee' : 'ranged';
    state.lastAutoAttack = now();
    sendInput({ attack: true });
    const staminaCost = w
      ? Math.max(4, (w.stamina || 6) + Math.max(0, Math.floor(((w.dmg || 10) - 12) * 0.2)) - Math.floor((state.me.dex || 0) * 0.5))
      : 6;
    if (state.pred && (state.me.atkCd || 0) <= 60 && state.me.st >= staminaCost) {
      // Railgun has a longer windup so the local client mirrors the server's
      // charge → jolt animation without snapping.
      let dur = kind === 'melee' ? 240 : 150;
      if (w && w.id === 'railgun') dur = 400;
      state.pred.atkDur = dur;
      state.pred.atk = dur;
      state.pred.atkKind = kind;
      state.pred.atkDir = Math.atan2(aim.y - (me.y + 8), aim.x - (me.x + 8));
    }
  }

  function actionDash() {
    if (!state.me || state.me.dead) return;
    if (state.me.st < 20 || (state.me.dashCd || 0) > 80) { sendInput({ dash: true }); return; }
    const aim = getAimPoint();
    const me = state.pred || state.me;
    const mv = readMoveInput();
    let dx = mv.mx, dy = mv.my;
    if (Math.hypot(dx, dy) < 0.08) {
      dx = Math.cos(state.me.dir || 0);
      dy = Math.sin(state.me.dir || 0);
    }
    const l = Math.hypot(dx, dy) || 1;
    sendInput({ dash: true });
    if (state.pred) {
      state.pred.dashTime = DASH_TIME;
      state.pred.dashDur = DASH_TIME;
      state.pred.dashDir = Math.atan2(dy, dx);
      state.pred.dashVx = (dx / l) * DASH_SPEED;
      state.pred.dashVy = (dy / l) * DASH_SPEED;
      state.pred.atkDir = Math.atan2(aim.y - (me.y + 8), aim.x - (me.x + 8));
    }
  }

  function actionInteract() { if (state.me && !state.me.dead) sendInput({ interact: true }); }
  function actionStim() { if (state.me && !state.me.dead) sendInput({ useStim: true }); }
  function actionRespawn() { send({ type: 'respawn' }); }

  function actionEquipSlot(n) {
    const me = state.me;
    if (!me) return;
    const it = (me.inv || [])[n - 1];
    if (it) send({ type: 'equip', uid: it.uid });
  }

  // Keyboard
  window.addEventListener('keydown', (e) => {
    if (state.typing) {
      if (e.key === 'Escape') byId('chat-input').blur();
      return;
    }
    const k = e.key.toLowerCase();
    if (!byId('name-modal').classList.contains('hidden')) return;
    state.keys[k] = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();

    if (k === 'i' || k === 'ш') toggleInventory();
    if (k === 'escape') {
      if (state.invOpen) toggleInventory(false);
      if (state.storyOpen) toggleStory(false);
    }
    if (k === 'h' || k === 'р') actionStim();
    if (k === 'e' || k === 'у') actionInteract();
    if (k === 'r' || k === 'к') actionRespawn();
    if (k === 'j' || k === 'о') actionAttack();
    if (k === 'shift' || k === 'k' || k === 'л' || k === ' ') actionDash();
    if (k === 'u' || k === 'г') toggleInventory(true);
    if (k >= '1' && k <= '6') actionEquipSlot(Number(k));
    if (k === 'enter' && !state.invOpen && !state.storyOpen) {
      e.preventDefault();
      byId('chat-input').focus();
    }
  });
  window.addEventListener('keyup', (e) => { state.keys[e.key.toLowerCase()] = false; });
  window.addEventListener('blur', () => {
    state.keys = {};
    state.mouse.down = false;
    state.mouse.right = false;
    state.touch.attackHeld = false;
    state.touch.block = false;
  });

  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    state.mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
    state.mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!byId('name-modal').classList.contains('hidden')) return;
    if (e.button === 0) {
      state.mouse.down = true;
      actionAttack();
    }
    if (e.button === 2) {
      state.mouse.right = true;
      sendInput();
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) state.mouse.down = false;
    if (e.button === 2) { state.mouse.right = false; sendInput(); }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const chatInput = byId('chat-input');
  chatInput.addEventListener('focus', () => { state.typing = true; });
  chatInput.addEventListener('blur', () => { state.typing = false; });
  byId('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (text) send({ type: 'chat', text });
    chatInput.value = '';
    chatInput.blur();
  });

  // ---------------------------------------------------------------------------
  // Touch controls
  // ---------------------------------------------------------------------------
  function setupTouch() {
    const mq = window.matchMedia ? (q) => matchMedia(q).matches : () => false;
    const mobile = mq('(pointer: coarse)') || (mq('(hover: none)') && navigator.maxTouchPoints > 0);
    if (!mobile) return;
    state.touch.enabled = true;
    byId('touch-ui').classList.add('active');
    byId('touch-ui').setAttribute('aria-hidden', 'false');

    const stick = byId('touch-stick');
    const knob = byId('touch-knob');
    let stickId = null;

    const updateStick = (e) => {
      const r = stick.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const max = r.width * 0.32;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const d = Math.hypot(dx, dy);
      if (d > max) { dx = dx / d * max; dy = dy / d * max; }
      state.touch.mx = dx / max;
      state.touch.my = dy / max;
      state.touch.stickActive = true;
      // Aim in world space: the stick is screen-aligned, so rotate its
      // direction into the isometric world axes just like readMoveInput().
      const wx = (state.touch.mx + state.touch.my) * Math.SQRT1_2;
      const wy = (state.touch.my - state.touch.mx) * Math.SQRT1_2;
      const base = state.pred || state.me || { x: 0, y: 0 };
      state.touch.lastAimX = base.x + 8 + wx * 120;
      state.touch.lastAimY = base.y + 8 + wy * 120;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const dead = Math.hypot(state.touch.mx, state.touch.my) < 0.12;
      if (dead) { state.touch.mx = 0; state.touch.my = 0; }
    };

    const resetStick = () => {
      stickId = null;
      state.touch.stickActive = false;
      state.touch.mx = 0;
      state.touch.my = 0;
      knob.style.transform = 'translate(0px, 0px)';
    };

    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stickId = e.pointerId;
      try { stick.setPointerCapture(e.pointerId); } catch { /* optional */ }
      updateStick(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (stickId !== e.pointerId) return;
      e.preventDefault();
      updateStick(e);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      stick.addEventListener(ev, (e) => {
        if (stickId === e.pointerId) resetStick();
      });
    }

    document.querySelectorAll('[data-touch]').forEach((btn) => {
      const kind = btn.dataset.touch;
      if (kind === 'block') {
        const setBlock = (on) => {
          state.touch.block = on;
          btn.classList.toggle('held', on);
          sendInput();
        };
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          try { btn.setPointerCapture(e.pointerId); } catch { /* optional */ }
          setBlock(true);
        });
        for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
          btn.addEventListener(ev, () => setBlock(false));
        }
      } else if (kind === 'inventory') {
        // Open modals on click (not pointerdown): the modal would otherwise be
        // visible before pointerup and could swallow the same tap as a backdrop.
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleInventory();
        });
      } else {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          btn.classList.add('held');
          if (kind === 'attack') { state.touch.attackHeld = true; actionAttack(); }
          else if (kind === 'dash') actionDash();
          else if (kind === 'interact') actionInteract();
          else if (kind === 'stim') actionStim();
        });
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
          btn.addEventListener(ev, () => {
            btn.classList.remove('held');
            if (kind === 'attack') state.touch.attackHeld = false;
          });
        }
      }
      if (kind !== 'inventory') btn.addEventListener('click', (e) => e.preventDefault());
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    byId('touch-respawn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      actionRespawn();
    });
    byId('touch-restart').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      requestRestart();
    });

    // Keep the browser from scrolling/zooming while playing on the canvas.
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

    // The sidebar disappears in the full-screen phone layout, so the canvas
    // gets a real viewport-sized buffer instead of a stretched 960x540 image.
    const resizeGame = () => {
      const r = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.round(r.width));
      const h = Math.max(220, Math.round(r.height));
      if (canvas.width === w && canvas.height === h) return;
      canvas.width = w;
      canvas.height = h;
      ctx.imageSmoothingEnabled = false;
      state.cam.ready = false;
    };
    resizeGame();
    window.addEventListener('resize', resizeGame);
    window.addEventListener('orientationchange', () => setTimeout(resizeGame, 180));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeGame);
  }
  setupTouch();

  // ---------------------------------------------------------------------------
  // Snapshot interpolation + local prediction
  // ---------------------------------------------------------------------------
  function initPrediction(me) {
    state.pred = {
      x: me.x, y: me.y,
      vx: 0, vy: 0,
      dir: me.dir || 0,
      dashTime: 0, dashDur: DASH_TIME, dashDir: 0, dashVx: 0, dashVy: 0,
      atk: 0, atkDur: me.atkDur || 240, atkKind: me.atkKind || 'melee', atkDir: me.dir || 0,
      corrX: 0, corrY: 0,
    };
  }

  function syncPrediction(me, prevMe) {
    if (!me || me.dead) {
      state.pred = null;
      return;
    }
    if (!state.pred) { initPrediction(me); return; }

    const pred = state.pred;
    const teleported = prevMe && (Math.hypot(me.x - prevMe.x, me.y - prevMe.y) > 120 || (prevMe.dead && !me.dead));
    if (teleported) {
      initPrediction(me);
      return;
    }

    const errX = me.x - pred.x;
    const errY = me.y - pred.y;
    const err = Math.hypot(errX, errY);
    if (err > 140) {
      initPrediction(me);
      return;
    }
    // While the player is actively moving, small network-lag errors are simply
    // left alone: the server catches up when the input stream catches up. The
    // old code pulled prediction backwards every snapshot, which produced the
    // 10 Hz rubber-band/jitter feel. Corrections are still queued for big
    // desyncs (walls/teleports) and are applied smoothly per frame below.
    const mv = readMoveInput();
    const moving = Math.hypot(mv.mx, mv.my) > 0.05 || pred.dashTime > 0;
    if (!moving || err > 70) {
      pred.corrX = errX;
      pred.corrY = errY;
    } else {
      pred.corrX = 0;
      pred.corrY = 0;
    }

    if (me.dash) {
      pred.dashTime = me.dashTime || pred.dashTime;
      pred.dashDur = me.dashDur || DASH_TIME;
      pred.dashDir = Number.isFinite(me.rollDir) ? me.rollDir : pred.dashDir;
      pred.dashVx = Math.cos(pred.dashDir) * DASH_SPEED;
      pred.dashVy = Math.sin(pred.dashDir) * DASH_SPEED;
    }

    if (me.atk > 0) {
      pred.atk = me.atk;
      pred.atkDur = me.atkDur || pred.atkDur;
      pred.atkKind = me.atkKind || pred.atkKind;
      pred.atkDir = me.atkDir || pred.atkDir;
    }
    if (Number.isFinite(me.dir)) pred.dir = me.dir;
  }

  function canOccupy(x, y, w = 16, h = 16) {
    const tiles = state.map.tiles;
    if (!tiles) return true;
    if (x < 0 || y < 0 || x + w > state.map.w * TILE || y + h > state.map.h * TILE) return false;
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 0.001) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 0.001) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (ty < 0 || tx < 0 || ty >= tiles.length || tx >= tiles[0].length) return false;
        if (tiles[ty][tx] === 1) return false;
      }
    }
    return true;
  }

  function applyPredictionCorrection(pred, dtSec) {
    if (!pred.corrX && !pred.corrY) return;
    const rate = 1 - Math.exp(-10 * dtSec);
    pred.x += pred.corrX * rate;
    pred.y += pred.corrY * rate;
    pred.corrX *= (1 - rate);
    pred.corrY *= (1 - rate);
    if (Math.abs(pred.corrX) < 0.1) pred.corrX = 0;
    if (Math.abs(pred.corrY) < 0.1) pred.corrY = 0;
  }

  function updatePrediction(dt) {
    const me = state.me;
    if (!me || me.dead || !state.pred) return;
    const pred = state.pred;
    const dtSec = dt / 1000;

    const aim = getAimPoint();
    pred.dir = Math.atan2(aim.y - (pred.y + 8), aim.x - (pred.x + 8));
    pred.atk = Math.max(0, pred.atk - dt);
    if (pred.atk <= 0) pred.atkKind = null;

    if (pred.dashTime > 0) {
      pred.dashTime = Math.max(0, pred.dashTime - dt);
      const nx = pred.x + pred.dashVx * dtSec;
      const ny = pred.y + pred.dashVy * dtSec;
      if (canOccupy(nx, pred.y)) pred.x = nx;
      if (canOccupy(pred.x, ny)) pred.y = ny;
      pred.vx = pred.dashVx;
      pred.vy = pred.dashVy;
      return;
    }

    const mv = readMoveInput();
    const blocking = state.mouse.right || state.touch.block;
    pred.vx = 0;
    pred.vy = 0;
    if (Math.hypot(mv.mx, mv.my) > 0.03) {
      const mul = blocking ? 0.55 : 1;
      const nx = pred.x + mv.mx * PLAYER_SPEED * mul * dtSec;
      const ny = pred.y + mv.my * PLAYER_SPEED * mul * dtSec;
      if (canOccupy(nx, pred.y)) pred.x = nx;
      if (canOccupy(pred.x, ny)) pred.y = ny;
      pred.vx = mv.mx * PLAYER_SPEED * mul;
      pred.vy = mv.my * PLAYER_SPEED * mul;
    }
    pred.x = clamp(pred.x, 2, state.map.w * TILE - 18);
    pred.y = clamp(pred.y, 2, state.map.h * TILE - 18);
    applyPredictionCorrection(pred, dtSec);

    // A regular send keeps the authoritative player walking in the same
    // direction even if input changes happen between packets.
    state.lastPredInput = now();
  }

  function blendEntities(aArr, bArr, key, alpha, extrapolateSec) {
    const aMap = new Map((aArr || []).map((e) => [e[key], e]));
    const out = [];
    for (const b of bArr || []) {
      const a = aMap.get(b[key]);
      if (!a) { out.push(b); continue; }
      if (a.alive === false || b.alive === false) { out.push(b); continue; }
      const x = lerp(a.x, b.x, alpha) + (extrapolateSec ? (b.vx || 0) * extrapolateSec : 0);
      const y = lerp(a.y, b.y, alpha) + (extrapolateSec ? (b.vy || 0) * extrapolateSec : 0);
      const dir = Number.isFinite(a.dir) && Number.isFinite(b.dir) ? lerpAngle(a.dir, b.dir, alpha) : b.dir;
      out.push({ ...b, x, y, dir });
    }
    return out;
  }

  function sampleSnapshot(renderTime) {
    const buf = state.snapshots;
    if (!buf.length) {
      return { players: state.players, enemies: state.enemies, projectiles: state.projectiles };
    }
    let a = buf[0], b = buf[0];
    if (buf.length > 1) {
      let found = false;
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].rt <= renderTime && buf[i + 1].rt >= renderTime) {
          a = buf[i]; b = buf[i + 1]; found = true; break;
        }
      }
      if (!found) {
        if (renderTime <= buf[0].rt) { a = b = buf[0]; }
        else { a = buf[buf.length - 2]; b = buf[buf.length - 1]; }
      }
    }
    const span = b.rt - a.rt;
    const alpha = span > 0 ? clamp((renderTime - a.rt) / span, 0, 1) : 1;
    const extrapolateSec = renderTime > b.rt ? Math.min(renderTime - b.rt, 140) / 1000 : 0;
    return {
      players: blendEntities(a.players, b.players, 'id', alpha, extrapolateSec),
      enemies: blendEntities(a.enemies, b.enemies, 'uid', alpha, extrapolateSec),
      projectiles: blendEntities(a.projectiles, b.projectiles, 'uid', alpha, extrapolateSec),
    };
  }

  // ---------------------------------------------------------------------------
  // Camera
  // ---------------------------------------------------------------------------
  function updateCamera(dt) {
    const focus = state.pred || state.me;
    const meDraw = focus || { x: state.map.w * TILE / 2, y: state.map.h * TILE / 2 };
    const worldW = state.map.w * TILE;
    const worldH = state.map.h * TILE;
    const focusIso = isoPoint(meDraw.x + 8, meDraw.y + 16);
    // Bounds of the projected diamond. The camera slides along the screen
    // plane, not the old top-down world rectangle.
    const left = -worldH * ISO_X;
    const right = worldW * ISO_X;
    const top = 0;
    const bottom = (worldW + worldH) * ISO_Y;
    const targetX = clamp(focusIso.x - canvas.width / 2, left, Math.max(left, right - canvas.width));
    const targetY = clamp(focusIso.y - canvas.height / 2, top, Math.max(top, bottom - canvas.height));
    const k = 1 - Math.exp(-14 * (dt / 1000));
    if (!state.cam.ready) {
      state.cam.x = targetX; state.cam.y = targetY; state.cam.ready = true;
    } else {
      state.cam.x += (targetX - state.cam.x) * k;
      state.cam.y += (targetY - state.cam.y) * k;
    }
    const w = screenToWorld(state.mouse.x, state.mouse.y);
    state.mouse.worldX = w.x;
    state.mouse.worldY = w.y;
  }

  // ---------------------------------------------------------------------------
  // Effects
  // ---------------------------------------------------------------------------
  const fx = [];
  function addShake(mag, t) {
    state.shake.mag = Math.max(state.shake.mag, mag);
    state.shake.t = Math.max(state.shake.t, t);
  }

  function spawnEffect(e) {
    // Railgun beam: server does an instant raycast and sends the endpoints.
    // Client keeps the visual alive for `duration` ms and fades it out.
    if (e.kind === 'rail') {
      state.railBeams.push({
        x1: Number(e.x1) || 0,
        y1: Number(e.y1) || 0,
        x2: Number(e.x2) || 0,
        y2: Number(e.y2) || 0,
        color: e.color || '#7ff6ff',
        startedAt: now(),
        duration: Number(e.duration) || 200,
      });
      return;
    }
    // Level-up burst: short golden ring + sparks around the player.
    if (e.kind === 'levelup') {
      state.levelBursts.push({
        x: Number(e.x) || 0,
        y: Number(e.y) || 0,
        startedAt: now(),
        duration: 1200,
      });
      return;
    }

    const x = Number(e.x) || 0;
    const y = Number(e.y) || 0;
    if (e.kind === 'hit') {
      fx.push({ type: 'text', x, y, text: e.text || '-', color: e.color || '#fff', life: 760, max: 760, vy: -28 });
    } else if (e.kind === 'text') {
      fx.push({ type: 'text', x, y, text: e.text || '', color: e.color || '#fff', life: 1100, max: 1100, vy: -20, big: (e.text || '').length > 12 });
    } else if (e.kind === 'slash') {
      fx.push({ type: 'slash', x, y, ang: e.ang || 0, range: e.range || 30, color: e.color || '#9be7ff', life: 190, max: 190 });
    } else if (e.kind === 'muzzle') {
      for (let i = 0; i < 7; i++) {
        fx.push({ type: 'spark', x, y, vx: Math.cos(e.ang || 0) * rand(30, 150) + rand(-30, 30), vy: Math.sin(e.ang || 0) * rand(30, 150) + rand(-30, 30), life: 220, max: 220, color: e.color || '#fff' });
      }
      fx.push({ type: 'flash', x, y, ang: e.ang || 0, color: e.color || '#fff', life: 80, max: 80 });
    } else if (e.kind === 'warn') {
      fx.push({ type: 'warn', x, y, r: e.r || 40, color: e.color || '#ff8a6a', life: 560, max: 560 });
    } else if (e.kind === 'slam') {
      fx.push({ type: 'slam', x, y, r: e.r || 50, life: 420, max: 420 });
      addShake(5, 180);
    } else if (e.kind === 'line') {
      fx.push({ type: 'line', x, y, ang: e.ang || 0, range: e.range || 100, color: e.color || '#ff8a6a', life: 460, max: 460 });
    } else if (e.kind === 'death') {
      for (let i = 0; i < 12; i++) {
        const a = rand(0, Math.PI * 2);
        fx.push({ type: 'spark', x, y, vx: Math.cos(a) * rand(25, 110), vy: Math.sin(a) * rand(25, 110), life: 600, max: 600, color: '#ff6b8a' });
      }
      addShake(3, 120);
    } else if (e.kind === 'bossdown') {
      fx.push({ type: 'text', x, y: y - 12, text: 'BOSS DOWN', color: '#ffd36a', life: 2000, max: 2000, vy: -8, big: true });
      addShake(10, 500);
    } else if (e.kind === 'dash') {
      for (let i = 0; i < 8; i++) {
        const a = rand(0, Math.PI * 2);
        fx.push({ type: 'spark', x, y, vx: Math.cos(a) * rand(10, 60), vy: Math.sin(a) * rand(10, 60), life: 280, max: 280, color: '#6fdcff' });
      }
    }
  }

  function updateEffects(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const p = fx[i];
      p.life -= dt;
      if (p.type === 'spark') {
        p.x += p.vx * (dt / 1000);
        p.y += p.vy * (dt / 1000);
        p.vx *= 0.94;
        p.vy *= 0.94;
      } else if (p.type === 'text') {
        if (p.vy) p.y += p.vy * (dt / 1000);
      }
      if (p.life <= 0) fx.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------------------
  // World rendering
  // ---------------------------------------------------------------------------
  function tileAt(tx, ty) {
    const tiles = state.map.tiles;
    if (!tiles || ty < 0 || tx < 0 || ty >= tiles.length || tx >= tiles[0].length) return 1;
    return tiles[ty][tx];
  }

  function drawTerminal(t, time, sp) {
    const px = sp.x;
    const py = sp.y;
    const pulse = 0.6 + Math.sin(time * 0.003 + t.x) * 0.25;
    ctx.save();
    if (t.active) {
      ctx.globalAlpha = 0.18 * pulse;
      ctx.fillStyle = '#48f2ff';
      ctx.beginPath(); ctx.ellipse(px + 16, py + 27, 18, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // base
    ctx.fillStyle = '#0e1622';
    ctx.fillRect(px + 5, py + 26, 22, 3);
    ctx.fillStyle = '#1b2839';
    ctx.fillRect(px + 7, py + 8, 18, 19);
    ctx.fillStyle = '#31445e';
    ctx.fillRect(px + 8, py + 9, 16, 2);
    // screen
    const screen = t.active ? '#48f2ff' : '#4b5f78';
    ctx.save();
    ctx.shadowColor = t.active ? '#48f2ff' : 'transparent';
    ctx.shadowBlur = t.active ? 8 : 0;
    ctx.fillStyle = screen;
    ctx.fillRect(px + 10, py + 13, 12, 8);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(px + 11, py + 14, 5, 1);
    // keys / antenna
    ctx.fillStyle = '#0b111b';
    ctx.fillRect(px + 11, py + 23, 4, 2);
    ctx.fillRect(px + 17, py + 23, 4, 2);
    ctx.strokeStyle = '#334b66'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px + 16, py + 8); ctx.lineTo(px + 16, py + 3); ctx.stroke();
    ctx.fillStyle = t.active ? '#7dffb0' : '#ff8a9a';
    ctx.beginPath(); ctx.arc(px + 16, py + 2.5, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawGate(gate, time, sp) {
    const cx = sp.x;
    const cy = sp.y;
    const pulse = 0.55 + Math.sin(time * 0.004) * 0.35;
    ctx.save();
    const hw = TILE * ISO_X * 0.9;
    const hh = TILE * ISO_Y * 0.9;
    ctx.globalAlpha = 0.22 * pulse;
    ctx.fillStyle = '#7dffb0';
    ctx.beginPath();
    ctx.ellipse(cx, cy, hw + 12, hh + 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#7dffb0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh); ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh); ctx.lineTo(cx - hw, cy);
    ctx.closePath(); ctx.stroke();
    ctx.fillStyle = 'rgba(40,90,66,0.75)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh + 3); ctx.lineTo(cx + hw - 3, cy);
    ctx.lineTo(cx, cy + hh - 3); ctx.lineTo(cx - hw + 3, cy);
    ctx.closePath(); ctx.fill();
    // Down-pointing elevator arrow.
    ctx.fillStyle = `rgba(160,255,200,${0.65 + pulse * 0.3})`;
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy - 5); ctx.lineTo(cx + 6, cy - 5);
    ctx.lineTo(cx, cy + 5);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawChest(c, sp) {
    const px = sp.x;
    const py = sp.y;
    ctx.save();
    if (!c.opened) {
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = '#ffd36a';
      ctx.beginPath(); ctx.ellipse(px + 8, py + 20, 13, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = c.opened ? '#302c35' : '#5e3e24';
    ctx.fillRect(px, py + 6, 16, 11);
    ctx.fillStyle = c.opened ? '#1e1c23' : '#3d2617';
    ctx.fillRect(px + 1, py + 13, 14, 2);
    ctx.fillStyle = c.opened ? '#45404a' : '#b07a33';
    ctx.fillRect(px + 1, py + 5, 14, 3);
    ctx.fillStyle = c.opened ? '#25222a' : '#ffd36a';
    ctx.fillRect(px + 7, py + 9, 2, 3);
    ctx.restore();
  }

  function drawBloodstain(blood, sp) {
    const px = sp.x;
    const py = sp.y;
    ctx.save();
    ctx.fillStyle = 'rgba(170,30,64,0.75)';
    ctx.beginPath(); ctx.ellipse(px + 8, py + 14, 7, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,79,138,0.7)';
    ctx.beginPath(); ctx.arc(px + 5, py + 13, 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(px + 12, py + 15, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawLabel(x, y, text, color) {
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    const w = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(x - w / 2 - 3, y - 8, w + 6, 10);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function drawPlayerLabels(players) {
    const me = state.me;
    const focus = state.pred || me;
    for (const p of players) {
      const g = worldToScreen(p.x + 8, p.y + 16);
      if (p.dead) {
        drawLabel(g.x, g.y - 6, p.name + ' (мертв)', '#9aa');
        continue;
      }
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(g.x - 10, g.y - 34, 20, 4);
      ctx.fillStyle = p.id === state.playerId ? '#7dffb0' : '#8ad0ff';
      ctx.fillRect(g.x - 10, g.y - 34, 20 * clamp((p.hp || 0) / (p.maxHp || 1), 0, 1), 2);
      drawLabel(g.x, g.y - 38, p.name, p.id === state.playerId ? '#9ff7ff' : '#ffd5ff');
      if (focus && p.id === state.playerId) {
        // Subtle local marker keeps the controlled character readable in co-op.
        ctx.strokeStyle = 'rgba(125,255,176,0.32)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(g.x, g.y, 9, 3.2, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  function drawEffects() {
    // World radii become ellipses on the isometric ground.
    const RX = Math.SQRT2 * ISO_X;
    const RY = Math.SQRT2 * ISO_Y;
    for (const p of fx) {
      const a = clamp(p.life / p.max, 0, 1);
      const g = worldToScreen(p.x, p.y);
      const x = g.x;
      const y = g.y;
      const ang = isoAngle(p.ang || 0);
      if (p.type === 'text') {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = `bold ${p.big ? 16 : 10}px monospace`;
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 3;
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, x, y);
        ctx.restore();
      } else if (p.type === 'slash') {
        const rx = p.range * 0.82 * RX;
        const ry = p.range * 0.82 * RY;
        ctx.save();
        ctx.globalAlpha = a * 0.85;
        ctx.strokeStyle = p.color;
        ctx.lineCap = 'round';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, ang - 0.55, ang + 0.55); ctx.stroke();
        ctx.globalAlpha = a * 0.3;
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, ang - 0.4, ang + 0.4); ctx.stroke();
        ctx.restore();
      } else if (p.type === 'spark') {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.fillRect(x, y, 2, 2);
        ctx.restore();
      } else if (p.type === 'flash') {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.ellipse(x, y, 12 * (1 - a) + 3, (12 * (1 - a) + 3) * (ISO_Y / ISO_X), 0, ang - 0.2, ang + 0.2);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      } else if (p.type === 'warn') {
        ctx.save();
        ctx.globalAlpha = a * 0.5;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y, p.r * RX, p.r * RY, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = a * 0.12;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(x, y, p.r * RX, p.r * RY, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (p.type === 'slam') {
        const t = 1 - a;
        ctx.save();
        ctx.globalAlpha = a * 0.4;
        ctx.fillStyle = '#ff6b5f';
        ctx.beginPath(); ctx.ellipse(x, y, p.r * (0.6 + t * 0.8) * RX, p.r * (0.6 + t * 0.8) * RY, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = a * 0.8;
        ctx.strokeStyle = '#ffb36b'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(x, y, p.r * (0.5 + t) * RX, p.r * (0.5 + t) * RY, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else if (p.type === 'line') {
        const len = p.range * 0.92;
        ctx.save();
        ctx.globalAlpha = a * 0.75;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Rail beams and level-up bursts live in world-space so they shake with the
  // camera. Both fade based on wall-clock time since receipt.
  function drawTransientBeams() {
    const ts = now();
    if (state.railBeams.length) {
      state.railBeams = state.railBeams.filter((b) => ts - b.startedAt < b.duration);
      for (const b of state.railBeams) {
        const p1 = worldToScreen(b.x1, b.y1);
        const p2 = worldToScreen(b.x2, b.y2);
        Art.drawRailBeam(ctx, {
          ...b,
          x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
          progress: clamp((ts - b.startedAt) / b.duration, 0, 1),
        }, { cam: { x: 0, y: 0 } });
      }
    }
    if (state.levelBursts.length) {
      state.levelBursts = state.levelBursts.filter((b) => ts - b.startedAt < b.duration);
      for (const b of state.levelBursts) {
        const prog = clamp((ts - b.startedAt) / b.duration, 0, 1);
        const p = worldToScreen(b.x, b.y);
        Art.drawLevelUpBurst(ctx, p.x, p.y, prog);
      }
    }
  }

  function drawMinimap(players, enemies) {
    const tiles = state.map.tiles;
    if (!tiles) return;
    const scaleX = mini.width / state.map.w;
    const scaleY = mini.height / state.map.h;
    mctx.clearRect(0, 0, mini.width, mini.height);
    mctx.fillStyle = 'rgba(5,8,14,0.88)';
    mctx.fillRect(0, 0, mini.width, mini.height);
    for (let y = 0; y < state.map.h; y += 2) {
      for (let x = 0; x < state.map.w; x += 2) {
        const t = tiles[y][x];
        if (t === 1) mctx.fillStyle = '#44506a';
        else if (t === 2) mctx.fillStyle = '#1f4a66';
        else if (t === 5) mctx.fillStyle = '#394555';
        else if (t === 6 || t === 3) mctx.fillStyle = '#5a3a2a';
        else if (t === 7) mctx.fillStyle = '#236070';
        else mctx.fillStyle = '#1a2434';
        mctx.fillRect(x * scaleX, y * scaleY, scaleX * 2, scaleY * 2);
      }
    }
    mctx.fillStyle = '#48f2ff';
    for (const t of state.terminals) {
      mctx.fillRect(t.x * scaleX - 1, t.y * scaleY - 1, 3, 3);
    }
    if (state.gate && state.gate.active) {
      mctx.fillStyle = '#7dffb0';
      mctx.fillRect((state.gate.x / TILE) * scaleX - 2, (state.gate.y / TILE) * scaleY - 2, 5, 5);
    }
    for (const e of enemies) {
      if (!e.alive) continue;
      mctx.fillStyle = e.boss ? '#ff4fd8' : '#ff7a7a';
      mctx.fillRect((e.x / TILE) * scaleX, (e.y / TILE) * scaleY, e.boss ? 3 : 2, e.boss ? 3 : 2);
    }
    for (const p of players) {
      mctx.fillStyle = p.id === state.playerId ? '#7dffb0' : '#ffd86a';
      mctx.fillRect((p.x / TILE) * scaleX - 1, (p.y / TILE) * scaleY - 1, 3, 3);
    }
    // Viewport: the isometric screen rectangle projected back to world space
    // becomes a diamond, so draw its axis-aligned bounding box.
    const corners = [
      [0, 0], [canvas.width, 0], [0, canvas.height], [canvas.width, canvas.height],
    ].map(([sx, sy]) => screenToWorld(sx, sy));
    let minWX = Infinity, minWY = Infinity, maxWX = -Infinity, maxWY = -Infinity;
    for (const c of corners) {
      minWX = Math.min(minWX, c.x); maxWX = Math.max(maxWX, c.x);
      minWY = Math.min(minWY, c.y); maxWY = Math.max(maxWY, c.y);
    }
    const vx = clamp((minWX / TILE) * scaleX, 0, mini.width);
    const vy = clamp((minWY / TILE) * scaleY, 0, mini.height);
    const vw = clamp((maxWX / TILE) * scaleX - vx, 0, mini.width - vx);
    const vh = clamp((maxWY / TILE) * scaleY - vy, 0, mini.height - vy);
    mctx.strokeStyle = 'rgba(160,220,255,0.4)';
    mctx.strokeRect(vx, vy, vw, vh);
    mctx.strokeStyle = '#6a8ab0';
    mctx.strokeRect(0.5, 0.5, mini.width - 1, mini.height - 1);
  }

  function drawCrosshair() {
    if (state.touch.enabled) {
      const target = findAutoTarget();
      if (!target) return;
      const g = worldToScreen(target.x + target.w / 2, target.y + target.h / 2);
      const x = g.x;
      const y = g.y;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,120,190,0.8)';
      ctx.lineWidth = 1.2;
      const r = 12;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(x + sx * r, y + sy * r - sy * 4);
        ctx.lineTo(x + sx * r, y + sy * r);
        ctx.lineTo(x + sx * r - sx * 4, y + sy * r);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    const x = state.mouse.x, y = state.mouse.y;
    ctx.strokeStyle = 'rgba(72,242,255,0.65)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 7, y); ctx.lineTo(x - 2, y);
    ctx.moveTo(x + 2, y); ctx.lineTo(x + 7, y);
    ctx.moveTo(x, y - 7); ctx.lineTo(x, y - 2);
    ctx.moveTo(x, y + 2); ctx.lineTo(x, y + 7);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }

  function drawBossBar() {
    const me = state.me;
    if (!me) return;
    const boss = state.enemies.find((e) => e.boss && e.alive && Math.hypot((e.x + e.w / 2) - (me.x + 8), (e.y + e.h / 2) - (me.y + 8)) < 480);
    if (!boss) return;
    const w = 420, h = 12, x = (canvas.width - w) / 2, y = canvas.height - 30;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(x - 3, y - 16, w + 6, h + 20);
    ctx.fillStyle = '#ffb3d8';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(boss.name.toUpperCase() + (boss.phase ? ` // PHASE ${boss.phase}` : ''), canvas.width / 2, y - 4);
    ctx.fillStyle = '#2a111a'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#ff4f8a'; ctx.fillRect(x, y, w * clamp(boss.hp / boss.maxHp, 0, 1), h);
    ctx.strokeStyle = '#ff9ac0'; ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function drawHints() {
    const me = state.me;
    ctx.save();
    // Touch players already have labelled buttons; the keyboard hint would only
    // cover the compact mobile HUD.
    if (!state.touch.enabled) {
      ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.fillRect(8, 8, 250, 16);
      ctx.fillStyle = '#9ad8ff'; ctx.font = '10px monospace'; ctx.textAlign = 'left';
      ctx.fillText('J / ЛКМ — атака • Shift — кувырок • E — действие', 12, 19);
    }
    if (me && me.dead) {
      ctx.fillStyle = 'rgba(0,0,0,0.66)'; ctx.fillRect(canvas.width / 2 - 190, 62, 380, 50);
      ctx.fillStyle = '#ff9ab0'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'center';
      ctx.fillText('ТЫ ПОГИБ', canvas.width / 2, 84);
      ctx.fillStyle = '#fff'; ctx.font = '11px monospace';
      ctx.fillText(state.touch.enabled ? 'Нажми ВОЗРОДИТЬСЯ у терминала' : 'Нажми R, чтобы возродиться у терминала', canvas.width / 2, 102);
    }
    ctx.restore();
  }

  function drawBossArenaTitle() {
    // Intentionally empty placeholder for non-blocking chapter titles.
  }

  function tileHash(x, y) {
    const n = (x * 73856093) ^ (y * 19349663);
    return (n >>> 0) / 4294967295;
  }

  // Raised pseudo-3D wall block. The floor pass draws the wall's top-down
  // texture; this overlays a south-facing extrusion plus a lit top face.
  function drawWallBlock(cx, cy, tx, ty) {
    const hw = TILE * ISO_X;
    const hh = TILE * ISO_Y;
    const top = cy - WALL_H;
    const h = tileHash(tx, ty);

    ctx.fillStyle = '#141b29';
    ctx.beginPath();
    ctx.moveTo(cx - hw, cy); ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx, top + hh); ctx.lineTo(cx - hw, top);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#1e283b';
    ctx.beginPath();
    ctx.moveTo(cx, cy + hh); ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx + hw, top); ctx.lineTo(cx, top + hh);
    ctx.closePath(); ctx.fill();

    // Occasional neon strips running along the wall face.
    if ((tx * 7 + ty * 5) % 4 === 0) {
      ctx.strokeStyle = (tx + ty) % 2 ? 'rgba(255,79,216,0.45)' : 'rgba(72,242,255,0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.55, cy - WALL_H * 0.5);
      ctx.lineTo(cx + hw * 0.55, cy - WALL_H * 0.5);
      ctx.stroke();
    }

    ctx.fillStyle = h > 0.75 ? '#35445f' : '#2c384f';
    ctx.beginPath();
    ctx.moveTo(cx, top - hh); ctx.lineTo(cx + hw, top);
    ctx.lineTo(cx, top + hh); ctx.lineTo(cx - hw, top);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = 'rgba(120,170,240,0.16)';
    ctx.beginPath();
    ctx.moveTo(cx, top - hh * 0.55); ctx.lineTo(cx + hw * 0.55, top);
    ctx.lineTo(cx, top + hh * 0.55); ctx.lineTo(cx - hw * 0.55, top);
    ctx.closePath(); ctx.fill();

    if (h > 0.9) {
      ctx.fillStyle = 'rgba(255,216,130,0.42)';
      ctx.fillRect(cx - 2, top - 2, 3, 2);
    }
    ctx.strokeStyle = 'rgba(150,195,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, top - hh); ctx.lineTo(cx + hw, top);
    ctx.lineTo(cx, top + hh); ctx.lineTo(cx - hw, top);
    ctx.closePath(); ctx.stroke();
  }

  function draw(time) {
    const sample = sampleSnapshot(now() - INTERP_DELAY);
    let players = sample.players || [];
    let enemies = sample.enemies || [];
    const projectiles = sample.projectiles || [];

    // Local player is drawn from prediction so input feels immediate.
    if (state.pred && state.me) {
      const idx = players.findIndex((p) => p.id === state.playerId);
      const local = {
        ...(idx >= 0 ? players[idx] : state.me),
        x: state.pred.x, y: state.pred.y,
        vx: state.pred.vx, vy: state.pred.vy,
        dir: state.pred.dir,
        dash: state.pred.dashTime > 0,
        dashTime: state.pred.dashTime,
        dashDur: state.pred.dashDur,
        rollDir: state.pred.dashDir,
        atk: state.pred.atk,
        atkDur: state.pred.atkDur,
        atkKind: state.pred.atkKind,
        atkDir: state.pred.atkDir,
      };
      if (idx >= 0) players = players.slice().map((p, i) => (i === idx ? local : p));
      else players = players.concat(local);
    }

    const shakeMag = state.shake.t > 0 ? state.shake.mag * clamp(state.shake.t / 180, 0, 1) : 0;
    state.renderShake.x = shakeMag ? rand(-shakeMag, shakeMag) : 0;
    state.renderShake.y = shakeMag ? rand(-shakeMag, shakeMag) : 0;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!state.map.tiles) {
      ctx.fillStyle = '#0a0d14';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#9ad';
      ctx.font = '12px monospace';
      ctx.fillText('Загрузка карты...', 20, 30);
      return;
    }

    const shakeX = state.renderShake.x;
    const shakeY = state.renderShake.y;

    // Ground pass: draw the tile art through the isometric transform. Keeping
    // tiles in one transformed batch makes the floor seamless and cheap.
    ctx.save();
    ctx.setTransform(ISO_X, ISO_Y, -ISO_X, ISO_Y, -state.cam.x + shakeX, -state.cam.y + shakeY);
    for (let y = 0; y < state.map.h; y++) {
      for (let x = 0; x < state.map.w; x++) {
        const c = isoPoint((x + 0.5) * TILE, (y + 0.5) * TILE);
        const px = c.x - state.cam.x;
        const py = c.y - state.cam.y;
        if (px < -60 || px > canvas.width + 60 || py < -60 || py > canvas.height + 70) continue;
        Art.drawTile(ctx, tileAt(x, y), x * TILE, y * TILE, x, y, time);
      }
    }
    ctx.restore();

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // Depth-sorted world sprites: tall wall blocks, pickups, enemies, players.
    const drawables = [];
    for (let y = 0; y < state.map.h; y++) {
      for (let x = 0; x < state.map.w; x++) {
        if (tileAt(x, y) !== 1) continue;
        const c = worldToScreen((x + 0.5) * TILE, (y + 0.5) * TILE);
        if (c.x < -70 || c.x > canvas.width + 70 || c.y < -70 || c.y > canvas.height + 100) continue;
        drawables.push({
          depth: c.y,
          draw: () => drawWallBlock(c.x, c.y, x, y),
        });
      }
    }

    if (state.gate && state.gate.active) {
      const g = worldToScreen(state.gate.x + 16, state.gate.y + 16);
      drawables.push({ depth: g.y, draw: () => drawGate(state.gate, time, g) });
    }

    for (const t of state.terminals) {
      const p = worldToScreen((t.x + 0.5) * TILE, (t.y + 0.5) * TILE);
      const sp = { x: p.x - 16, y: p.y - 22 };
      drawables.push({ depth: p.y, draw: () => drawTerminal(t, time, sp) });
    }

    for (const c of state.chests) {
      const p = worldToScreen(c.x + 8, c.y + 16);
      const sp = { x: p.x - 8, y: p.y - 16 };
      drawables.push({ depth: p.y, draw: () => drawChest(c, sp) });
    }

    for (const p of state.players) {
      if (!p.blood || p.blood.credits <= 0) continue;
      const g = worldToScreen(p.blood.x + 8, p.blood.y + 14);
      const sp = { x: g.x - 8, y: g.y - 14 };
      drawables.push({ depth: g.y, draw: () => drawBloodstain(p.blood, sp) });
    }

    for (const it of state.items) {
      const g = worldToScreen(it.x + 7, it.y + 14);
      const drawn = { ...it, x: g.x - 7, y: g.y - 14 };
      drawables.push({
        depth: g.y,
        draw: () => Art.drawItem(ctx, drawn, { cam: { x: 0, y: 0 }, time }),
      });
    }

    for (const g of state.ghosts || []) {
      const p = worldToScreen(g.x + 8, g.y + 14);
      drawables.push({
        depth: p.y,
        draw: () => {
          ctx.save();
          ctx.globalAlpha = 0.3;
          ctx.fillStyle = '#9ad0ff';
          ctx.fillRect(p.x - 4, p.y - 12, 8, 12);
          ctx.restore();
        },
      });
    }

    for (const e of enemies) {
      if (!e.alive) continue;
      const g = worldToScreen(e.x + e.w / 2, e.y + e.h);
      const drawn = {
        ...e,
        x: g.x - e.w / 2,
        y: g.y - e.h,
        dir: isoAngle(e.dir),
        telegraphAngle: isoAngle(e.telegraphAngle),
      };
      drawables.push({
        depth: g.y,
        draw: () => Art.drawEnemy(ctx, drawn, { cam: { x: 0, y: 0 }, time }),
      });
    }

    for (const p of players) {
      const g = worldToScreen(p.x + 8, p.y + 16);
      const drawn = {
        ...p,
        x: g.x - 8,
        y: g.y - 16,
        dir: isoAngle(p.dir),
        atkDir: isoAngle(p.atkDir),
        rollDir: isoAngle(p.rollDir),
      };
      drawables.push({
        depth: g.y,
        draw: () => Art.drawPlayer(ctx, drawn, { cam: { x: 0, y: 0 }, time, isMe: p.id === state.playerId }),
      });
    }

    for (const pr of projectiles) {
      const g = worldToScreen(pr.x, pr.y);
      const vx = pr.vx || 0;
      const vy = pr.vy || 0;
      const drawn = { ...pr, x: g.x, y: g.y, vx: (vx - vy) * ISO_X, vy: (vx + vy) * ISO_Y };
      drawables.push({
        depth: g.y,
        draw: () => Art.drawProjectile(ctx, drawn, { cam: { x: 0, y: 0 }, time }),
      });
    }

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();

    // Labels stay upright and always above the sprites.
    for (const t of state.terminals) {
      if (state.me && Math.hypot((state.me.x + 8) - (t.x * TILE + 16), (state.me.y + 8) - (t.y * TILE + 16)) < 42) {
        const p = worldToScreen((t.x + 0.5) * TILE, (t.y + 0.5) * TILE);
        drawLabel(p.x, p.y - 34, state.touch.enabled ? 'ДЕЙСТВИЕ' : 'E терминал', '#9ff7ff');
      }
    }
    if (state.gate && state.gate.active && state.me
      && Math.hypot((state.me.x + 8) - (state.gate.x + 16), (state.me.y + 8) - (state.gate.y + 16)) < 46) {
      const p = worldToScreen(state.gate.x + 16, state.gate.y + 16);
      drawLabel(p.x, p.y - 34, state.touch.enabled ? 'ДЕЙСТВИЕ' : 'E лифт', '#7dffb0');
    }
    for (const c of state.chests) {
      if (!c.opened && state.me && Math.hypot((state.me.x + 8) - (c.x + 8), (state.me.y + 8) - (c.y + 8)) < 32) {
        const p = worldToScreen(c.x + 8, c.y + 16);
        drawLabel(p.x, p.y - 22, state.touch.enabled ? 'ДЕЙСТВИЕ' : 'E контейнер', '#ffe7a0');
      }
    }
    for (const p of state.players) {
      if (!p.blood || p.blood.credits <= 0) continue;
      if (state.me && Math.hypot((state.me.x + 8) - (p.blood.x + 8), (state.me.y + 8) - (p.blood.y + 8)) < 32) {
        const g = worldToScreen(p.blood.x + 8, p.blood.y + 14);
        drawLabel(g.x, g.y - 8, state.touch.enabled ? 'ДЕЙСТВИЕ' : 'E кредиты', '#7dffb0');
      }
    }
    for (const it of state.items) {
      if (state.me && Math.hypot((state.me.x + 8) - (it.x + 7), (state.me.y + 8) - (it.y + 7)) < 32) {
        const g = worldToScreen(it.x + 7, it.y + 14);
        const label = it.kind === 'credits' ? 'кредиты' : it.kind === 'stim' ? 'стимпак' : (it.name || 'предмет');
        drawLabel(g.x, g.y - 26, (state.touch.enabled ? '' : 'E ') + label, '#ffe7a0');
      }
    }
    for (const g of state.ghosts || []) {
      const p = worldToScreen(g.x + 8, g.y + 14);
      drawLabel(p.x, p.y - 20, g.name + ' (призрак)', '#9ad0ff');
    }
    for (const e of enemies) {
      if (!e.alive || !e.boss) continue;
      const g = worldToScreen(e.x + e.w / 2, e.y + e.h);
      drawLabel(g.x, g.y - 40, e.name, '#ffb0d0');
    }
    drawPlayerLabels(players);

    // Railgun beams + level-up bursts. Must be after projectiles (they are
    // "top layer" effects) but before drawEffects() so text still floats above.
    drawTransientBeams();

    drawEffects();
    ctx.restore();

    // Screen-space atmosphere.
    Art.drawRain(ctx, canvas.width, canvas.height, time);
    Art.drawVignette(ctx, canvas.width, canvas.height, state.hurtFlash);

    drawCrosshair();
    drawBossBar();
    drawHints();
    drawMinimap(players, enemies);
  }

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  function sendInputLoop() {
    if (now() - state.lastSend < INPUT_MS || !state.connected) return;
    send({ type: 'input', input: currentInput() });
    state.lastSend = now();
  }

  function loop(ts) {
    const dt = Math.min(50, state.lastFrame ? ts - state.lastFrame : 16.7);
    state.lastFrame = ts;
    if (state.shake.t > 0) state.shake.t = Math.max(0, state.shake.t - dt);
    state.hurtFlash = Math.max(0, state.hurtFlash - dt / 700);
    updatePrediction(dt);
    updateEffects(dt);
    if ((state.mouse.down || state.touch.attackHeld)
      && !state.invOpen && !state.storyOpen && !state.typing
      && now() - state.lastAutoAttack > 170) {
      actionAttack();
    }
    sendInputLoop();
    updateCamera(dt);
    draw(ts);
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------
  // Join UI
  // ---------------------------------------------------------------------------
  function setupJoin() {
    byId('name-input').value = state.name;
    byId('room-input').value = state.room;

    const doJoin = () => {
      state.name = (byId('name-input').value || '').trim().slice(0, 16) || state.name;
      state.room = ((byId('room-input').value || '').trim() || 'lobby').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16) || 'lobby';
      localStorage.setItem('cs_name', state.name);
      localStorage.setItem('cs_room', state.room);
      const url = new URL(location.href);
      url.searchParams.set('room', state.room);
      history.replaceState({}, '', url);
      byId('name-modal').classList.add('hidden');
      document.body.classList.remove('lobby');
      connect();
    };

    byId('join-btn').addEventListener('click', doJoin);
    byId('name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doJoin(); } });
    byId('room-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doJoin(); } });

    // Invite link: auto-join immediately (important for external users opening a shared link).
    if (qs.get('room')) {
      const saved = (localStorage.getItem('cs_name') || '').trim();
      state.name = (saved || state.name || ('Runner-' + Math.floor(Math.random() * 900 + 100))).slice(0, 16);
      byId('name-input').value = state.name;
      byId('name-modal').classList.add('hidden');
      document.body.classList.remove('lobby');
      connect();
      return;
    }
  }

  setupJoin();
  addLog('Совет: собери шесть ядер в трёх секторах и не потеряй кредиты на кровавом пятне.', 'good');
  requestAnimationFrame(loop);
})();
