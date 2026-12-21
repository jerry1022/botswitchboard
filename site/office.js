/* Tiny 8-bit office for the browser demo. Names are drawn with fillText only. */
var DemoOffice = (function () {
  var W = 480;
  var H = 270;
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
  var PALETTE = {
    anthropic: { h: '#6a3b2e', c: '#e08a6d', b: '#f6d7cc', p: '#3a2a32' },
    openai: { h: '#1c1c1f', c: '#1f8f62', b: '#d8fff0', p: '#0e241c' },
    gemini: { h: '#1a2744', c: '#2b6de8', b: '#d2e3fc', p: '#12203a' },
    grok: { h: '#1c1c1f', c: '#f4f4f5', b: '#f0b429', p: '#2c3140' },
  };

  function ink(vendor) {
    var tone = PALETTE[vendor] || PALETTE.grok;
    return { k: '#14161c', h: tone.h, s: '#f2c7a6', e: '#1a1a1a', c: tone.c, b: tone.b, p: tone.p };
  }

  function rect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function blit(ctx, x, y, rows, colors, scale) {
    var left = Math.round(x);
    var top = Math.round(y);
    for (var r = 0; r < rows.length; r += 1) {
      var row = rows[r];
      for (var c = 0; c < row.length; c += 1) {
        var color = colors[row.charAt(c)];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(left + c * scale, top + r * scale, scale, scale);
      }
    }
  }

  function draw(canvas, view) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    rect(ctx, 0, 0, W, H, '#2a2118');
    rect(ctx, 0, 0, W, 36, '#3a2c20');
    rect(ctx, 18, 8, 38, 22, '#5c5348');
    rect(ctx, 20, 10, 34, 18, '#9fd0f2');
    rect(ctx, 0, 210, W, 60, '#3b2a1c');
    rect(ctx, 318, 54, 74, 96, '#1b140e');
    rect(ctx, 322, 58, 66, 12, '#8a6a3b');
    ctx.fillStyle = '#f0d7a2';
    ctx.font = '8px "Segoe UI", "Noto Sans CJK TC", "PingFang TC", sans-serif';
    ctx.fillText(view.boardLabel, 328, 67);
    var desks = [
      { x: 28, y: 78, bot: view.bots[0] },
      { x: 118, y: 78, bot: view.bots[1] },
      { x: 28, y: 148, bot: view.bots[2] },
      { x: 118, y: 148, bot: view.bots[3] },
    ];
    for (var i = 0; i < desks.length; i += 1) {
      var desk = desks[i];
      var bot = desk.bot;
      rect(ctx, desk.x, desk.y + 28, 58, 10, '#6b4a2b');
      rect(ctx, desk.x + 4, desk.y + 38, 6, 16, '#4a321c');
      rect(ctx, desk.x + 48, desk.y + 38, 6, 16, '#4a321c');
      if (!bot) continue;
      blit(ctx, desk.x + 16, desk.y, STAND, ink(bot.vendor), 2);
      ctx.fillStyle = '#f0d7a2';
      ctx.fillText(bot.name, desk.x, desk.y + 58);
      if (bot.fuse) {
        var flash = view.reduced ? '#f07178' : view.tick % 2 === 0 ? '#f07178' : '#f0b429';
        rect(ctx, desk.x + 46, desk.y - 6, 8, 14, flash);
        rect(ctx, desk.x + 48, desk.y - 10, 4, 4, '#f7f4ee');
      }
    }
    if (view.envelope) {
      var t = view.reduced ? 1 : (view.tick % 20) / 20;
      var x = view.envelope.fromX + (view.envelope.toX - view.envelope.fromX) * t;
      var y = view.envelope.fromY + (view.envelope.toY - view.envelope.fromY) * t;
      rect(ctx, x, y, 10, 7, '#f7f4ee');
      rect(ctx, x, y, 10, 1, '#14161c');
      rect(ctx, x, y + 6, 10, 1, '#14161c');
    }
  }

  return { draw: draw };
})();
