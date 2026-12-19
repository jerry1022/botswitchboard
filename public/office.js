/* 8-bit office. Bot names, tasks, and messages are drawn with fillText or textContent only. */
(function () {
  var LOGICAL_W = 480;
  var LOGICAL_H = 270;
  var BUFFER = 3;
  var FONT = '8px "Segoe UI", "Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  var BOARD = { x: 308, y: 54, w: 74, h: 96 };
  var RACK = { x: 396, y: 50, w: 72, h: 104 };
  var PATH = [
    [46, 232],
    [128, 248],
    [214, 234],
    [300, 250],
    [392, 236],
    [448, 250],
    [360, 256],
    [246, 252],
    [150, 254],
    [72, 244],
  ];
  var VENDOR_CLASS = {
    grok: 'v-grok',
    anthropic: 'v-anthropic',
    openai: 'v-openai',
    meta: 'v-meta',
    custom: 'v-custom',
    orca: 'v-orca',
    openclaw: 'v-openclaw',
    hermes: 'v-hermes',
    gemini: 'v-gemini',
  };
  var STAND = [
    '..hhhhhh....',
    '.hhhhhhhh...',
    '.hhsssshh...',
    '.hhsesssh...',
    '.hhsssshh...',
    '..ssssss....',
    '.kcccccck...',
    'kcccbcccck..',
    'kccccccccck.',
    '.kccpppcc...',
    '..kppppk....',
    '..kp..pk....',
    '..kp..pk....',
    '.kk....kk...',
  ];
  var WALK = [
    ['..kp....k...', '...k....kk..', '..kk........'],
    ['...kp.pk....', '..kk....kk..', '............'],
    ['..pk...kp...', '.kk....k....', '........kk..'],
    ['..kp..pk....', '..kk..kk....', '............'],
  ];
  var SIT = [
    ['..hhhhhh....', '..hhhhhh....'],
    ['.hhhhhhhh...', '.hhhhhhhh...'],
    ['.hhsssshh...', '.hhsssshh...'],
    ['.hhsesssh...', '.hhsesssh...'],
    ['.hhsssshh...', '.hhsssshh...'],
    ['..kccccck...', '..kccccck...'],
    ['.kcccbcck...', '.kcccbcck...'],
    ['kccccccccck.', '.kccccccck..'],
    ['.kkkcccckk..', 'kk......kk..'],
  ];
  var ENVELOPE = ['kkkkkkkk', 'kwwwwwwk', 'kwkkkkkw', 'kwwkkwwk', 'kwwwwwwk', 'kkkkkkkk'];

  var state = {
    office: null,
    t: function (key) { return key; },
    lang: 'en',
    selected: null,
    active: false,
    zoomMode: 'fit',
    zoomFactor: 1,
    hits: [],
    reduced: false,
    raf: 0,
    drag: null,
  };

  var pathGeom = measurePath(PATH);

  function palette(vendor) {
    var map = {
      grok: { hair: '#1c1c1f', shirt: '#f4f4f5', badge: '#f0b429', pants: '#2c3140', accent: '#f0b429' },
      anthropic: { hair: '#6a3b2e', shirt: '#e08a6d', badge: '#f6d7cc', pants: '#3a2a32', accent: '#e08a6d' },
      openai: { hair: '#1c1c1f', shirt: '#1f8f62', badge: '#d8fff0', pants: '#0e241c', accent: '#1fce9a' },
      meta: { hair: '#243044', shirt: '#3a6fd4', badge: '#d7e4ff', pants: '#1b2740', accent: '#6ea8ff' },
      custom: { hair: '#3d4554', shirt: '#667386', badge: '#d5dce8', pants: '#2a3140', accent: '#9aa3b5' },
      orca: { hair: '#08343a', shirt: '#14828c', badge: '#d7fbff', pants: '#062428', accent: '#2ee6f0' },
      openclaw: { hair: '#3a1d12', shirt: '#c24a1e', badge: '#ffe1d4', pants: '#2a120c', accent: '#ff7a45' },
      hermes: { hair: '#241838', shirt: '#6e4cb3', badge: '#ffe7a3', pants: '#1a1028', accent: '#c9a4ff' },
      gemini: { hair: '#1a2744', shirt: '#2b6de8', badge: '#d2e3fc', pants: '#12203a', accent: '#4285F4' },
    };
    return map[vendor] || map.custom;
  }

  function inkFor(vendor) {
    var tone = palette(vendor);
    return {
      k: '#14161c',
      h: tone.hair,
      s: '#f2c7a6',
      e: '#1a1a1a',
      c: tone.shirt,
      b: tone.badge,
      p: tone.pants,
      w: '#f7f4ee',
    };
  }

  function vendorClass(vendor) {
    return VENDOR_CLASS[vendor] || 'v-custom';
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function measurePath(points) {
    var lengths = [];
    var total = 0;
    for (var i = 0; i < points.length; i += 1) {
      var a = points[i];
      var b = points[(i + 1) % points.length];
      var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      lengths.push(len);
      total += len;
    }
    return { lengths: lengths, total: total || 1 };
  }

  function pointOnPath(distance) {
    var d = ((distance % pathGeom.total) + pathGeom.total) % pathGeom.total;
    for (var i = 0; i < PATH.length; i += 1) {
      var len = pathGeom.lengths[i];
      if (d <= len || i === PATH.length - 1) {
        var t = len === 0 ? 0 : d / len;
        var a = PATH[i];
        var b = PATH[(i + 1) % PATH.length];
        return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t };
      }
      d -= len;
    }
    return { x: PATH[0][0], y: PATH[0][1] };
  }

  function deskLayout(count) {
    var slots = [];
    var cols = Math.min(4, Math.max(count, 1));
    var rows = Math.ceil(count / cols) || 1;
    var left = 10;
    var top = rows === 1 ? 100 : 58;
    var width = 290;
    var height = rows === 1 ? 52 : 96;
    for (var i = 0; i < count; i += 1) {
      var col = i % cols;
      var row = Math.floor(i / cols);
      var cellW = width / cols;
      var cellH = height / rows;
      slots.push({
        x: Math.round(left + col * cellW + (cellW - 58) / 2),
        y: Math.round(top + row * cellH),
      });
    }
    return { slots: slots, scale: rows === 1 ? 2 : 1 };
  }

  function placedBots(now) {
    var office = state.office;
    var bots = office && office.bots ? office.bots : [];
    var layout = deskLayout(bots.length);
    var slots = layout.slots;
    return bots.map(function (bot) {
      var desk = slots[bot.seat] || { x: 16, y: 78 };
      var distance = bot.seat * 96;
      var frame = 0;
      if (bot.activity !== 'working' && !state.reduced) {
        distance += (now / 1000) * 24;
        frame = Math.floor(distance / 5) % 4;
      }
      var spot = bot.activity === 'working'
        ? { x: desk.x + 28, y: desk.y + 20 - (state.reduced ? 0 : Math.floor(now / 280) % 2) }
        : pointOnPath(distance);
      return { bot: bot, desk: desk, x: spot.x, y: spot.y, frame: frame, scale: bot.activity === 'working' ? layout.scale : 2 };
    });
  }

  function rect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function blit(ctx, x, y, rows, ink, scale) {
    var size = scale || 1;
    var left = Math.round(x);
    var top = Math.round(y);
    for (var r = 0; r < rows.length; r += 1) {
      var row = rows[r];
      for (var c = 0; c < row.length; c += 1) {
        var color = ink[row.charAt(c)];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(left + c * size, top + r * size, size, size);
      }
    }
  }

  function fitText(ctx, text, max) {
    var shown = String(text || '');
    if (ctx.measureText(shown).width <= max) return shown;
    while (shown.length > 1 && ctx.measureText(shown + '…').width > max) shown = shown.slice(0, -1);
    return shown + '…';
  }

  function plaque(ctx, x, y, text) {
    ctx.font = FONT;
    ctx.textBaseline = 'top';
    var label = fitText(ctx, text, 86);
    var width = Math.ceil(ctx.measureText(label).width) + 8;
    rect(ctx, x, y, width, 12, '#1b140e');
    rect(ctx, x, y, width, 1, '#8a6a3b');
    ctx.fillStyle = '#f0d7a2';
    ctx.fillText(label, x + 4, y + 2);
  }

  function drawWindow(ctx, x, y) {
    rect(ctx, x, y, 38, 22, '#5c5348');
    rect(ctx, x + 2, y + 2, 34, 18, '#9fd0f2');
    rect(ctx, x + 6, y + 5, 10, 5, '#f7fbff');
    rect(ctx, x + 18, y + 9, 14, 4, '#f7fbff');
    rect(ctx, x + 17, y + 2, 2, 18, '#5c5348');
    rect(ctx, x + 2, y + 10, 34, 2, '#5c5348');
  }

  function drawClock(ctx, x, y, iso) {
    rect(ctx, x, y, 18, 18, '#1b1b1f');
    rect(ctx, x + 2, y + 2, 14, 14, '#f4efe4');
    rect(ctx, x + 8, y + 8, 2, 2, '#1b1b1f');
    var date = new Date(iso || 0);
    var hours = Number.isNaN(date.getTime()) ? 10 : date.getHours() % 12;
    var minutes = Number.isNaN(date.getTime()) ? 10 : date.getMinutes();
    var hourAngle = (hours / 12) * Math.PI * 2 - Math.PI / 2;
    var minuteAngle = (minutes / 60) * Math.PI * 2 - Math.PI / 2;
    rect(ctx, x + 8 + Math.round(Math.cos(hourAngle) * 3), y + 8 + Math.round(Math.sin(hourAngle) * 3), 2, 2, '#1b1b1f');
    rect(ctx, x + 8 + Math.round(Math.cos(minuteAngle) * 5), y + 8 + Math.round(Math.sin(minuteAngle) * 5), 2, 2, '#8a3b32');
  }

  function drawPlant(ctx, x, y) {
    rect(ctx, x + 3, y + 12, 8, 6, '#a85a3a');
    rect(ctx, x + 1, y + 10, 12, 3, '#c4784e');
    rect(ctx, x + 5, y + 6, 4, 5, '#6b3e2a');
    rect(ctx, x + 2, y + 4, 8, 5, '#2f9e55');
    rect(ctx, x, y + 2, 5, 4, '#1d6b38');
    rect(ctx, x + 8, y, 5, 5, '#3cba68');
  }

  function drawCoffee(ctx, x, y, frame) {
    rect(ctx, x, y + 4, 18, 20, '#3a414e');
    rect(ctx, x + 3, y + 7, 12, 8, '#171b22');
    rect(ctx, x + 6, y + 18, 6, 2, '#c0c4cc');
    var steam = state.reduced ? 0 : frame % 3;
    rect(ctx, x + 6, y + 1 - steam, 2, 2, '#d5dde8');
    rect(ctx, x + 11, y - 1 - ((steam + 1) % 3), 2, 2, '#d5dde8');
    rect(ctx, x + 22, y + 12, 10, 8, '#f3efe4');
    rect(ctx, x + 24, y + 14, 6, 4, '#5a331c');
    rect(ctx, x + 32, y + 14, 3, 4, '#f3efe4');
  }

  function drawSofa(ctx, x, y) {
    rect(ctx, x, y + 8, 46, 16, '#7d3d4a');
    rect(ctx, x, y + 2, 7, 22, '#5c2b36');
    rect(ctx, x + 39, y + 2, 7, 22, '#5c2b36');
    rect(ctx, x + 8, y + 10, 30, 6, '#f0d2c8');
  }

  function drawBoard(ctx, notes, byId) {
    rect(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, '#8d6234');
    rect(ctx, BOARD.x + 3, BOARD.y + 3, BOARD.w - 6, BOARD.h - 6, '#c49255');
    var pins = notes && notes.length ? notes : [];
    for (var i = 0; i < pins.length && i < 4; i += 1) {
      var author = byId[pins[i].authorId];
      var tone = palette(author ? author.vendor : 'custom');
      var nx = BOARD.x + 8 + (i % 2) * 32;
      var ny = BOARD.y + 12 + Math.floor(i / 2) * 40;
      rect(ctx, nx, ny, 26, 30, '#f7f1e1');
      rect(ctx, nx + 11, ny - 2, 4, 4, tone.accent);
      rect(ctx, nx + 3, ny + 6, 20, 1, '#d9d0c2');
      rect(ctx, nx + 3, ny + 10, 16, 1, '#d9d0c2');
      rect(ctx, nx + 3, ny + 14, 18, 1, '#d9d0c2');
    }
  }

  function drawRack(ctx, bots, now) {
    rect(ctx, RACK.x, RACK.y, RACK.w, RACK.h, '#232833');
    rect(ctx, RACK.x, RACK.y, RACK.w, 2, '#0e1116');
    var alert = false;
    for (var i = 0; i < bots.length; i += 1) {
      if (bots[i].bot.primaryAlert) alert = true;
    }
    var lampOn = state.reduced || Math.floor(now / 220) % 2 === 0;
    rect(ctx, RACK.x + RACK.w - 12, RACK.y + 4, 7, 7, alert ? (lampOn ? '#ff3b3b' : '#6e1c1c') : '#3ecf8e');
    for (var shelf = 0; shelf < 3; shelf += 1) {
      var sy = RACK.y + 14 + shelf * 22;
      rect(ctx, RACK.x + 4, sy, RACK.w - 8, 16, '#141820');
      rect(ctx, RACK.x + 7, sy + 3, RACK.w - 22, 2, '#3a4458');
      rect(ctx, RACK.x + 7, sy + 7, RACK.w - 22, 2, '#2a3344');
      rect(ctx, RACK.x + 7, sy + 11, RACK.w - 22, 2, '#3a4458');
      rect(ctx, RACK.x + RACK.w - 14, sy + 5, 4, 4, shelf === 1 ? '#f0b429' : '#3ecf8e');
    }
    for (var b = 0; b < bots.length; b += 1) {
      var bot = bots[b].bot;
      var color = '#3ecf8e';
      if (bot.primaryAlert) color = lampOn ? '#ff4d4d' : '#7a2030';
      else if (bot.activity === 'working') color = '#f0b429';
      var col = b % 8;
      var row = Math.floor(b / 8);
      rect(ctx, RACK.x + 8 + col * 7, RACK.y + 78 + row * 8, 5, 5, color);
    }
  }

  function drawDesk(ctx, x, y, on, frame) {
    drawMonitor(ctx, x + 14, y - 22, on, frame);
    rect(ctx, x, y + 6, 58, 8, '#c49a62');
    rect(ctx, x, y + 6, 58, 2, '#e4c48a');
    rect(ctx, x + 2, y + 14, 3, 12, '#6e4528');
    rect(ctx, x + 53, y + 14, 3, 12, '#6e4528');
    if (on) {
      rect(ctx, x + 18, y + 8, 16, 3, '#2a241c');
      rect(ctx, x + 20 + (frame % 4), y + 9, 2, 1, '#f0b429');
    }
  }

  function drawMonitor(ctx, x, y, on, frame) {
    rect(ctx, x, y, 24, 16, '#16181f');
    rect(ctx, x + 2, y + 2, 20, 10, on ? '#0d2416' : '#12141a');
    if (on) {
      for (var row = 0; row < 3; row += 1) {
        rect(ctx, x + 4, y + 4 + row * 3, 8 + ((row + frame) % 3) * 2, 1, '#3dff7a');
      }
    }
    rect(ctx, x + 10, y + 16, 4, 3, '#16181f');
    rect(ctx, x + 6, y + 19, 12, 2, '#2a241c');
  }

  function drawFuse(ctx, x, y, kind, on) {
    rect(ctx, x + 2, y, 8, 8, on ? '#ff2d2d' : '#5c1818');
    rect(ctx, x + 4, y + 2, 4, 4, on ? '#ffe4e4' : '#2a0c0c');
    rect(ctx, x + 5, y + 8, 2, 3, '#c9b7a0');
    rect(ctx, x, y + 11, 12, 7, '#e7e1d4');
    rect(ctx, x + 2, y + 13, 8, 2, '#1b1b1f');
    if (kind === 'hop_limit') {
      rect(ctx, x + 2, y + 13, 2, 2, '#ff5a5a');
      rect(ctx, x + 8, y + 13, 2, 2, '#ff5a5a');
    } else if (kind === 'cooldown') {
      rect(ctx, x + 5, y + 13, 2, 2, '#6ea8ff');
    } else if (kind === 'budget') {
      rect(ctx, x + 4, y + 13, 4, 2, '#f0b429');
    } else {
      rect(ctx, x + 5, y + 13, 2, 2, '#f7f3e8');
    }
  }

  function drawBot(ctx, x, y, vendor, pose, frame, alertOn, scale) {
    var size = scale || 1;
    var ink = inkFor(vendor);
    var rows;
    if (pose === 'sit') {
      rows = SIT.map(function (pair) { return pair[frame % pair.length]; });
    } else if (pose === 'walk') {
      rows = STAND.slice(0, 11).concat(WALK[frame % WALK.length]);
    } else {
      rows = STAND;
    }
    blit(ctx, x - 6 * size, y - rows.length * size, rows, ink, size);
    if (alertOn) rect(ctx, x - 2 * size, y - rows.length * size - 5 * size, 4 * size, 4 * size, '#ff3b3b');
  }

  function drawBubble(ctx, x, y, text, maxWidth) {
    ctx.font = FONT;
    ctx.textBaseline = 'top';
    var shown = fitText(ctx, text, maxWidth || 64);
    var width = Math.ceil(ctx.measureText(shown).width) + 8;
    var left = Math.round(x - width / 2);
    var top = Math.round(y);
    rect(ctx, left, top, width, 13, '#f7f3e8');
    rect(ctx, left, top, width, 1, '#1b1b1f');
    rect(ctx, left, top + 12, width, 1, '#1b1b1f');
    rect(ctx, left, top, 1, 13, '#1b1b1f');
    rect(ctx, left + width - 1, top, 1, 13, '#1b1b1f');
    ctx.fillStyle = '#1b1b1f';
    ctx.fillText(shown, left + 4, top + 3);
  }

  function corners(ctx, x, y, w, h, color) {
    rect(ctx, x, y, 5, 1, color);
    rect(ctx, x, y, 1, 5, color);
    rect(ctx, x + w - 5, y, 5, 1, color);
    rect(ctx, x + w - 1, y, 1, 5, color);
    rect(ctx, x, y + h - 1, 5, 1, color);
    rect(ctx, x, y + h - 5, 1, 5, color);
    rect(ctx, x + w - 5, y + h - 1, 5, 1, color);
    rect(ctx, x + w - 1, y + h - 5, 1, 5, color);
  }

  function curve(a, b, t) {
    var cx = (a.x + b.x) / 2;
    var cy = Math.min(a.y, b.y) - 30;
    var u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
      y: u * u * a.y + 2 * u * t * cy + t * t * b.y,
    };
  }

  function anchorFor(id, placed, fallback) {
    if (fallback === 'rack' || !id) return { x: RACK.x + 28, y: RACK.y + 36 };
    for (var i = 0; i < placed.length; i += 1) {
      if (placed[i].bot.id === id) return { x: placed[i].x, y: placed[i].y - 20 };
    }
    return { x: BOARD.x + 24, y: BOARD.y + 24 };
  }

  function drawEnvelope(ctx, x, y, hot) {
    var ink = { k: '#1b1b1f', w: hot ? '#ffb4b4' : '#f7f1e1' };
    blit(ctx, x - 8, y - 6, ENVELOPE, ink, 2);
  }

  function drawBeam(ctx, from, to, progress, alert, now) {
    var shift = state.reduced ? 0 : Math.floor(now / 90) % 2;
    for (var i = 0; i <= 18; i += 1) {
      if ((i + shift) % 2 === 0) continue;
      var point = curve(from, to, i / 18);
      var traveled = i / 18 <= progress;
      var color = alert ? (traveled ? '#ff5a5a' : '#6a3030') : (traveled ? '#f0b429' : '#6a5420');
      rect(ctx, point.x, point.y, 2, 2, color);
    }
    if (alert && progress > 0.72) {
      var end = curve(from, to, 1);
      rect(ctx, end.x - 3, end.y - 4, 2, 2, '#ffd0d0');
      rect(ctx, end.x + 3, end.y - 1, 2, 2, '#ff3b3b');
    }
  }

  function drawSignals(ctx, now, placed) {
    var signals = state.office && state.office.signals ? state.office.signals : [];
    var messages = [];
    var wakes = [];
    for (var i = 0; i < signals.length; i += 1) {
      if (signals[i].kind === 'wake') wakes.push(signals[i]);
      else messages.push(signals[i]);
    }
    paintSignal(ctx, messages, now, 0, placed, 'mail');
    paintSignal(ctx, wakes, now, 1400, placed, 'beam');
  }

  function paintSignal(ctx, list, now, offset, placed, mode) {
    if (!list.length) return;
    var duration = 2800;
    var clock = state.reduced ? offset : now + offset;
    var progress = state.reduced ? 0.55 : (clock % duration) / duration;
    var index = state.reduced ? 0 : Math.floor(clock / duration) % list.length;
    var signal = list[index];
    var from = anchorFor(signal.fromId, placed, signal.kind === 'wake' ? 'rack' : 'bot');
    var to = signal.target === 'board'
      ? { x: BOARD.x + BOARD.w / 2, y: BOARD.y + 36 }
      : anchorFor(signal.toId, placed, 'bot');
    if (mode === 'beam') {
      drawBeam(ctx, from, to, progress, signal.alert, now);
      return;
    }
    var pos = curve(from, to, progress);
    drawEnvelope(ctx, pos.x, pos.y, false);
  }

  function drawScene(ctx, now) {
    var placed = placedBots(now);
    state.hits = [];
    rect(ctx, 0, 0, LOGICAL_W, LOGICAL_H, '#1e2430');
    for (var y = 36; y < 164; y += 8) {
      for (var x = 0; x < LOGICAL_W; x += 8) {
        var tile = ((x / 8) + (y / 8)) % 2 === 0;
        rect(ctx, x, y, 8, 8, tile ? '#3c4d73' : '#344463');
      }
    }
    for (var wy = 164; wy < LOGICAL_H; wy += 8) {
      for (var wx = 0; wx < LOGICAL_W; wx += 8) {
        var wood = ((wx / 8) + (wy / 8)) % 2 === 0;
        rect(ctx, wx, wy, 8, 8, wood ? '#8a5a34' : '#6e4528');
      }
    }
    rect(ctx, 0, 32, LOGICAL_W, 4, '#3a3126');
    rect(ctx, 0, 160, LOGICAL_W, 4, '#2a2118');
    drawWindow(ctx, 18, 6);
    drawClock(ctx, 228, 8, state.office ? state.office.now : '');
    plaque(ctx, 12, 42, state.t('zoneDesks'));
    plaque(ctx, BOARD.x, 42, state.t('zoneBoard'));
    plaque(ctx, RACK.x, 38, state.t('zoneSwitchboard'));
    plaque(ctx, 12, 168, state.t('zoneLounge'));
    drawPlant(ctx, 286, 112);
    drawPlant(ctx, 452, 186);
    drawCoffee(ctx, 18, 188, Math.floor(now / 240));
    drawSofa(ctx, 196, 196);
    var byId = {};
    for (var p = 0; p < placed.length; p += 1) byId[placed[p].bot.id] = placed[p].bot;
    drawBoard(ctx, state.office ? state.office.bulletin : [], byId);
    drawRack(ctx, placed, now);
    var lampOn = state.reduced || Math.floor(now / 220) % 2 === 0;
    for (var d = 0; d < placed.length; d += 1) {
      var item = placed[d];
      var working = item.bot.activity === 'working';
      drawDesk(ctx, item.desk.x, item.desk.y, working, Math.floor(now / 160) % 4);
      if (item.bot.primaryAlert) drawFuse(ctx, item.desk.x + 44, item.desk.y - 42, item.bot.primaryAlert, lampOn);
      state.hits.push({ id: item.bot.id, x: item.desk.x, y: item.desk.y - 42, w: 60, h: 78 });
      ctx.font = FONT;
      ctx.textBaseline = 'top';
      ctx.fillStyle = palette(item.bot.vendor).accent;
      var name = fitText(ctx, item.bot.name, 56);
      ctx.fillText(name, item.desk.x + 2, item.desk.y + 34);
    }
    for (var b = 0; b < placed.length; b += 1) {
      var actor = placed[b];
      var pose = actor.bot.activity === 'working' ? 'sit' : (state.reduced ? 'stand' : 'walk');
      var frame = actor.bot.activity === 'working' ? Math.floor(now / 280) % 2 : actor.frame;
      var size = actor.scale || 1;
      drawBot(ctx, actor.x, actor.y, actor.bot.vendor, pose, frame, Boolean(actor.bot.primaryAlert), size);
      state.hits.push({ id: actor.bot.id, x: actor.x - 14 * size, y: actor.y - 32 * size, w: 28 * size, h: 34 * size });
      if (actor.bot.activity === 'working' && actor.bot.task) {
        drawBubble(ctx, actor.desk.x + 16, actor.desk.y - 40, actor.bot.task.title, 46);
      }
      if (state.selected === actor.bot.id) {
        corners(ctx, actor.x - 8 * size, actor.y - 18 * size, 16 * size, 20 * size, '#f0b429');
      }
    }
    drawSignals(ctx, now, placed);
    if (!placed.length) {
      plaque(ctx, 150, 120, state.t('loading'));
    }
  }

  function paintSize() {
    var canvas = document.getElementById('office-canvas');
    var wrap = document.getElementById('office-wrap');
    if (!canvas || !wrap || wrap.clientWidth < 40 || wrap.clientHeight < 40) return;
    var fit = Math.min(wrap.clientWidth / LOGICAL_W, wrap.clientHeight / LOGICAL_H);
    var factor = state.zoomMode === 'fit' ? 1 : state.zoomFactor;
    var scale = Math.max(0.45, fit * factor);
    canvas.style.width = Math.max(1, Math.floor(LOGICAL_W * scale)) + 'px';
    canvas.style.height = Math.max(1, Math.floor(LOGICAL_H * scale)) + 'px';
  }

  function draw(now) {
    var canvas = document.getElementById('office-canvas');
    if (!canvas) return;
    paintSize();
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (canvas.width !== LOGICAL_W * BUFFER) {
      canvas.width = LOGICAL_W * BUFFER;
      canvas.height = LOGICAL_H * BUFFER;
    }
    ctx.setTransform(BUFFER, 0, 0, BUFFER, 0, 0);
    ctx.imageSmoothingEnabled = false;
    drawScene(ctx, now || 0);
  }

  function loop(now) {
    if (!state.active) {
      state.raf = 0;
      return;
    }
    state.raf = window.requestAnimationFrame(loop);
    draw(now);
  }

  function setActive(active) {
    state.active = Boolean(active);
    if (!state.active) return;
    paintSize();
    if (!state.raf) state.raf = window.requestAnimationFrame(loop);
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

  function wakeError(code) {
    var normalized = code === 'ssrf_blocked' ? 'webhook_url_blocked' : code;
    var label = state.t('err_' + normalized);
    return label === 'err_' + normalized ? code : label;
  }

  function alertStatus(kind) {
    if (kind === 'hop_limit') return 'blocked_hop_limit';
    if (kind === 'cooldown') return 'blocked_cooldown';
    if (kind === 'budget') return 'blocked_budget';
    return 'failed';
  }

  function section(parent, title) {
    var block = el('section', 'inspector-block');
    block.appendChild(el('h3', '', title));
    parent.appendChild(block);
    return block;
  }

  function selectedBot() {
    if (!state.office || !state.selected) return null;
    for (var i = 0; i < state.office.bots.length; i += 1) {
      if (state.office.bots[i].id === state.selected) return state.office.bots[i];
    }
    return null;
  }

  function renderSummary() {
    var label = document.getElementById('office-canvas-label');
    var canvas = document.getElementById('office-canvas');
    if (!state.office) return;
    var working = 0;
    var alerts = 0;
    for (var i = 0; i < state.office.bots.length; i += 1) {
      if (state.office.bots[i].activity === 'working') working += 1;
      if (state.office.bots[i].primaryAlert) alerts += 1;
    }
    var text = state.t('officeSummary', {
      bots: state.office.bots.length,
      working: working,
      idle: state.office.bots.length - working,
      alerts: alerts,
    });
    if (label) label.textContent = text;
    if (canvas) canvas.setAttribute('aria-label', text);
  }

  function renderRoster() {
    var root = document.getElementById('office-roster');
    if (!root) return;
    root.replaceChildren();
    var bots = state.office && state.office.bots ? state.office.bots : [];
    for (var i = 0; i < bots.length; i += 1) {
      var bot = bots[i];
      var chip = el('button', 'office-chip ' + vendorClass(bot.vendor) + (state.selected === bot.id ? ' selected' : ''));
      chip.type = 'button';
      chip.setAttribute('role', 'option');
      chip.setAttribute('aria-selected', state.selected === bot.id ? 'true' : 'false');
      var bits = [bot.name, state.t(bot.activity === 'working' ? 'statusWorking' : 'statusIdle')];
      if (bot.primaryAlert) bits.push(state.t('alert_' + bot.primaryAlert));
      chip.setAttribute('aria-label', bits.join(' · '));
      var dot = el('i', 'office-dot' + (bot.primaryAlert ? ' alert' : bot.activity === 'working' ? ' working' : ' idle'));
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
    var root = document.getElementById('office-inspector');
    if (!root) return;
    var scroll = root.scrollTop;
    var bot = selectedBot();
    root.setAttribute('aria-label', state.t('inspectorTitle'));
    root.replaceChildren();
    root.appendChild(el('h2', 'inspector-title', state.t('inspectorTitle')));
    if (!bot) {
      root.appendChild(el('p', 'empty', state.t('inspectorEmpty')));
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
    meta.appendChild(el('span', 'vendor ' + vendorClass(bot.vendor), state.t('vendor_' + bot.vendor)));
    meta.appendChild(document.createTextNode(' '));
    meta.appendChild(el('span', 'mono', bot.id));
    root.appendChild(meta);

    var identity = section(root, state.t('inspectorIdentity'));
    identity.appendChild(el('p', 'body', state.t(bot.wakeMode)));
    identity.appendChild(el('p', 'meta', bot.lastSeenAt ? clock(bot.lastSeenAt) : state.t('never')));
    var connect = el('button', 'text-button', state.t('connectConfig'));
    connect.type = 'button';
    connect.addEventListener('click', function () {
      var bridge = window.BotSwitchboard;
      if (bridge && typeof bridge.openConnect === 'function') bridge.openConnect(bot.id);
    });
    identity.appendChild(connect);

    var status = section(root, state.t('inspectorStatus'));
    status.appendChild(el('p', 'body', state.t(bot.activity === 'working' ? 'statusWorking' : 'statusIdle')));
    if (bot.task) status.appendChild(el('p', 'body', bot.task.title));
    if (!bot.alerts.length) {
      status.appendChild(el('p', 'meta', state.t('noAlerts')));
    } else {
      for (var a = 0; a < bot.alerts.length; a += 1) {
        var alert = bot.alerts[a];
        var row = el('p', 'alert-row');
        row.appendChild(el('span', 'pill wk-' + alertStatus(alert.kind), state.t('alert_' + alert.kind)));
        row.appendChild(el('span', 'meta', state.t(alert.live ? 'alertLive' : 'alertRecent')));
        if (alert.kind === 'hop_limit' && alert.hopCount !== null) {
          row.appendChild(el('span', 'mono', state.t('hop', { n: alert.hopCount })));
        }
        if (alert.error) row.appendChild(el('span', '', wakeError(alert.error)));
        status.appendChild(row);
      }
    }

    var tasks = section(root, state.t('inspectorTasks'));
    if (!bot.tasks.length) tasks.appendChild(el('p', 'empty', state.t('none')));
    for (var i = 0; i < bot.tasks.length; i += 1) {
      var task = bot.tasks[i];
      var card = el('article', 'card');
      var cardHead = el('div', 'card-head');
      cardHead.appendChild(el('div', 'name', task.title));
      cardHead.appendChild(el('span', 'pill st-' + task.status, state.t(task.status)));
      card.appendChild(cardHead);
      card.appendChild(el('div', 'meta', state.t(task.priority)));
      tasks.appendChild(card);
    }

    var posts = section(root, state.t('inspectorPosts'));
    if (!bot.posts.length) posts.appendChild(el('p', 'empty', state.t('none')));
    for (var m = 0; m < bot.posts.length; m += 1) {
      var post = bot.posts[m];
      var message = el('article', 'card');
      message.appendChild(el('div', 'meta', state.t(post.direction) + ' · #' + post.channel));
      message.appendChild(el('div', 'body', post.body));
      message.appendChild(el('div', 'meta', clock(post.createdAt)));
      posts.appendChild(message);
    }

    var memory = section(root, state.t('inspectorMemory'));
    if (!bot.memory.length) memory.appendChild(el('p', 'empty', state.t('none')));
    for (var n = 0; n < bot.memory.length; n += 1) {
      var entry = bot.memory[n];
      var mem = el('article', 'card');
      mem.appendChild(el('div', 'memory-key', entry.namespace + ' / ' + entry.key));
      mem.appendChild(el('pre', 'memory-value', entry.preview));
      mem.appendChild(el('div', 'meta', clock(entry.updatedAt)));
      memory.appendChild(mem);
    }

    var wakes = section(root, state.t('inspectorWakes'));
    if (!bot.wakes.length) wakes.appendChild(el('p', 'empty', state.t('none')));
    for (var w = 0; w < bot.wakes.length; w += 1) {
      var wake = bot.wakes[w];
      var wakeCard = el('article', 'card');
      var wakeHead = el('div', 'card-head');
      wakeHead.appendChild(el('span', 'name', clock(wake.createdAt)));
      wakeHead.appendChild(el('span', 'pill wk-' + wake.status, state.t(wake.status)));
      wakeCard.appendChild(wakeHead);
      var detail = state.t(wake.reason) + ' · ' + state.t('hop', { n: wake.hopCount });
      if (wake.error) detail += ' · ' + wakeError(wake.error);
      wakeCard.appendChild(el('div', 'meta mono', detail));
      wakes.appendChild(wakeCard);
    }
    root.scrollTop = scroll;
  }

  function select(id) {
    state.selected = id || null;
    renderRoster();
    renderInspector();
  }

  function sync(payload) {
    state.office = payload && payload.office ? payload.office : null;
    if (payload && typeof payload.t === 'function') state.t = payload.t;
    if (payload && payload.lang) state.lang = payload.lang;
    if (state.selected && !selectedBot()) state.selected = null;
    renderSummary();
    renderRoster();
    renderInspector();
    if (payload && payload.active !== undefined) setActive(payload.active);
  }

  function zoomIn() {
    if (state.zoomMode === 'fit') state.zoomFactor = 1;
    state.zoomMode = 'manual';
    state.zoomFactor = Math.min(2.6, Math.round((state.zoomFactor + 0.2) * 10) / 10);
    paintSize();
  }

  function zoomOut() {
    if (state.zoomMode === 'fit') state.zoomFactor = 1;
    state.zoomMode = 'manual';
    state.zoomFactor = Math.max(0.6, Math.round((state.zoomFactor - 0.2) * 10) / 10);
    paintSize();
  }

  function zoomFit() {
    state.zoomMode = 'fit';
    state.zoomFactor = 1;
    var wrap = document.getElementById('office-wrap');
    if (wrap) {
      wrap.scrollLeft = 0;
      wrap.scrollTop = 0;
    }
    paintSize();
  }

  function pick(event) {
    var canvas = document.getElementById('office-canvas');
    if (!canvas) return;
    var box = canvas.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) return;
    var x = ((event.clientX - box.left) / box.width) * LOGICAL_W;
    var y = ((event.clientY - box.top) / box.height) * LOGICAL_H;
    for (var i = state.hits.length - 1; i >= 0; i -= 1) {
      var hit = state.hits[i];
      if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) {
        select(hit.id);
        return;
      }
    }
  }

  function bind() {
    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    state.reduced = motion.matches;
    if (motion.addEventListener) {
      motion.addEventListener('change', function () { state.reduced = motion.matches; });
    }
    var wrap = document.getElementById('office-wrap');
    if (wrap) {
      wrap.addEventListener('pointerdown', function (event) {
        if (event.button !== 0) return;
        state.drag = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          left: wrap.scrollLeft,
          top: wrap.scrollTop,
          moved: false,
        };
        wrap.setPointerCapture(event.pointerId);
      });
      wrap.addEventListener('pointermove', function (event) {
        if (!state.drag || state.drag.id !== event.pointerId) return;
        var dx = event.clientX - state.drag.x;
        var dy = event.clientY - state.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) {
          state.drag.moved = true;
          wrap.classList.add('dragging');
          wrap.scrollLeft = state.drag.left - dx;
          wrap.scrollTop = state.drag.top - dy;
        }
      });
      var endDrag = function (event) {
        if (!state.drag || state.drag.id !== event.pointerId) return;
        var moved = state.drag.moved;
        state.drag = null;
        wrap.classList.remove('dragging');
        if (!moved) pick(event);
      };
      wrap.addEventListener('pointerup', endDrag);
      wrap.addEventListener('pointercancel', endDrag);
      wrap.addEventListener('wheel', function (event) {
        if (!state.active) return;
        event.preventDefault();
        if (event.deltaY > 0) zoomOut();
        else zoomIn();
      }, { passive: false });
      if (window.ResizeObserver) {
        var observer = new ResizeObserver(function () { paintSize(); });
        observer.observe(wrap);
      }
    }
    var zoomOutBtn = document.getElementById('zoom-out');
    var zoomFitBtn = document.getElementById('zoom-fit');
    var zoomInBtn = document.getElementById('zoom-in');
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', zoomOut);
    if (zoomFitBtn) zoomFitBtn.addEventListener('click', zoomFit);
    if (zoomInBtn) zoomInBtn.addEventListener('click', zoomIn);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && state.selected) select(null);
    });
    renderInspector();
  }

  bind();
  window.BotOffice = { sync: sync, setActive: setActive };
})();
