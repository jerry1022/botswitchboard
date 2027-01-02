/* Browser demo. Simulated bot text is data: render with textContent only. */
(function () {
  var LANG_KEY = 'botswitchboard.demo.lang';
  var LOG_CAP = 80;
  var DEDUPE_MS = 10 * 60 * 1000;
  var BOTS = [
    { id: 'claude-code', name: 'Claude Code', vendor: 'anthropic' },
    { id: 'codex', name: 'Codex', vendor: 'openai' },
    { id: 'gemini', name: 'Gemini CLI', vendor: 'gemini' },
    { id: 'grok-bot', name: 'Grok Bot', vendor: 'grok' },
  ];

  var state = {
    lang: 'en',
    nowMs: Date.parse('2026-12-21T02:00:00.000Z'),
    maxHops: 4,
    cooldownSeconds: 30,
    maxWakesPerHour: 8,
    paused: false,
    hopCount: 0,
    seq: 0,
    messages: [],
    tasks: [],
    wakes: [],
    log: [],
    approval: null,
    fuseBotId: null,
    envelope: null,
    busy: false,
    tick: 0,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function t(key, vars) {
    var table = DEMO_I18N[state.lang] || DEMO_I18N.en;
    var text = table[key] || DEMO_I18N.en[key] || key;
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, function (_, name) {
      return vars[name] === undefined ? '' : String(vars[name]);
    });
  }

  function botById(id) {
    for (var i = 0; i < BOTS.length; i += 1) if (BOTS[i].id === id) return BOTS[i];
    return BOTS[0];
  }

  var params = new URLSearchParams(location.search);
  var scenarios = { loop: 'ping-pong', budget: 'budget-burst', approval: 'ask-approval', mention: 'mention-codex' };
  var scene = Object.hasOwn(scenarios, params.get('scene')) ? params.get('scene') : null;

  // Only public simulation controls can leave the demo in a share link.
  function updateLinks() {
    var query = new URLSearchParams({ lang: state.lang, scene: scene || 'loop' });
    ['max-hops', 'cooldown', 'budget'].forEach(function (id) { query.set(id, $(id).value); });
    var label = $(scenarios[scene || 'loop']).textContent.trim();
    var post = encodeURIComponent(t('intro') + ' · ' + label + '\nhttps://jerry1022.github.io/botswitchboard/?' + query);
    $('share-x').href = 'https://twitter.com/intent/tweet?text=' + post;
    $('share-threads').href = 'https://www.threads.com/intent/post?text=' + post;
  }

  function detectLang() {
    if (Object.hasOwn(DEMO_I18N, params.get('lang'))) return params.get('lang');
    try {
      var stored = localStorage.getItem(LANG_KEY);
      if (Object.hasOwn(DEMO_I18N, stored)) return stored;
    } catch (err) {
      /* private mode */
    }
    var nav = String(navigator.language || navigator.userLanguage || 'en').toLowerCase();
    if (/^zh-(hans|cn|sg)/.test(nav)) return 'zh-CN';
    if (/^(ja|es)(-|$)/.test(nav)) return nav.slice(0, 2);
    return nav.indexOf('zh') === 0 ? 'zh-TW' : 'en';
  }

  function persistLang(lang) {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch (err) {
      /* ignore quota / private mode */
    }
  }

  // Independent simulation. Never include a workspace URL or task data in a score.
  var round = {phase:'ready', score:0};
  var ticker;
  function begin(timed) {
    clearInterval(ticker);
    round = {phase:'question', score:0, index:0, deadline:timed ? Date.now()+60000 : null, order:[0,1,2]};
    for (var i=2;i>0;i--) {
      var j=Math.floor(Math.random()*(i+1));
      var tmp=round.order[i];
      round.order[i]=round.order[j];
      round.order[j]=tmp;
    }
    if (timed) ticker=setInterval(tickRescue,250);
    showChallenge();
  }
  function tickRescue() {
    if (!round.deadline || round.phase==='done') return false;
    var left=Math.max(0,Math.ceil((round.deadline-Date.now())/1000));
    $('clock').textContent=left+' s';
    if (left) return false;
    finishRescue(true);
    return true;
  }
  function finishRescue(timeout) {
    clearInterval(ticker);
    round.phase='done';
    round.timeout=timeout;
    showChallenge();
  }
  function drawScore() {
    var canvas=$('score-card');
    var ctx=canvas.getContext('2d');
    var gradient=ctx.createLinearGradient(0,0,960,480);
    gradient.addColorStop(0,'#123b3a');
    gradient.addColorStop(1,'#11162c');
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,960,480);
    ctx.fillStyle='#83f9cc';
    ctx.font='bold 26px monospace';
    ctx.fillText('BOTSWITCHBOARD  /  '+t('score'),56,76,850);
    ctx.fillStyle='#fff';
    ctx.font='bold 66px sans-serif';
    ctx.fillText(t(round.deadline?'challenge':'practice'),56,176,845);
    ctx.font='bold 124px monospace';
    ctx.fillText(round.score+'/3',56,332);
    for(var i=0;i<3;i++){
      var x=465+i*142;
      ctx.fillStyle=i<round.score?'#83f9cc':'#41536a';
      ctx.fillRect(x,247,112,84);
      ctx.fillRect(x+48,227,16,22);
      ctx.fillStyle='#101d2e';
      ctx.fillRect(x+24,277,16,22);
      ctx.fillRect(x+72,277,16,22);
    }
    ctx.font='24px monospace';
    ctx.fillStyle='#c8d7ec';
    ctx.fillText('jerry1022.github.io/botswitchboard/#challenge',56,422);
    $('save-card').href=canvas.toDataURL('image/png');
  }

  function showChallenge() {
    var choices=$('choices');
    var question=$('case');
    var id=round.order && round.order[round.index];
    var actions=['assist','transfer','hold'];
    function button(key,fn) {
      var b=document.createElement('button');
      b.type='button';
      b.textContent=t(key);
      b.addEventListener('click',fn);
      choices.appendChild(b);
    }
    choices.replaceChildren();
    $('score-links').hidden=round.phase!=='done';
    $('clock').textContent='';
    if (round.phase==='ready' || round.phase==='done') {
      question.textContent=t('guide');
      if (round.phase==='done') {
        drawScore();
        var score=t('score')+' · '+round.score+'/3 · '+t(round.deadline?'challenge':'practice');
        question.textContent=(round.timeout?t('timeout')+' · ':'')+score;
        if (round.feedback) question.textContent+=' — '+t('why'+id);
        var text=encodeURIComponent('BotSwitchboard · '+score+'\nhttps://jerry1022.github.io/botswitchboard/?lang='+state.lang+'#challenge');
        $('score-x').href='https://twitter.com/intent/tweet?text='+text;
        $('score-threads').href='https://www.threads.com/intent/post?text='+text;
      }
      button(round.phase==='ready'?'startRescue':'restart',function(){begin(true);});
      button('practice',function(){begin(false);});
      return;
    }
    if (tickRescue()) return;
    if (round.phase==='feedback') {
      question.textContent=(round.correct?'✓ ':'✗ ')+t('why'+id);
      button('nextCase',function(){
        if (tickRescue()) return;
        round.index++;
        round.phase='question';
        showChallenge();
      });
      return;
    }
    question.textContent=(round.index+1)+'/3 · '+t('case'+id);
    actions.forEach(function(key,index){
      button(key,function(){
        if (round.phase!=='question' || tickRescue()) return;
        round.correct=index===id;
        if (round.correct) round.score++;
        if (round.index===2) {
          round.feedback=true;
          finishRescue(false);
        } else {
          round.phase='feedback';
          showChallenge();
        }
      });
    });
  }

  // Pin to a published build. The site can be deployed before a new tag is ready.
  var release = '0.33.0';
  var packages = {
    mac: [['Apple Silicon', 'arm64.dmg'], ['Intel', 'x64.dmg']],
    win: [['Windows x64', 'win-x64.exe']],
    linux: [['AppImage', 'linux-x86_64.AppImage'], ['Debian / Ubuntu', 'linux-amd64.deb']]
  };

  function setupDevice() {
    var ua = navigator.userAgent;
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'phone';
    if (/Macintosh/.test(ua)) return 'mac';
    if (/Windows/.test(ua)) return 'win';
    if (/Linux/.test(ua)) return 'linux';
    return 'phone';
  }

  function refreshSetup() {
    var device = $('device').value;
    var mobile = device === 'phone';
    $('mobile-path').hidden = !mobile;
    $('desktop-path').hidden = mobile;
    $('mac-help').hidden = device !== 'mac';
    $('remote-guide').href = 'https://github.com/jerry1022/botswitchboard/blob/main/docs/' +
      (state.lang.startsWith('zh') ? 'remote.zh-TW.md' : 'studio.md#remote--09');
    $('setup-status').textContent = '';
    $('installers').replaceChildren();
    if (mobile) return;
    var base = 'https://github.com/jerry1022/botswitchboard/releases/download/v' + release + '/';
    packages[device].forEach(function (pkg) {
      var link = document.createElement('a');
      link.href = base + 'BotSwitchboard-' + release + '-' + pkg[1];
      link.textContent = t('download') + ' · ' + pkg[0] + ' · v' + release;
      $('installers').append(link);
    });
    var checksums = document.createElement('a');
    checksums.href = base + 'SHA256SUMS.txt';
    checksums.textContent = 'SHA256SUMS.txt';
    $('installers').append(checksums);
  }

  function openSetup() {
    if (location.hash !== '#setup') return;
    $('setup').open = true;
    $('setup').scrollIntoView();
  }

  function applyI18n() {
    $('play-match').href='./match.html?lang='+state.lang;
    refreshSetup();
    showChallenge();
    document.documentElement.lang = state.lang === 'zh-TW' ? 'zh-Hant' : state.lang;
    document.title = 'BotSwitchboard — ' + t('tagline');
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i += 1) {
      nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    }
    var labeled = document.querySelectorAll('[data-i18n-aria]');
    for (var j = 0; j < labeled.length; j += 1) {
      labeled[j].setAttribute('aria-label', t(labeled[j].getAttribute('data-i18n-aria')));
    }
    document.querySelectorAll('[data-lang]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.lang === state.lang));
    });
    $('lang-switch').setAttribute('aria-label', t('language'));
    $('kill-switch').textContent = state.paused ? t('resumeWakes') : t('pauseWakes');
    render();
  }

  function setLang(lang) {
    state.lang = Object.hasOwn(DEMO_I18N, lang) ? lang : 'en';
    persistLang(state.lang);
    applyI18n();
  }

  function pushLog(kind, key, vars) {
    state.log.push({ kind: kind, key: key, vars: vars || null, at: state.nowMs });
    if (state.log.length > LOG_CAP) state.log.splice(0, state.log.length - LOG_CAP);
  }

  function nextId(prefix) {
    state.seq += 1;
    return prefix + '_' + state.seq;
  }

  function hourAgo() {
    return state.nowMs - 60 * 60 * 1000;
  }

  function sentSince(botId) {
    var count = 0;
    var since = hourAgo();
    for (var i = 0; i < state.wakes.length; i += 1) {
      var wake = state.wakes[i];
      if (wake.status !== 'sent') continue;
      if (wake.at < since) continue;
      if (botId && wake.botId !== botId) continue;
      count += 1;
    }
    return count;
  }

  function latestSent(botId) {
    for (var i = state.wakes.length - 1; i >= 0; i -= 1) {
      if (state.wakes[i].botId === botId && state.wakes[i].status === 'sent') return state.wakes[i];
    }
    return null;
  }

  function findDuplicate(botId, eventId) {
    var since = state.nowMs - DEDUPE_MS;
    for (var i = state.wakes.length - 1; i >= 0; i -= 1) {
      var wake = state.wakes[i];
      if (wake.botId === botId && wake.eventId === eventId && wake.at >= since) return wake;
    }
    return null;
  }

  function recordWake(botId, eventId, hopCount, status, detail) {
    var wake = {
      id: nextId('wake'),
      botId: botId,
      eventId: eventId,
      reason: 'mention',
      status: status,
      hopCount: hopCount,
      detail: detail,
      createdAt: new Date(state.nowMs).toISOString(),
      at: state.nowMs,
    };
    state.wakes.push(wake);
    return wake;
  }

  function postBoard(authorId, bodyKey, hopCount, bodyVars) {
    var message = {
      id: nextId('msg'),
      authorId: authorId,
      bodyKey: bodyKey,
      bodyVars: bodyVars || null,
      hopCount: hopCount,
      at: state.nowMs,
    };
    state.messages.push(message);
    pushLog('ok', 'logPost', { author: botById(authorId).name });
    return message;
  }

  function attemptWake(targetId, eventId, hopCount) {
    var target = botById(targetId);
    if (state.paused) {
      recordWake(targetId, eventId, hopCount, 'skipped_paused', { reason: 'global_pause' });
      state.fuseBotId = targetId;
      pushLog('paused', 'logPause', { target: target.name });
      return { type: 'block', status: 'skipped_paused' };
    }
    var duplicate = findDuplicate(targetId, eventId);
    var last = latestSent(targetId);
    var decision = decideWake({
      hopCount: hopCount,
      nowMs: state.nowMs,
      maxHops: state.maxHops,
      cooldownSeconds: state.cooldownSeconds,
      maxWakesPerHour: state.maxWakesPerHour,
      duplicate: duplicate,
      lastSentAtMs: last ? last.at : null,
      sentLastHourBot: sentSince(targetId),
      sentLastHourGlobal: sentSince(null),
    });
    if (decision.type === 'duplicate') {
      pushLog('ok', 'logWake', { target: target.name, statusKey: 'status_duplicate', hop: hopCount });
      return decision;
    }
    if (decision.type === 'block') {
      recordWake(targetId, eventId, hopCount, decision.status, decision.detail);
      state.fuseBotId = targetId;
      pushLog('blocked', 'logWake', { target: target.name, statusKey: 'status_' + decision.status, hop: hopCount });
      pushLog('blocked', 'logTrip', { status: decision.status });
      return decision;
    }
    recordWake(targetId, eventId, hopCount, 'sent', { delivery: 'sim' });
    state.fuseBotId = null;
    pushLog('ok', 'logWake', { target: target.name, statusKey: 'status_sent', hop: hopCount });
    return decision;
  }

  function mention(fromId, toId, bodyKey, hopCount, bodyVars) {
    var message = postBoard(fromId, bodyKey, hopCount, bodyVars);
    state.envelope = envelopeFor(fromId, toId);
    return attemptWake(toId, 'mention:' + message.id, hopCount);
  }

  function envelopeFor(fromId, toId) {
    var desks = { 'claude-code': [70, 90], codex: [160, 90], gemini: [70, 160], 'grok-bot': [160, 160] };
    var from = desks[fromId] || desks['claude-code'];
    var to = desks[toId] || desks.codex;
    return { fromX: from[0], fromY: from[1], toX: to[0], toY: to[1], fromId: fromId, toId: toId };
  }

  function seed() {
    state.nowMs = Date.parse('2026-12-21T02:00:00.000Z');
    state.hopCount = 0;
    state.seq = 0;
    state.messages = [];
    state.wakes = [];
    state.log = [];
    state.approval = null;
    state.fuseBotId = null;
    state.envelope = null;
    state.paused = false;
    state.busy = false;
    state.tasks = [
      { id: 'task_review', titleKey: 'taskReview', status: 'in_progress', assignee: 'Codex' },
      { id: 'task_docs', titleKey: 'taskDocs', status: 'open', assignee: 'Gemini CLI' },
    ];
    postBoard('claude-code', 'postClaude', 1);
    postBoard('codex', 'postCodex', 2);
    postBoard('gemini', 'postGemini', 3);
    postBoard('grok-bot', 'postGrok', 3);
  }

  function renderList(root, items, emptyKey, paint) {
    while (root.firstChild) root.removeChild(root.firstChild);
    if (!items.length) {
      var empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = t(emptyKey);
      root.appendChild(empty);
      return;
    }
    for (var i = 0; i < items.length; i += 1) root.appendChild(paint(items[i]));
  }

  function render() {
    updateLinks();
    $('max-hops-out').textContent = String(state.maxHops);
    $('cooldown-out').textContent = String(state.cooldownSeconds);
    $('budget-out').textContent = String(state.maxWakesPerHour);
    $('kill-switch').classList.toggle('paused', state.paused);
    $('kill-switch').textContent = state.paused ? t('resumeWakes') : t('pauseWakes');

    var badge = $('breaker-badge');
    badge.className = 'badge idle';
    badge.textContent = t('breakerIdle');
    if (state.paused) {
      badge.className = 'badge holding';
      badge.textContent = t('breakerPaused');
    } else if (state.fuseBotId) {
      var last = state.wakes[state.wakes.length - 1];
      if (last && last.status === 'blocked_budget') {
        badge.className = 'badge capped';
        badge.textContent = t('breakerCapped');
      } else {
        badge.className = 'badge holding';
        badge.textContent = t('breakerHolding');
      }
    }

    renderList($('board'), state.messages, 'emptyBoard', function (message) {
      var item = document.createElement('li');
      var meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = botById(message.authorId).name + ' · ' + t('hop', { n: message.hopCount });
      var body = document.createElement('div');
      body.textContent = t(message.bodyKey, message.bodyVars);
      item.appendChild(meta);
      item.appendChild(body);
      return item;
    });

    renderList($('tasks'), state.tasks, 'emptyTasks', function (task) {
      var item = document.createElement('li');
      item.textContent = t(task.titleKey) + ' · ' + task.assignee;
      return item;
    });

    var slot = $('approval-slot');
    while (slot.firstChild) slot.removeChild(slot.firstChild);
    if (!state.approval) {
      var none = document.createElement('p');
      none.className = 'empty';
      none.textContent = t('emptyApprovals');
      slot.appendChild(none);
    } else {
      var card = document.createElement('div');
      card.className = 'approval-card';
      var summary = document.createElement('p');
      summary.textContent = t('approvalSummary');
      var status = document.createElement('p');
      status.className = 'meta';
      status.textContent = t(state.approval.status);
      card.appendChild(summary);
      card.appendChild(status);
      if (state.approval.status === 'pending') {
        var actions = document.createElement('div');
        actions.className = 'approval-actions';
        var approve = document.createElement('button');
        approve.type = 'button';
        approve.className = 'approve';
        approve.textContent = t('approve');
        approve.addEventListener('click', function () { decideApproval('approved'); });
        var reject = document.createElement('button');
        reject.type = 'button';
        reject.className = 'reject';
        reject.textContent = t('reject');
        reject.addEventListener('click', function () { decideApproval('rejected'); });
        actions.appendChild(approve);
        actions.appendChild(reject);
        card.appendChild(actions);
      }
      slot.appendChild(card);
    }

    renderList($('event-log'), state.log, 'emptyLog', function (entry) {
      var item = document.createElement('li');
      item.className = entry.kind;
      var vars = entry.vars ? Object.assign({}, entry.vars) : null;
      if (vars && vars.statusKey) vars.status = t(vars.statusKey);
      if (vars && vars.hop !== undefined) vars.hop = t('hop', { n: vars.hop });
      item.textContent = t(entry.key, vars);
      return item;
    });
    $('event-log').scrollTop = $('event-log').scrollHeight;

    drawOffice();
    drawOffice3D();
  }

  function drawOffice3D() {
    if (!window.BotOffice3D) return;
    var waiting = state.approval && state.approval.status === 'pending';
    window.BotOffice3D.sync({
      office: {
        now: new Date(state.nowMs).toISOString(),
        demo: true,
        killSwitchPaused: state.paused,
        pendingApprovals: waiting ? 1 : 0,
        channels: ['general'],
        signals: state.envelope
          ? [{
              id: 'demo-envelope',
              kind: 'message',
              fromId: state.envelope.fromId || 'claude-code',
              toId: state.envelope.toId || null,
              target: state.envelope.toId ? 'bot' : 'board',
              createdAt: new Date(state.nowMs).toISOString(),
              label: 'demo',
              alert: false,
            }]
          : [],
        bots: BOTS.map(function (bot, seat) {
          var paused = state.paused;
          var waitingBot = waiting && bot.id === 'codex';
          var fuse = state.fuseBotId === bot.id;
          return {
            id: bot.id,
            name: bot.name,
            vendor: bot.vendor,
            seat: seat,
            paused: paused,
            botPaused: false,
            pausedReason: paused ? t('breakerPaused') : null,
            waitingApproval: waitingBot,
            pendingApprovals: waitingBot ? 1 : 0,
            status: paused ? 'paused' : waitingBot ? 'waiting' : fuse ? 'idle' : 'working',
            lastSeenAt: new Date(state.nowMs).toISOString(),
            activity: fuse ? 'idle' : 'working',
            taskTitle: null,
            channels: ['general'],
            posts: [],
          };
        }),
      },
      lang: state.lang,
      t: t,
      active: true,
    });
  }

  function drawOffice() {
    var canvas = $('office');
    DemoOffice.draw(canvas, {
      boardLabel: t('board'),
      reduced: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      tick: state.tick,
      envelope: state.envelope,
      bots: BOTS.map(function (bot) {
        return { name: bot.name, vendor: bot.vendor, fuse: state.fuseBotId === bot.id };
      }),
    });
  }

  function decideApproval(status) {
    if (!state.approval || state.approval.status !== 'pending') return;
    state.approval.status = status;
    pushLog(status === 'approved' ? 'ok' : 'blocked', status === 'approved' ? 'logApproved' : 'logRejected');
    render();
  }

  function readControls() {
    state.maxHops = Number($('max-hops').value);
    state.cooldownSeconds = Number($('cooldown').value);
    state.maxWakesPerHour = Number($('budget').value);
  }

  function wait(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms);
    });
  }

  async function runPingPong() {
    if (state.busy) return;
    state.busy = true;
    var from = 'claude-code';
    var to = 'codex';
    var hop = 1;
    try {
      while (hop <= state.maxHops + 2) {
        state.hopCount = hop;
        var decision = mention(from, to, 'postPing', hop, { target: botById(to).id, n: hop });
        render();
        if (decision.type !== 'allow') break;
        hop += 1;
        var advance = state.cooldownSeconds + 1;
        state.nowMs += advance * 1000;
        pushLog('ok', 'logClock', { n: advance });
        var swap = from;
        from = to;
        to = swap;
        await wait(650);
      }
    } finally {
      state.busy = false;
      render();
    }
  }

  async function fillBudget() {
    if (state.busy) return;
    state.busy = true;
    pushLog('ok', 'logBudget', { budget: state.maxWakesPerHour });
    try {
      for (var i = 0; i < state.maxWakesPerHour + 1; i += 1) {
        state.nowMs += (state.cooldownSeconds + 1) * 1000;
        var decision = mention('gemini', 'grok-bot', 'postPing', 1, { target: 'grok-bot', n: 1 });
        render();
        if (decision.type !== 'allow') break;
        await wait(180);
      }
    } finally {
      state.busy = false;
      render();
    }
  }

  function bind() {
    Object.keys(scenarios).forEach(function (name) {
      $(scenarios[name]).addEventListener('click', function () { scene = name; });
    });
    document.querySelectorAll('[data-lang]').forEach(function (button) {
      button.addEventListener('click', function () { setLang(button.dataset.lang); });
    });
    $('max-hops').addEventListener('input', function () { readControls(); render(); });
    $('cooldown').addEventListener('input', function () { readControls(); render(); });
    $('budget').addEventListener('input', function () { readControls(); render(); });
    $('mention-codex').addEventListener('click', function () {
      if (state.busy) return;
      state.hopCount = 1;
      mention('claude-code', 'codex', 'postClaude', 1);
      render();
    });
    $('ping-pong').addEventListener('click', function () { runPingPong(); });
    $('budget-burst').addEventListener('click', function () { fillBudget(); });
    $('kill-switch').addEventListener('click', function () {
      state.paused = !state.paused;
      pushLog(state.paused ? 'paused' : 'ok', state.paused ? 'logKillOn' : 'logResume');
      if (!state.paused) state.fuseBotId = null;
      render();
    });
    $('ask-approval').addEventListener('click', function () {
      state.approval = { id: nextId('apr'), status: 'pending' };
      pushLog('ok', 'logApprovalAsk');
      pushLog('blocked', 'logApprovalWait');
      render();
    });
    $('reset').addEventListener('click', function () {
      scene = null;
      readControls();
      seed();
      pushLog('ok', 'logReset');
      applyI18n();
    });
  }

  function loop() {
    state.tick += 1;
    drawOffice();
    drawOffice3D();
    window.requestAnimationFrame(loop);
  }

  $('device').value = setupDevice();
  $('device').addEventListener('change', refreshSetup);
  $('copy-setup').addEventListener('click', async function () {
    var url = 'https://jerry1022.github.io/botswitchboard/?lang=' + state.lang + '#setup';
    try {
      await navigator.clipboard.writeText(url);
      $('setup-status').textContent = t('copiedSetup');
    } catch {
      $('setup-status').textContent = url;
    }
  });
  window.addEventListener('hashchange', openSetup);
  document.querySelector('a[href="#setup"]').addEventListener('click', function () { $('setup').open = true; });
  state.lang = detectLang();
  ['max-hops', 'cooldown', 'budget'].forEach(function (id) {
    var input = $(id);
    var value = Number(params.get(id));
    if (params.get(id) && Number.isInteger(value) && value >= +input.min && value <= +input.max) input.value = value;
  });
  readControls();
  seed();
  bind();
  applyI18n();
  if (scene) $(scenarios[scene]).click();
  openSetup();
  if (!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    window.requestAnimationFrame(loop);
  }
})();
