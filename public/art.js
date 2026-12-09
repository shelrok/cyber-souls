/*
 * Cyber Souls — procedural pixel-art renderer.
 * Extended: railgun + laser beam, per-weapon swing profiles, richer
 * character animation (arm swing, head bob, coat flutter, landing squash),
 * level-up burst. Still zero binary assets.
 */
(() => {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const RARITY = {
    common: '#d8e2f2',
    rare: '#7dc8ff',
    boss: '#ff4fd8',
  };

  const RANGED_IDS = new Set(['pistol', 'smg', 'rifle', 'railgun', 'arcCannon']);
  const MELEE_IDS = new Set(['pipe', 'blade', 'katana', 'hammer', 'wardenAxe', 'overseerBlade', 'phantomDaggers', 'sentinelBlade', 'voidEdge']);

  function rarityColor(r) {
    return RARITY[r] || RARITY.common;
  }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fillRR(ctx, x, y, w, h, r, color) {
    ctx.fillStyle = color;
    rr(ctx, x, y, w, h, r);
    ctx.fill();
  }

  function shadow(ctx, cx, cy, w, alpha = 0.36) {
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, Math.max(2, w * 0.34), 0, 0, TAU);
    ctx.fill();
  }

  function glow(ctx, color, blur) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }

  function noGlow(ctx) {
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }

  function hash2(x, y) {
    const n = (x * 73856093) ^ (y * 19349663);
    return (n >>> 0) / 4294967295;
  }

  function hashUid(s) {
    s = String(s || 'x');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967295;
  }

  function colorWithAlpha(hex, a) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  // ---------------------------------------------------------------------------
  // Weapons
  // ---------------------------------------------------------------------------

  const WEAPON_PALETTE = {
    pipe: { metal: '#91a5bd', dark: '#3e4c62', edge: '#d5e4ff', accent: '#6fe0ff' },
    blade: { metal: '#b9ecff', dark: '#2a4a62', edge: '#48f2ff', accent: '#48f2ff' },
    katana: { metal: '#e8f4ff', dark: '#2b3652', edge: '#9fe8ff', accent: '#ff4fd8' },
    hammer: { metal: '#8e9cb8', dark: '#3b4054', edge: '#ffc857', accent: '#ffc857' },
    wardenAxe: { metal: '#c0b4cc', dark: '#4a2b3a', edge: '#ff6b8a', accent: '#ff4f8a' },
    overseerBlade: { metal: '#ffb6f0', dark: '#4b1f4d', edge: '#ff4fd8', accent: '#ff4fd8' },
    phantomDaggers: { metal: '#b7a8ff', dark: '#2c2455', edge: '#8ad0ff', accent: '#8ad0ff' },
    pistol: { metal: '#aebbd2', dark: '#333e55', edge: '#7dffb0', accent: '#7dffb0' },
    smg: { metal: '#9baac4', dark: '#2e3a50', edge: '#ffc857', accent: '#ffc857' },
    rifle: { metal: '#b5c5dd', dark: '#27324a', edge: '#9fe8ff', accent: '#48f2ff' },
    railgun: { metal: '#c8eeff', dark: '#0f2438', edge: '#7ff6ff', accent: '#4fc3ff' },
    sentinelBlade: { metal: '#bcd8ff', dark: '#1c3350', edge: '#6fd0ff', accent: '#48f2ff' },
    arcCannon: { metal: '#d8c48a', dark: '#3a2c14', edge: '#ffc857', accent: '#ff9a5f' },
    voidEdge: { metal: '#d7b6ff', dark: '#2a1440', edge: '#ff4fd8', accent: '#b388ff' },
  };

  // Per-weapon swing profile. Windup rotates the weapon back; cut is the
  // finishing angle. Ease controls speed near the middle of the swing.
  const SWING_PROFILES = {
    pipe: { windup: -0.85, cut: 1.05, ease: 0.36, trailArc: 1.1 },
    blade: { windup: -0.95, cut: 1.15, ease: 0.32, trailArc: 1.05 },
    katana: { windup: -1.15, cut: 1.35, ease: 0.28, trailArc: 1.25 },
    hammer: { windup: -1.30, cut: 0.85, ease: 0.46, trailArc: 1.45 },
    wardenAxe: { windup: -1.10, cut: 1.20, ease: 0.34, trailArc: 1.35 },
    overseerBlade: { windup: -0.35, cut: 0.55, ease: 0.50, trailArc: 0.60 },
    phantomDaggers: { windup: -0.55, cut: 0.65, ease: 0.40, trailArc: 0.70 },
    default: { windup: -0.95, cut: 0.85, ease: 0.36, trailArc: 1.00 },
  };

  function swingProfile(w) {
    return SWING_PROFILES[(w && w.id) || 'default'] || SWING_PROFILES.default;
  }

  function weaponStyle(w) {
    const id = w && w.id;
    return WEAPON_PALETTE[id] || (w && w.type === 'ranged'
      ? WEAPON_PALETTE.pistol
      : WEAPON_PALETTE.pipe);
  }

  function isRanged(w) {
    return w && (w.type === 'ranged' || RANGED_IDS.has(w.id));
  }

  // Draws a weapon with its grip at (0,0) and its business end toward +x.
  function drawWeaponShape(ctx, w, opts = {}) {
    const id = w && w.id;
    const pal = weaponStyle(w);
    const scale = opts.scale || 1;
    const t = opts.time || 0;
    const recoil = opts.recoil || 0;
    const charge = opts.charge || 0; // 0..1, used by railgun muzzle glow

    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-recoil, 0);

    if (id === 'pipe' || (!id && w && w.type === 'melee')) {
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(15, 0); ctx.stroke();
      ctx.strokeStyle = pal.metal; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-1, -0.6); ctx.lineTo(14, -0.6); ctx.stroke();
      ctx.strokeStyle = pal.edge; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(2, -1.3); ctx.lineTo(13, -1.3); ctx.stroke();
      ctx.strokeStyle = '#1a2130'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-2, 1.8); ctx.lineTo(3, 1.8); ctx.stroke();
    } else if (id === 'blade') {
      ctx.fillStyle = pal.dark;
      ctx.beginPath(); ctx.moveTo(-1, -2); ctx.lineTo(4, -2); ctx.lineTo(4, 2); ctx.lineTo(-1, 2); ctx.fill();
      glow(ctx, pal.edge, 6);
      ctx.fillStyle = pal.metal;
      ctx.beginPath();
      ctx.moveTo(3, -2.2); ctx.lineTo(16, -1); ctx.lineTo(19, 0.4); ctx.lineTo(16, 1.6); ctx.lineTo(3, 2.2);
      ctx.closePath(); ctx.fill();
      noGlow(ctx);
      ctx.fillStyle = pal.edge; ctx.fillRect(4, -0.8, 12, 1);
      ctx.strokeStyle = '#13202c'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(3, 0); ctx.stroke();
    } else if (id === 'katana') {
      ctx.strokeStyle = '#1b1d2c'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-6, 1.2); ctx.lineTo(2, 0); ctx.stroke();
      ctx.strokeStyle = '#8b6a3f'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-6, 1); ctx.lineTo(1, 0); ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.beginPath(); ctx.ellipse(2.5, 0, 2.4, 1.1, 0, 0, TAU); ctx.fill();
      glow(ctx, pal.edge, 8);
      ctx.strokeStyle = pal.metal; ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(4, -0.6);
      ctx.quadraticCurveTo(12, -2.4, 23, -3.6);
      ctx.stroke();
      ctx.strokeStyle = pal.edge; ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(5, -0.1);
      ctx.quadraticCurveTo(13, -1.6, 22, -2.7);
      ctx.stroke();
      noGlow(ctx);
    } else if (id === 'hammer') {
      ctx.strokeStyle = '#20283a'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-5, 1); ctx.lineTo(15, 0); ctx.stroke();
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-4, 0.4); ctx.lineTo(14, -0.4); ctx.stroke();
      ctx.fillStyle = '#2a3042'; ctx.fillRect(-4, -0.3, 7, 1.4);
      glow(ctx, pal.accent, 7);
      ctx.fillStyle = pal.metal;
      rr(ctx, 12, -6, 9, 12, 2); ctx.fill();
      ctx.fillStyle = pal.dark; ctx.fillRect(14, -4, 6, 8);
      ctx.fillStyle = pal.accent; ctx.fillRect(13, -1.2, 8, 2.4);
      noGlow(ctx);
    } else if (id === 'wardenAxe') {
      ctx.strokeStyle = '#231826'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-8, 2); ctx.lineTo(19, -1); ctx.stroke();
      ctx.strokeStyle = '#7d5a3b'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(-6, 1.2); ctx.lineTo(17, -1.1); ctx.stroke();
      glow(ctx, pal.accent, 8);
      ctx.fillStyle = pal.metal;
      ctx.beginPath();
      ctx.moveTo(14, -1); ctx.lineTo(18, -8); ctx.lineTo(25, -7);
      ctx.lineTo(22, 0); ctx.lineTo(25, 7); ctx.lineTo(18, 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = pal.dark;
      ctx.beginPath(); ctx.moveTo(18, -4); ctx.lineTo(22, -3); ctx.lineTo(20, 0); ctx.lineTo(22, 3); ctx.lineTo(18, 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = pal.edge; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(18, -6.4); ctx.lineTo(23, -5.6); ctx.moveTo(18, 6.4); ctx.lineTo(23, 5.6); ctx.stroke();
      noGlow(ctx);
    } else if (id === 'overseerBlade') {
      ctx.fillStyle = '#3a1d43';
      rr(ctx, -5, -2, 10, 4, 2); ctx.fill();
      glow(ctx, pal.accent, 12);
      ctx.fillStyle = pal.metal;
      ctx.beginPath();
      ctx.moveTo(4, -2); ctx.lineTo(20, -4.2); ctx.lineTo(28, -1.4); ctx.lineTo(28, 1.4);
      ctx.lineTo(20, 3.2); ctx.lineTo(4, 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff0ff'; ctx.fillRect(7, -1.1, 18, 1.1);
      noGlow(ctx);
    } else if (id === 'phantomDaggers') {
      for (const off of [0, 1]) {
        ctx.save();
        ctx.rotate(off ? 0.42 : 0);
        ctx.translate(off ? 1 : 0, off ? 2 : 0);
        glow(ctx, pal.accent, 6);
        ctx.fillStyle = off ? '#6f8fd8' : pal.metal;
        ctx.beginPath();
        ctx.moveTo(0, -1); ctx.lineTo(10, -2.4); ctx.lineTo(15, 0); ctx.lineTo(10, 2.4); ctx.lineTo(0, 1);
        ctx.closePath(); ctx.fill();
        noGlow(ctx);
        ctx.fillStyle = '#2a2148'; ctx.fillRect(-4, -1.6, 5, 3.2);
        ctx.restore();
      }
    } else if (id === 'pistol') {
      ctx.fillStyle = pal.dark;
      rr(ctx, -1, -1.6, 11, 3.8, 1.2); ctx.fill();
      ctx.fillStyle = pal.metal;
      rr(ctx, 1, -2.2, 9, 2.5, 0.8); ctx.fill();
      ctx.fillStyle = '#222a3a'; ctx.fillRect(-1, 1, 3.6, 6);
      ctx.fillStyle = pal.accent; ctx.fillRect(8.5, -1.7, 2, 1.6);
      ctx.fillStyle = '#111722'; ctx.fillRect(9.5, -0.6, 2.2, 1.2);
    } else if (id === 'smg') {
      ctx.fillStyle = pal.dark;
      rr(ctx, -3, -2.4, 15, 4.6, 1.4); ctx.fill();
      ctx.fillStyle = pal.metal;
      rr(ctx, -2, -1.6, 12, 2.4, 0.8); ctx.fill();
      ctx.fillStyle = '#1c2333'; ctx.fillRect(0, 2, 3.8, 7);
      ctx.fillStyle = pal.accent; ctx.fillRect(10, -1.4, 4.5, 1.4);
      ctx.fillStyle = '#0f1420'; ctx.fillRect(13, -0.7, 3, 0.9);
      ctx.strokeStyle = pal.dark; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-3, 0.4); ctx.lineTo(-6, 2.4); ctx.lineTo(-6, 4.5); ctx.stroke();
    } else if (id === 'rifle') {
      ctx.fillStyle = pal.dark;
      rr(ctx, -6, -2.2, 20, 4.4, 1.6); ctx.fill();
      ctx.fillStyle = pal.metal;
      rr(ctx, -4, -1.4, 16, 2.2, 0.8); ctx.fill();
      ctx.fillStyle = '#242d40';
      rr(ctx, 1, -5.2, 7, 2.2, 0.8); ctx.fill();
      glow(ctx, pal.accent, 7);
      ctx.fillStyle = pal.accent;
      ctx.fillRect(14, -0.8, 11, 1.6);
      ctx.fillStyle = '#f2ffff'; ctx.fillRect(23, -0.4, 3, 0.8);
      noGlow(ctx);
      ctx.fillStyle = '#1c2333'; ctx.fillRect(-1, 1.8, 3.6, 6.2);
      ctx.fillStyle = '#141a27'; ctx.fillRect(-7, -1.4, 3, 3);
    } else if (id === 'railgun') {
      // Long energy rifle: rail body, three glowing coils, scope, fins.
      ctx.fillStyle = pal.dark;
      rr(ctx, -13, -2.2, 9, 5, 1.2); ctx.fill();
      ctx.fillStyle = '#1a2a3d';
      rr(ctx, -6, -3.2, 26, 6.4, 1.6); ctx.fill();
      ctx.fillStyle = pal.metal;
      rr(ctx, -4, -2.4, 22, 3.6, 1.1); ctx.fill();
      // side fins
      ctx.fillStyle = pal.dark;
      ctx.beginPath();
      ctx.moveTo(4, 3); ctx.lineTo(10, 3); ctx.lineTo(12, 5.2); ctx.lineTo(6, 5.2); ctx.closePath(); ctx.fill();
      // energy coils
      glow(ctx, pal.edge, 6 + charge * 8);
      for (let i = 0; i < 4; i++) {
        const x = 2 + i * 5;
        ctx.fillStyle = pal.accent;
        ctx.fillRect(x, -3.4, 1.6, 6.8);
        ctx.fillStyle = '#e6ffff';
        ctx.fillRect(x + 0.5, -1.2, 0.6, 2.4);
      }
      noGlow(ctx);
      // twin barrel rails
      ctx.fillStyle = '#0a1520';
      ctx.fillRect(16, -1.9, 14, 1.4);
      ctx.fillRect(16, 0.5, 14, 1.4);
      // muzzle glow scales with charge
      glow(ctx, pal.edge, 10 + charge * 14);
      const muzzle = 1.6 + charge * 2.4;
      ctx.fillStyle = pal.edge;
      ctx.fillRect(29, -muzzle, 3, muzzle * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(30.5, -muzzle * 0.5, 1.4, muzzle);
      noGlow(ctx);
      // scope
      ctx.fillStyle = '#243448';
      rr(ctx, 0, -5.6, 10, 2.6, 0.8); ctx.fill();
      glow(ctx, pal.edge, 4);
      ctx.fillStyle = pal.edge; ctx.fillRect(2, -5.1, 6, 1);
      noGlow(ctx);
      // heat vents
      ctx.fillStyle = '#2a3d52';
      for (let i = 0; i < 3; i++) ctx.fillRect(6 + i * 3, 3, 1.4, 1.4);
    } else {
      if (isRanged(w)) {
        ctx.fillStyle = pal.dark; rr(ctx, -2, -2, 12, 4, 1); ctx.fill();
        ctx.fillStyle = pal.metal; ctx.fillRect(1, -1.2, 9, 1.4);
        ctx.fillStyle = pal.accent; ctx.fillRect(9, -1.6, 2, 1.8);
      } else {
        ctx.strokeStyle = pal.dark; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(14, 0); ctx.stroke();
        ctx.strokeStyle = pal.metal; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-1, -0.6); ctx.lineTo(13, -0.6); ctx.stroke();
      }
    }

    const handColor = opts.handColor || '#1e2637';
    const handEdge = '#38455f';
    ctx.fillStyle = handColor;
    ctx.beginPath(); ctx.arc(0, 1.7, 2.1, 0, TAU); ctx.fill();
    ctx.fillStyle = handEdge;
    ctx.beginPath(); ctx.arc(0.3, 1.5, 1.35, 0, TAU); ctx.fill();
    if (isRanged(w)) {
      ctx.fillStyle = handColor;
      ctx.beginPath(); ctx.arc(5.4, 1.3, 1.7, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = handColor;
      ctx.beginPath(); ctx.arc(4.4, 1.4, 1.6, 0, TAU); ctx.fill();
    }

    ctx.restore();
    void t;
  }

  function drawWeaponInHand(ctx, w, angle, opts = {}) {
    const prog = opts.attackProgress == null ? -1 : opts.attackProgress;
    const melee = !isRanged(w);
    const profile = swingProfile(w);
    let swing = 0;
    let recoil = 0;
    let charge = 0;

    if (prog >= 0 && prog <= 1) {
      if (melee) {
        if (prog < 0.28) {
          const t = prog / 0.28;
          swing = lerp(0, profile.windup, t * t);
        } else {
          const t = (prog - 0.28) / 0.72;
          const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          swing = lerp(profile.windup, profile.cut, e);
        }
      } else if (w && w.id === 'railgun') {
        // Railgun: charge pull-back then a heavy jolt.
        if (prog < 0.55) {
          charge = prog / 0.55;
          recoil = -charge * 2.8;
        } else {
          const t = (prog - 0.55) / 0.45;
          charge = 1 - t;
          recoil = Math.sin(t * Math.PI) * 3.4;
        }
      } else {
        recoil = Math.sin(Math.min(1, prog / 0.35) * Math.PI) * 2.2;
      }
    }

    ctx.save();
    ctx.translate(opts.x || 0, opts.y || 0);
    if (melee && prog >= 0 && prog <= 1) {
      const rad = opts.range ? Math.max(13, opts.range * 0.8) : 17;
      ctx.save();
      ctx.globalAlpha = (1 - prog) * 0.55;
      ctx.strokeStyle = rarityColor(w && w.rarity);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, rad, angle + swing - profile.trailArc, angle + swing + 0.18);
      ctx.stroke();
      ctx.globalAlpha = (1 - prog) * 0.22;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, rad, angle + swing - profile.trailArc * 0.85, angle + swing + 0.05);
      ctx.stroke();
      ctx.restore();
    }
    // Railgun muzzle sparkle during charge
    if (w && w.id === 'railgun' && charge > 0.15) {
      ctx.save();
      glow(ctx, '#7ff6ff', 12 + charge * 12);
      ctx.fillStyle = `rgba(230,255,255,${0.4 + charge * 0.5})`;
      ctx.beginPath(); ctx.arc(30, 0, 1.5 + charge * 2.6, 0, TAU); ctx.fill();
      noGlow(ctx);
      ctx.restore();
    }
    ctx.rotate(angle + swing);
    if (Math.cos(angle + swing) < 0) ctx.scale(1, -1);
    drawWeaponShape(ctx, w, { ...opts, recoil, charge });
    ctx.restore();
    return { swing, recoil, charge };
  }

  function drawWeaponIcon(ctx, w, cx, cy, scale = 1, angle = -0.7) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    if (Math.cos(angle) < 0) ctx.scale(1, -1);
    drawWeaponShape(ctx, w, { scale, time: 0 });
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Rail beam (instant-hit laser). Beam object: { x1, y1, x2, y2, progress, color }
  // ---------------------------------------------------------------------------

  function drawRailBeam(ctx, beam, o) {
    const cam = (o && o.cam) || { x: 0, y: 0 };
    const x1 = beam.x1 - cam.x, y1 = beam.y1 - cam.y;
    const x2 = beam.x2 - cam.x, y2 = beam.y2 - cam.y;
    const prog = clamp(
      (o && o.progress != null) ? o.progress :
      (beam.progress != null ? beam.progress : 0),
      0, 1
    );
    const alpha = 1 - prog;
    if (alpha <= 0.01) return;
    const col = beam.color || '#7ff6ff';

    ctx.save();
    // Outer bloom
    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = col;
    ctx.lineWidth = 14 + prog * 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

    // Mid glow
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = colorWithAlpha(col, 0.85);
    ctx.lineWidth = 6 + prog * 3;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

    // White-hot core
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

    // Impact flash
    ctx.globalAlpha = alpha * 0.9;
    glow(ctx, col, 22);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(x2, y2, 9 * (1 - prog) + 3, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x2, y2, 3 * (1 - prog) + 1, 0, TAU); ctx.fill();
    noGlow(ctx);

    // Muzzle flash only during the first ~30% of the beam lifetime
    if (prog < 0.3) {
      const m = 1 - prog / 0.3;
      ctx.globalAlpha = m;
      glow(ctx, col, 16);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x1, y1, 4 + m * 5, 0, TAU); ctx.fill();
      noGlow(ctx);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Level-up burst
  // ---------------------------------------------------------------------------

  function drawLevelUpBurst(ctx, cx, cy, progress) {
    if (progress <= 0 || progress >= 1) return;
    const t = clamp(progress, 0, 1);
    const a = 1 - t;
    ctx.save();
    ctx.globalAlpha = a * 0.9;
    ctx.strokeStyle = '#ffd36a';
    ctx.lineWidth = 3 * a;
    ctx.beginPath(); ctx.arc(cx, cy, 22 + t * 56, 0, TAU); ctx.stroke();

    ctx.globalAlpha = a * 0.6;
    ctx.strokeStyle = '#ffb84f';
    ctx.lineWidth = 2 * a;
    ctx.beginPath(); ctx.arc(cx, cy, 12 + t * 82, 0, TAU); ctx.stroke();

    ctx.globalAlpha = a;
    glow(ctx, '#ffd36a', 10);
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * TAU + t * 2.4;
      const r = 20 + t * 46;
      ctx.fillStyle = i % 2 ? '#ffd36a' : '#ffffff';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 2.2 * a, 0, TAU);
      ctx.fill();
    }
    noGlow(ctx);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Player
  // ---------------------------------------------------------------------------

  const PLAYER_STYLE = {
    me: {
      coat: '#2f6fb0', coatDark: '#1d466f', coatLight: '#4b91d6',
      trim: '#5ec9ff', visor: '#48f2ff', scarf: '#2b7f9d', pants: '#171f2f', boots: '#0d1420',
    },
    ally: {
      coat: '#6a4fa8', coatDark: '#463274', coatLight: '#8d6dd6',
      trim: '#ff9cf0', visor: '#ff8ae8', scarf: '#6a3d8f', pants: '#1b1830', boots: '#100d1d',
    },
  };

  function drawPlayer(ctx, p, o) {
    const cam = o.cam;
    const time = o.time;
    const px = p.x - cam.x;
    const py = p.y - cam.y;
    const cx = px + 8;
    const feet = py + 16;
    const style = o.isMe ? PLAYER_STYLE.me : PLAYER_STYLE.ally;

    if (p.dead) {
      shadow(ctx, cx, feet, 8, 0.25);
      ctx.save();
      ctx.globalAlpha = 0.8;
      fillRR(ctx, cx - 8, feet - 5, 16, 5, 2, '#242b3c');
      fillRR(ctx, cx - 4, feet - 8, 8, 5, 2, '#3a4359');
      ctx.fillStyle = style.visor;
      ctx.fillRect(cx - 1, feet - 6, 3, 1);
      ctx.restore();
      return;
    }

    const moving = Math.hypot(p.vx || 0, p.vy || 0) > 8;
    const walk = time * 0.012 + hashUid(p.id) * TAU;
    const aim = (p.atk > 0 && p.atkDur) ? p.atkDir : (p.dir || 0);
    const facing = Math.cos(aim) >= 0 ? 1 : -1;
    const attacking = p.atk > 0 && p.atkDur > 0;
    const attackProgress = attacking ? clamp(1 - p.atk / p.atkDur, 0, 1) : -1;

    if (p.dash) {
      drawPlayerRoll(ctx, p, { cx, feet, style, time, aim });
      return;
    }

    // Breathing + walk cycle modulation
    const breathe = Math.sin(time * 0.0022 + hashUid(p.id) * 8) * 0.35;
    const bob = moving ? Math.abs(Math.sin(walk * 2)) * 1.1 : breathe;
    const stride = moving ? Math.sin(walk * 2) * 2.2 : 0;
    const armSwing = moving ? Math.sin(walk * 2) * 3.0 : 0;
    const headBob = moving ? Math.abs(Math.sin(walk * 2 + 0.4)) * 0.5 : breathe * 0.8;
    // Anticipation lean before a swing; follow-through after
    let lean = 0;
    if (attacking && p.atkKind === 'melee') {
      if (attackProgress < 0.28) lean = -facing * 0.6 * (attackProgress / 0.28);
      else lean = facing * 0.9 * (1 - (attackProgress - 0.28) / 0.72);
    }

    shadow(ctx, cx, feet, moving ? 7.5 : 7, 0.38);

    if (p.invuln && !p.dash) {
      ctx.save();
      ctx.globalAlpha = 0.25 + Math.sin(time * 0.045) * 0.14;
      ctx.strokeStyle = '#9ff7ff';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, feet - 9, 12, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx + lean, feet + bob);

    // Back leg
    drawLeg(ctx, -2 - stride * 0.7, 0, style, Math.max(0, stride) * 0.7);

    // Coat tails with velocity-based flutter
    const flutter = moving ? Math.sin(walk * 3) * 1.6 : Math.sin(time * 0.0024) * 0.6;
    ctx.fillStyle = style.coatDark;
    ctx.beginPath();
    ctx.moveTo(-6, -8);
    ctx.lineTo(6, -8);
    ctx.lineTo(7 + flutter, -1.5);
    ctx.lineTo(2, -3);
    ctx.lineTo(0, -1);
    ctx.lineTo(-3, -3);
    ctx.lineTo(-7 - flutter, -1.5);
    ctx.closePath(); ctx.fill();

    // Front leg
    drawLeg(ctx, 2 + stride * 0.7, 0, style, Math.max(0, -stride) * 0.7);

    // Torso / jacket
    fillRR(ctx, -6, -16, 12, 11, 2.5, style.coat);
    ctx.fillStyle = style.coatDark; ctx.fillRect(-6, -8, 12, 2);
    ctx.fillStyle = style.coatLight; ctx.fillRect(-4.5, -15.2, 8.5, 1.4);
    ctx.fillStyle = '#191f2d'; ctx.fillRect(-5.5, -7.4, 11, 1.8);
    ctx.fillStyle = '#caa85a'; ctx.fillRect(-1.2, -7.6, 2.4, 2.2);
    ctx.fillStyle = style.trim;
    ctx.fillRect(0.6, -14.5, 1, 5.5);
    ctx.fillStyle = style.visor;
    ctx.fillRect(-1.3, -12.6, 2.6, 1.2);
    ctx.fillStyle = style.coatLight;
    fillRR(ctx, -8.4, -15.7, 3.4, 4.4, 1.2, style.coatLight);
    fillRR(ctx, 5, -15.7, 3.4, 4.4, 1.2, style.coatLight);
    ctx.fillStyle = style.trim;
    ctx.fillRect(-8.2, -15.5, 3, 0.9);
    ctx.fillRect(5.2, -15.5, 3, 0.9);

    // Backpack + cable
    ctx.fillStyle = '#252e43';
    fillRR(ctx, -8.5, -13.5, 2.8, 7, 1, '#252e43');
    ctx.strokeStyle = '#3f4f70'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-7.4, -12.4); ctx.quadraticCurveTo(-10, -9, -6.4, -7.4); ctx.stroke();

    // Free arm (back side) — now swings with the walk cycle
    const freeArmX = -7 - facing * 1.4 + armSwing * facing;
    const freeArmY = -9.5 + Math.max(0, -armSwing) * 0.3;
    ctx.strokeStyle = style.coatDark; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-5.5, -13.6);
    ctx.lineTo(freeArmX, freeArmY);
    ctx.stroke();
    ctx.fillStyle = '#c99f83';
    ctx.beginPath(); ctx.arc(freeArmX, freeArmY + 0.3, 1.6, 0, TAU); ctx.fill();

    // Head — bobs slightly with walk, breathes when idle
    ctx.fillStyle = style.coatDark; ctx.fillRect(-2.2, -18 + headBob, 4.4, 2.4);
    fillRR(ctx, -4.4, -24 + headBob, 8.8, 7.2, 2.3, '#d8bea8');
    ctx.fillStyle = '#1a2233';
    ctx.beginPath();
    ctx.moveTo(-4.8, -23.6 + headBob);
    ctx.lineTo(4.8, -23.6 + headBob);
    ctx.lineTo(4.2, -27.4 + headBob);
    ctx.lineTo(1.6, -28.6 + headBob);
    ctx.lineTo(-2.8, -28.2 + headBob);
    ctx.lineTo(-4.6, -25.8 + headBob);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#131a28'; ctx.fillRect(-5, -24.2 + headBob, 1.6, 3.2);
    glow(ctx, style.visor, 5);
    ctx.fillStyle = style.visor;
    ctx.fillRect(-3.4, -22.4 + headBob, 6.8, 1.7);
    noGlow(ctx);
    ctx.fillStyle = '#0f1722';
    ctx.fillRect(-3.4, -22.4 + headBob, 1.6, 1.7);
    ctx.fillStyle = '#303b52'; ctx.fillRect(-3.6, -20.2 + headBob, 7.2, 2.1);
    ctx.fillStyle = style.scarf; ctx.fillRect(-4.6, -19.2 + headBob, 9.2, 1.6);
    ctx.fillStyle = style.coatDark;
    ctx.beginPath(); ctx.moveTo(3.8, -19 + headBob); ctx.lineTo(7.4, -16.6 + headBob); ctx.lineTo(6, -18.8 + headBob); ctx.closePath(); ctx.fill();

    // Weapon hand
    const handX = facing * 4.6;
    const handY = -10.8;
    const weapon = p.weapon || { id: 'pipe', type: 'melee', rarity: 'common', range: 28 };
    ctx.strokeStyle = style.coatLight; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(facing * 4.4, -13.6);
    ctx.lineTo(handX + facing * 0.6, handY);
    ctx.stroke();
    ctx.strokeStyle = style.trim; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(facing * 4.4, -13.6);
    ctx.lineTo(handX + facing * 0.6, handY);
    ctx.stroke();

    const wopts = {
      x: handX, y: handY - bob,
      attackProgress,
      range: weapon.range,
      time,
      handColor: '#1e2637',
    };
    drawWeaponInHand(ctx, weapon, aim, wopts);

    ctx.fillStyle = '#1e2637';
    ctx.beginPath(); ctx.arc(handX, handY - bob, 2, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3a4963';
    ctx.beginPath(); ctx.arc(handX + 0.4, handY - bob - 0.3, 1.2, 0, TAU); ctx.fill();

    if (p.shield) {
      ctx.save();
      const sx = Math.cos(aim) * 10;
      const sy = Math.sin(aim) * 7;
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#7dd3ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 11, aim - 0.9, aim + 0.9); ctx.stroke();
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = '#bdefff'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(sx, sy, 12, aim - 0.8, aim + 0.8); ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawLeg(ctx, x, y, style, lift) {
    ctx.strokeStyle = style.pants; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x * 0.55, y - 7);
    ctx.lineTo(x, y - 2 - lift);
    ctx.stroke();
    ctx.fillStyle = style.boots;
    fillRR(ctx, x - 1.8, y - 2.6 - lift, 4.2, 3, 1.2, style.boots);
    ctx.fillStyle = style.trim;
    ctx.fillRect(x - 1.6, y - 1.4 - lift, 3.8, 0.7);
  }

  function drawPlayerRoll(ctx, p, o) {
    const { cx, feet, style, time } = o;
    const dur = p.dashDur || 160;
    const progress = clamp(1 - p.dashTime / dur, 0, 1);
    const dir = Number.isFinite(p.rollDir) ? p.rollDir : (p.dir || 0);
    const rot = progress * TAU * (Math.cos(dir) >= 0 ? 1 : -1);
    const vx = p.vx || Math.cos(dir) * 330;
    const vy = p.vy || Math.sin(dir) * 330;
    const vlen = Math.hypot(vx, vy) || 1;
    const tx = -vx / vlen;
    const ty = -vy / vlen;

    shadow(ctx, cx, feet, 8.5, 0.3);
    ctx.save();
    for (let i = 1; i <= 3; i++) {
      const back = i * 7 * (1 - progress * 0.35);
      ctx.globalAlpha = 0.18 - i * 0.035;
      ctx.fillStyle = style.coat;
      ctx.beginPath(); ctx.ellipse(cx + tx * back, feet - 8 + ty * back, 8, 7, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(120,220,255,0.28)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const off = (i - 1) * 4;
      ctx.beginPath();
      ctx.moveTo(cx - tx * 16 + ty * off, feet - 9 - ty * 16 - tx * off);
      ctx.lineTo(cx - tx * 29 + ty * off, feet - 9 - ty * 29 - tx * off);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(cx, feet - 8.5);
    ctx.rotate(rot);
    ctx.fillStyle = style.coatDark;
    ctx.beginPath(); ctx.ellipse(0, 0, 9.4, 8.2, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = style.coat;
    ctx.beginPath(); ctx.ellipse(-0.6, -0.6, 8, 6.9, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = style.coatLight;
    ctx.beginPath(); ctx.arc(-2.6, -2.6, 2.3, 0, TAU); ctx.fill();
    ctx.fillStyle = style.boots;
    fillRR(ctx, 1.8, 3.8, 5, 3, 1.4, style.boots);
    fillRR(ctx, -6.2, 2.8, 4.2, 2.8, 1.2, style.boots);
    ctx.fillStyle = '#d8bea8';
    ctx.beginPath(); ctx.arc(4.2, -3.4, 2.7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1a2233';
    ctx.beginPath();
    ctx.arc(4.2, -3.4, 2.7, Math.PI * 0.75, Math.PI * 1.8);
    ctx.fill();
    glow(ctx, style.visor, 6);
    ctx.strokeStyle = style.visor; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, 4.6, 0.2, 1.35); ctx.stroke();
    noGlow(ctx);
    ctx.restore();

    if (progress > 0.72) {
      const a = (progress - 0.72) / 0.28;
      ctx.save();
      ctx.globalAlpha = 0.4 * (1 - a);
      ctx.fillStyle = '#b9d8ff';
      for (let i = 0; i < 5; i++) {
        const ang = hashUid(String(i) + Math.floor(time / 90)) * TAU;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * (6 + a * 8), feet - 1 + Math.sin(ang) * 2, 1.5, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Enemies (unchanged in logic; telegraph upgraded below)
  // ---------------------------------------------------------------------------

  function drawEnemy(ctx, e, o) {
    const cam = o.cam;
    const time = o.time;
    const px = e.x - cam.x;
    const py = e.y - cam.y;
    const cx = px + e.w / 2;
    const feet = py + e.h;
    const t = time * 0.001 + hashUid(e.uid) * 10;
    const moving = Math.hypot(e.vx || 0, e.vy || 0) > 4;
    const bob = moving ? Math.abs(Math.sin(t * 8)) * 1.2 : Math.sin(t * 2) * 0.5;

    drawTelegraph(ctx, e, { cx, cy: py + e.h / 2, time });

    if (e.boss) drawBossAura(ctx, e, { cx, feet, time });

    switch (e.type) {
      case 'drone': drawDrone(ctx, e, { cx, py, feet, time, bob }); break;
      case 'brute': drawBrute(ctx, e, { cx, feet, time, bob, moving }); break;
      case 'sniper': drawSniper(ctx, e, { cx, feet, time, bob }); break;
      case 'boss': drawWarden(ctx, e, { cx, feet, time, bob }); break;
      case 'boss2': drawOverseer(ctx, e, { cx, feet, time, bob }); break;
      case 'boss3': drawPhantom(ctx, e, { cx, feet, time, bob }); break;
      case 'boss4': drawSentinel(ctx, e, { cx, feet, time, bob }); break;
      case 'boss5': drawArchitect(ctx, e, { cx, feet, time, bob }); break;
      case 'boss6': drawOracle(ctx, e, { cx, feet, time, bob }); break;
      default: drawPunk(ctx, e, { cx, feet, time, bob, moving });
    }

    if (e.hurt) {
      ctx.save();
      ctx.globalAlpha = 0.38;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(cx, feet - e.h * 0.5, e.w * 0.48, e.h * 0.48, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    drawEnemyHp(ctx, e, { cx, top: py - 7 });
  }

  function drawPunk(ctx, e, o) {
    const { cx, feet, time, bob, moving } = o;
    const walk = time * 0.009 + hashUid(e.uid) * 8;
    const stride = moving ? Math.sin(walk * 2) * 2 : 0;
    shadow(ctx, cx, feet, 7, 0.3);
    ctx.save();
    ctx.translate(cx, feet + bob);

    ctx.strokeStyle = '#231c31'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(-2 - stride, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2, -6); ctx.lineTo(2 + stride, -1); ctx.stroke();
    ctx.fillStyle = '#110e1b';
    fillRR(ctx, -4 - stride, -2.6, 4, 2.6, 1, '#110e1b');
    fillRR(ctx, 0 + stride, -2.6, 4, 2.6, 1, '#110e1b');

    fillRR(ctx, -5.6, -14.5, 11.2, 9.5, 2, '#4c2f52');
    ctx.fillStyle = '#6a3d55'; ctx.fillRect(-5.4, -13.8, 10.8, 2);
    ctx.fillStyle = '#2a1f3b'; ctx.fillRect(-5, -7, 10, 1.6);
    ctx.fillStyle = e.hurt ? '#fff' : '#ff4f8a';
    ctx.fillRect(-1, -11.2, 2, 1.2);
    ctx.fillStyle = '#2b2338';
    ctx.beginPath(); ctx.moveTo(4, -14); ctx.lineTo(8, -15.4); ctx.lineTo(6.6, -11.4); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#d0a482';
    fillRR(ctx, -3.8, -21, 7.6, 6.4, 2.2, '#d0a482');
    ctx.fillStyle = '#16111f';
    ctx.beginPath();
    ctx.moveTo(-3.9, -20.8); ctx.lineTo(-1.6, -24.8); ctx.lineTo(0.4, -21.9);
    ctx.lineTo(2.2, -25.4); ctx.lineTo(3.8, -20.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff5f7a'; ctx.fillRect(-2.6, -19.6, 1.4, 1.2);
    ctx.fillRect(1.2, -19.6, 1.4, 1.2);
    ctx.fillStyle = '#2a1f3b'; ctx.fillRect(-3.7, -17.8, 7.4, 1.1);

    const ang = e.dir || 0;
    ctx.save();
    ctx.translate(Math.cos(ang) * 4.5, -10.5);
    ctx.rotate(ang);
    if (Math.cos(ang) < 0) ctx.scale(1, -1);
    drawWeaponShape(ctx, { id: 'pipe', type: 'melee', rarity: 'common' }, { scale: 0.72, time });
    ctx.restore();
    ctx.restore();
  }

  function drawDrone(ctx, e, o) {
    const { cx, py, feet, time } = o;
    const hover = Math.sin(time * 0.005 + hashUid(e.uid) * 5) * 2.2;
    const cy = py + e.h / 2 - 4 + hover;
    shadow(ctx, cx, feet + 1, 7, 0.25);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#39465c'; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-8, -2); ctx.lineTo(-3, -2);
    ctx.moveTo(8, -2); ctx.lineTo(3, -2);
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#b7d4ff'; ctx.lineWidth = 1;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(side * 8, -2, 5, 1.1, 0, 0, TAU); ctx.stroke();
    }
    ctx.restore();
    fillRR(ctx, -6, -6, 12, 10, 3, '#4e5a70');
    fillRR(ctx, -4.6, -7, 9.2, 4, 2, '#687790');
    ctx.fillStyle = '#202838'; ctx.fillRect(-5, 1.5, 10, 1.4);
    glow(ctx, '#ff9a5f', 7);
    ctx.fillStyle = '#ffb36b';
    ctx.beginPath(); ctx.arc(0, -1.5, 2, 0, TAU); ctx.fill();
    noGlow(ctx);
    ctx.fillStyle = '#121823'; ctx.beginPath(); ctx.arc(0, -1.5, 0.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2a3346'; ctx.fillRect(5, 2, 6, 2);
    ctx.fillStyle = '#ffb36b'; ctx.fillRect(10, 2.4, 1.4, 1.2);
    ctx.fillStyle = 'rgba(255,154,95,0.5)';
    ctx.beginPath(); ctx.ellipse(0, 6.5, 2.2, 1, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawBrute(ctx, e, o) {
    const { cx, feet, time, bob, moving } = o;
    const walk = time * 0.006 + hashUid(e.uid) * 6;
    const stride = moving ? Math.sin(walk * 2) * 1.6 : 0;
    shadow(ctx, cx, feet, 9.5, 0.36);
    ctx.save();
    ctx.translate(cx, feet + bob);
    ctx.strokeStyle = '#242831'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-3.2, -6); ctx.lineTo(-3.6 - stride, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3.2, -6); ctx.lineTo(3.6 + stride, -1); ctx.stroke();
    ctx.fillStyle = '#141821';
    fillRR(ctx, -6 - stride, -2.8, 5, 2.8, 1, '#141821');
    fillRR(ctx, 1 + stride, -2.8, 5, 2.8, 1, '#141821');
    fillRR(ctx, -7.5, -15.5, 15, 10.5, 3, '#514a63');
    ctx.fillStyle = '#6a5a72'; ctx.fillRect(-6.8, -14.4, 13.6, 3);
    ctx.fillStyle = '#34313d'; ctx.fillRect(-7.4, -7.4, 14.8, 2);
    glow(ctx, '#ff7a6a', 6);
    ctx.fillStyle = '#ff8a6a'; ctx.fillRect(-1.3, -12, 2.6, 2.6);
    noGlow(ctx);
    ctx.fillStyle = '#3b3548';
    fillRR(ctx, -10, -16, 5, 6, 1.5, '#3b3548');
    fillRR(ctx, 5, -16, 5, 6, 1.5, '#3b3548');
    ctx.fillStyle = '#8a7d9c'; ctx.fillRect(-9.5, -15.4, 3.6, 1);
    ctx.fillRect(5.9, -15.4, 3.6, 1);
    ctx.fillStyle = '#c9a289';
    ctx.beginPath(); ctx.arc(-8.8, -7.4, 2.6, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(8.8, -7.4, 2.6, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#8a7d9c'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(-8.8, -7.4, 3.3, 0.2, 2.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(8.8, -7.4, 3.3, 0.2, 2.9); ctx.stroke();
    fillRR(ctx, -3.5, -21, 7, 6, 2.2, '#c9a289');
    ctx.fillStyle = '#2a2334';
    ctx.beginPath();
    ctx.moveTo(-4.2, -20.5); ctx.lineTo(4.2, -20.5); ctx.lineTo(3.4, -24.4);
    ctx.lineTo(0, -25.4); ctx.lineTo(-3.4, -24.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff8a6a'; ctx.fillRect(-2.8, -18.6, 1.8, 1.1);
    ctx.fillRect(1, -18.6, 1.8, 1.1);
    ctx.restore();
  }

  function drawSniper(ctx, e, o) {
    const { cx, feet, time, bob } = o;
    shadow(ctx, cx, feet, 7, 0.3);
    ctx.save();
    ctx.translate(cx, feet + bob);
    const ang = e.dir || 0;
    ctx.strokeStyle = '#202c28'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(-4, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2, -6); ctx.lineTo(5, -2); ctx.stroke();
    ctx.fillStyle = '#111916';
    fillRR(ctx, -6, -2.8, 4.2, 2.8, 1, '#111916');
    fillRR(ctx, 3, -3.6, 4.2, 2.8, 1, '#111916');
    fillRR(ctx, -5.4, -14.5, 10.8, 9, 2, '#455346');
    ctx.fillStyle = '#5a6a5a'; ctx.fillRect(-5.2, -13.5, 10.4, 2);
    ctx.fillStyle = '#2c3930'; ctx.fillRect(-5, -7, 10, 1.4);
    ctx.fillStyle = '#38453b';
    ctx.beginPath(); ctx.moveTo(-5, -14); ctx.lineTo(-8, -10); ctx.lineTo(-4, -9); ctx.closePath(); ctx.fill();
    fillRR(ctx, -3.7, -20.5, 7.4, 6, 2, '#c8a486');
    ctx.fillStyle = '#1b2620'; ctx.fillRect(-4, -20.8, 8, 2.3);
    glow(ctx, '#ffe06a', 5);
    ctx.fillStyle = '#ffe06a'; ctx.fillRect(-2.8, -18.4, 5.6, 1.1);
    noGlow(ctx);
    ctx.save();
    ctx.translate(Math.cos(ang) * 4, -10.5);
    ctx.rotate(ang);
    if (Math.cos(ang) < 0) ctx.scale(1, -1);
    drawWeaponShape(ctx, { id: 'rifle', type: 'ranged', rarity: 'rare' }, { scale: 0.8, time });
    ctx.save();
    ctx.globalAlpha = e.alert ? 0.22 : 0.08;
    ctx.strokeStyle = '#ffe06a'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(70, 0); ctx.stroke();
    ctx.restore();
    ctx.restore();
    ctx.restore();
  }

  function drawWarden(ctx, e, o) {
    const { cx, feet, time, bob } = o;
    const t = time * 0.002 + hashUid(e.uid) * 4;
    const phase = e.phase || 1;
    const aura = phase >= 3 ? '#ff4f8a' : '#ff8a6a';
    shadow(ctx, cx, feet, 14, 0.4);
    ctx.save();
    ctx.translate(cx, feet + bob);
    ctx.fillStyle = '#431a2a';
    ctx.beginPath();
    ctx.moveTo(-9, -22); ctx.lineTo(9, -22);
    ctx.lineTo(13 + Math.sin(t) * 1.5, -2);
    ctx.lineTo(4, -6); ctx.lineTo(0, -3); ctx.lineTo(-5, -6);
    ctx.lineTo(-13 + Math.sin(t + 1) * 1.5, -2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6a243c'; ctx.fillRect(-8, -20, 16, 2);
    ctx.strokeStyle = '#291a24'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, -9); ctx.lineTo(-5, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, -9); ctx.lineTo(5, -1); ctx.stroke();
    ctx.fillStyle = '#120d12';
    fillRR(ctx, -8, -3.4, 6, 3.4, 1.2, '#120d12');
    fillRR(ctx, 2, -3.4, 6, 3.4, 1.2, '#120d12');
    fillRR(ctx, -8.5, -25, 17, 16, 3, '#5a3346');
    ctx.fillStyle = '#7a2f4a'; ctx.fillRect(-7.6, -23.5, 15.2, 4);
    ctx.fillStyle = '#38202c'; ctx.fillRect(-8, -11, 16, 2.4);
    glow(ctx, aura, 10);
    ctx.fillStyle = aura; ctx.fillRect(-1.5, -19, 3, 3.4);
    noGlow(ctx);
    ctx.fillStyle = '#4a2b3a';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 7, -25); ctx.lineTo(side * 15, -29);
      ctx.lineTo(side * 13, -21); ctx.lineTo(side * 7, -22);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#c9a08a';
      ctx.beginPath(); ctx.arc(side * 10.5, -14, 2.8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4a2b3a';
    }
    ctx.fillStyle = '#2d1822';
    fillRR(ctx, -4.6, -34, 9.2, 8.2, 2.5, '#2d1822');
    ctx.fillStyle = '#1a0e14';
    ctx.beginPath();
    ctx.moveTo(-4.6, -33.5); ctx.lineTo(-8, -40); ctx.lineTo(-3.4, -35); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(4.6, -33.5); ctx.lineTo(8, -40); ctx.lineTo(3.4, -35); ctx.closePath(); ctx.fill();
    glow(ctx, aura, 7);
    ctx.fillStyle = aura; ctx.fillRect(-3.2, -30.4, 6.4, 1.8);
    noGlow(ctx);
    ctx.fillStyle = '#5a3346'; ctx.fillRect(-3.4, -27.4, 6.8, 1.2);
    const ang = e.dir || 0;
    ctx.save();
    ctx.translate(Math.cos(ang) * 5, -17);
    ctx.rotate(ang);
    if (Math.cos(ang) < 0) ctx.scale(1, -1);
    drawWeaponShape(ctx, { id: 'wardenAxe', type: 'melee', rarity: 'boss' }, { scale: 0.95, time });
    ctx.restore();
    if (phase >= 2) {
      ctx.save();
      glow(ctx, aura, 6);
      for (let i = 0; i < 5; i++) {
        const a = time * 0.002 + i * 1.7;
        ctx.globalAlpha = 0.35 + Math.sin(a * 3) * 0.2;
        ctx.fillStyle = aura;
        ctx.fillRect(Math.cos(a) * 14, -20 + Math.sin(a * 1.3) * 12, 1.4, 1.4);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawOverseer(ctx, e, o) {
    const { cx, feet, time } = o;
    const t = time * 0.002 + hashUid(e.uid) * 3;
    const hover = Math.sin(t * 1.6) * 3;
    const phase = e.phase || 1;
    const col = phase >= 3 ? '#ff4fd8' : '#c46bff';
    shadow(ctx, cx, feet + 2, 10, 0.25);
    ctx.save();
    ctx.translate(cx, feet - 13 + hover);
    ctx.save();
    ctx.rotate(t * 0.4);
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = col; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 0, 16, 7, 0.2, 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.3;
    ctx.beginPath(); ctx.ellipse(0, 0, 19, 9, 0.2, 0, TAU); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#38264f'; ctx.lineWidth = 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 6, 4);
      ctx.quadraticCurveTo(side * (13 + Math.sin(t * 2 + side) * 3), 9, side * 9, 15);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillRect(side * 9 - 1, 14, 2, 2);
    }
    fillRR(ctx, -7, -8, 14, 15, 3, '#37294d');
    fillRR(ctx, -5.2, -6, 10.4, 9, 2, '#51406b');
    glow(ctx, col, 9);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(0, 0, 2.8, 0, TAU); ctx.fill();
    noGlow(ctx);
    ctx.strokeStyle = '#8f79b0'; ctx.lineWidth = 1;
    ctx.strokeRect(-5.5, -6.5, 11, 10);
    fillRR(ctx, -3.6, -17, 7.2, 7, 2, '#2b213b');
    ctx.fillStyle = col;
    for (let i = -1; i <= 1; i++) ctx.fillRect(i * 2.4 - 0.7, -19.5 - (i === 0 ? 1.4 : 0), 1.4, 3.2);
    ctx.fillStyle = col; ctx.fillRect(-2.6, -14.2, 5.2, 1);
    const ang = e.dir || 0;
    ctx.save();
    ctx.translate(Math.cos(ang) * 7, -1 + Math.sin(ang) * 4);
    ctx.rotate(ang);
    if (Math.cos(ang) < 0) ctx.scale(1, -1);
    ctx.fillStyle = '#2b213b';
    fillRR(ctx, -2, -3, 13, 6, 2, '#2b213b');
    ctx.fillStyle = '#6d5a8c'; ctx.fillRect(2, -2, 8, 1.2);
    glow(ctx, col, 8);
    ctx.fillStyle = col; ctx.fillRect(11, -1.4, 4, 2.8);
    noGlow(ctx);
    ctx.restore();
    const shards = phase >= 2 ? 6 : 3;
    for (let i = 0; i < shards; i++) {
      const a = t * 0.8 + (i / shards) * TAU;
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = i % 2 ? col : '#8f79b0';
      ctx.translate(Math.cos(a) * 18, Math.sin(a) * 8 - 2);
      ctx.rotate(a);
      ctx.fillRect(-1.2, -0.8, 2.4, 1.6);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPhantom(ctx, e, o) {
    const { cx, feet, time, bob } = o;
    const t = time * 0.003 + hashUid(e.uid) * 5;
    const phase = e.phase || 1;
    ctx.save();
    if (phase >= 2) {
      for (let i = 1; i <= 2; i++) {
        ctx.globalAlpha = 0.13 / i;
        ctx.fillStyle = i === 1 ? '#8ad0ff' : '#ff4fd8';
        const off = Math.sin(t * 5 + i) * 5;
        ctx.beginPath();
        ctx.ellipse(cx + off, feet - 14, 8, 14, 0, 0, TAU);
        ctx.fill();
      }
    }
    shadow(ctx, cx, feet, 7.5, 0.22);
    ctx.translate(cx, feet + bob);
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = 'rgba(33,30,68,0.9)';
    ctx.beginPath();
    ctx.moveTo(-6, -17); ctx.lineTo(6, -17);
    ctx.lineTo(9 + Math.sin(t * 3) * 2, 0);
    ctx.lineTo(2, -3); ctx.lineTo(-3, 0);
    ctx.lineTo(-9 + Math.sin(t * 3 + 2) * 2, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#17142e'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-2.5, -7); ctx.lineTo(-3, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2.5, -7); ctx.lineTo(3, -1); ctx.stroke();
    fillRR(ctx, -4.8, -16.5, 9.6, 10, 2.2, '#383265');
    ctx.fillStyle = '#5b53a0'; ctx.fillRect(-4.4, -15.4, 8.8, 1.6);
    glow(ctx, '#8ad0ff', 6);
    ctx.fillStyle = '#8ad0ff'; ctx.fillRect(-1, -13, 2, 3);
    noGlow(ctx);
    ctx.fillStyle = '#26214a';
    ctx.beginPath();
    ctx.moveTo(-4.4, -17); ctx.lineTo(-4.8, -24); ctx.lineTo(0, -26.4);
    ctx.lineTo(4.8, -24); ctx.lineTo(4.2, -17);
    ctx.closePath(); ctx.fill();
    glow(ctx, '#8ad0ff', 7);
    ctx.fillStyle = '#a8e6ff'; ctx.fillRect(-2.4, -21.8, 4.8, 1.3);
    noGlow(ctx);
    const ang = e.dir || 0;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(Math.cos(ang) * 4 + side * 2, -10 + Math.sin(ang) * 2);
      ctx.rotate(ang + side * 0.25);
      if (Math.cos(ang) < 0) ctx.scale(1, -1);
      drawWeaponShape(ctx, { id: 'phantomDaggers', type: 'melee', rarity: 'boss' }, { scale: 0.72, time });
      ctx.restore();
    }
    if (phase >= 2) {
      ctx.globalAlpha = 0.6;
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#ff4fd8' : '#8ad0ff';
        ctx.fillRect(-9 + ((t * 80 + i * 23) % 18), -20 + ((t * 50 + i * 9) % 18), 2, 1);
      }
    }
    ctx.restore();
  }

  function drawSentinel(ctx, e, o) {
    const { cx, feet, time, bob } = o;
    const t = time * 0.002 + hashUid(e.uid) * 6;
    const phase = e.phase || 1;
    const aura = phase >= 3 ? '#ff4f8a' : '#6fd0ff';
    shadow(ctx, cx, feet, 16, 0.45);
    ctx.save();
    ctx.translate(cx, feet + bob);

    // Heavy legs and boots
    ctx.strokeStyle = '#1c2a3e'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(-7, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -12); ctx.lineTo(7, -1); ctx.stroke();
    fillRR(ctx, -11, -3.5, 8, 4, 1.4, '#101827');
    fillRR(ctx, 3, -3.5, 8, 4, 1.4, '#101827');

    // Armored torso
    fillRR(ctx, -10, -28, 20, 18, 4, '#2a3c58');
    ctx.fillStyle = '#3d5579'; ctx.fillRect(-8.5, -26, 17, 3);
    ctx.fillStyle = '#1a2739'; ctx.fillRect(-10, -16, 20, 3);
    ctx.fillStyle = aura;
    ctx.fillRect(-1.6, -24, 3.2, 6);
    ctx.fillStyle = '#5b7aa6'; ctx.fillRect(-7, -21, 14, 1.2);

    // Tower shield on the left arm
    ctx.save();
    ctx.translate(-13, -18);
    ctx.rotate(-0.12 + Math.sin(t) * 0.03);
    ctx.fillStyle = '#1d3550';
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(7, -7); ctx.lineTo(7, 6);
    ctx.lineTo(0, 12); ctx.lineTo(-7, 6); ctx.lineTo(-7, -7);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = aura; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = 'rgba(111,208,255,0.22)';
    ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, TAU); ctx.fill();
    glow(ctx, aura, 8);
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(0, 0, 2, 0, TAU); ctx.fill();
    noGlow(ctx);
    ctx.restore();

    // Helmet with a horizontal visor slit
    fillRR(ctx, -7, -37, 14, 11, 3, '#243349');
    ctx.fillStyle = '#16202f'; ctx.fillRect(-6, -35, 12, 2);
    glow(ctx, aura, 7);
    ctx.fillStyle = aura; ctx.fillRect(-5.5, -32.5, 11, 2.2);
    noGlow(ctx);
    ctx.fillStyle = '#0e1622'; ctx.fillRect(-2, -30.2, 4, 1.4);
    ctx.fillStyle = '#405a7c';
    ctx.beginPath(); ctx.moveTo(-7, -31); ctx.lineTo(-10, -36); ctx.lineTo(-6, -34); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(7, -31); ctx.lineTo(10, -36); ctx.lineTo(6, -34); ctx.closePath(); ctx.fill();

    // Blade arm
    const ang = e.dir || 0;
    ctx.save();
    ctx.translate(Math.cos(ang) * 8 + 10, -20 + Math.sin(ang) * 3);
    ctx.rotate(ang);
    if (Math.cos(ang) < 0) ctx.scale(1, -1);
    drawWeaponShape(ctx, { id: 'sentinelBlade', type: 'melee', rarity: 'boss' }, { scale: 1.0, time });
    ctx.restore();

    if (phase >= 2) {
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < 4; i++) {
        const a = t * 1.4 + i * 1.6;
        ctx.fillStyle = i % 2 ? aura : '#bcd8ff';
        ctx.fillRect(Math.cos(a) * 16, -18 + Math.sin(a) * 10, 1.6, 1.6);
      }
    }
    ctx.restore();
  }

  function drawArchitect(ctx, e, o) {
    const { cx, feet, time, bob } = o;
    const t = time * 0.0022 + hashUid(e.uid) * 7;
    const phase = e.phase || 1;
    const aura = phase >= 3 ? '#ff4fd8' : '#ffc857';
    shadow(ctx, cx, feet, 13, 0.34);
    ctx.save();
    ctx.translate(cx, feet + bob);

    // Long coat / robe
    ctx.fillStyle = '#2a2333';
    ctx.beginPath();
    ctx.moveTo(-7, -24); ctx.lineTo(7, -24);
    ctx.lineTo(11 + Math.sin(t) * 2, -1); ctx.lineTo(3, -5);
    ctx.lineTo(0, -1); ctx.lineTo(-4, -5);
    ctx.lineTo(-11 + Math.sin(t + 1) * 2, -1);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#3b3048'; ctx.fillRect(-7, -22, 14, 2);

    // Slim torso
    fillRR(ctx, -7, -31, 14, 12, 3, '#4a3b5c');
    ctx.fillStyle = aura; ctx.fillRect(-1, -28, 2, 5);
    ctx.fillStyle = '#6b5885'; ctx.fillRect(-6, -26, 12, 1);

    // Floating blueprint panels
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.translate(side * (16 + Math.sin(t * 1.5 + side) * 2), -26 + Math.cos(t + side) * 3);
      ctx.rotate(side * 0.18 + Math.sin(t) * 0.08);
      ctx.fillStyle = 'rgba(24,60,78,0.85)';
      ctx.fillRect(-7, -5, 14, 10);
      ctx.strokeStyle = '#7ff6ff'; ctx.lineWidth = 1;
      ctx.strokeRect(-7, -5, 14, 10);
      ctx.fillStyle = 'rgba(127,246,255,0.5)';
      ctx.fillRect(-5, -3, 6, 1);
      ctx.fillRect(-5, -0.5, 9, 1);
      ctx.fillRect(-5, 2, 4, 1);
      ctx.restore();
    }

    // Head with a single bright lens
    fillRR(ctx, -5, -40, 10, 9, 2.5, '#2b2338');
    ctx.fillStyle = '#51406b';
    ctx.beginPath(); ctx.moveTo(-5, -40); ctx.lineTo(-8, -45); ctx.lineTo(-2, -42); ctx.closePath(); ctx.fill();
    glow(ctx, aura, 8);
    ctx.fillStyle = aura; ctx.fillRect(-3.4, -36.5, 6.8, 1.8);
    noGlow(ctx);
    ctx.fillStyle = '#191423'; ctx.fillRect(-3, -31.5, 6, 1.4);

    // Arc cannon staff
    const ang = e.dir || 0;
    ctx.save();
    ctx.translate(Math.cos(ang) * 7, -20 + Math.sin(ang) * 4);
    ctx.rotate(ang);
    if (Math.cos(ang) < 0) ctx.scale(1, -1);
    ctx.strokeStyle = '#5c4a36'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-4, 8); ctx.lineTo(2, -10); ctx.stroke();
    ctx.fillStyle = '#6d5a8c';
    fillRR(ctx, 1, -12, 12, 5, 2, '#6d5a8c');
    glow(ctx, aura, 9);
    ctx.fillStyle = aura; ctx.fillRect(12, -10.8, 3.5, 2.6);
    noGlow(ctx);
    ctx.restore();

    if (phase >= 2) {
      ctx.globalAlpha = 0.5;
      for (let i = 0; i < 5; i++) {
        const a = t * 0.9 + i * 1.3;
        ctx.fillStyle = i % 2 ? aura : '#7ff6ff';
        ctx.fillRect(Math.cos(a) * 18, -22 + Math.sin(a * 1.3) * 12, 1.4, 1.4);
      }
    }
    ctx.restore();
  }

  function drawOracle(ctx, e, o) {
    const { cx, feet, time } = o;
    const t = time * 0.0026 + hashUid(e.uid) * 5;
    const phase = e.phase || 1;
    const aura = phase >= 3 ? '#ff4fd8' : '#b388ff';
    const hover = Math.sin(t * 1.7) * 5;
    shadow(ctx, cx, feet + 2, 13, 0.3);
    ctx.save();
    ctx.translate(cx, feet - 20 + hover);

    // Outer rotating rings
    for (let r = 0; r < 3; r++) {
      ctx.save();
      ctx.rotate(t * (r % 2 ? -1 : 1) * (0.5 + r * 0.2));
      ctx.globalAlpha = 0.32 - r * 0.06;
      ctx.strokeStyle = r === 1 ? '#ff9cf0' : aura;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 17 + r * 4, 6 + r * 2.5, r * 0.5, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // Core eye
    glow(ctx, aura, 16);
    ctx.fillStyle = '#241638';
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, TAU); ctx.fill();
    ctx.fillStyle = aura;
    ctx.beginPath(); ctx.arc(0, 0, 6.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 2.8, 0, TAU); ctx.fill();
    noGlow(ctx);
    ctx.fillStyle = '#1a1028';
    ctx.beginPath(); ctx.arc(Math.cos(t * 2) * 2.2, Math.sin(t * 2) * 2.2, 1.5, 0, TAU); ctx.fill();

    // Holographic tendrils
    ctx.strokeStyle = colorWithAlpha(aura, 0.55);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.sin(t + i) * 0.25;
      const len = 14 + Math.sin(t * 1.4 + i * 2) * 5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 5);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len * 0.55);
      ctx.stroke();
    }

    if (phase >= 2) {
      ctx.globalAlpha = 0.65;
      for (let i = 0; i < 7; i++) {
        const a = t * 1.6 + i * 0.9;
        ctx.fillStyle = i % 2 ? '#ff4fd8' : '#b388ff';
        ctx.fillRect(Math.cos(a) * (22 + Math.sin(t + i) * 3), Math.sin(a * 1.2) * 12, 1.6, 1.6);
      }
    }
    ctx.restore();
  }

  function drawBossAura(ctx, e, o) {
    const { cx, feet, time } = o;
    const phase = e.phase || 1;
    const col = e.type === 'boss' ? (phase >= 3 ? '#ff4f8a' : '#ff8a6a')
      : e.type === 'boss2' ? (phase >= 3 ? '#ff4fd8' : '#a56bff')
      : e.type === 'boss4' ? (phase >= 3 ? '#ff4f8a' : '#6fd0ff')
      : e.type === 'boss5' ? (phase >= 3 ? '#ff4fd8' : '#ffc857')
      : e.type === 'boss6' ? (phase >= 3 ? '#ff4fd8' : '#b388ff')
      : '#8ad0ff';
    const pulse = 0.5 + Math.sin(time * 0.004 + hashUid(e.uid) * 4) * 0.18 + (phase - 1) * 0.08;
    ctx.save();
    const g = ctx.createRadialGradient(cx, feet - 16, 4, cx, feet - 16, 32);
    g.addColorStop(0, colorWithAlpha(col, 0.18 + pulse * 0.12));
    g.addColorStop(1, colorWithAlpha(col, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, feet - 16, 32, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.34;
    ctx.strokeStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(cx, feet, 18 + Math.sin(time * 0.003) * 2, 5, 0, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  function drawTelegraph(ctx, e, o) {
    if (!e.telegraph) return;
    const { cx, cy } = o;
    const pulse = 0.55 + Math.sin(o.time * 0.02) * 0.2;
    ctx.save();
    if (e.telegraph === 'slam') {
      ctx.globalAlpha = 0.18 + pulse * 0.1;
      ctx.fillStyle = '#ff5f5f';
      ctx.beginPath(); ctx.arc(cx, cy, 52, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = '#ff8a6a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, 52, 0, TAU); ctx.stroke();
      ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.arc(cx, cy, 38, 0, TAU); ctx.stroke();
    } else if (e.telegraph === 'dash' || e.telegraph === 'line') {
      const a = e.telegraphAngle || e.dir || 0;
      ctx.globalAlpha = 0.18 + pulse * 0.1;
      ctx.fillStyle = '#ff5f5f';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 100, a - 0.16, a + 0.16);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = '#ff8a6a'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 100, cy + Math.sin(a) * 100); ctx.stroke();
    } else if (e.telegraph === 'burst') {
      ctx.globalAlpha = 0.2 + pulse * 0.1;
      ctx.fillStyle = '#ff4fd8';
      ctx.beginPath(); ctx.arc(cx, cy, 34, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#ff9cf0'; ctx.lineWidth = 1.5;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + o.time * 0.004;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10);
        ctx.lineTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawEnemyHp(ctx, e, o) {
    const w = e.boss ? Math.max(38, e.w + 16) : e.w;
    const x = o.cx - w / 2;
    const y = o.top;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(x - 1, y - 1, w + 2, 4);
    ctx.fillStyle = e.boss ? '#ff4f8a' : '#a6ff7a';
    ctx.fillRect(x, y, w * clamp(e.hp / e.maxHp, 0, 1), 2);
    if (e.boss) {
      ctx.strokeStyle = 'rgba(255,154,192,0.5)';
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 1);
    }
  }

  // ---------------------------------------------------------------------------
  // World tiles (unchanged, but with an extra cave/vault tile for level 3)
  // ---------------------------------------------------------------------------

  function drawTile(ctx, tile, px, py, tx, ty, time) {
    let base = '#171d2a';
    if (tile === 4) base = '#1a2130';
    if (tile === 2) base = '#121d30';
    if (tile === 5) base = '#1c2430';
    if (tile === 3) base = '#2a1f1a';
    if (tile === 6) base = '#16241a';
    if (tile === 7) base = '#131a2a';
    if (tile === 8) base = '#1a1430'; // vault (used on Phantom level)
    ctx.fillStyle = base;
    ctx.fillRect(px, py, 32, 32);

    const n = hash2(tx, ty);
    const flicker = 0.8 + Math.sin(time * 0.002 + n * 8) * 0.2;

    if (tile === 1) {
      ctx.fillStyle = '#232b3d'; ctx.fillRect(px, py, 32, 32);
      ctx.fillStyle = '#2d3850'; ctx.fillRect(px + 2, py + 3, 28, 27);
      ctx.fillStyle = '#1a2131'; ctx.fillRect(px, py, 32, 3);
      ctx.fillStyle = '#3a4762'; ctx.fillRect(px + 3, py + 4, 26, 2);
      for (let wy = 9; wy < 26; wy += 7) {
        for (let wx = 6; wx < 28; wx += 7) {
          const lit = hash2(tx * 31 + wx, ty * 17 + wy) > 0.48;
          ctx.fillStyle = lit ? `rgba(255,216,130,${0.32 * flicker})` : 'rgba(70,100,145,0.16)';
          ctx.fillRect(px + wx, py + wy, 4, 3);
          if (lit) {
            ctx.fillStyle = 'rgba(255,230,160,0.08)';
            ctx.fillRect(px + wx - 1, py + wy - 1, 6, 5);
          }
        }
      }
      if ((tx * 7 + ty * 3) % 6 === 0) {
        const neon = (tx + ty) % 2 ? '#ff4fd8' : '#48f2ff';
        ctx.save();
        glow(ctx, neon, 5);
        ctx.fillStyle = colorWithAlpha(neon, 0.75 * flicker);
        ctx.fillRect(px + 5, py + 5, 22, 2);
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(120,170,240,0.12)';
      ctx.strokeRect(px + 0.5, py + 0.5, 31, 31);
      return;
    }

    if (n > 0.9) { ctx.fillStyle = 'rgba(120,160,220,0.10)'; ctx.fillRect(px + 10, py + 10, 2, 2); }
    if (n < 0.08) { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(px + 4, py + 20, 8, 1); }
    ctx.strokeStyle = 'rgba(80,120,170,0.055)';
    ctx.strokeRect(px + 0.5, py + 0.5, 31, 31);

    if (tile === 2) {
      ctx.fillStyle = 'rgba(72,242,255,0.09)'; ctx.fillRect(px, py + 14, 32, 2);
      if ((tx + ty) % 2 === 0) { ctx.fillStyle = 'rgba(255,79,216,0.07)'; ctx.fillRect(px + 14, py, 2, 32); }
      if (tx % 4 === 0 && ty % 4 === 0) {
        ctx.strokeStyle = 'rgba(120,220,255,0.2)';
        ctx.strokeRect(px + 6.5, py + 6.5, 19, 19);
      }
      if (n > 0.94) {
        glow(ctx, '#48f2ff', 4);
        ctx.fillStyle = `rgba(72,242,255,${0.35 * flicker})`;
        ctx.fillRect(px + 2, py + 2, 2, 2);
        ctx.fillRect(px + 28, py + 28, 2, 2);
        noGlow(ctx);
      }
    } else if (tile === 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(px, py + 15, 32, 1);
      if (tx % 2 === 0) { ctx.fillStyle = 'rgba(255,210,100,0.07)'; ctx.fillRect(px + 12, py + 7, 8, 2); }
      if (n > 0.82) { ctx.fillStyle = 'rgba(80,100,130,0.16)'; ctx.fillRect(px + 3, py + 3, 10, 10); }
    } else if (tile === 5) {
      ctx.fillStyle = 'rgba(160,190,230,0.08)';
      ctx.fillRect(px + 4, py + 4, 24, 1); ctx.fillRect(px + 4, py + 16, 24, 1); ctx.fillRect(px + 4, py + 27, 24, 1);
      if (n > 0.86) { ctx.fillStyle = 'rgba(255,79,216,0.16)'; ctx.fillRect(px + 24, py + 6, 2, 8); }
    } else if (tile === 3) {
      ctx.fillStyle = 'rgba(255,120,80,0.16)'; ctx.fillRect(px, py, 32, 32);
      ctx.fillStyle = 'rgba(255,180,80,0.32)';
      for (let i = -32; i < 64; i += 8) ctx.fillRect(px + i, py, 4, 32);
      ctx.fillStyle = 'rgba(0,0,0,0.17)'; ctx.fillRect(px + 2, py + 2, 28, 28);
    } else if (tile === 6) {
      ctx.fillStyle = '#193725'; ctx.fillRect(px + 1, py + 1, 30, 30);
      ctx.fillStyle = 'rgba(120,255,120,0.17)'; ctx.fillRect(px + 3, py + 3, 26, 26);
      if (n > 0.55) {
        const bub = (Math.sin(time * 0.003 + n * 20) + 1) * 0.5;
        ctx.fillStyle = `rgba(140,255,170,${0.2 + bub * 0.3})`;
        ctx.fillRect(px + 8 + (n * 10 | 0), py + 8 + (n * 13 | 0), 2, 2);
      }
      if (n > 0.7) { ctx.fillStyle = 'rgba(90,200,120,0.25)'; ctx.fillRect(px + 20, py + 10, 3, 6); }
    } else if (tile === 7) {
      ctx.fillStyle = 'rgba(100,140,200,0.08)'; ctx.fillRect(px + 1, py + 1, 30, 30);
      ctx.strokeStyle = 'rgba(120,170,255,0.13)'; ctx.strokeRect(px + 5.5, py + 5.5, 19, 19);
      ctx.fillStyle = 'rgba(72,242,255,0.35)';
      ctx.fillRect(px + 15, py + 15, 2, 2);
    } else if (tile === 8) {
      // Vault: dark metallic floor with magenta chevrons
      ctx.fillStyle = 'rgba(255,79,216,0.10)'; ctx.fillRect(px, py, 32, 32);
      ctx.strokeStyle = 'rgba(255,120,220,0.28)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(px + 4 + i * 9, py + 20);
        ctx.lineTo(px + 8 + i * 9, py + 12);
        ctx.stroke();
      }
      if (n > 0.9) {
        glow(ctx, '#ff4fd8', 5);
        ctx.fillStyle = '#ff4fd8';
        ctx.fillRect(px + 2, py + 2, 2, 2);
        noGlow(ctx);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Items, projectiles, fx
  // ---------------------------------------------------------------------------

  function drawItem(ctx, it, o) {
    const cam = o.cam;
    const time = o.time;
    const px = it.x - cam.x;
    const py = it.y - cam.y + Math.sin(time * 0.003 + (it.x || 0) * 0.03) * 2;
    const rc = rarityColor(it.rarity);
    const cx = px + 7, cy = py + 7;
    const isBoss = it.rarity === 'boss';

    ctx.save();
    ctx.globalAlpha = 0.22;
    const g = ctx.createLinearGradient(px + 7, py - 26, px + 7, py + 18);
    g.addColorStop(0, colorWithAlpha(rc, 0));
    g.addColorStop(0.65, colorWithAlpha(rc, 0.55));
    g.addColorStop(1, colorWithAlpha(rc, 0));
    ctx.fillStyle = g;
    ctx.fillRect(px - 3, py - 26, 20, 44);
    ctx.restore();

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(cx, py + 15, 8, 2.5, 0, 0, TAU); ctx.fill();

    if (isBoss) {
      glow(ctx, rc, 12);
      ctx.strokeStyle = rc;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx, py + 14, 11, 3.5, 0, 0, TAU); ctx.stroke();
      noGlow(ctx);
    }

    ctx.save();
    ctx.translate(cx, py + 6);
    if (it.kind === 'weapon') {
      drawWeaponIcon(ctx, { id: it.id, type: RANGED_IDS.has(it.id) ? 'ranged' : 'melee', rarity: it.rarity }, 0, 0, 0.68, -0.65);
    } else if (it.kind === 'armor') {
      ctx.fillStyle = '#2d3b55';
      ctx.beginPath();
      ctx.moveTo(0, -7); ctx.lineTo(6, -4); ctx.lineTo(5, 3); ctx.lineTo(0, 7); ctx.lineTo(-5, 3); ctx.lineTo(-6, -4);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rc; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = rc; ctx.fillRect(-1, -2, 2, 4);
    } else if (it.kind === 'implant') {
      ctx.fillStyle = '#123042'; ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeStyle = '#7ff6ff'; ctx.strokeRect(-4.5, -4.5, 9, 9);
      ctx.fillStyle = '#7ff6ff'; ctx.fillRect(-1, -3, 2, 6); ctx.fillRect(-3, -1, 6, 2);
    } else if (it.kind === 'stim') {
      ctx.rotate(-0.55);
      ctx.fillStyle = '#d7e4f5'; ctx.fillRect(-2, -7, 4, 12);
      ctx.fillStyle = '#ff5f7a'; ctx.fillRect(-2, -1, 4, 5);
      ctx.fillStyle = '#8fa4c0'; ctx.fillRect(-3, -8, 6, 2);
      ctx.fillStyle = '#8fa4c0'; ctx.fillRect(-1, 5, 2, 4);
    } else {
      glow(ctx, '#ffd36a', 6);
      ctx.fillStyle = '#ffd36a';
      ctx.beginPath(); ctx.arc(0, 0, 5, 0, TAU); ctx.fill();
      noGlow(ctx);
      ctx.fillStyle = '#7a5a1a'; ctx.fillRect(-1, -3, 2, 6);
    }
    ctx.restore();

    ctx.fillStyle = colorWithAlpha(rc, 0.7);
    ctx.fillRect(px + 1, py - 1, 2, 2);
  }

  function drawProjectile(ctx, pr, o) {
    // Railgun shots are handled as drawRailBeam effects, not projectiles.
    const cam = o.cam;
    const px = pr.x - cam.x;
    const py = pr.y - cam.y;
    const vx = pr.vx || 0, vy = pr.vy || 0;
    const len = Math.hypot(vx, vy) || 1;
    const tx = vx / len, ty = vy / len;
    const col = pr.color || (pr.owner === 'player' ? '#7dffb0' : '#ff9a5f');
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(px - tx * 10, py - ty * 10);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.globalAlpha = 1;
    glow(ctx, col, 8);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(px, py, pr.owner === 'player' ? 2.6 : 3, 0, TAU); ctx.fill();
    noGlow(ctx);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(px + tx * 0.5, py + ty * 0.5, 0.9, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Atmosphere
  // ---------------------------------------------------------------------------

  let vignetteCache = null;

  function drawVignette(ctx, w, h, hurt = 0) {
    if (!vignetteCache || vignetteCache.w !== w || vignetteCache.h !== h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(0.7, 'rgba(2,4,10,0.22)');
      grd.addColorStop(1, 'rgba(2,4,10,0.7)');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      vignetteCache = c;
    }
    ctx.drawImage(vignetteCache, 0, 0);
    if (hurt > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(hurt, 0, 0.55);
      const grd = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.max(w, h) * 0.65);
      grd.addColorStop(0, 'rgba(255,20,70,0)');
      grd.addColorStop(1, 'rgba(255,20,70,0.9)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  function drawRain(ctx, w, h, time) {
    ctx.save();
    ctx.strokeStyle = 'rgba(150,210,255,0.22)';
    ctx.lineWidth = 1;
    const speed = time * 0.28;
    for (let i = 0; i < 44; i++) {
      const x = ((i * 137.7 + time * 0.018) % (w + 80)) - 40;
      const y = ((i * 89.3 + speed) % (h + 80)) - 40;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 2.5, y + 11);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBossIntroBlackBars() { /* reserved */ }

  window.CyberArt = {
    drawPlayer,
    drawEnemy,
    drawTile,
    drawItem,
    drawProjectile,
    drawWeaponIcon,
    drawRailBeam,
    drawLevelUpBurst,
    drawVignette,
    drawRain,
    drawBossIntroBlackBars,
    rarityColor,
    isRanged,
    RANGED_IDS,
    MELEE_IDS,
  };
})();
