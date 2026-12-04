# Async rollout — private beta only

## Modes

- sync (default): legacy/local fallback; production has been switched to queue mode. No new Google Cloud permissions.
- queue: public gateway validates signed webhook, minimizes payload and calls Cloud Tasks. Acknowledges only when task creation succeeds. Does not load GitHub private key.
- worker: separate IAM-protected Cloud Run service, accepts only /internal/jobs and /health. Requires GitHub App key, does not require webhook secret. Never deploy this mode to the public service.

Cloud Tasks sends OIDC tokens scoped to the worker URL. Firestore leases use conditional document updates, expiring after 180 seconds. The worker must have a request timeout below that lease (60 seconds recommended). Tasks can be delivered multiple times. Completed jobs expire after seven days if TTL is enabled; GitHub external_id lookup remains best-effort. A retry after Check creation but before completion must reconcile with existing Checks. No raw webhook, source code, credentials or report content is persisted in Firestore. Minimal job payload is stored by Cloud Tasks until delivery/removal.

## Provisioning (administrative, explicit approval required)

Review project devpulse-mobile (872396870501) and region us-east1. Run scripts/provision-async.sh from Cloud Shell after reviewing it, only from reviewed main. It enables the relevant APIs, creates a dedicated named Firestore database and bounded queue, creates dedicated worker and invoker identities, and deploys the private worker from the reviewed checkout. It DOES NOT switch the existing gateway to queue mode. Firestore data access role is project-wide in this initial script; this dedicated project must not contain unrelated sensitive databases. Review narrower IAM before public rollout. Cloud resources and operations may incur charges.

Inspect the worker IAM policy: no allUsers/allAuthenticatedUsers and invoker IAM check enabled. Verify an unauthenticated call is denied (401/403). Check the worker's authenticated health endpoint with an authorized identity. Verify Cloud Tasks service agent and invoker identity configuration. Validate a controlled test task and Firestore state before switching gateway. Enable TTL on collection group jobs, field expiresAt, in named database devpulse-jobs; confirm policy is active before public beta.

## Activation and remaining gates

The private worker and gateway queue mode have been activated; PR #13 produced Check 144786354015 with both mobile candidates. Firestore confirmation for that exact gateway job remains outstanding. Verify aligned image versions with the new deployment workflow. Configure existing devpulse-api with DEVPULSE_MODE=queue, DEVPULSE_PROJECT=devpulse-mobile, DEVPULSE_REGION=us-east1, DEVPULSE_QUEUE=devpulse-analysis, DEVPULSE_DATABASE=devpulse-jobs, DEVPULSE_WORKER_URL (private service's actual default URL), DEVPULSE_TASK_INVOKER=devpulse-task-invoker@devpulse-mobile.iam.gserviceaccount.com. Keep WEBHOOK_SECRET. Remove GitHub key mount from gateway and its secret accessor after cutover is confirmed; retain worker secret access. Do not remove the prior known-good revision until verified rollback is possible.

Test real signed GitHub PR deliveries, duplicate tasks across instances, expired leases, simulated failures, retry exhaustion, queue backlog, and redelivery. A queue task accepted successfully is not proof of completed analysis. Configure alerts for failed jobs/backlog and rate limits. Firestore retention, quotas, and operational recovery require validation. GitHub does not automatically redeliver failed webhooks; document manual recovery. Public beta remains blocked.

## Rollback

Before reverting gateway to sync, pause the queue and inspect outstanding tasks; avoid concurrent processing of the same jobs. Restore the known-good sync revision with private-key access and test a real PR. Do not delete the queue/database or pending work automatically. Reconcile outstanding jobs and resume only after explicit operator review.
