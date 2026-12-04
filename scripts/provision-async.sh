#!/usr/bin/env bash
set -euo pipefail
PROJECT=devpulse-mobile
NUMBER=872396870501
REGION=us-east1
QUEUE=devpulse-analysis
DATABASE=devpulse-jobs
WORKER=devpulse-worker
WORKER_SA=devpulse-worker@$PROJECT.iam.gserviceaccount.com
INVOKER=devpulse-task-invoker@$PROJECT.iam.gserviceaccount.com
GATEWAY=devpulse-runtime@$PROJECT.iam.gserviceaccount.com
[[ "${1:-}" == "--provision-private-worker" ]] || { echo "Review docs/async-rollout.md; explicit --provision-private-worker required."; exit 1; }
[[ "$(git branch --show-current)" == main && -z "$(git status --porcelain)" ]] || { echo "Use a clean main checkout."; exit 1; }
[[ "$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" == "$NUMBER" ]] || { echo "Wrong project"; exit 1; }
npm test
gcloud services enable cloudtasks.googleapis.com firestore.googleapis.com run.googleapis.com iam.googleapis.com iamcredentials.googleapis.com --project="$PROJECT"
for name in devpulse-worker devpulse-task-invoker; do
  gcloud iam service-accounts describe "$name@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" >/dev/null 2>&1 || gcloud iam service-accounts create "$name" --project="$PROJECT"
done
if ! gcloud firestore databases describe --database="$DATABASE" --project="$PROJECT" >/dev/null 2>&1; then
  gcloud firestore databases create --database="$DATABASE" --location="$REGION" --type=firestore-native --project="$PROJECT"
fi
if ! gcloud tasks queues describe "$QUEUE" --location="$REGION" --project="$PROJECT" >/dev/null 2>&1; then
  gcloud tasks queues create "$QUEUE" --location="$REGION" --project="$PROJECT" --max-dispatches-per-second=2 --max-concurrent-dispatches=2 --max-attempts=8 --min-backoff=10s --max-backoff=180s --max-retry-duration=3600s
fi
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$WORKER_SA" --role=roles/datastore.user --condition=None
gcloud secrets add-iam-policy-binding devpulse-private-key --project="$PROJECT" --member="serviceAccount:$WORKER_SA" --role=roles/secretmanager.secretAccessor
gcloud tasks queues add-iam-policy-binding "$QUEUE" --location="$REGION" --project="$PROJECT" --member="serviceAccount:$GATEWAY" --role=roles/cloudtasks.enqueuer
gcloud iam service-accounts add-iam-policy-binding "$INVOKER" --project="$PROJECT" --member="serviceAccount:$GATEWAY" --role=roles/iam.serviceAccountUser
gcloud run deploy "$WORKER" --project="$PROJECT" --region="$REGION" --source=. --no-allow-unauthenticated --invoker-iam-check --service-account="$WORKER_SA" --build-service-account="projects/$PROJECT/serviceAccounts/devpulse-build@$PROJECT.iam.gserviceaccount.com" --port=8080 --memory=512Mi --cpu=1 --min-instances=0 --max-instances=2 --concurrency=1 --timeout=60s --set-env-vars="DEVPULSE_MODE=worker,DEVPULSE_PROJECT=$PROJECT,DEVPULSE_REGION=$REGION,DEVPULSE_QUEUE=$QUEUE,DEVPULSE_DATABASE=$DATABASE,GITHUB_APP_ID=6049752,GITHUB_PRIVATE_KEY_PATH=/secrets/github/private-key.pem" --set-secrets="/secrets/github/private-key.pem=devpulse-private-key:latest"
gcloud run services add-iam-policy-binding "$WORKER" --project="$PROJECT" --region="$REGION" --member="serviceAccount:$INVOKER" --role=roles/run.invoker
gcloud run services get-iam-policy "$WORKER" --project="$PROJECT" --region="$REGION"
echo "Private worker provisioned; verify IAM, TTL and integration before activation. Gateway unchanged."
