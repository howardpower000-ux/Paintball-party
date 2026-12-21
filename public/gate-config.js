// 페인트볼 파티 접속 비밀번호 설정. 바꾸려면 gate-admin.html에서 새 내용을 만들어 이 파일 내용을 통째로 바꿔요.
// on: true면 잠금, false면 누구나 접속. hash는 비밀번호를 암호화한 값이에요(비밀번호 자체는 여기에 안 적혀요).
// 처음에는 카트 파티 혼자 연습과 같은 비밀번호예요(salt: 'kart-party:'). gate-admin.html로 새로 만들면 salt 없이 페인트볼 것이 돼요.
window.PAINT_GATE = { on: true, hash: '4988312d0aff33ed49300186090fb7d6e690445df358afc1ae680db7c80c804b', salt: 'kart-party:' };
