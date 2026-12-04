#!/usr/bin/env bash
set -euo pipefail
PROJECT=devpulse-mobile
NUMBER=872396870501
POOL=devpulse-github
PROVIDER=github
DEPLOYER=devpulse-deploy@$PROJECT.iam.gserviceaccount.com
REPO_ID=1482764932
OWNER_ID=107137866
ACTUAL=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
[[ "$ACTUAL" == "$NUMBER" ]] || { echo "Unexpected project number"; exit 1; }
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project="$PROJECT"
if ! gcloud iam service-accounts describe "$DEPLOYER" --project="$PROJECT" >/dev/null 2>&1; then
  gcloud iam service-accounts create devpulse-deploy --display-name="DevPulse GitHub deployment" --project="$PROJECT"
fi
if ! gcloud iam workload-identity-pools describe "$POOL" --location=global --project="$PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$POOL" --location=global --display-name="DevPulse GitHub Actions" --project="$PROJECT"
fi
CONDITION="assertion.repository_id == '$REPO_ID' && assertion.repository_owner_id == '$OWNER_ID' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == 'GianSandoval5/devpulse/.github/workflows/deploy.yml@refs/heads/main'"
MAPPING="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id"
if gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool="$POOL" --location=global --project="$PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers update-oidc "$PROVIDER" --workload-identity-pool="$POOL" --location=global --project="$PROJECT" --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
else
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --workload-identity-pool="$POOL" --location=global --project="$PROJECT" --display-name="GitHub OIDC" --issuer-uri=https://token.actions.githubusercontent.com --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
fi
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --project="$PROJECT" --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID"
for ROLE in roles/run.sourceDeveloper roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOYER" --role="$ROLE" --condition=None
done
for ACCOUNT in devpulse-runtime devpulse-build devpulse-worker; do
  gcloud iam service-accounts add-iam-policy-binding "$ACCOUNT@$PROJECT.iam.gserviceaccount.com" --project="$PROJECT" --member="serviceAccount:$DEPLOYER" --role=roles/iam.serviceAccountUser
done
echo "DevPulse WIF configured. IAM propagation and first workflow verification remain required."
