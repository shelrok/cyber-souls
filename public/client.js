(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const mini = document.getElementById('minimap');
  const mctx = mini.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  mctx.imageSmoothingEnabled = false;

  const qs = new URLSearchParams(location.search);
  const state = {
    ws: null,
    connected: false,
    playerId: null,
    room: qs.get('room') || 'lobby',
    name: localStorage.getItem('cs_name') || ('Runner-' + Math.floor(Math.random()*900+100)),
    map: { w:60, h:42, tile:32, tiles:null },
    me: null,
    players: [],
    enemies: [],
    items: [],
    chests: [],
    terminals: [],
    projectiles: [],
    effects: [],
    chat: [],
    keys: {},
    mouse: {x:0,y:0,worldX:0,worldY:0,down:false,right:false},
    cam: {x:0,y:0},
    lastSend: 0,
    ping: 0,
    overlay: null,
    invOpen: false,
    typing: false,
    blood: null,
  };

  const TILE = 32;
  const VIEW_W = 30;
  const VIEW_H = 17; // tiles visible approx

  function byId(id){ return document.getElementById(id); }
  function clamp(v,a,b){ return Math.max(a, Math.min(b,v)); }
  function roundRect(x,y,w,h,r,fill,stroke){
    r = Math.min(r, Math.abs(w)/2, Math.abs(h)/2);
    ctx.beginPath();
    ctx.moveTo(x+r,y);
    ctx.arcTo(x+w,y,x+w,y+h,r);
    ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);
    ctx.arcTo(x,y,x+w,y,r);
    ctx.closePath();
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  }
  function now(){ return performance.now(); }
  function esc(s){ return String(s).replace(/[&<>"]/g, c=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c])); }

  function saveLocal(){
    const payload = { name: state.name, room: state.room };
    localStorage.setItem('cs_name', state.name);
    localStorage.setItem('cs_room', state.room);
    if (state.me) {
      localStorage.setItem('cs_progress', JSON.stringify({ lvl:state.me.lvl, xp:state.me.xp, xpNext:state.me.xpNext, credits:state.me.credits, stims:state.me.stims, str:state.me.str, dex:state.me.dex, inv:state.me.inv, weaponUid:state.me.weaponUid, armor:state.me.armor, implant:state.me.implant, maxHp:state.me.maxHp, maxSt:state.me.maxSt }));
    }
    return payload;
  }
  function loadProgress(){ try { return JSON.parse(localStorage.getItem('cs_progress')||'null'); } catch { return null; } }

  function showOverlay(title,text,btn='Ок',action=null){
    byId('overlay-title').textContent = title;
    byId('overlay-text').textContent = text;
    byId('overlay-btn').textContent = btn;
    state.overlay = action;
    byId('overlay').classList.remove('hidden');
  }
  function hideOverlay(){ byId('overlay').classList.add('hidden'); state.overlay=null; }
  byId('overlay-btn').addEventListener('click', ()=>{ const a=state.overlay; hideOverlay(); if(a) a(); });

  function setNetStatus(text, ok){
    const el = byId('net-status');
    el.textContent = text;
    el.style.color = ok ? '#7dffb0' : '#ff9ab0';
  }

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
      saveLocal();
    });
    ws.addEventListener('close', () => {
      state.connected = false;
      setNetStatus('отключено (переподключение...)', false);
      setTimeout(connect, 1200);
    });
    ws.addEventListener('error', () => setNetStatus('ошибка сети', false));
    ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      handleMsg(msg);
    });
  }

  function send(msg){
    if (state.ws && state.ws.readyState === 1) state.ws.send(JSON.stringify(msg));
  }

  function handleMsg(msg){
    if (msg.type === 'welcome') {
      state.playerId = msg.playerId;
      state.room = msg.room;
      state.map = msg.map;
      byId('room-code').textContent = msg.room;
      byId('room-label').textContent = 'Комната: ' + msg.room;
      state.name = msg.name || state.name;
      localStorage.setItem('cs_name', state.name);
      localStorage.setItem('cs_room', state.room);
      updateInvite();
      addLog(`Подключено к комнате ${msg.room} как ${msg.name}.`, 'good');
    } else if (msg.type === 'state') {
      state.players = msg.players || [];
      state.enemies = msg.enemies || [];
      state.items = msg.items || [];
      state.chests = msg.chests || [];
      state.terminals = msg.terminals || [];
      state.projectiles = msg.projectiles || [];
      state.chat = msg.chat || [];
      state.ghosts = msg.ghosts || [];
      if (msg.effects && msg.effects.length) {
        for (const e of msg.effects) spawnEffect(e);
      }
      state.me = state.players.find(p => p.id === state.playerId) || null;
      if (state.me && !state._restoredOnce) {
        state._restoredOnce = true;
        const prog = loadProgress();
        if (prog) send({type:'restore', data: {
          lvl:prog.lvl,str:prog.str,dex:prog.dex,credits:prog.credits,stims:prog.stims,
          inv:(prog.inv||[]).map(i=>({kind:i.kind,id:i.id})),
          weaponId:(prog.inv||[]).find(i=>i.uid===prog.weaponUid)?.id || null,
          armorId: prog.armor?.id || null,
          implantId: prog.implant?.id || null,
        }});
      }
      if (state.me) saveLocal();
      renderHud();
      renderPlayers();
      renderChat();
    } else if (msg.type === 'chat') {
      state.chat = msg.chat || [];
      renderChat();
    } else if (msg.type === 'error') {
      addLog(msg.message || 'Ошибка', 'bad');
      showOverlay('Ошибка', msg.message || 'Ошибка подключения', 'Ок');
    }
  }

  // ---------------- UI ----------------
  function updateInvite(){
    // Bare-IP HTTPS on this cluster is captured by another wildcard VirtualService,
    // so always hand out the canonical nip.io origin. Keep localhost for local dev.
    const canonicalHost = 'cyber-souls.95.165.105.224.nip.io';
    const host = location.hostname;
    const bareIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
    const origin = (bareIp || host === canonicalHost)
      ? `https://${canonicalHost}`
      : location.origin;
    const url = `${origin}${location.pathname}?room=${encodeURIComponent(state.room)}`;
    byId('invite-link').value = url;
  }
  byId('copy-link').addEventListener('click', async () => {
    updateInvite();
    try { await navigator.clipboard.writeText(byId('invite-link').value); addLog('Ссылка скопирована.', 'good'); }
    catch { byId('invite-link').select(); document.execCommand('copy'); addLog('Ссылка скопирована.', 'good'); }
  });

  function addLog(text, cls=''){
    const box = byId('log');
    const p = document.createElement('p');
    if (cls) p.className = cls;
    p.textContent = text;
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
    while (box.children.length > 80) box.removeChild(box.firstChild);
  }

  function renderChat(){
    // keep log and chat merged lightly: show last system/chat messages in log when new
    // but avoid duplicates by tracking last timestamp
    if (!renderChat._lastT) renderChat._lastT = 0;
    const fresh = state.chat.filter(m => (m.t||0) > renderChat._lastT);
    for (const m of fresh) {
      renderChat._lastT = Math.max(renderChat._lastT, m.t||0);
      if (m.type === 'chat') addLog(`${m.name}: ${m.text}`, '');
      else addLog(m.text, '');
    }
  }

  function renderHud(){
    const me = state.me;
    if (!me) return;
    byId('p-name').textContent = me.name;
    byId('hp-bar').style.width = (me.hp/me.maxHp*100)+'%';
    byId('st-bar').style.width = (me.st/me.maxSt*100)+'%';
    byId('hp-text').textContent = `${Math.ceil(me.hp)}/${me.maxHp}`;
    byId('st-text').textContent = `${Math.ceil(me.st)}/${me.maxSt}`;
    byId('lvl').textContent = me.lvl;
    byId('credits').textContent = me.credits;
    byId('stims').textContent = me.stims;
    byId('attrs').textContent = `${me.str||0}/${me.dex||0}`;
    byId('weapon-name').textContent = me.weapon ? `${me.weapon.name}${me.weapon.upgradeLv?` +${me.weapon.upgradeLv}`:''} (${me.weapon.dmg||'?'})` : 'Без оружия';
    const armor = me.armor ? me.armor.name : 'без брони';
    const imp = me.implant ? me.implant.name : 'без импланта';
    byId('equip-stats').textContent = `${armor} • ${imp}` + (me.weapon ? ` • ${me.weapon.type==='melee'?'ближний':'дальний'}` : '');
    renderInventory();
  }

  function renderPlayers(){
    const box = byId('players-list');
    box.innerHTML = state.players.map(p => {
      const me = p.id === state.playerId ? ' (ты)' : '';
      const dead = p.dead ? ' <span class="muted">[погиб]</span>' : '';
      return `<div class="player-row"><span class="dot"></span><span>${esc(p.name)}${me}${dead}</span><span class="muted">${p.hp}/${p.maxHp}</span></div>`;
    }).join('');
  }

  function renderInventory(){
    const me = state.me; if(!me) return;
    const box = byId('inventory');
    const items = me.inv || [];
    if (!items.length) box.innerHTML = '<div class="inv-empty">Пусто</div>';
    else box.innerHTML = items.slice(0,6).map((it, i) => {
      const eq = (it.kind==='weapon' && me.weaponUid===it.uid) || (it.kind==='armor' && me.armor && me.armor.id===it.id) || (it.kind==='implant' && me.implant && me.implant.id===it.id);
      return `<div class="inv-item ${eq?'equipped':''}">
        <div class="inv-left"><span class="ico">${itemIcon(it)}</span><div><div class="inv-name">${i+1}. ${esc(it.name)}${it.upgradeLv?` +${it.upgradeLv}`:''}</div><div class="inv-meta">${esc(kindRu(it.kind))}${it.dmg?` • урон ${it.dmg}`:''}${it.def?` • защ ${it.def}`:''}</div></div></div>
        <div class="inv-right">${eq?'[экип]':''}</div>
      </div>`;
    }).join('');

    const full = byId('inventory-full');
    full.innerHTML = items.map((it,i)=>{
      const eq = (it.kind==='weapon' && me.weaponUid===it.uid) || (it.kind==='armor' && me.armor && me.armor.id===it.id) || (it.kind==='implant' && me.implant && me.implant.id===it.id);
      const stats = it.kind==='weapon' ? `Урон: ${it.dmg}${it.upgradeLv?` (+${it.upgradeLv})`:''}<br/>Дальность: ${it.range}<br/>КД: ${(it.cd/1000).toFixed(2)}с<br/>Стамина: ${it.stamina}`
        : it.kind==='armor' ? `Защита: ${it.def}`
        : it.kind==='implant' ? `Эффект: ${it.effect} +${it.value}`
        : 'Расходник';
      return `<div class="inv-card ${eq?'equipped':''}" data-uid="${it.uid}">
        <div class="inv-card-top"><span class="ico big">${itemIcon(it)}</span><div><div class="name">${i+1}. ${esc(it.name)}${it.upgradeLv?` +${it.upgradeLv}`:''}</div><div class="type">${esc(kindRu(it.kind))} ${it.rarity?`• ${esc(it.rarity)}`:''}</div></div></div>
        <div class="stats">${stats}</div>
        <div class="eq">${eq?'Экипировано':'Клик — экипировать'}</div>
      </div>`;
    }).join('') || '<div class="inv-empty">Инвентарь пуст.</div>';

    full.querySelectorAll('.inv-card').forEach(card=>{
      card.onclick = () => send({type:'equip', uid: card.dataset.uid});
    });

    const cost = 30 + (me.lvl||1) * 20;
    const w = me.weapon; const wCost = w ? (40 + ((w.upgradeLv||0)*35)) : 0;
    byId('upgrade-cost').textContent = `Прокачка стата: ${cost} кр.` + (w ? ` • Оружие: ${wCost} кр.` : '');
  }

  function toggleInventory(){
    state.invOpen = !state.invOpen;
    byId('inventory-modal').classList.toggle('hidden', !state.invOpen);
  }
  byId('inv-close').addEventListener('click', toggleInventory);
  byId('inventory-modal').addEventListener('click', (e)=>{ if (e.target.id === 'inventory-modal') toggleInventory(); });
  const oib = byId('open-inv-btn'); if (oib) oib.addEventListener('click', toggleInventory);
  document.querySelectorAll('[data-upgrade]').forEach(btn => btn.addEventListener('click', () => {
    send({type:'upgrade', stat: btn.dataset.upgrade});
  }));
  const wbtn = document.getElementById('upgrade-weapon');
  if (wbtn) wbtn.addEventListener('click', ()=> send({type:'upgradeWeapon'}));

  // ---------------- INPUT ----------------
  window.addEventListener('keydown', (e) => {
    if (state.typing) {
      if (e.key === 'Escape') { byId('chat-input').blur(); }
      return;
    }
    const k = e.key.toLowerCase();
    const inNameModal = !byId('name-modal').classList.contains('hidden');
    if (inNameModal) return;
    state.keys[k] = true;
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
    if (k === 'i' || k === 'ш') toggleInventory();
    if (k === 'escape' && state.invOpen) { toggleInventory(); return; }
    if (k === 'h' || k === 'р') send({type:'input', input: currentInput({useStim:true})});
    if (k === 'e' || k === 'у') send({type:'input', input: currentInput({interact:true})});
    if (k === 'r' || k === 'к') send({type:'respawn'});
    if (k === 'u' || k === 'г') { state.invOpen = true; byId('inventory-modal').classList.remove('hidden'); }
    if (k >= '1' && k <= '6') {
      const me = state.me; if (!me) return;
      const it = (me.inv||[])[Number(k)-1];
      if (it) send({type:'equip', uid: it.uid});
    }
    if (k === 'enter') {
      e.preventDefault();
      byId('chat-input').focus();
    }
  });
  window.addEventListener('keyup', (e) => { state.keys[e.key.toLowerCase()] = false; });

  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    state.mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
    state.mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) { state.mouse.down = true; send({type:'input', input: currentInput({attack:true})}); }
    if (e.button === 2) { state.mouse.right = true; }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) state.mouse.down = false;
    if (e.button === 2) state.mouse.right = false;
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  const chatInput = byId('chat-input');
  chatInput.addEventListener('focus', () => { state.typing = true; });
  chatInput.addEventListener('blur', () => { state.typing = false; });
  byId('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (text) send({type:'chat', text});
    chatInput.value = '';
    chatInput.blur();
  });

  function currentInput(extra={}){
    const me = state.me;
    const aimX = state.cam.x + state.mouse.x;
    const aimY = state.cam.y + state.mouse.y;
    return {
      up: !!(state.keys['arrowup']||state.keys['w']||state.keys['ц']),
      down: !!(state.keys['arrowdown']||state.keys['s']||state.keys['ы']),
      left: !!(state.keys['arrowleft']||state.keys['a']||state.keys['ф']),
      right: !!(state.keys['arrowright']||state.keys['d']||state.keys['в']),
      aimX, aimY,
      dash: !!extra.dash,
      attack: !!extra.attack,
      interact: !!extra.interact,
      useStim: !!extra.useStim,
      block: !!state.mouse.right,
    };
  }

  // ---------------- EFFECTS ----------------
  const fx = [];
  function spawnEffect(e){
    if (e.kind==='hit') fx.push({type:'text',x:e.x,y:e.y,text:e.text||'-',color:e.color||'#fff',life:700,max:700});
    else if (e.kind==='text') fx.push({type:'text',x:e.x,y:e.y,text:e.text||'',color:e.color||'#fff',life:900,max:900});
    else if (e.kind==='slash') fx.push({type:'slash',x:e.x,y:e.y,ang:e.ang,range:e.range||30,color:e.color||'#9be7ff',life:120,max:120});
    else if (e.kind==='muzzle') { for(let i=0;i<5;i++) fx.push({type:'spark',x:e.x,y:e.y,vx:Math.cos(e.ang||0)*rand(20,100),vy:Math.sin(e.ang||0)*rand(20,100),life:200,max:200,color:e.color||'#fff'}); }
    else if (e.kind==='warn') fx.push({type:'warn',x:e.x,y:e.y,r:e.r||40,color:e.color||'#ff8a6a',life:500,max:500});
    else if (e.kind==='slam') fx.push({type:'slam',x:e.x,y:e.y,r:e.r||50,life:350,max:350});
    else if (e.kind==='line') fx.push({type:'line',x:e.x,y:e.y,ang:e.ang,range:e.range||100,color:e.color||'#ff8a6a',life:420,max:420});
    else if (e.kind==='death') { for(let i=0;i<10;i++){ const a=rand(0,Math.PI*2); fx.push({type:'spark',x:e.x,y:e.y,vx:Math.cos(a)*rand(20,90),vy:Math.sin(a)*rand(20,90),life:500,max:500,color:'#ff6b8a'}); } }
    else if (e.kind==='bossdown') fx.push({type:'text',x:e.x,y:e.y-10,text:'BOSS DOWN',color:'#ffd36a',life:1800,max:1800});
  }
  function rand(a,b){ return Math.random()*(b-a)+a; }

  // ---------------- RENDER ----------------
  const smooth = { players:new Map(), enemies:new Map() };
  function lerp(a,b,t){ return a + (b-a)*t; }
  function smoothPos(map, key, x, y, t=0.28){
    const p = map.get(key);
    if (!p) { map.set(key,{x,y}); return {x,y}; }
    // snap if too far (teleport/respawn)
    if (Math.hypot(x-p.x, y-p.y) > 120) { p.x=x; p.y=y; return p; }
    p.x = lerp(p.x, x, t); p.y = lerp(p.y, y, t); return p;
  }
  function updateCamera(){
    const me = state.me;
    const worldW = state.map.w*TILE, worldH = state.map.h*TILE;
    const viewW = canvas.width, viewH = canvas.height;
    const meDraw = me ? smoothPos(smooth.players, me.id, me.x, me.y, 0.35) : null;
    const tx = meDraw ? meDraw.x+8 : worldW/2;
    const ty = meDraw ? meDraw.y+8 : worldH/2;
    const targetX = clamp(tx - viewW/2, 0, Math.max(0, worldW - viewW));
    const targetY = clamp(ty - viewH/2, 0, Math.max(0, worldH - viewH));
    state.cam.x = lerp(state.cam.x || targetX, targetX, 0.2);
    state.cam.y = lerp(state.cam.y || targetY, targetY, 0.2);
    state.mouse.worldX = state.cam.x + state.mouse.x;
    state.mouse.worldY = state.cam.y + state.mouse.y;
  }

  function tileAt(tx,ty){
    const tiles = state.map.tiles;
    if (!tiles || ty<0||tx<0||ty>=tiles.length||tx>=tiles[0].length) return 1;
    return tiles[ty][tx];
  }

  function draw(){
    updateCamera();
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const tiles = state.map.tiles;
    if (!tiles) { ctx.fillStyle='#0a0d14'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.fillStyle='#9ad'; ctx.fillText('Загрузка карты...',20,30); return; }
    const sx = Math.floor(state.cam.x / TILE);
    const sy = Math.floor(state.cam.y / TILE);
    const ex = Math.min(state.map.w, sx + Math.ceil(canvas.width/TILE)+2);
    const ey = Math.min(state.map.h, sy + Math.ceil(canvas.height/TILE)+2);

    for(let y=sy;y<ey;y++){
      for(let x=sx;x<ex;x++){
        drawTile(tiles[y][x], x*TILE-state.cam.x, y*TILE-state.cam.y, x, y);
      }
    }

    // terminals
    for (const t of state.terminals){
      const px = t.x*TILE-state.cam.x, py=t.y*TILE-state.cam.y;
      ctx.fillStyle='#111a28'; ctx.fillRect(px+6,py+4,20,22);
      ctx.fillStyle=t.active?'#48f2ff':'#5b6f8f'; ctx.fillRect(px+9,py+7,14,10);
      ctx.fillStyle='#1d2a3d'; ctx.fillRect(px+10,py+20,12,4);
      if(t.active){ ctx.fillStyle='rgba(72,242,255,0.12)'; ctx.fillRect(px+2,py+2,28,28); }
      if (state.me && Math.hypot((state.me.x+8)-(t.x*TILE+16),(state.me.y+8)-(t.y*TILE+16))<40) drawLabel(px+16,py-4,'E терминал','#9ff7ff');
    }

    // chests
    for (const c of state.chests){
      const px=c.x-state.cam.x, py=c.y-state.cam.y;
      ctx.fillStyle = c.opened ? '#3a3a44' : '#7a5a2a';
      ctx.fillRect(px,py+4,16,12);
      ctx.fillStyle = c.opened ? '#555' : '#c89a4a';
      ctx.fillRect(px,py+2,16,4);
      ctx.fillStyle = c.opened ? '#333' : '#ffd86a';
      ctx.fillRect(px+7,py+7,2,3);
      if (!c.opened && state.me && Math.hypot((state.me.x+8)-(c.x+8),(state.me.y+8)-(c.y+8))<30) drawLabel(px+8,py-4,'E контейнер','#ffe7a0');
    }

    // bloodstains
    for (const p of state.players){
      if (p.blood && p.blood.credits>0){
        const px=p.blood.x-state.cam.x, py=p.blood.y-state.cam.y;
        ctx.fillStyle='rgba(180,40,70,0.7)';
        ctx.fillRect(px+4,py+10,8,4); ctx.fillRect(px+6,py+8,4,2);
        ctx.fillStyle='#7dffb0';
        if (state.me && Math.hypot((state.me.x+8)-(p.blood.x+8),(state.me.y+8)-(p.blood.y+8))<30) drawLabel(px+8,py-2,'E кредиты','#7dffb0');
      }
    }

    // items
    for (const it of state.items){
      const px=it.x-state.cam.x, py=it.y-state.cam.y + Math.sin(now()/220 + (it.x||0))*2;
      drawItem(it,px,py);
      if (state.me && Math.hypot((state.me.x+8)-(it.x+7),(state.me.y+8)-(it.y+7))<30) drawLabel(px+7,py-4,itemLabel(it),'#ffe7a0');
    }

    // enemies
    for (const e of state.enemies){
      if (!e.alive) continue;
      const sp = smoothPos(smooth.enemies, e.uid, e.x, e.y, 0.22);
      drawEnemy({ ...e, x:sp.x, y:sp.y });
    }

    // ghosts
    for (const g of (state.ghosts||[])){
      const px=g.x-state.cam.x, py=g.y-state.cam.y;
      ctx.globalAlpha=0.35; ctx.fillStyle='#9ad0ff'; ctx.fillRect(px+4,py+2,8,12); ctx.globalAlpha=1;
      drawLabel(px+8, py-4, g.name+' (призрак)', '#9ad0ff');
    }

    // players
    for (const p of state.players){
      const sp = smoothPos(smooth.players, p.id, p.x, p.y, p.id===state.playerId ? 0.35 : 0.22);
      drawPlayer({ ...p, x:sp.x, y:sp.y }, p.id===state.playerId);
    }

    // projectiles
    for (const pr of state.projectiles){
      ctx.fillStyle = pr.color || '#fff';
      ctx.fillRect(pr.x-state.cam.x-2, pr.y-state.cam.y-2, 4,4);
    }

    drawEffects();
    drawCrosshair();
    drawMinimap();
    drawBossBar();
    drawHints();
  }

  function kindRu(k){ return ({weapon:'оружие',armor:'броня',implant:'имплант',stim:'стимпак',credits:'кредиты'})[k] || k || 'предмет'; }
  function itemIcon(it){
    if (!it) return '❔';
    if (it.kind==='credits') return '¤';
    if (it.kind==='stim') return '✚';
    if (it.kind==='armor') return '🛡';
    if (it.kind==='implant') return '⌬';
    if (it.kind==='weapon') {
      const id = it.id || '';
      if (id.includes('blade') || id.includes('katana')) return '⚔';
      if (id.includes('pipe')) return '🔧';
      if (id.includes('pistol')) return '🔫';
      if (id.includes('smg')) return '⌖';
      if (id.includes('rifle')) return '⟟';
      if (id.includes('rail')) return '⚡';
      return it.type==='melee' ? '⚔' : '🔫';
    }
    return '◆';
  }
  function itemLabel(it){
    if (it.kind==='credits') return 'E кредиты';
    if (it.kind==='stim') return 'E стимпак';
    if (it.kind==='weapon') return 'E ' + (it.name || 'оружие');
    if (it.kind==='armor') return 'E ' + (it.name || 'броня');
    if (it.kind==='implant') return 'E ' + (it.name || 'имплант');
    return 'E предмет';
  }
  function drawLabel(x,y,text,color){
    ctx.font='9px monospace'; ctx.textAlign='center';
    const w=ctx.measureText(text).width;
    ctx.fillStyle='rgba(0,0,0,0.65)';
    ctx.fillRect(x-w/2-3, y-8, w+6, 10);
    ctx.fillStyle=color; ctx.fillText(text,x,y);
  }

  function drawItem(it,px,py){
    // base glow
    ctx.fillStyle='rgba(0,0,0,0.35)'; ctx.fillRect(px,py+10,14,4);
    ctx.fillStyle='#121a28'; ctx.fillRect(px,py,14,14);
    ctx.strokeStyle=rarityColor(it.rarity); ctx.strokeRect(px+0.5,py+0.5,13,13);
    // icon
    ctx.font='11px serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle = it.kind==='stim' ? '#ff8ea0' : it.kind==='credits' ? '#ffd36a' : (it.kind==='implant' ? '#7ff6ff' : '#e8f1ff');
    const icon = itemIcon(it);
    ctx.fillText(icon, px+7, py+8);
    // tiny weapon silhouette for clarity
    if (it.kind==='weapon') {
      ctx.strokeStyle=rarityColor(it.rarity); ctx.lineWidth=1;
      if (it.id && (it.id.includes('blade')||it.id.includes('katana'))) { ctx.beginPath(); ctx.moveTo(px+3,py+11); ctx.lineTo(px+11,py+3); ctx.stroke(); }
      else if (it.type==='ranged') { ctx.beginPath(); ctx.moveTo(px+3,py+9); ctx.lineTo(px+11,py+9); ctx.lineTo(px+10,py+6); ctx.stroke(); }
    }
    ctx.textBaseline='alphabetic';
  }
  function rarityColor(r){ if(r==='boss') return '#ff4fd8'; if(r==='rare') return '#7dc8ff'; return '#d8e2f2'; }

  function drawTile(t, px, py, tx, ty){
    let base = '#171d2a';
    if (t===4) base='#1a2130'; // road
    if (t===2) base='#121d30'; // plaza
    if (t===5) base='#1c2430'; // alley
    if (t===3) base='#2a1f1a'; // hazard
    if (t===6) base='#16241a'; // park/boss garden
    if (t===7) base='#131a2a'; // interior
    ctx.fillStyle=base; ctx.fillRect(px,py,TILE,TILE);
    ctx.strokeStyle='rgba(80,120,170,0.06)'; ctx.strokeRect(px+0.5,py+0.5,TILE-1,TILE-1);

    const n = (tx*73856093 ^ ty*19349663) >>> 0;
    if (t===1) {
      // wall/building with windows and neon signs
      ctx.fillStyle='#2b3448'; ctx.fillRect(px,py,TILE,TILE);
      ctx.fillStyle='#39455d'; ctx.fillRect(px+2,py+2,TILE-4,TILE-4);
      ctx.fillStyle='#1d2434'; ctx.fillRect(px+3,py+22,TILE-6,5);
      // windows
      for(let wy=5; wy<20; wy+=6){
        for(let wx=5; wx<26; wx+=7){
          const on = ((n>>((wx+wy)%13))&1)===0;
          ctx.fillStyle = on ? 'rgba(255,220,120,0.35)' : 'rgba(80,120,170,0.12)';
          ctx.fillRect(px+wx, py+wy, 3, 3);
        }
      }
      if ((tx+ty)%5===0){ ctx.fillStyle='rgba(255,79,216,0.75)'; ctx.fillRect(px+4,py+6,TILE-8,2); }
      else if ((tx+ty)%5===2){ ctx.fillStyle='rgba(72,242,255,0.7)'; ctx.fillRect(px+4,py+10,TILE-8,2); }
      if ((tx*3+ty)%7===0){ ctx.fillStyle='rgba(72,242,255,0.12)'; ctx.fillRect(px+1,py+1,TILE-2,TILE-2); }
      return;
    }

    // floor texture
    if ((n%9)===0){ ctx.fillStyle='rgba(120,160,220,0.08)'; ctx.fillRect(px+10,py+10,2,2); }
    if ((n%17)===0){ ctx.fillStyle='rgba(0,0,0,0.16)'; ctx.fillRect(px+4,py+20,8,1); }

    if (t===2){ // neon plaza
      ctx.fillStyle='rgba(72,242,255,0.08)'; ctx.fillRect(px,py+14,TILE,2);
      if((tx+ty)%2===0){ctx.fillStyle='rgba(255,79,216,0.08)'; ctx.fillRect(px+14,py,2,TILE);} 
      if((tx%4===0) && (ty%4===0)){ ctx.strokeStyle='rgba(120,220,255,0.18)'; ctx.strokeRect(px+6,py+6,20,20); }
      if((n%23)===0){ ctx.fillStyle='rgba(72,242,255,0.25)'; ctx.fillRect(px+2,py+2,2,2); ctx.fillRect(px+28,py+28,2,2); }
    }
    if (t===4){ // road/metal floor
      ctx.fillStyle='rgba(255,255,255,0.03)'; ctx.fillRect(px,py+15,TILE,1);
      if((tx%2)===0){ ctx.fillStyle='rgba(255,210,100,0.08)'; ctx.fillRect(px+12,py+7,8,2); }
      if((n%11)===0){ ctx.fillStyle='rgba(80,100,130,0.18)'; ctx.fillRect(px+3,py+3,10,10); }
    }
    if (t===5){ // alley panels
      ctx.fillStyle='rgba(160,190,230,0.08)';
      ctx.fillRect(px+4,py+4,TILE-8,1); ctx.fillRect(px+4,py+16,TILE-8,1); ctx.fillRect(px+4,py+27,TILE-8,1);
      if((n%13)===0){ ctx.fillStyle='rgba(255,79,216,0.16)'; ctx.fillRect(px+24,py+6,2,8); }
    }
    if (t===3){ // hazard
      ctx.fillStyle='rgba(255,120,80,0.18)'; ctx.fillRect(px,py,TILE,TILE);
      ctx.fillStyle='rgba(255,180,80,0.35)';
      for(let i=-TILE;i<TILE*2;i+=8) ctx.fillRect(px+i,py,4,TILE);
      ctx.fillStyle='rgba(0,0,0,0.15)'; ctx.fillRect(px+2,py+2,TILE-4,TILE-4);
    }
    if (t===6){ // toxic/garden area
      ctx.fillStyle='#193725'; ctx.fillRect(px+1,py+1,TILE-2,TILE-2);
      ctx.fillStyle='rgba(120,255,120,0.18)'; ctx.fillRect(px+3,py+3,TILE-6,TILE-6);
      if((n%5)===0){ ctx.fillStyle='rgba(120,255,160,0.35)'; ctx.fillRect(px+8+ (n%10), py+8+((n>>3)%10), 2,2); }
      if((n%7)===0){ ctx.fillStyle='rgba(90,200,120,0.25)'; ctx.fillRect(px+20,py+10,3,6); }
    }
    if (t===7){ // interior floor
      ctx.fillStyle='rgba(100,140,200,0.08)'; ctx.fillRect(px+1,py+1,TILE-2,TILE-2);
      ctx.strokeStyle='rgba(120,170,255,0.08)'; ctx.strokeRect(px+5.5,py+5.5,20,20);
    }
  }

  function drawPlayer(p, isMe){
    const px=p.x-state.cam.x, py=p.y-state.cam.y;
    if (p.dead) {
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#2a2f3a'; ctx.fillRect(px+1,py+10,14,5);
      ctx.fillStyle = '#6a7488'; ctx.fillRect(px+3,py+6,10,4);
      ctx.globalAlpha = 1;
      drawLabel(px+8, py-4, p.name + ' (мертв)', '#9aa');
      return;
    }
    const dir = p.dir || 0;
    const moving = Math.hypot((p.vx||0),(p.vy||0)) > 0.1;
    const roll = !!p.dash;
    const bob = roll ? 0 : Math.sin(now()/120 + (p.x+p.y)*0.01) * (moving?1.2:0.4);
    // shadow
    ctx.fillStyle='rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(px+8, py+15, roll?9:7, 3, 0, 0, Math.PI*2); ctx.fill();

    ctx.save();
    ctx.translate(px+8, py+9 + bob);
    if (roll) ctx.rotate((now()/70) * ( (Math.cos(dir)>=0)?1:-1 ));

    // legs
    ctx.strokeStyle = '#1c2435'; ctx.lineWidth = 2;
    const step = moving && !roll ? Math.sin(now()/90) * 2 : 0;
    ctx.beginPath(); ctx.moveTo(-2,4); ctx.lineTo(-2-step,8); ctx.moveTo(2,4); ctx.lineTo(2+step,8); ctx.stroke();
    // coat/body
    const coat = isMe ? '#2f6fb0' : '#6a4fa8';
    const coat2 = isMe ? '#1f4d80' : '#4a357a';
    ctx.fillStyle = coat; roundRect(-6,-2,12,10,2,true,false);
    ctx.fillStyle = coat2; ctx.fillRect(-6,3,12,2);
    // belt
    ctx.fillStyle = '#caa85a'; ctx.fillRect(-5,2,10,1.5);
    // shoulders/armor
    ctx.fillStyle = isMe ? '#5ec9ff' : '#ff9cf0';
    ctx.fillRect(-7,-1,2,4); ctx.fillRect(5,-1,2,4);
    // head
    ctx.fillStyle = '#d8bea8'; roundRect(-4,-9,8,7,2,true,false);
    // visor/hair
    ctx.fillStyle = '#1a2233'; ctx.fillRect(-4,-9,8,2.5);
    ctx.fillStyle = isMe ? '#48f2ff' : '#ff8ae8'; ctx.fillRect(-3,-7,6,1.8);
    // backpack
    ctx.fillStyle='#2a3348'; ctx.fillRect(-8,-2,2,7);

    // weapon
    ctx.save();
    ctx.rotate(dir);
    const w = p.weapon || {type:'melee', id:'pipe'};
    if (w.type === 'ranged') {
      ctx.fillStyle='#8fa2bf'; ctx.fillRect(2,-1.5,9,3);
      ctx.fillStyle='#3a465d'; ctx.fillRect(0,-2,4,4);
      ctx.fillStyle=rarityColor(w.rarity); ctx.fillRect(8,-1,2,2);
    } else {
      ctx.strokeStyle = rarityColor(w.rarity) || '#dbe7ff'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(2,0); ctx.lineTo(13, -2); ctx.stroke();
      ctx.strokeStyle='#6a7488'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(2,0); ctx.lineTo(5,0); ctx.stroke();
    }
    ctx.restore();

    // shield visual
    if (p.shield) {
      ctx.strokeStyle='rgba(125,211,255,0.9)'; ctx.lineWidth=1.5;
      ctx.beginPath(); ctx.arc(0,0,11, -0.8, 0.8); ctx.stroke();
      ctx.strokeStyle='rgba(125,211,255,0.25)'; ctx.beginPath(); ctx.arc(0,0,13, -0.9,0.9); ctx.stroke();
    }
    ctx.restore();

    // roll trail
    if (roll) {
      ctx.strokeStyle = isMe ? 'rgba(120,220,255,0.5)' : 'rgba(220,160,255,0.4)';
      ctx.beginPath(); ctx.arc(px+8,py+10,12,0,Math.PI*2); ctx.stroke();
    }

    // hp
    ctx.fillStyle='#000'; ctx.fillRect(px-2,py-8,20,3);
    ctx.fillStyle='#7dff9a'; ctx.fillRect(px-2,py-8,20*clamp((p.hp||0)/(p.maxHp||1),0,1),3);
    // name
    drawLabel(px+8, py-11, p.name, isMe ? '#9ff7ff' : '#ffd5ff');
  }

  function drawEnemy(e){
    const px=e.x-state.cam.x, py=e.y-state.cam.y;
    ctx.fillStyle='rgba(0,0,0,0.35)'; ctx.fillRect(px+2,py+e.h-2,e.w-4,4);
    let body='#7a4a5e', accent='#ff6b8f';
    if (e.type==='drone'){ body='#5a667a'; accent='#ffb36b'; }
    if (e.type==='brute'){ body='#6a5a72'; accent='#ff7a6a'; }
    if (e.type==='sniper'){ body='#5a6a5a'; accent='#ffe06a'; }
    if (e.type==='boss'){ body='#7a2f4a'; accent='#ff4f8a'; }
    if (e.type==='boss2'){ body='#4a3a6a'; accent='#ff4fd8'; }
    if (e.type==='boss3'){ body='#3a3f72'; accent='#8ad0ff'; }
    ctx.fillStyle=body; ctx.fillRect(px+2,py+3,e.w-4,e.h-4);
    ctx.fillStyle=accent;
    if (e.type==='drone'){ ctx.fillRect(px+4,py+6,e.w-8,3); ctx.fillRect(px+e.w/2-1,py+2,2,e.h-4); }
    else if (e.boss){ ctx.fillRect(px+4,py+4,e.w-8,2); ctx.fillRect(px+4,py+e.h-6,e.w-8,2); ctx.fillStyle='#ffd0e2'; ctx.fillRect(px+6,py+7,3,3); ctx.fillRect(px+e.w-9,py+7,3,3); }
    else { ctx.fillRect(px+5,py+5,e.w-10,2); }
    // telegraph
    if (e.telegraph) {
      ctx.strokeStyle='rgba(255,120,100,0.9)'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.arc(px+e.w/2, py+e.h/2, e.boss?28:18, 0, Math.PI*2); ctx.stroke();
    }
    // hp bar
    ctx.fillStyle='#000'; ctx.fillRect(px,py-4,e.w,3);
    ctx.fillStyle=e.boss?'#ff4f8a':'#a6ff7a'; ctx.fillRect(px,py-4,e.w*clamp(e.hp/e.maxHp,0,1),3);
    if (e.boss) drawLabel(px+e.w/2, py-8, e.name, '#ffb0d0');
  }

  function drawEffects(){
    for (let i=fx.length-1;i>=0;i--){
      const p=fx[i]; p.life -= 16;
      const a = clamp(p.life/p.max,0,1);
      if (p.type==='text'){ ctx.globalAlpha=a; ctx.fillStyle=p.color; ctx.font='bold 10px monospace'; ctx.textAlign='center'; ctx.fillText(p.text,p.x-state.cam.x,p.y-state.cam.y - (1-a)*18); ctx.globalAlpha=1; }
      else if (p.type==='slash'){ ctx.save(); ctx.globalAlpha=a*0.8; ctx.strokeStyle=p.color; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(p.x-state.cam.x,p.y-state.cam.y,p.range*0.8,p.ang-0.5,p.ang+0.5); ctx.stroke(); ctx.restore(); }
      else if (p.type==='spark'){ p.x+=p.vx*0.016; p.y+=p.vy*0.016; p.vx*=0.96; p.vy*=0.96; ctx.globalAlpha=a; ctx.fillStyle=p.color; ctx.fillRect(p.x-state.cam.x,p.y-state.cam.y,2,2); ctx.globalAlpha=1; }
      else if (p.type==='warn'){ ctx.globalAlpha=a*0.5; ctx.strokeStyle=p.color; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(p.x-state.cam.x,p.y-state.cam.y,p.r,0,Math.PI*2); ctx.stroke(); ctx.globalAlpha=1; }
      else if (p.type==='slam'){ ctx.globalAlpha=a*0.35; ctx.fillStyle='#ff6b5f'; ctx.beginPath(); ctx.arc(p.x-state.cam.x,p.y-state.cam.y,p.r,0,Math.PI*2); ctx.fill(); ctx.globalAlpha=1; }
      else if (p.type==='line'){ ctx.globalAlpha=a*0.7; ctx.strokeStyle=p.color; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(p.x-state.cam.x,p.y-state.cam.y); ctx.lineTo(p.x-state.cam.x+Math.cos(p.ang)*p.range,p.y-state.cam.y+Math.sin(p.ang)*p.range); ctx.stroke(); ctx.globalAlpha=1; }
      if (p.life<=0) fx.splice(i,1);
    }
  }

  function drawCrosshair(){
    const x=state.mouse.x,y=state.mouse.y;
    ctx.strokeStyle='rgba(72,242,255,0.6)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(x-6,y); ctx.lineTo(x-2,y); ctx.moveTo(x+2,y); ctx.lineTo(x+6,y); ctx.moveTo(x,y-6); ctx.lineTo(x,y-2); ctx.moveTo(x,y+2); ctx.lineTo(x,y+6); ctx.stroke();
  }

  function drawBossBar(){
    const me = state.me; if(!me) return;
    const boss = state.enemies.find(e=>e.boss && e.alive && Math.hypot((e.x-me.x),(e.y-me.y)) < 420);
    if (!boss) return;
    const w=420,h=12,x=(canvas.width-w)/2,y=canvas.height-30;
    ctx.fillStyle='rgba(0,0,0,0.6)'; ctx.fillRect(x-2,y-14,w+4,h+18);
    ctx.fillStyle='#ffb3d8'; ctx.font='bold 10px monospace'; ctx.textAlign='center'; ctx.fillText(boss.name.toUpperCase() + (boss.phase?` // PHASE ${boss.phase}`:''), canvas.width/2, y-3);
    ctx.fillStyle='#2a111a'; ctx.fillRect(x,y,w,h);
    ctx.fillStyle='#ff4f8a'; ctx.fillRect(x,y,w*clamp(boss.hp/boss.maxHp,0,1),h);
    ctx.strokeStyle='#ff9ac0'; ctx.strokeRect(x,y,w,h);
  }

  function drawHints(){
    const me = state.me;
    ctx.fillStyle='rgba(0,0,0,0.45)'; ctx.fillRect(8,8,280,16);
    ctx.fillStyle='#9ad8ff'; ctx.font='10px monospace'; ctx.textAlign='left';
    ctx.fillText('Ко-оп: приглашай друзей ссылкой с ?room=', 12, 19);
    if (me && me.dead) {
      ctx.fillStyle='rgba(0,0,0,0.6)'; ctx.fillRect(canvas.width/2-160, 60, 320, 40);
      ctx.fillStyle='#ff9ab0'; ctx.font='bold 16px monospace'; ctx.textAlign='center';
      ctx.fillText('ТЫ ПОГИБ', canvas.width/2, 78);
      ctx.fillStyle='#fff'; ctx.font='11px monospace';
      ctx.fillText('Нажми R, чтобы возродиться у терминала', canvas.width/2, 94);
    }
  }

  function drawMinimap(){
    const tiles = state.map.tiles; if(!tiles) return;
    const scaleX = mini.width / state.map.w;
    const scaleY = mini.height / state.map.h;
    mctx.clearRect(0,0,mini.width,mini.height);
    mctx.fillStyle='rgba(5,8,14,0.85)'; mctx.fillRect(0,0,mini.width,mini.height);
    for (let y=0;y<state.map.h;y+=2){
      for (let x=0;x<state.map.w;x+=2){
        const t = tiles[y][x];
        if (t===1) mctx.fillStyle='#44506a';
        else if (t===2) mctx.fillStyle='#1f4a66';
        else if (t===5) mctx.fillStyle='#394555';
        else if (t===6||t===3) mctx.fillStyle='#5a3a2a';
        else mctx.fillStyle='#1a2434';
        mctx.fillRect(x*scaleX, y*scaleY, scaleX*2, scaleY*2);
      }
    }
    // terminals
    mctx.fillStyle='#48f2ff';
    for (const t of state.terminals) mctx.fillRect(t.x*scaleX-1, t.y*scaleY-1, 3,3);
    // enemies
    for (const e of state.enemies){ if(!e.alive) continue; mctx.fillStyle=e.boss?'#ff4fd8':'#ff7a7a'; mctx.fillRect((e.x/TILE)*scaleX, (e.y/TILE)*scaleY, e.boss?3:2, e.boss?3:2); }
    // players
    for (const p of state.players){ mctx.fillStyle = p.id===state.playerId ? '#7dffb0' : '#ffd86a'; mctx.fillRect((p.x/TILE)*scaleX-1, (p.y/TILE)*scaleY-1, 3,3); }
    mctx.strokeStyle='#6a8ab0'; mctx.strokeRect(0.5,0.5,mini.width-1,mini.height-1);
  }

  // ---------------- MAIN LOOP ----------------
  function sendInputLoop(){
    const t = now();
    if (t - state.lastSend > 50 && state.connected) {
      const inp = currentInput();
      // include dash on key press edge
      if (state.keys['shift'] || state.keys['k']) { inp.dash = true; state.keys['shift']=false; state.keys['k']=false; }
      send({type:'input', input: inp});
      state.lastSend = t;
    }
  }

  function loop(){
    sendInputLoop();
    draw();
    requestAnimationFrame(loop);
  }

  // ---------------- JOIN UI ----------------
  function setupJoin(){
    byId('name-input').value = state.name;
    byId('room-input').value = state.room;

    const doJoin = () => {
      state.name = (byId('name-input').value || '').trim().slice(0,16) || state.name;
      state.room = ((byId('room-input').value || '').trim() || 'lobby').toLowerCase().replace(/[^a-z0-9_-]/g,'').slice(0,16) || 'lobby';
      localStorage.setItem('cs_name', state.name);
      localStorage.setItem('cs_room', state.room);
      const url = new URL(location.href);
      url.searchParams.set('room', state.room);
      history.replaceState({}, '', url);
      byId('name-modal').classList.add('hidden');
      connect();
    };

    byId('join-btn').addEventListener('click', doJoin);
    byId('name-input').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); doJoin(); }});
    byId('room-input').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); doJoin(); }});

    // Invite link: auto-join immediately (important for external users opening shared link).
    if (qs.get('room')) {
      const saved = (localStorage.getItem('cs_name')||'').trim();
      state.name = (saved || state.name || ('Runner-' + Math.floor(Math.random()*900+100))).slice(0,16);
      byId('name-input').value = state.name;
      byId('name-modal').classList.add('hidden');
      connect();
      return;
    }
  }

  setupJoin();
  addLog('Совет: открой ссылку с ?room=код и отправь другу.', 'good');
  requestAnimationFrame(loop);
})();
