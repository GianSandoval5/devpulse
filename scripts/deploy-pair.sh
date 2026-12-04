#!/usr/bin/env bash
set -euo pipefail
PROJECT=devpulse-mobile
REGION=us-east1
WORKER=devpulse-worker
GATEWAY=devpulse-api
BUILD_SA="projects/$PROJECT/serviceAccounts/devpulse-build@$PROJECT.iam.gserviceaccount.com"
WORKER_SA="devpulse-worker@$PROJECT.iam.gserviceaccount.com"
GATEWAY_SA="devpulse-runtime@$PROJECT.iam.gserviceaccount.com"
TASK_SA="devpulse-task-invoker@$PROJECT.iam.gserviceaccount.com"
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" == 872396870501 ]] || exit 1
describe(){ gcloud run services describe "$1" --project="$PROJECT" --region="$REGION" --format=json; }
policy(){ gcloud run services get-iam-policy "$WORKER" --project="$PROJECT" --region="$REGION" --format=json; }
ready(){
 jq -e 'any(.status.conditions[]?; .type=="Ready" and .status=="True") and (.status.latestCreatedRevisionName==.status.latestReadyRevisionName)' >/dev/null
}
private_worker(){
 local service
 service=$(describe "$WORKER")
 jq -e '(.metadata.annotations["run.googleapis.com/invoker-iam-disabled"] // "false") != "true"' <<<"$service" >/dev/null
 policy | jq -e --arg invoker "serviceAccount:$TASK_SA" '([.bindings[]?.members[]? | select(.=="allUsers" or .=="allAuthenticatedUsers")]|length)==0 and any(.bindings[]?; .role=="roles/run.invoker" and any(.members[]?; .==$invoker))' >/dev/null
 local url status
 url=$(jq -er '.status.url' <<<"$service")
 status=$(curl --silent --show-error --max-time 20 --output /dev/null --write-out '%{http_code}' "$url/health")
 [[ "$status" == 401 || "$status" == 403 ]] || { echo "Worker anonymous-access test failed ($status)"; return 1; }
}
verify_config(){
 local worker gateway worker_url
 worker=$(describe "$WORKER")
 gateway=$(describe "$GATEWAY")
 worker_url=$(jq -er '.status.url' <<<"$worker")
 jq -e --arg sa "$WORKER_SA" '.spec.template.spec.serviceAccountName==$sa and any(.spec.template.spec.containers[0].env[]?; .name=="DEVPULSE_MODE" and .value=="worker")' <<<"$worker" >/dev/null
 jq -e --arg sa "$GATEWAY_SA" --arg url "$worker_url" --arg task "$TASK_SA" '.spec.template.spec.serviceAccountName==$sa and any(.spec.template.spec.containers[0].env[]?; .name=="DEVPULSE_MODE" and .value=="queue") and any(.spec.template.spec.containers[0].env[]?; .name=="DEVPULSE_WORKER_URL" and .value==$url) and any(.spec.template.spec.containers[0].env[]?; .name=="DEVPULSE_TASK_INVOKER" and .value==$task)' <<<"$gateway" >/dev/null
 private_worker
}
# Existing services only; do not modify IAM or secrets in ordinary CI.
verify_config
old_worker=$(describe "$WORKER" | jq -er '.status.traffic | map(select(.percent==100)) | if length==1 then .[0].revisionName else error("Expected one active worker revision") end')
old_gateway=$(describe "$GATEWAY" | jq -er '.status.traffic | map(select(.percent==100)) | if length==1 then .[0].revisionName else error("Expected one active gateway revision") end')
echo "Prior worker: $old_worker; prior gateway: $old_gateway"
# Build once from the reviewed checkout and reuse the immutable image digest.
gcloud run deploy "$WORKER" --project="$PROJECT" --region="$REGION" --source=. --service-account="$WORKER_SA" --build-service-account="$BUILD_SA" --no-traffic --quiet
worker=$(describe "$WORKER")
ready <<<"$worker"
worker_revision=$(jq -er '.status.latestReadyRevisionName' <<<"$worker")
image=$(gcloud run revisions describe "$worker_revision" --project="$PROJECT" --region="$REGION" --format='value(status.imageDigest)')
[[ "$image" =~ ^[^[:space:]]+@sha256:[a-f0-9]{64}$ ]] || { echo "Immutable image digest unavailable"; exit 1; }
gcloud run deploy "$GATEWAY" --project="$PROJECT" --region="$REGION" --image="$image" --service-account="$GATEWAY_SA" --no-traffic --quiet
gateway=$(describe "$GATEWAY")
ready <<<"$gateway"
gateway_revision=$(jq -er '.status.latestReadyRevisionName' <<<"$gateway")
gateway_image=$(gcloud run revisions describe "$gateway_revision" --project="$PROJECT" --region="$REGION" --format='value(status.imageDigest)')
[[ "$image" == "$gateway_image" ]] || { echo "Revision image mismatch"; exit 1; }
verify_config
# Explicit promotion; worker first. Rollback is operator-controlled, not automatic.
gcloud run services update-traffic "$WORKER" --project="$PROJECT" --region="$REGION" --to-revisions="$worker_revision=100" --quiet
private_worker
gcloud run services update-traffic "$GATEWAY" --project="$PROJECT" --region="$REGION" --to-revisions="$gateway_revision=100" --quiet
for pair in "$WORKER:$worker_revision" "$GATEWAY:$gateway_revision"; do
 service=${pair%%:*}; revision=${pair#*:}
 describe "$service" | jq -e --arg rev "$revision" 'any(.status.traffic[]?; .revisionName==$rev and .percent==100)' >/dev/null
done
verify_config
echo "Worker and gateway promoted using the same image digest. End-to-end job validation remains separate."
