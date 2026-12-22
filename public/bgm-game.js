// 페인트볼: 게임 상태를 보고 어떤 곡을 얼마나 긴장되게 틀지 정함. 큰 화면(host.html)과 웹 혼자 연습(practice.js)이 같이 씀.
//   BgmGame.update(snap, w, board)  1초에 몇 번씩 부르면 됨. 바뀐 게 없으면 아무 일도 안 함
//     snap: 서버의 마지막 'state' 소식 · w: 마지막 'w'(움직임) 소식, 없으면 null · board: 결과판이 지금 화면에 떠 있나
//   곡: 대기실 · 훈련장 lobby / 경기 play · play2 번갈아 / 배틀로얄 royale / 결과 result (악보는 bgm-songs.js)
(function () {
  'use strict';
  var song = Math.random() < 0.5 ? 'play' : 'play2', last = '';
  var clamp = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };
  var other = function () { return song === 'play' ? 'play2' : 'play'; };

  // 긴장도 0~1. 0.45~0.7에서 악기가 하나씩 더해지고, 0.5부터 조금씩 빨라짐
  function heatOf(snap, w) {
    var h = 0.4, r, sec;
    if (snap.mode === 'train') return 0.3;
    if (!w) return snap.mode === 'br' ? 0.15 : h;
    if (snap.mode === 'br') { // 사람이 줄수록. 셋 남으면 0.8, 둘이면 끝까지
      if (!w.al) return 0.15;
      return w.al <= 2 ? 1 : Math.max(w.al <= 3 ? 0.8 : 0, 0.15 + 0.65 * clamp(1 - (w.al - 1) / Math.max(1, snap.players.length - 1)));
    }
    var sc = snap.mode === 'team' ? w.ts : snap.mode === 'ctf' ? w.cs : null, goal = snap.mode === 'team' ? snap.target : snap.ctf && snap.ctf.target;
    if (sc && goal > 0) { // 목표 점수에 가까울수록. 거의 다 왔거나 한 점 남으면 0.88
      r = Math.max(sc[0], sc[1]) / goal;
      h = Math.max(0.4 + 0.3 * clamp(r), r >= 0.8 || (snap.mode === 'ctf' && Math.max(sc[0], sc[1]) >= goal - 1 && goal > 1) ? 0.88 : 0);
    }
    if (w.cf && (w.cf[0][0] === 1 || w.cf[1][0] === 1)) h = Math.max(h, 0.7); // 누가 깃발을 들고 뛰는 중
    if (typeof w.left === 'number') {
      if (w.left < 0) return 1; // 연장전
      sec = snap.mode === 'ctf' ? snap.ctf && snap.ctf.sec : snap.roundSec;
      if (sec > 0) h = Math.max(h, 0.4 + 0.25 * clamp(1 - w.left / sec));
      if (w.left <= 30) h = Math.max(h, w.left <= 15 ? 1 : 0.88); // 마지막 30초
    }
    return h;
  }

  window.BgmGame = {
    update: function (snap, w, board) {
      if (!window.BGM || !snap) return;
      var now = snap.phase === 'result' && !board ? 'game' : snap.phase, fresh = now !== last; // 결과판이 뜨기 전(마지막 장면을 보여 주는 동안)에는 경기 곡 그대로
      if (fresh) {
        if (now === 'game') song = other();
        else if (now === 'lobby') BGM.load(other());                   // 다음 판 곡을 미리
        else if (now === 'result') BGM.load(snap.mode === 'br' ? 'royale' : other());
        last = now;
      }
      if (now === 'game') { BGM.scene(snap.mode === 'train' ? 'lobby' : snap.mode === 'br' ? 'royale' : song, { fade: 0.25 }); BGM.heat(heatOf(snap, fresh ? null : w)); }
      else if (now === 'result') { BGM.scene('result', { fade: 0.3, wait: 1.7 }); BGM.heat(0.5); } // 팡파르가 끝난 뒤에
      else { if (snap.mode === 'br') BGM.load('royale'); BGM.scene('lobby', { fade: 0.6 }); BGM.heat(0.3); }
    },
    heatOf: heatOf
  };
})();
