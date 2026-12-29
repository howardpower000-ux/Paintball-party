#!/bin/bash
# 약점 찾기 리그: 지금 봇을 이기는 법만 배우는 봇(약점 찾는 봇)을 키움 → 지금 봇이 그 봇을 상대에 더해 더 배움 → 되풀이
#   tools/ai/league.sh 폴더 시작시각(초) 끝낼시각(초) 처음.npz        (멈췄다가 똑같이 다시 켜면 시계를 보고 하던 데부터 이어짐)
#   HUNT=45(0이면 약점 찾기 없이) MAIN=63 (분)   N0=몇 바퀴를 이미 돌았는지 (다시 시작할 때 이름이 이어지게)   LR=3e-4 ENT=0.004 LR1=3e-5 ENT1=0.0006 SURE=3e-4 (지금 봇의 처음 값 · 끝 값)   EXTRA="--T 384 --ema 0.995"(지금 봇의 train.py에 더할 것)   KEEP=저장본을 복사할 폴더   MX=',"guess":0.1'(지금 봇의 학습장 옵션 더하기)   LAY=지금 봇의 train.py --layout   HARGS · HEXTRA=약점 찾는 봇의 배우는 값(잘 다듬어진 봇에서 시작하니 걸음이 크면 처음부터 망가져 아무것도 못 찾음. '예전'이 0.95 밑으로 떨어지면 줄일 것)   OWN=0.5(게임에서와 같은 망설임으로 배움 · 내보낼 때 마지막 층에 곱할 수. env.js의 own)   AFTER=지금 봇의 차례가 끝날 때마다 부를 명령 (저장본 · 이름을 넘겨줌)
#   폴더/main/last.npz 지금 봇 · 폴더/hunt/ 찾은 약점들 · 폴더/past/ 예전 봇들 (있던 것을 미리 넣어 두면 같이 씀) · 폴더/league.txt 기록
cd "$(dirname "$0")/../.." || exit 1
D=$1 START=$2 END=$3 INIT=$4; HL=$((${HUNT:-45} * 60)) CYC=$(((${HUNT:-45} + ${MAIN:-63}) * 60)); mkdir -p "$D"/{main,hunt,past,foe}; NET="--hidden 384,224 --vhidden 384,256 --mb 4096 --gamma 0.994 --lam 0.96"
[ -f "$D/main/last.npz" ] || cp "$INIT" "$D/main/last.npz"
STYLES=(free camp rush); ONE='[1,1],[1,1],[1,1],[1,1],[1,1],[1,1]'
put() { python3 tools/ai/export.py "$1" "$D/.new.js" $OWN > /dev/null && mv "$D/.new.js" "$2"; }
keep() { [ -n "$KEEP" ] && mkdir -p "$KEEP" && cp "$1" "$KEEP/$2"; }
score() { python3 - "$1" "$2" <<'P'
import json, sys
L = [json.loads(l) for l in open(sys.argv[1])][-15:]; T = {}
for r in L:
    for k, v in r['vs'].items(): T.setdefault(k, []).append(v)
print(sys.argv[2], {k: round(sum(v) / len(v), 2) for k, v in T.items() if '약점' in k or '사람' in k or k in ('예전', 'doom', 'beyond')})
P
}
OWN=${OWN:-0.5}; LAY=${LAY:-[[1,1],[1,1],[1,1],[1,1],[1,1],[1,1],[1,2],[1,2],[1,3],[1,3],[2,2],[2,3],[2,3],[2,3],[2,4],[3,2],[3,2],[3,3],[3,1],[4,1],[4,2],[4,0],[5,0],[2,0],[3,0]]}; BAD=0; trap 'kill $T 2>/dev/null; exit' TERM INT
while NOW=$(date +%s); [ "$NOW" -lt "$END" ]; do
  K=$(((NOW - START) / CYC)); C=$((K + ${N0:-0})); R=$(((NOW - START) % CYC)); P0=$((START + K * CYC)); ST=${STYLES[$((C % 3))]}; X=x$((C + 1))-$ST
  XT=${HEXTRA:---T 384 --mb 8192 --ema 0.995}; if [ $R -lt $HL ]; then # 약점 찾기: 상대는 지금 봇 하나. 사람다운 몸가짐 벌은 거의 없애고, 죽는 것을 잡는 것만큼 아프게
    O=$D/$X STOP=$((P0 + HL)); if [ ! -d "$O" ]; then mkdir -p "$O"; cp "$D/main/last.npz" "$O/from.npz"; rm -f "$D"/foe/*.js; put "$O/from.npz" "$D/foe/now$C.js"; echo "$(TZ=Asia/Seoul date +%H:%M) $X 시작" >> "$D/league.txt"; fi
    F=$O/from.npz; [ -f "$O/last.npz" ] && F=$O/last.npz; A='[0,1]'; [ $ST = camp ] && A='[0,0.2]'; [ $ST = rush ] && A='[0.8,1]'
    ARGS=("$O" --from "$F" --since $P0 --until $STOP ${HARGS:---lr 3e-4 --lr1 5e-5 --epochs 4 --ent 0.002 --ent1 0.0005 --sure 0 --warm 8} --layout "[$ONE,$ONE,$ONE,$ONE,$ONE,[1,2],[1,2],[1,2],[1,2]]"
      --opt "{\"lv\":\"hunt\",\"pastDir\":\"$D/foe\",\"team\":0,\"skills\":[0.85,1],\"foeSkill\":[0.85,1],\"aggrs\":$A,\"force\":0.003,\"own\":$OWN,\"W\":{\"die\":1,\"dieCamp\":0,\"sit\":0,\"idle\":0,\"peer\":0,\"scope\":0,\"flip\":0.002,\"flipF\":0,\"halt\":0.003,\"wall\":0.002,\"blind\":0.01,\"miss\":0.01}}")
  else # 지금 봇이 배움: 자기 자신 · 예전 봇 · 기존 봇 · 사람 흉내 + 찾은 약점들
    O=$D/main STOP=$((P0 + CYC)); [ $STOP -gt "$END" ] && STOP=$END
    if [ -f "$D/$X/last.npz" ] && [ ! -f "$D/hunt/$X.js" ]; then put "$([ -f "$D/$X/ema.npz" ] && echo "$D/$X/ema.npz" || echo "$D/$X/last.npz")" "$D/hunt/$X.js"; keep "$D/$X/last.npz" "$X.npz"; score "$D/$X/log.jsonl" "$(TZ=Asia/Seoul date +%H:%M) $X 끝 (예전 = 이긴 봇 하나):" >> "$D/league.txt"; fi
    ARGS=("$O" --from "$O/last.npz" --since "$START" --until "$END" --stop $STOP --lr ${LR:-3e-4} --lr1 ${LR1:-3e-5} --ent ${ENT:-0.004} --ent1 ${ENT1:-0.0006} --sure ${SURE:-3e-4}
      --layout "$LAY"
      --opt "{\"lv\":\"league\",\"pastDir\":\"$D/past\",\"huntDir\":\"$D/hunt\",\"own\":$OWN,\"force\":0.003,\"real\":0.6,\"den\":0.4,\"fast\":0.25,\"direct\":0.5,\"W\":{\"die\":0.8,\"dieCamp\":0.25,\"way\":0.003,\"hunt\":0.002,\"idle\":0.004,\"sit\":0.005},\"team\":0.3,\"bands\":1,\"adapt\":1${MX:-}}"); XT=$EXTRA
  fi
  T0=$(date +%s); python3 -u tools/ai/train.py "${ARGS[@]}" $NET $XT --steps 5e9 --seed $((RANDOM + 1)) >> "$O/out.txt" 2>&1 & T=$!; wait $T; RC=$?; echo "$(date) 끝남 ($RC)" >> "$O/out.txt"
  if [ $RC != 0 ] && [ $(($(date +%s) - T0)) -lt 60 ]; then BAD=$((BAD + 1)); else BAD=0; fi; [ $BAD -ge 3 ] && { echo "켜지자마자 세 번 이어서 꺼짐"; tail -n 5 "$O/out.txt"; exit 1; }
  if [ "$O" = "$D/main" ] && [ $RC = 0 ]; then N=m$((C + 1)); L=$O/last.npz; [ -n "$XT" ] && [ -f "$O/ema.npz" ] && L=$O/ema.npz; cp "$L" "$D/$N.npz"; put "$D/$N.npz" "$D/past/$N.js"; keep "$D/$N.npz" $N.npz; score "$O/log.jsonl" "$(TZ=Asia/Seoul date +%H:%M) $N:" >> "$D/league.txt"; [ -n "$AFTER" ] && $AFTER "$D/$N.npz" $N > /dev/null 2>&1 & fi
  [ -n "$KEEP" ] && cp "$D/league.txt" "$KEEP/"; sleep 2
done
