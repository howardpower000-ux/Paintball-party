// Paintball Party — 효과음 (소리 파일 없이 브라우저가 직접 만들어 냄)
// 폰(play.html)과 메인 화면(host.html)이 같이 씀. window.SFX 로 사용.
(function () {
  'use strict';
  var ctx = null, master = null, noiseBuf = null;
  var muted = false;
  try { muted = localStorage.getItem('pp_mute') === '1'; } catch (e) {}

  function init() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      // 아이폰: 무음 스위치가 켜져 있어도 소리가 나도록 (지원하는 iOS에서만)
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch (e) {}
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    var comp = ctx.createDynamicsCompressor(); // 소리가 겹쳐도 찢어지지 않게
    master.connect(comp);
    comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  // 사용자가 화면을 누를 때 불러야 소리가 켜짐 (브라우저 정책)
  function unlock() {
    if (!init()) return;
    if (ctx.state !== 'running') ctx.resume();
    if (window.BGM) { BGM.mute(muted); BGM.start(ctx); } // 배경음악(bgm.js)이 있는 화면이면 같이 켬. 폰(play.html)에는 없음
    if (ctx.state === 'running') return; // 이미 켜져 있으면 할 일 없음 (화면을 누를 때마다 불림)
    var b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);
  }

  function ready() { return ctx && ctx.state === 'running' && !muted; }

  // 출력 경로: 볼륨 + 좌우
  function out(vol, pan) {
    var g = ctx.createGain();
    g.gain.value = vol == null ? 1 : vol;
    if (pan && ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(master);
    } else g.connect(master);
    return g;
  }

  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }

  function tone(dst, type, f0, f1, t, a, peak, dec) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
    env(g, t, a, peak, dec);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + a + dec + 0.05);
  }

  function noise(dst, ftype, f0, f1, q, t, a, peak, dec) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    s.loop = true;
    f.type = ftype; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
    env(g, t, a, peak, dec);
    s.connect(f); f.connect(g); g.connect(dst);
    s.start(t, Math.random() * 0.5); s.stop(t + a + dec + 0.05);
  }

  var S = {
    // 페인트볼 발사: 짧은 '퐁'
    shot: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'bandpass', 1800, 700, 1.2, t, 0.002, 0.7, 0.07);
      tone(o, 'sine', 210, 90, t, 0.002, 0.6, 0.09);
    },
    // 머신건: 아주 짧고 건조한 '탁'
    mg: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'bandpass', 2400, 1200, 1.5, t, 0.001, 0.7, 0.035);
      tone(o, 'square', 150, 80, t, 0.001, 0.35, 0.04);
    },
    // 저격총: 날카로운 '탕' + 울림
    snipe: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'highpass', 2500, 900, 0.7, t, 0.001, 0.9, 0.12);
      tone(o, 'sine', 140, 45, t, 0.002, 0.9, 0.35);
      noise(o, 'lowpass', 900, 200, 0.7, t + 0.05, 0.02, 0.25, 0.5);
    },
    // 물감이 벽에 철퍽
    splat: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'lowpass', 1400, 300, 1, t, 0.003, 0.5, 0.09);
    },
    // 내가 맞혔을 때 '틱'
    hit: function () {
      var t = ctx.currentTime, o = out(0.55);
      tone(o, 'square', 1900, 1700, t, 0.001, 0.25, 0.04);
    },
    // 헤드샷: 높은 '띵'
    headshot: function () {
      var t = ctx.currentTime, o = out(0.6);
      tone(o, 'sine', 1500, 1500, t, 0.002, 0.5, 0.12);
      tone(o, 'sine', 2600, 2600, t + 0.05, 0.002, 0.45, 0.25);
    },
    // 내가 맞았을 때
    hurt: function () {
      var t = ctx.currentTime, o = out(0.8);
      tone(o, 'sine', 160, 60, t, 0.003, 0.9, 0.18);
      noise(o, 'lowpass', 900, 200, 1, t, 0.003, 0.5, 0.12);
    },
    // 내가 탈락
    death: function () {
      var t = ctx.currentTime, o = out(0.7);
      tone(o, 'sawtooth', 420, 70, t, 0.01, 0.35, 0.7);
      tone(o, 'sine', 120, 40, t, 0.005, 0.7, 0.5);
    },
    // 내가 처치
    kill: function () {
      var t = ctx.currentTime, o = out(0.55);
      [660, 880, 1320].forEach(function (f, i) { tone(o, 'triangle', f, f, t + i * 0.07, 0.005, 0.5, 0.16); });
    },
    rpg: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'bandpass', 300, 2600, 1.5, t, 0.03, 0.8, 0.45);
      tone(o, 'sine', 90, 50, t, 0.005, 0.7, 0.2);
    },
    boom: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'lowpass', 2200, 120, 0.8, t, 0.005, 1, 0.9);
      tone(o, 'sine', 75, 30, t, 0.005, 1, 0.8);
    },
    pickup: function () {
      var t = ctx.currentTime, o = out(0.5);
      tone(o, 'triangle', 880, 880, t, 0.005, 0.5, 0.1);
      tone(o, 'triangle', 1320, 1320, t + 0.08, 0.005, 0.5, 0.18);
    },
    shield: function () {
      var t = ctx.currentTime, o = out(0.5);
      [523, 784, 1046, 1568].forEach(function (f, i) { tone(o, 'sine', f, f, t + i * 0.05, 0.01, 0.35, 0.3); });
    },
    invis: function () {
      var t = ctx.currentTime, o = out(0.5);
      tone(o, 'sine', 1400, 300, t, 0.02, 0.4, 0.5);
      noise(o, 'bandpass', 3000, 600, 3, t, 0.02, 0.3, 0.5);
    },
    fall: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol == null ? 0.8 : vol, pan);
      noise(o, 'bandpass', 900, 400, 0.8, t, 0.01, 0.9, 0.6);
      noise(o, 'highpass', 3000, 1500, 0.5, t + 0.05, 0.02, 0.3, 0.4);
    },
    // 근처 사람 발소리 (방향 있음)
    step: function (vol, pan) {
      var t = ctx.currentTime, o = out(vol, pan);
      noise(o, 'lowpass', 500, 200, 1, t, 0.002, 0.6, 0.06);
    },
    heart: function () {
      var t = ctx.currentTime, o = out(0.6);
      tone(o, 'sine', 70, 50, t, 0.005, 0.9, 0.12);
      tone(o, 'sine', 65, 45, t + 0.18, 0.005, 0.7, 0.12);
    },
    beep: function (high) {
      var t = ctx.currentTime, o = out(0.5), f = high ? 1320 : 880;
      tone(o, 'square', f, f, t, 0.005, 0.25, high ? 0.4 : 0.12);
    },
    // 게임 시작
    start: function () {
      var t = ctx.currentTime, o = out(0.55);
      [523, 659, 784].forEach(function (f, i) { tone(o, 'square', f, f, t + i * 0.09, 0.005, 0.22, 0.12); });
      tone(o, 'square', 1046, 1046, t + 0.3, 0.005, 0.25, 0.45);
    },
    // 거점 점령 알림
    capture: function () {
      var t = ctx.currentTime, o = out(0.45);
      tone(o, 'triangle', 784, 784, t, 0.005, 0.5, 0.15);
      tone(o, 'triangle', 1175, 1175, t + 0.13, 0.005, 0.5, 0.3);
    },
    // RPG 등장: 경보음
    alarm: function () {
      var t = ctx.currentTime, o = out(0.45);
      for (var i = 0; i < 3; i++) { tone(o, 'sawtooth', 600, 900, t + i * 0.28, 0.02, 0.25, 0.22); }
    },
    // 결과 화면 팡파르
    fanfare: function () {
      var t = ctx.currentTime, o = out(0.5);
      [[523, 0], [659, 0.14], [784, 0.28], [1046, 0.44]].forEach(function (n) { tone(o, 'square', n[0], n[0], t + n[1], 0.01, 0.25, 0.14); });
      [523, 659, 784, 1046].forEach(function (f) { tone(o, 'triangle', f, f, t + 0.62, 0.02, 0.22, 1.2); });
    }
  };

  var DUCK = { start: [0.6, 0.6], fanfare: [0.85, 1.6], alarm: [0.5, 0.8], capture: [0.4, 0.4] }; // 이 소리가 날 때 배경음악을 얼마나, 몇 초 줄일지
  var lastAt = {}, GAP = { mg: 0.045, shot: 0.04, splat: 0.07, step: 0.09, snipe: 0.05, rpg: 0.05 }; // 같은 소리 사이 최소 간격(초)

  window.SFX = {
    unlock: unlock,
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem('pp_mute', muted ? '1' : '0'); } catch (e) {}
      if (master) master.gain.value = muted ? 0 : 0.8;
      if (window.BGM) BGM.mute(muted);
    },
    play: function (name, vol, pan) {
      if (!ready() || !S[name]) return;
      // 다른 사람이 낸 소리(방향이 있는 소리)는 같은 종류가 너무 촘촘하면 건너뜀.
      // 여러 명이 머신건을 쏘면 초당 수십 개의 소리를 만들어 느린 폰이 버벅였음. 내가 낸 소리는 언제나 남.
      var gap = GAP[name];
      if (gap) {
        var now = ctx.currentTime;
        if (pan !== undefined && now - (lastAt[name] || -1) < gap) return;
        lastAt[name] = now;
      }
      if (DUCK[name] && window.BGM) BGM.duck(DUCK[name][0], DUCK[name][1], 0.8);
      try { S[name](vol, pan); } catch (e) {}
    }
  };
})();
