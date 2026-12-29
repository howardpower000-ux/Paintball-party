// 혼자 연습(웹, GitHub Pages): 게임 서버 없이 이 기기 하나로 봇과 하는 페인트볼.
//  1) 게임 서버(server.js)는 localserver.js 일꾼(Web Worker)이 이 기기 안에서 그대로 돌림
//  2) 폰 화면(play.html)도 그대로 불러와서 씀. 진짜 WebSocket 대신 일꾼과 이어진 LocalSocket을 끼워 넣음
//  3) 닉네임은 처음 한 번만 자동('나')으로 들어가고, 대기실은 '혼자 하기' 칸만 보이게 다듬음
//  → 봇 · 모드 · 맵 · 조작은 server.js · play.html · game.js를 고치면 혼자 연습에도 그대로 들어가요.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var debug = /[?&]debug=1/.test(location.search);

  function fail(text) {
    var box = $('pfail');
    if (!box) {
      box = document.createElement('div'); box.id = 'pfail';
      box.innerHTML = '<b>혼자 연습을 켜지 못했어요</b><p></p><button type="button">다시 열기</button>';
      box.querySelector('button').onclick = function () { location.reload(); };
      document.body.appendChild(box);
    }
    box.querySelector('p').textContent = text;
  }

  // ---------- 1) 이 기기 안의 게임 서버 ----------
  var worker;
  // (시험용: practice.html?debug=1&ROUND_SEC=20 처럼 붙이면 서버 로그를 보고 server.js의 설정값을 바꿔 볼 수 있음)
  try { worker = new Worker('localserver.js' + (debug ? location.search : '')); }
  catch (e) { fail('이 브라우저는 게임 서버를 안에서 돌릴 수 없어요 (' + e.message + ')'); return; }
  var socks = {}, nextId = 1;
  worker.onmessage = function (e) {
    var m = e.data || {}, s = socks[m.id];
    if (m.t === 'fail') return fail('게임 파일을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요. (' + m.msg + ')');
    if (!s) return;
    if (m.t === 'open') { s.readyState = 1; if (s.onopen) s.onopen({ type: 'open' }); }
    else if (m.t === 'msg') { hear(m.data); if (s.onmessage) s.onmessage({ type: 'message', data: m.data }); }
    else if (m.t === 'close') { s.readyState = 3; delete socks[m.id]; if (s.onclose) s.onclose({ type: 'close', code: 1000 }); }
  };
  worker.onerror = function (e) { fail('게임 서버가 멈췄어요. (' + (e.message || '오류') + ')'); };

  // play.html이 쓰는 만큼만 흉내 낸 WebSocket
  function LocalSocket(url) {
    this.url = url; this.id = nextId++; this.readyState = 0; this.bufferedAmount = 0; this.protocol = ''; this.binaryType = 'blob';
    this.onopen = this.onmessage = this.onclose = this.onerror = null;
    socks[this.id] = this;
    worker.postMessage({ t: 'open', id: this.id });
  }
  LocalSocket.CONNECTING = LocalSocket.prototype.CONNECTING = 0;
  LocalSocket.OPEN = LocalSocket.prototype.OPEN = 1;
  LocalSocket.CLOSING = LocalSocket.prototype.CLOSING = 2;
  LocalSocket.CLOSED = LocalSocket.prototype.CLOSED = 3;
  LocalSocket.prototype.send = function (data) {
    if (this.readyState !== 1) return;
    worker.postMessage({ t: 'msg', id: this.id, data: String(data) });
  };
  LocalSocket.prototype.close = function () {
    if (this.readyState >= 2) return;
    var s = this; s.readyState = 3; delete socks[s.id];
    worker.postMessage({ t: 'close', id: s.id });
    setTimeout(function () { if (s.onclose) s.onclose({ type: 'close', code: 1000 }); }, 0);
  };
  LocalSocket.prototype.addEventListener = function (type, fn) { var k = 'on' + type, prev = this[k]; this[k] = function (ev) { if (prev) prev.call(this, ev); fn.call(this, ev); }; };
  window.WebSocket = LocalSocket;

  // ---------- 배경음악 ----------
  // 폰 여러 대가 같이 하는 게임에서는 큰 화면만 음악을 틂(폰마다 틀면 박자가 어긋남). 혼자 연습은 이 기기가 직접 틂.
  // 연주기 bgm.js · 악보 bgm-songs.js · 언제 무슨 곡인지 bgm-game.js. 소리를 켜고 끄는 것은 sfx.js가 같이 함
  var bgmSnap = null, bgmW = null, bgmAt = 0;
  function hear(data) { // 서버 소식 엿듣기: 상태는 늘, 움직임은 0.4초에 한 번만 (느린 폰이 버벅이지 않게)
    if (typeof data !== 'string') return;
    var st = data.lastIndexOf('{"t":"state"', 0) === 0, now = Date.now();
    if (!st && (now - bgmAt < 400 || data.lastIndexOf('{"t":"w"', 0) !== 0)) return;
    try { if (st) bgmSnap = JSON.parse(data); else { bgmW = JSON.parse(data); bgmAt = now; } } catch (e) { return; }
    if (window.BgmGame) BgmGame.update(bgmSnap, bgmW, true);
  }
  function music() { // 게임 화면의 스크립트가 다 켜진 뒤에: 준비 + 대기실에 버튼
    if (!window.BGM) return;
    BGM.setup({ key: 'pp_bgm', trim: 0.8, lite: true, pauseHidden: true, first: ['lobby', 'play', 'play2'] });
    var b = document.createElement('button'); b.type = 'button'; b.className = $('sound').className; b.id = 'music';
    $('sound').parentNode.insertBefore(b, $('sound').nextSibling);
    b.addEventListener('click', function () { if (window.SFX) SFX.unlock(); }); BGM.button(b);
    if (bgmSnap) BgmGame.update(bgmSnap, bgmW, true);
  }
  function addScript(src) { return new Promise(function (ok) { var s = document.createElement('script'); s.src = src; s.onload = s.onerror = ok; document.body.appendChild(s); }); } // 못 받아도 게임은 그대로

  // ---------- 닉네임 자동 참가 ----------
  // play.html에는 허브(런처)가 정해 준 닉네임으로 바로 들어가는 길이 있음 → 그 길을 그대로 씀 (처음이면 '나', 바꾸면 그 이름)
  var nick = ''; try { nick = localStorage.getItem('pp_name') || ''; } catch (e) { /* 저장 못 씀 */ }
  window.HUB = { name: nick || '나', token: null, setName: function () { /* play.html이 직접 저장함 */ } };

  // ---------- 2) 폰 화면(play.html) 불러와 붙이기 ----------
  // GitHub Pages는 받은 파일을 10분쯤 기억해 둠 → 게임 파일을 먼저 '새것인지 확인'하며 받아 두면 아래 불러오기도 새 파일을 씀
  ['game.js', 'gunskins.js', 'avatar.js', 'geocache.js', 'mapdeco.js', 'roofdeco.js', 'sitedeco.js', 'schooldeco.js', 'kmladeco.js', 'kmlakit.js', 'kmlachung.js', 'kmladasan.js', 'kmla-view.webp', 'minjokdeco.js', 'minjok.bin', 'minjok-ground.webp', 'minjok-view.webp', 'sfx.js', 'emblems.js', 'maps.json', 'snipebrain.js', 'snipenet.js', 'snipemap.js', 'flagbrain.js', 'flagnet.js', 'flagfight.js', 'sitebrain.js', 'sitenet.js', 'riflenet.js', 'bgm.js', 'bgm-songs.js', 'bgm-game.js'].forEach(function (f) { fetch(f, { cache: 'no-cache' }).catch(function () {}); });

  function runScript(old) {
    return new Promise(function (resolve, reject) {
      var src = old.getAttribute('src');
      if (src && /(^|\/)hub\.js$/.test(src)) return resolve(); // 허브 연결은 게임 서버에만 있음 (위의 window.HUB로 대신)
      var s = document.createElement('script');
      if (src) { s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error(src)); }; }
      else s.textContent = old.textContent;
      document.body.appendChild(s);
      if (!src) resolve();
    });
  }

  fetch('play.html', { cache: 'no-cache' }).then(function (r) {
    if (!r.ok) throw new Error('play.html ' + r.status);
    return r.text();
  }).then(function (html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var mine = $('practice-style');
    Array.prototype.forEach.call(doc.head.querySelectorAll('style'), function (st) { document.head.insertBefore(document.importNode(st, true), mine); });
    var scripts = Array.prototype.slice.call(doc.body.querySelectorAll('script'));
    scripts.forEach(function (s) { s.parentNode.removeChild(s); });
    var boot = $('pboot'); if (boot) boot.parentNode.removeChild(boot);
    Array.prototype.forEach.call(doc.body.childNodes, function (n) { document.body.appendChild(document.importNode(n, true)); });
    tidy();
    return scripts.reduce(function (p, s) { return p.then(function () { return runScript(s); }); }, Promise.resolve());
  }).then(function () {
    return addScript('bgm.js').then(function () { return addScript('bgm-songs.js'); }).then(function () { return addScript('bgm-game.js'); });
  }).then(function () {
    music();
    $('solo-open').click(); // '혼자 하기' 칸을 처음부터 펼쳐 둠
    document.documentElement.classList.add('practice-on');
  }).catch(function (err) {
    fail('화면 파일을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요. (' + (err && err.message ? err.message : err) + ')');
  });

  // 대기실 다듬기: 혼자 연습에 필요 없는 것(랭크 · 개인 코드 · 스페셜 코드 · 시작 기다림)은 빼고 제목 · 앱 설치 안내를 넣음
  function tidy() {
    var wait = $('scr-wait');
    var dots = wait.querySelector('.dots'); if (dots && dots.parentNode) dots.parentNode.parentNode.removeChild(dots.parentNode);
    var title = document.createElement('div'); title.className = 'ptitle';
    title.innerHTML = '<h1>PAINTBALL<span>PARTY</span></h1><p class="sub">혼자 연습 · 서버 없이 이 기기에서 봇과 해요</p>';
    wait.insertBefore(title, wait.firstChild);
    var note = wait.querySelector('.solo-box .snote');
    if (note) note.textContent = 'ontouchstart' in window ? '왼쪽 스틱 이동 · 오른쪽을 밀어서 시점 · SHOOT 발사' : '화면 클릭 → WASD 이동 · 마우스 시점 · 클릭 발사 · E 투명 물약 · Q 붕대 · F 무기 교체 · Esc 커서 풀기';
    var go = $('solo-go'); if (go) go.textContent = '시작!';
    var app = $('papp-tpl'); if (app) { wait.insertBefore(app.content.cloneNode(true), $('sound')); appCard(); }
  }

  // ---------- 홈 화면에 추가 (앱처럼 쓰기) ----------
  // 안드로이드 · PC 크롬은 '홈 화면에 추가' 버튼으로 바로 설치, 아이폰은 방법 안내. ×로 닫으면 다시 안 보임
  var ask = null, done = false;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); ask = e; appCard(); });
  window.addEventListener('appinstalled', function () { ask = null; done = true; appCard(); });
  function appCard() {
    var box = $('papp'); if (!box) return;
    var HIDE = 'pp-practice-app-hide', how = $('papphow'), btn = $('pinstall');
    var ua = navigator.userAgent || '';
    var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var android = /Android/.test(ua);
    var standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches);
    var off = false; try { off = localStorage.getItem(HIDE) === '1'; } catch (e) { /* 저장 못 씀 */ }
    if (!box.getAttribute('data-bound')) {
      box.setAttribute('data-bound', '1');
      btn.onclick = function () {
        var a = ask; if (!a) return;
        ask = null; // (한 번 띄운 설치 창은 다시 못 띄움)
        try { a.prompt(); } catch (e) { /* 무시 */ }
        Promise.resolve(a.userChoice).then(function (r) { if (r && r.outcome === 'accepted') done = true; appCard(); }, appCard);
      };
      $('pappx').onclick = function () { try { localStorage.setItem(HIDE, '1'); } catch (e) { /* 지금만 닫음 */ } box.hidden = true; };
    }
    if (standalone || off) { box.hidden = true; return; }
    btn.hidden = !ask;
    if (done) how.textContent = '설치됐어요! 이제 홈 화면의 ‘페인트볼’ 아이콘으로 여세요.';
    else if (ask) how.textContent = '';
    else if (ios) how.textContent = '공유 버튼(iOS 26은 주소창 옆 ··· 안) → ‘홈 화면에 추가’. 앱에서는 비밀번호를 한 번 더 넣어요.';
    else if (android) how.textContent = '브라우저 메뉴(⋮) → ‘홈 화면에 추가’ 또는 ‘앱 설치’를 누르세요.';
    else { box.hidden = true; return; } // PC: 설치 버튼이 뜰 때만
    box.hidden = false;
  }

  // 파일을 이 기기에 저장해 두는 일꾼(sw.js): 웹(GitHub Pages)에 올렸을 때만. 내 컴퓨터 · 같은 와이파이에서는 안 씀
  if ('serviceWorker' in navigator && window.isSecureContext && window.PaintGate && !PaintGate.isLocal()) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () { /* 못 하면 그냥 웹으로 */ }); });
  }
})();
