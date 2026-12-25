/* Live 3D office. Bot names and messages are drawn with fillText or textContent only. */
(function () {
  var Math3D = window.BotOffice3DMath;
  var FONT = '12px "Segoe UI", "Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  var SMALL = '11px "Segoe UI", "Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  var VENDOR = {
    grok: { shirt: '#d7dbe3', accent: '#f0b429', hair: '#1c1c1f' },
    anthropic: { shirt: '#e08a6d', accent: '#f0b429', hair: '#6a3b2e' },
    openai: { shirt: '#1f8f62', accent: '#3ecf8e', hair: '#1c1c1f' },
    meta: { shirt: '#3a6fd4', accent: '#6ea8ff', hair: '#243044' },
    custom: { shirt: '#667386', accent: '#9aa3b5', hair: '#3d4554' },
    orca: { shirt: '#14828c', accent: '#2ee6f0', hair: '#08343a' },
    openclaw: { shirt: '#c24a1e', accent: '#ff7a45', hair: '#3a1d12' },
    hermes: { shirt: '#6e4cb3', accent: '#c9a4ff', hair: '#241838' },
    gemini: { shirt: '#2b6de8', accent: '#4285F4', hair: '#1a2744' },
  };
  var STATUS_COLOR = {
    paused: '#8b95a8',
    waiting: '#f0b429',
    working: '#3ecf8e',
    online: '#6ea8ff',
    idle: '#667084',
    offline: '#3d4554',
  };

  var state = {
    office: null,
    t: function (key) { return key; },
    lang: 'en',
    selected: null,
    active: false,
    showLabels: true,
    showZones: true,
    reduced: false,
    raf: 0,
    camera: Math3D ? Math3D.createCamera('overview') : null,
    goal: Math3D ? Math3D.createCamera('overview') : null,
    hits: [],
    pointers: {},
    drag: null,
    pinch: null,
    ids: {
      canvas: 'office3d-canvas',
      wrap: 'office3d-wrap',
      inspector: 'office3d-inspector',
      roster: 'office3d-roster',
      empty: 'office3d-empty',
      label: 'office3d-canvas-label',
    },
    onPause: null,
    onJump: null,
  };

  function tone(vendor) {
    return VENDOR[vendor] || VENDOR.custom;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function canvas() { return document.getElementById(state.ids.canvas); }
  function wrap() { return document.getElementById(state.ids.wrap); }

  function bots() {
    return state.office && state.office.bots ? state.office.bots : [];
  }

  function layout() {
    return Math3D.layoutDesks(bots().length);
  }

  function deskFor(bot, placed) {
    return placed.desks[bot.seat] || placed.desks[0] || { x: 0, y: 0, z: 5, yaw: 0 };
  }

  function parseColor(color) {
    if (typeof color === 'string' && color.charAt(0) === '#' && color.length === 7) {
      var n = parseInt(color.slice(1), 16);
      return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
    var match = typeof color === 'string' ? color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/) : null;
    if (match) return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) };
    return { r: 120, g: 128, b: 140 };
  }

  function shade(color, amount) {
    var rgb = parseColor(color);
    return 'rgb(' + clampByte(rgb.r + amount) + ',' + clampByte(rgb.g + amount) + ',' + clampByte(rgb.b + amount) + ')';
  }

  function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function faceDepth(points, camera, view) {
    var sum = 0;
    var visible = 0;
    for (var i = 0; i < points.length; i += 1) {
      var projected = Math3D.project(camera, points[i], view);
      if (projected.visible) {
        sum += projected.z;
        visible += 1;
      }
    }
    return visible ? sum / visible : 1e9;
  }

  function drawPoly(ctx, camera, view, points, fill, stroke) {
    var screen = [];
    for (var i = 0; i < points.length; i += 1) {
      var projected = Math3D.project(camera, points[i], view);
      if (!projected.visible) return;
      screen.push(projected);
    }
    ctx.beginPath();
    ctx.moveTo(screen[0].x, screen[0].y);
    for (var s = 1; s < screen.length; s += 1) ctx.lineTo(screen[s].x, screen[s].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function boxFaces(x, y, z, w, h, d, color) {
    var x0 = x - w / 2;
    var x1 = x + w / 2;
    var y0 = y;
    var y1 = y + h;
    var z0 = z - d / 2;
    var z1 = z + d / 2;
    return [
      { pts: [{ x: x0, y: y1, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 }], fill: shade(color, 18) },
      { pts: [{ x: x0, y: y0, z: z1 }, { x: x1, y: y0, z: z1 }, { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 }], fill: shade(color, 4) },
      { pts: [{ x: x1, y: y0, z: z0 }, { x: x1, y: y0, z: z1 }, { x: x1, y: y1, z: z1 }, { x: x1, y: y1, z: z0 }], fill: shade(color, -10) },
      { pts: [{ x: x0, y: y0, z: z0 }, { x: x0, y: y0, z: z1 }, { x: x0, y: y1, z: z1 }, { x: x0, y: y1, z: z0 }], fill: shade(color, -16) },
      { pts: [{ x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x0, y: y1, z: z0 }], fill: shade(color, -6) },
    ];
  }

  function collectBox(list, camera, view, x, y, z, w, h, d, color) {
    var faces = boxFaces(x, y, z, w, h, d, color);
    for (var i = 0; i < faces.length; i += 1) {
      list.push({
        depth: faceDepth(faces[i].pts, camera, view),
        pts: faces[i].pts,
        fill: faces[i].fill,
      });
    }
  }

  function collectFloor(list, camera, view, size) {
    var half = size / 2;
    var step = size > 22 ? 2 : 1.6;
    for (var z = -half; z < half; z += step) {
      for (var x = -half; x < half; x += step) {
        var tile = ((Math.round(x / step) + Math.round(z / step)) % 2 === 0);
        var pts = [
          { x: x, y: 0, z: z },
          { x: x + step, y: 0, z: z },
          { x: x + step, y: 0, z: z + step },
          { x: x, y: 0, z: z + step },
        ];
        list.push({
          depth: faceDepth(pts, camera, view) + 40,
          pts: pts,
          fill: tile ? '#243044' : '#1c2533',
        });
      }
    }
    var wallH = 2.6;
    var walls = [
      [{ x: -half, y: 0, z: -half }, { x: half, y: 0, z: -half }, { x: half, y: wallH, z: -half }, { x: -half, y: wallH, z: -half }],
      [{ x: -half, y: 0, z: -half }, { x: -half, y: 0, z: half }, { x: -half, y: wallH, z: half }, { x: -half, y: wallH, z: -half }],
      [{ x: half, y: 0, z: -half }, { x: half, y: 0, z: half }, { x: half, y: wallH, z: half }, { x: half, y: wallH, z: -half }],
    ];
    for (var w = 0; w < walls.length; w += 1) {
      list.push({ depth: faceDepth(walls[w], camera, view) + 20, pts: walls[w], fill: w === 0 ? '#1a2230' : '#161d29' });
    }
  }

  function collectDesk(list, camera, view, desk, bot, now) {
    var working = bot && (bot.status === 'working' || bot.status === 'online');
    collectBox(list, camera, view, desk.x, 0.72, desk.z, 1.7, 0.08, 0.9, '#8a5a34');
    collectBox(list, camera, view, desk.x - 0.7, 0, desk.z - 0.32, 0.08, 0.72, 0.08, '#5a3a22');
    collectBox(list, camera, view, desk.x + 0.7, 0, desk.z - 0.32, 0.08, 0.72, 0.08, '#5a3a22');
    collectBox(list, camera, view, desk.x - 0.7, 0, desk.z + 0.32, 0.08, 0.72, 0.08, '#5a3a22');
    collectBox(list, camera, view, desk.x + 0.7, 0, desk.z + 0.32, 0.08, 0.72, 0.08, '#5a3a22');
    collectBox(list, camera, view, desk.x, 0.8, desk.z - 0.18, 0.72, 0.46, 0.08, '#1a1d24');
    var glow = working ? (state.reduced ? '#1f8f62' : (Math.floor(now / 280) % 2 ? '#3ecf8e' : '#1f8f62')) : '#12151c';
    collectBox(list, camera, view, desk.x, 0.86, desk.z - 0.14, 0.62, 0.34, 0.02, glow);
    collectBox(list, camera, view, desk.x, 0, desk.z + 0.72, 0.42, 0.46, 0.42, '#2c3340');
    collectBox(list, camera, view, desk.x, 0.46, desk.z + 0.78, 0.42, 0.38, 0.08, '#3a4354');
  }

  function collectAvatar(list, camera, view, desk, bot, now) {
    if (!bot) return;
    var palette = tone(bot.vendor);
    var sit = bot.status === 'working' || bot.status === 'waiting' || bot.status === 'online';
    var bob = !state.reduced && sit ? Math.sin(now / 280) * 0.03 : 0;
    var baseY = sit ? 0.48 : 0;
    var z = sit ? desk.z + 0.42 : desk.z + 0.95;
    var dim = bot.status === 'paused' || bot.status === 'offline';
    collectBox(list, camera, view, desk.x, baseY + bob, z, 0.38, sit ? 0.42 : 0.7, 0.24, dim ? shade(palette.shirt, -36) : palette.shirt);
    collectBox(list, camera, view, desk.x, baseY + (sit ? 0.42 : 0.7) + bob, z, 0.28, 0.28, 0.28, dim ? '#b08970' : '#f2c7a6');
    collectBox(list, camera, view, desk.x, baseY + (sit ? 0.64 : 0.92) + bob, z, 0.3, 0.1, 0.3, dim ? shade(palette.hair, -20) : palette.hair);
  }

  function collectHub(list, camera, view, now) {
    collectBox(list, camera, view, 0, 0, 0, 1.8, 0.18, 1.8, '#2a3344');
    collectBox(list, camera, view, 0, 0.18, 0, 1.15, 1.35, 1.15, '#1b2330');
    var lamp = state.office && state.office.killSwitchPaused ? '#8b95a8' : (state.reduced || Math.floor(now / 400) % 2 === 0 ? '#f0b429' : '#8a6a20');
    collectBox(list, camera, view, 0, 1.53, 0, 0.28, 0.18, 0.28, lamp);
    collectBox(list, camera, view, 0, 0.55, 0.58, 0.7, 0.08, 0.04, '#3ecf8e');
  }

  function statusLabel(status) {
    if (status === 'paused') return state.t('statusPaused');
    if (status === 'waiting') return state.t('statusWaiting');
    if (status === 'working') return state.t('statusWorking');
    if (status === 'online') return state.t('statusOnline');
    if (status === 'offline') return state.t('statusOffline');
    return state.t('statusIdle');
  }

  function drawLabels(ctx, camera, view, placed, now) {
    state.hits = [];
    var list = bots();
    if (state.showZones) {
      var hub = Math3D.project(camera, { x: 0, y: 1.9, z: 0 }, view);
      if (hub.visible) {
        ctx.font = SMALL;
        ctx.fillStyle = '#f0d7a2';
        ctx.textAlign = 'center';
        ctx.fillText(state.t('zoneSwitchboard'), hub.x, hub.y);
      }
    }
    for (var i = 0; i < placed.desks.length; i += 1) {
      var bot = list[i] || null;
      var desk = placed.desks[i];
      var head = Math3D.project(camera, { x: desk.x, y: bot ? 1.55 : 1.1, z: desk.z + (bot ? 0.42 : 0) }, view);
      var seat = Math3D.project(camera, { x: desk.x, y: 0.9, z: desk.z }, view);
      if (bot && seat.visible) {
        state.hits.push({
          id: bot.id,
          x: seat.x,
          y: seat.y,
          radius: Math.max(18, seat.scale * 0.7),
          visible: true,
        });
      }
      if (!bot || !head.visible) continue;
      var color = STATUS_COLOR[bot.status] || STATUS_COLOR.idle;
      ctx.beginPath();
      ctx.fillStyle = color;
      ctx.arc(head.x, head.y - 10, bot.status === 'waiting' ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (bot.status === 'waiting' && !state.reduced) {
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(240,180,41,' + (0.35 + 0.35 * Math.sin(now / 180)) + ')';
        ctx.lineWidth = 2;
        ctx.arc(head.x, head.y - 10, 10 + (Math.sin(now / 180) + 1) * 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (state.showLabels || state.selected === bot.id || cameraDistanceClose()) {
        ctx.font = FONT;
        ctx.textAlign = 'center';
        ctx.fillStyle = state.selected === bot.id ? '#f0b429' : '#e8edf5';
        ctx.fillText(bot.name, head.x, head.y - 18);
        ctx.font = SMALL;
        ctx.fillStyle = color;
        ctx.fillText(statusLabel(bot.status), head.x, head.y + 8);
      }
      if (state.selected === bot.id) {
        ctx.strokeStyle = '#f0b429';
        ctx.lineWidth = 2;
        ctx.strokeRect(seat.x - 22, seat.y - 28, 44, 52);
      }
    }
  }

  function cameraDistanceClose() {
    return state.camera && state.camera.distance < 11;
  }

  function drawSignals(ctx, camera, view, placed, now) {
    var signals = state.office && state.office.signals ? state.office.signals : [];
    if (!signals.length) return;
    var duration = 2600;
    var index = state.reduced ? 0 : Math.floor(now / duration) % signals.length;
    var signal = signals[index];
    var progress = state.reduced ? 0.55 : (now % duration) / duration;
    var list = bots();
    var fromDesk = placed.hub;
    var toDesk = placed.hub;
    for (var i = 0; i < list.length; i += 1) {
      if (signal.fromId && list[i].id === signal.fromId) fromDesk = deskWorld(placed, list[i]);
      if (signal.toId && list[i].id === signal.toId) toDesk = deskWorld(placed, list[i]);
    }
    if (!signal.fromId) fromDesk = { x: 0, y: 1.6, z: 0 };
    if (signal.target === 'board' || !signal.toId) toDesk = { x: 0, y: 1.6, z: 0 };
    var start = { x: fromDesk.x, y: 1.2, z: fromDesk.z };
    var end = { x: toDesk.x, y: 1.2, z: toDesk.z };
    var hub = { x: 0, y: 1.7, z: 0 };
    ctx.lineWidth = 2;
    ctx.strokeStyle = signal.alert ? 'rgba(240,113,120,0.55)' : 'rgba(240,180,41,0.45)';
    ctx.beginPath();
    var started = false;
    for (var s = 0; s <= 24; s += 1) {
      var point = Math3D.project(camera, Math3D.arcPoint(start, hub, end, s / 24), view);
      if (!point.visible) continue;
      if (!started) {
        ctx.moveTo(point.x, point.y);
        started = true;
      } else ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
    var packet = Math3D.project(camera, Math3D.arcPoint(start, hub, end, progress), view);
    if (packet.visible) {
      ctx.beginPath();
      ctx.fillStyle = signal.alert ? '#f07178' : '#f0b429';
      ctx.arc(packet.x, packet.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function deskWorld(placed, bot) {
    var desk = deskFor(bot, placed);
    return { x: desk.x, y: 0, z: desk.z };
  }

  function resizeCanvas() {
    var node = canvas();
    var host = wrap();
    if (!node || !host) return null;
    var width = Math.max(1, host.clientWidth);
    var height = Math.max(1, host.clientHeight);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (node.width !== Math.floor(width * dpr) || node.height !== Math.floor(height * dpr)) {
      node.width = Math.floor(width * dpr);
      node.height = Math.floor(height * dpr);
      node.style.width = width + 'px';
      node.style.height = height + 'px';
    }
    var ctx = node.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, view: { width: width, height: height } };
  }

  function draw(now) {
    if (!Math3D) return;
    var sized = resizeCanvas();
    if (!sized) return;
    var ctx = sized.ctx;
    var view = sized.view;
    if (state.goal && state.camera) state.camera = Math3D.lerpCamera(state.camera, state.goal, state.reduced ? 1 : 0.18);
    var camera = state.camera;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(0, 0, view.width, view.height);
    var placed = layout();
    var faces = [];
    collectFloor(faces, camera, view, placed.floor);
    collectHub(faces, camera, view, now);
    var list = bots();
    for (var i = 0; i < placed.desks.length; i += 1) {
      collectDesk(faces, camera, view, placed.desks[i], list[i] || null, now);
      collectAvatar(faces, camera, view, placed.desks[i], list[i] || null, now);
    }
    faces.sort(function (a, b) { return b.depth - a.depth; });
    for (var f = 0; f < faces.length; f += 1) drawPoly(ctx, camera, view, faces[f].pts, faces[f].fill);
    drawSignals(ctx, camera, view, placed, now);
    drawLabels(ctx, camera, view, placed, now);
    var empty = document.getElementById(state.ids.empty);
    if (empty) empty.hidden = list.length !== 0;
  }

  var tour = false;
  var nextDesk = 0;
  var nextVisit = 0;
  function setTour(on) {
    tour = on;
    nextVisit = 0;
    var button = document.getElementById('office3d-tour');
    if (button) button.setAttribute('aria-pressed', String(on));
  }

  function visitDesk(now) {
    var list = bots();
    if (!list.length || now < nextVisit) return;
    var bot = list[nextDesk++ % list.length];
    var desk = deskFor(bot, layout());
    state.goal = Math3D.presetCamera('isometric');
    state.goal.targetX = desk.x;
    state.goal.targetZ = desk.z;
    state.goal.distance = 7;
    select(bot.id);
    nextVisit = now + 6000;
  }

  function loop(now) {
    if (!state.active) {
      state.raf = 0;
      return;
    }
    state.raf = window.requestAnimationFrame(loop);
    if (tour && !document.hidden) visitDesk(now);
    draw(now || 0);
  }

  function setActive(active) {
    state.active = Boolean(active);
    if (!state.active) setTour(false);
    if (!state.active) return;
    if (!state.raf) state.raf = window.requestAnimationFrame(loop);
  }

  function selectedBot() {
    var list = bots();
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === state.selected) return list[i];
    }
    return null;
  }

  function clock(iso) {
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(state.lang === 'zh-TW' ? 'zh-TW' : 'en-GB', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function renderSummary() {
    var label = document.getElementById(state.ids.label);
    var node = canvas();
    var list = bots();
    var working = 0;
    var waiting = 0;
    var paused = 0;
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].status === 'working' || list[i].status === 'online') working += 1;
      if (list[i].status === 'waiting') waiting += 1;
      if (list[i].status === 'paused') paused += 1;
    }
    var text = state.t('office3dSummary', {
      bots: list.length,
      live: working,
      waiting: waiting,
      paused: paused,
    });
    if (label) label.textContent = text;
    if (node) node.setAttribute('aria-label', text);
  }

  function renderRoster() {
    var root = document.getElementById(state.ids.roster);
    if (!root) return;
    root.replaceChildren();
    var list = bots();
    for (var i = 0; i < list.length; i += 1) {
      var bot = list[i];
      var chip = el('button', 'office-chip' + (state.selected === bot.id ? ' selected' : ''));
      chip.type = 'button';
      chip.setAttribute('role', 'option');
      chip.setAttribute('aria-selected', state.selected === bot.id ? 'true' : 'false');
      chip.setAttribute('aria-label', bot.name + ' · ' + statusLabel(bot.status));
      var dot = el('i', 'office-dot office3d-dot status-' + bot.status);
      dot.setAttribute('aria-hidden', 'true');
      chip.appendChild(dot);
      chip.appendChild(el('span', 'office-chip-name', bot.name));
      chip.addEventListener('click', selectClick(bot.id));
      root.appendChild(chip);
    }
  }

  function selectClick(id) {
    return function () { select(id); };
  }

  function renderInspector() {
    var root = document.getElementById(state.ids.inspector);
    if (!root) return;
    var scroll = root.scrollTop;
    var bot = selectedBot();
    root.setAttribute('aria-label', state.t('inspectorTitle'));
    root.replaceChildren();
    root.appendChild(el('h2', 'inspector-title', state.t('inspectorTitle')));
    if (!bot) {
      root.appendChild(el('p', 'empty', state.t('office3dInspectorEmpty')));
      root.scrollTop = scroll;
      return;
    }
    var head = el('div', 'inspector-head');
    head.appendChild(el('div', 'inspector-name', bot.name));
    var close = el('button', 'inspector-close', state.t('closeInspector'));
    close.type = 'button';
    close.addEventListener('click', function () { select(null); });
    head.appendChild(close);
    root.appendChild(head);
    var meta = el('p', 'meta');
    meta.appendChild(el('span', 'vendor', state.t('vendor_' + bot.vendor)));
    meta.appendChild(document.createTextNode(' '));
    meta.appendChild(el('span', 'mono', bot.id));
    root.appendChild(meta);
    root.appendChild(el('p', 'body', statusLabel(bot.status)));
    if (bot.taskTitle) root.appendChild(el('p', 'body', bot.taskTitle));
    if (bot.pausedReason) root.appendChild(el('p', 'meta', bot.pausedReason));
    if (bot.waitingApproval) {
      root.appendChild(el('p', 'alert-row', state.t('office3dWaitingCount', { n: bot.pendingApprovals })));
    }
    root.appendChild(el('p', 'meta', bot.lastSeenAt ? clock(bot.lastSeenAt) : state.t('never')));
    if (bot.channels.length) {
      root.appendChild(el('p', 'meta', state.t('office3dChannels') + ': ' + bot.channels.join(', ')));
    }
    var actions = el('div', 'office3d-actions');
    var pause = el('button', 'text-button', bot.botPaused ? state.t('resumeBot') : state.t('pauseBot'));
    pause.type = 'button';
    pause.addEventListener('click', function () {
      if (typeof state.onPause === 'function') state.onPause(bot.id, !bot.botPaused);
    });
    actions.appendChild(pause);
    var board = el('button', 'text-button', state.t('office3dJumpBoard'));
    board.type = 'button';
    board.addEventListener('click', function () {
      if (typeof state.onJump === 'function') state.onJump('classic');
    });
    actions.appendChild(board);
    if (bot.waitingApproval) {
      var approvals = el('button', 'text-button', state.t('office3dJumpApprovals'));
      approvals.type = 'button';
      approvals.addEventListener('click', function () {
        if (typeof state.onJump === 'function') state.onJump('approvals');
      });
      actions.appendChild(approvals);
    }
    root.appendChild(actions);
    var posts = el('section', 'inspector-block');
    posts.appendChild(el('h3', '', state.t('inspectorPosts')));
    if (!bot.posts.length) posts.appendChild(el('p', 'empty', state.t('none')));
    for (var m = 0; m < bot.posts.length; m += 1) {
      var post = bot.posts[m];
      var card = el('article', 'card');
      card.appendChild(el('div', 'meta', state.t(post.direction) + ' · #' + post.channel));
      card.appendChild(el('div', 'body', post.body));
      card.appendChild(el('div', 'meta', clock(post.createdAt)));
      posts.appendChild(card);
    }
    root.appendChild(posts);
    root.scrollTop = scroll;
  }

  function select(id) {
    state.selected = id || null;
    renderRoster();
    renderInspector();
  }

  function zoomBy(factor) {
    setTour(false);
    if (!state.goal) return;
    state.goal = Math3D.zoomCamera(state.goal, factor);
  }

  function resetView() {
    setTour(false);
    state.goal = Math3D.presetCamera('overview');
  }

  function setPreset(name) {
    setTour(false);
    state.goal = Math3D.presetCamera(name);
  }

  function pick(event) {
    var node = canvas();
    if (!node) return;
    var box = node.getBoundingClientRect();
    var hit = Math3D.hitTest(state.hits, event.clientX - box.left, event.clientY - box.top, 28);
    select(hit ? hit.id : null);
  }

  function pointerCount() {
    return Object.keys(state.pointers).length;
  }

  function pinchDistance() {
    var ids = Object.keys(state.pointers);
    if (ids.length < 2) return 0;
    var a = state.pointers[ids[0]];
    var b = state.pointers[ids[1]];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function bind() {
    if (!Math3D) return;
    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    state.reduced = motion.matches;
    if (motion.addEventListener) {
      motion.addEventListener('change', function () { state.reduced = motion.matches; });
    }
    var host = wrap();
    if (host) {
      host.addEventListener('contextmenu', function (event) { event.preventDefault(); });
      host.addEventListener('pointerdown', function (event) {
        setTour(false);
        host.setPointerCapture(event.pointerId);
        state.pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
        if (pointerCount() === 2) {
          state.pinch = { dist: pinchDistance(), camera: Math3D.cloneCamera(state.goal) };
          state.drag = null;
          return;
        }
        state.drag = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          pan: event.button === 2 || event.shiftKey,
          moved: false,
        };
      });
      host.addEventListener('pointermove', function (event) {
        if (state.pointers[event.pointerId]) {
          state.pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
        }
        if (state.pinch && pointerCount() >= 2) {
          var next = pinchDistance();
          var scale = Math3D.pinchScale(state.pinch.dist, next);
          state.goal = Math3D.zoomCamera(state.pinch.camera, scale);
          return;
        }
        if (!state.drag || state.drag.id !== event.pointerId) return;
        var dx = event.clientX - state.drag.x;
        var dy = event.clientY - state.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) state.drag.moved = true;
        if (!state.drag.moved) return;
        var node = canvas();
        var height = node ? node.clientHeight : 600;
        if (state.drag.pan) state.goal = Math3D.panCamera(state.goal, dx, dy, height);
        else state.goal = Math3D.orbitCamera(state.goal, dx * 0.008, dy * 0.008);
        state.drag.x = event.clientX;
        state.drag.y = event.clientY;
      });
      var endPointer = function (event) {
        delete state.pointers[event.pointerId];
        if (pointerCount() < 2) state.pinch = null;
        if (!state.drag || state.drag.id !== event.pointerId) return;
        var moved = state.drag.moved;
        var pan = state.drag.pan;
        state.drag = null;
        if (!moved && !pan) pick(event);
      };
      host.addEventListener('pointerup', endPointer);
      host.addEventListener('pointercancel', endPointer);
      host.addEventListener('wheel', function (event) {
        setTour(false);
        if (!state.active) return;
        event.preventDefault();
        zoomBy(event.deltaY > 0 ? 0.9 : 1.12);
      }, { passive: false });
    }
    bindButton('office3d-zoom-in', function () { zoomBy(1.18); });
    bindButton('office3d-zoom-out', function () { zoomBy(0.84); });
    bindButton('office3d-reset', resetView);
    bindButton('office3d-overview', function () { setPreset('overview'); });
    bindButton('office3d-isometric', function () { setPreset('isometric'); });
    bindButton('office3d-tour', function () { setTour(!tour); });
    bindButton('office3d-topdown', function () { setPreset('topdown'); });
    var labels = document.getElementById('office3d-labels');
    if (labels) {
      labels.addEventListener('change', function () { state.showLabels = labels.checked; });
    }
    var zones = document.getElementById('office3d-zones');
    if (zones) {
      zones.addEventListener('change', function () { state.showZones = zones.checked; });
    }
    document.addEventListener('keydown', function (event) {
      if (!state.active) return;
      if (event.key === 'Escape' && state.selected) select(null);
      if (event.key === '+' || event.key === '=') zoomBy(1.18);
      if (event.key === '-' || event.key === '_') zoomBy(0.84);
      if (event.key === '0') resetView();
    });
    renderInspector();
  }

  function bindButton(id, handler) {
    var node = document.getElementById(id);
    if (node) node.addEventListener('click', handler);
  }

  function sync(payload) {
    state.office = payload && payload.office ? payload.office : null;
    if (payload && typeof payload.t === 'function') state.t = payload.t;
    if (payload && payload.lang) state.lang = payload.lang;
    if (payload && typeof payload.onPause === 'function') state.onPause = payload.onPause;
    if (payload && typeof payload.onJump === 'function') state.onJump = payload.onJump;
    if (payload && payload.ids) {
      for (var key in payload.ids) {
        if (Object.prototype.hasOwnProperty.call(payload.ids, key)) state.ids[key] = payload.ids[key];
      }
    }
    if (state.selected && !selectedBot()) state.selected = null;
    renderSummary();
    renderRoster();
    renderInspector();
    if (payload && payload.active !== undefined) setActive(payload.active);
  }

  function configure(options) {
    if (options && options.ids) {
      for (var key in options.ids) {
        if (Object.prototype.hasOwnProperty.call(options.ids, key)) state.ids[key] = options.ids[key];
      }
    }
  }

  bind();
  window.BotOffice3D = {
    sync: sync,
    setActive: setActive,
    zoomIn: function () { zoomBy(1.18); },
    zoomOut: function () { zoomBy(0.84); },
    resetView: resetView,
    setPreset: setPreset,
    configure: configure,
    select: select,
  };
})();
