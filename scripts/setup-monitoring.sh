#!/usr/bin/env bash
set -euo pipefail
PROJECT=devpulse-mobile
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" == 872396870501 ]] || exit 1
if [[ "$#" != 1 || ! "$1" =~ ^projects/(devpulse-mobile|872396870501)/notificationChannels/[0-9]+$ ]]; then
 echo "Usage: bash scripts/setup-monitoring.sh projects/devpulse-mobile/notificationChannels/CHANNEL_ID"
 exit 1
fi
CHANNEL="$1"
gcloud services enable monitoring.googleapis.com logging.googleapis.com --project="$PROJECT"
channel=$(gcloud monitoring channels describe "$CHANNEL" --project="$PROJECT" --format=json)
jq -e '(.enabled // true)==true and .verificationStatus=="VERIFIED"' <<<"$channel" >/dev/null || { echo "Use a verified, enabled notification channel."; exit 1; }
tmp=$(mktemp);trap 'rm -f "$tmp"' EXIT
for path in ops/alerts/processing-failure.json ops/alerts/queue-backlog.json; do
 name=$(jq -er '.displayName' "$path")
 existing=$(gcloud monitoring policies list --project="$PROJECT" --format=json)
 count=$(jq --arg name "$name" '[.[] | select(.displayName==$name)] | length' <<<"$existing")
 if [[ "$count" != 0 ]]; then
  echo "Policy already exists ($name); inspect its channel and configuration manually. No overwrite."
  continue
 fi
 jq --arg channel "$CHANNEL" '.notificationChannels=[$channel]' "$path" >"$tmp"
 gcloud monitoring policies create --project="$PROJECT" --policy-from-file="$tmp"
done
echo "Review both policies and notification delivery in Cloud Monitoring. No load or fault injection performed."
