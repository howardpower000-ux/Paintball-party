#!/bin/bash
# 깃발 뺏기 작전을 오래 배우기: 학습을 돌리면서, 15분마다 지금 모습을 '예전의 나'로 상대에 섞고, 한 시간마다 실력을 재서 일지에 적음
#   tools/ai/flagnight.sh 작업폴더 몇시간 [보관폴더] [flagtrain.py에 더 줄 것 …]
# 작업폴더/past = 지난 나들(상대) · 일지.txt = 한 시간마다 잰 것 · run/ema.npz = 가장 새것(천천히 따라가는 평균) · stop 파일을 만들면 멈춤
set -u; here=$(cd "$(dirname "$0")" && pwd); D=$1; HOURS=$2; KEEP=${3:-}; shift 3 || shift $#
mkdir -p "$D/past"; cd "$D"; [ -f since ] || date +%s > since; S=$(cat since); U=$(python3 -c "print(int($S + $HOURS * 3600))"); PAST="\"pastDir\":\"$PWD/past\""
( while [ "$(date +%s)" -lt "$U" ] && [ ! -f stop ]; do
    if [ -f run/last.npz ]; then python3 "$here/flagtrain.py" run "$@" --from run/last.npz --opt "{$PAST${OPT:+,$OPT}}" --since "$S" --hours "$HOURS" --seed $RANDOM >> train.log 2>&1; else python3 "$here/flagtrain.py" run "$@" --opt "{$PAST,\"warm\":${WARM:-1500}${OPT:+,$OPT}}" --since "$S" --hours "$HOURS" >> train.log 2>&1; fi; sleep 5
  done ) & T=$!
n=0; while kill -0 $T 2>/dev/null; do
  sleep 60; n=$((n + 1)); [ -f stop ] && pkill -INT -P $T python3
  if [ $((n % 15)) = 0 ] && [ -f run/ema.npz ]; then
    M=$(python3 -c "import numpy as np;print(round(int(np.load('run/ema.npz')['steps'])/1e6,1))"); python3 "$here/export.py" run/ema.npz "past/$M.js" > /dev/null; [ -n "$KEEP" ] && cp run/ema.npz "$KEEP/ema-new.npz" && cp run/last.npz "$KEEP/last-new.npz"
    ls past | sort -n | head -n -16 | shuf -n 1 | while read -r x; do rm -f "past/$x"; done # (17개까지. 옛것 가운데 아무거나 하나씩 뺌)
    if [ $((n % 60)) = 0 ]; then
      cp run/ema.npz "e$M.npz"; [ -n "$KEEP" ] && cp run/ema.npz "$KEEP/e$M.npz"
      { echo "=== ${M}M  $(TZ=Asia/Seoul date '+%m-%d %H:%M')"; GAMES=2 JOBS=2 nice -n 5 node "$here/flagcheck.js" "ai3@past/$M.js" ai3@없음 doom impossible; GAMES=24 JOBS=2 nice -n 5 node "$here/flaghuman.js" "past/$M.js"; } >> 일지.txt 2>&1; [ -n "$KEEP" ] && cp 일지.txt "$KEEP/"
    fi
  fi
done
