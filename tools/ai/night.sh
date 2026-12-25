#!/bin/bash
# 밤새 학습: 끝낼 시각까지 train.py를 돌리고, 멈추면 마지막 저장본에서 다시 켬. 5분마다 저장본을 다른 폴더에 복사하고, 한 시간마다 지금 신경망을 '예전' 상대로 끼워 넣음
#   tools/ai/night.sh 학습폴더 복사할폴더 예전폴더 끝낼시각(초, date +%s) 처음.npz [train.py에 줄 것 …]
#   (엉뚱함과 배우는 빠르기는 처음 켠 때부터 끝낼 시각까지 줄어듦. 처음부터 다시 줄이려면 학습폴더/since를 지우기)
cd "$(dirname "$0")/../.." || exit 1
OUT=$1 KEEP=$2 PAST=$3 END=$4 INIT=$5; shift 5; mkdir -p "$OUT" "$KEEP" "$PAST"; [ -f "$OUT/since" ] || date +%s > "$OUT/since"; SINCE=$(cat "$OUT/since")
copy() { [ -f "$OUT/last.npz" ] && cp "$OUT/last.npz" "$KEEP/.tmp.npz" && mv "$KEEP/.tmp.npz" "$KEEP/last.npz"; cp "$OUT/log.jsonl" "$KEEP/log.jsonl" 2>/dev/null; }
side() { local n=0; while [ "$(date +%s)" -lt "$END" ]; do sleep 300; copy; n=$((n + 1)); if [ $((n % 12)) = 0 ] && [ -f "$OUT/last.npz" ]; then python3 tools/ai/export.py "$OUT/last.npz" "$PAST/.new" > /dev/null && mv "$PAST/.new" "$PAST/n$(date +%H%M).js"; cp "$OUT/last.npz" "$KEEP/n$(date +%H%M).npz"; fi; done; }
side & SIDE=$!; trap 'kill $SIDE $T 2>/dev/null; copy; exit' TERM INT
while [ "$(date +%s)" -lt "$END" ]; do
  FROM=$INIT; [ -f "$OUT/last.npz" ] && FROM=$OUT/last.npz
  python3 -u tools/ai/train.py "$OUT" --from "$FROM" --since "$SINCE" --until "$END" --steps 5e9 --seed $((RANDOM + 1)) "$@" >> "$OUT/out.txt" 2>&1 & T=$!; wait $T; echo "$(date) 끝남 ($?)" >> "$OUT/out.txt"; sleep 5
done
kill $SIDE 2>/dev/null; copy
