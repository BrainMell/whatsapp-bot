#!/bin/bash
# pull_box2_regular.sh (2026-12-23) - cron'd on box1 (every 20 min).
# Pulls box2's new mirror files into a staging dir and merges them into the
# live regular tree + manifest. Flock-guarded; never overlaps itself.
set -e
LOCK=/tmp/box2pull.lock
exec 9>"$LOCK"
flock -n 9 || exit 0

REG=/home/ubuntu/whatsapp-bot/scripts/shoob-miner/media/regular
STAGE="$REG/.box2pull"
LOG=/home/ubuntu/box2pull.log

mkdir -p "$STAGE"
if rsync -az --ignore-existing -e "ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new" \
    box2-peer:/home/ubuntu/whatsapp-bot/scripts/shoob-miner/media/regular/ "$STAGE/" 2>>"$LOG"; then
  node /home/ubuntu/whatsapp-bot/scripts/shoob-miner/merge_box2_pull.js >>"$LOG" 2>&1
else
  echo "$(date -u +%FT%TZ) rsync pull failed" >>"$LOG"
  rm -rf "$STAGE"
fi
