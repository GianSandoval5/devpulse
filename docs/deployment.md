# DevPulse deployment

The existing Cloud Run service is devpulse-api in us-east1. Production runs privately administered GitHub App code, with a public signed webhook endpoint. The deploy workflow runs on pushes to main and can also be dispatched manually (Actions > Deploy DevPulse (Cloud Run) > Run workflow on main). The first manual deployment succeeded in run 47235047218; automatic push deployment was verified in run 47236443895. It runs tests before authenticating, uses OIDC restricted to the numeric repository and owner IDs, main ref and exact workflow file, and retains the existing Cloud Run environment, secret mounts, access policy and scaling settings. No JSON service-account key is required. A separate deployer identity can act as the existing build and runtime accounts; it does not receive direct access to secret values. Project-level source deployment roles still allow managing source deployments within this dedicated project. Administrators should protect main and review workflow changes.

## One-time setup

From Cloud Shell in a clean checkout of main, inspect `scripts/setup-gcp-wif.sh`, then run `bash scripts/setup-gcp-wif.sh`. This grants IAM roles and creates or updates the named DevPulse OIDC provider. Requires administrative IAM and API permissions. After IAM propagation, dispatch the workflow on main if an initial deployment has not already succeeded. Check its logs and public /health. Health is a liveness check, not an end-to-end webhook validation. Keep the GitHub App private until security and operations hardening is complete. Deployments may incur charges.

## Rollback

If the new revision is unhealthy, inspect Cloud Run revision status and logs. An administrator can route traffic back to the last known-good revision using Cloud Run traffic management. Do not change webhook URL or secret configuration for a normal deployment.

## Private beta gate

v0.9 remains synchronous and private. Per-instance admission and external_id lookup are not a durable queue. Busy/failed deliveries must be inspected and redelivered; do not assume GitHub automatically retries them. See docs/beta-readiness.md for the remaining rollout steps. Do not broaden IAM or make the app public during this deployment.
