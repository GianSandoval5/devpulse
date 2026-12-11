#!/usr/bin/env bash
set -Eeuo pipefail
trap 'echo "Deployment failed at line $LINENO (exit $?)" >&2' ERR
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
revision_json(){ gcloud run revisions describe "$1" --project="$PROJECT" --region="$REGION" --format=json; }
wait_ready(){
 local revision="$1" data attempt
 for attempt in $(seq 1 12); do
  data=$(revision_json "$revision")
  echo "Revision $revision readiness attempt $attempt: $(jq -c '[.status.conditions[]? | {type,status,reason}]' <<<"$data")" >&2
  if jq -e --arg rev "$revision" '.metadata.name==$rev and any(.status.conditions[]?; .type=="Ready" and (.status=="True" or .status==true))' <<<"$data" >/dev/null; then
   printf '%s\n' "$data"; return 0
  fi
  sleep 5
 done
 echo "Revision $revision never reported Ready; traffic unchanged at this stage." >&2
 return 1
}
resolved_image(){
 local data="$1" digest image
 digest=$(jq -er '.status.imageDigest // .status.containerStatuses[0].imageDigest' <<<"$data")
 if [[ "$digest" =~ ^[^[:space:]]+@sha256:[a-f0-9]{64}$ ]]; then
  printf '%s\n' "$digest"
 elif [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]; then
  image=$(jq -er '.spec.containers[0].image' <<<"$data")
  image=${image%%@*}
  if [[ "${image##*/}" == *:* ]]; then image=${image%:*}; fi
  printf '%s@%s\n' "$image" "$digest"
 else
  echo "Invalid resolved image digest" >&2; return 1
 fi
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
# Compare the active worker's quota/grant configuration with the staged revision; do not print grants.
quota_config(){ jq -cS '[.spec.containers[0].env[]? | select(.name=="DEVPULSE_QUOTAS" or .name=="DEVPULSE_PRIVATE_PRO_GRANTS" or .name=="DEVPULSE_AI" or .name=="DEVPULSE_AI_OPT_IN" or .name=="DEVPULSE_HISTORY" or .name=="DEVPULSE_HISTORY_OPT_IN" or (.name|test("^DEVPULSE_ENTITLEMENTS($|_)")) )] | sort_by(.name)'; }
old_quota=$(revision_json "$old_worker" | quota_config)
# Preserve the active gateway OAuth and analytics configuration including secret references.
customer_config(){ jq -cS '[.spec.containers[0].env[]? | select(.name|test("^DEVPULSE_(CUSTOMER($|_)|GITHUB_CLIENT_|ANALYTICS_URL$)"))] | sort_by(.name)'; }
old_customer=$(revision_json "$old_gateway" | customer_config)
# Use explicit names to avoid selecting an old serving revision when staging at zero traffic.
suffix="r${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
[[ "$suffix" =~ ^r[0-9]+-[0-9]+$ ]] || exit 1
worker_revision="$WORKER-$suffix"
gateway_revision="$GATEWAY-$suffix"
echo "Staging worker $worker_revision"
gcloud run deploy "$WORKER" --project="$PROJECT" --region="$REGION" --source=. --service-account="$WORKER_SA" --build-service-account="$BUILD_SA" --revision-suffix="$suffix" --deploy-health-check --no-traffic --quiet
worker=$(wait_ready "$worker_revision")
[[ "$(quota_config <<<"$worker")" == "$old_quota" ]] || { echo 'Worker quota configuration changed during staging; refusing promotion.' >&2; exit 1; }
image=$(resolved_image "$worker")
[[ "$image" =~ ^[^[:space:]]+@sha256:[a-f0-9]{64}$ ]] || { echo "Immutable image digest unavailable"; exit 1; }
echo "Staging gateway $gateway_revision with worker image"
gcloud run deploy "$GATEWAY" --project="$PROJECT" --region="$REGION" --image="$image" --service-account="$GATEWAY_SA" --revision-suffix="$suffix" --deploy-health-check --no-traffic --quiet
gateway=$(wait_ready "$gateway_revision")
[[ "$(customer_config <<<"$gateway")" == "$old_customer" ]] || { echo "Gateway customer configuration changed during staging; refusing promotion." >&2; exit 1; }
gateway_image=$(resolved_image "$gateway")
[[ "${image##*@}" == "${gateway_image##*@}" ]] || { echo "Revision image mismatch"; exit 1; }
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
