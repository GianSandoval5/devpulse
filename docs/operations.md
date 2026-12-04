# Operations — private beta

Application telemetry is structured JSON with an allowlist of event names, component, severity, duration and bounded stage. It excludes source, paths, payloads, repository/installation IDs, tokens and exception text. Cloud Run platform request logs are separate and may contain request metadata. No public telemetry endpoint.

## Meaning of events
- queue_accepted: durable task creation succeeded; not analysis completion.
- queue_failed: enqueue failed; GitHub delivery recovery is required.
- worker_completed: analysis and durable completion succeeded.
- worker_duplicate: existing completed job was recognized.
- worker_busy: another lease is active; Cloud Tasks can retry.
- worker_failed: a worker attempt failed, not necessarily a terminal job failure; stage identifies request, claim, analysis or persist.
- webhook_completed: handler returned successfully (queue acceptance in queue mode).
- webhook_busy / webhook_failed: ingress rejection or failure; inspect failed deliveries.

## Setup (administrator, after deploying v0.9.3)
In Cloud Monitoring > Alerting > Edit notification channels, create and verify your own email channel. Obtain its full resource name using gcloud monitoring channels list --project=devpulse-mobile. From a clean main checkout, inspect and run bash scripts/setup-monitoring.sh with that verified channel resource name. Creates two policies if absent, does not overwrite existing policies or grant IAM. Review existing policies manually. Cloud Monitoring/Logging usage may incur charges. See https://cloud.google.com/logging/docs/alerting/log-based-alerts and https://cloud.google.com/tasks/docs/monitor.

Initial thresholds: one failure event (notification rate limited to 15 minutes); queue depth >20 sustained five minutes. These are operator-selected starting thresholds, not a measured SLO. Cloud Tasks metrics are delayed. Alert configuration and delivery must be verified in the actual project; no alert channel is provisioned by CI.

## Inspect
Cloud Console > Cloud Run > devpulse-api / devpulse-worker > Metrics and Logs, Cloud Tasks > devpulse-analysis, Monitoring > Alerting. Logs Explorer filter: resource.type="cloud_run_revision" AND (resource.labels.service_name="devpulse-api" OR resource.labels.service_name="devpulse-worker") AND jsonPayload.schemaVersion=1. Group events by component, event and stage. Use built-in Cloud Run request latency/count and Cloud Tasks queue depth/attempt metrics. Do not interpret a 200 from ingress as job completion.

## Recovery
On enqueue failure inspect GitHub App recent deliveries and redeliver after fixing the cause (GitHub does not automatically redeliver). For worker failures inspect stage, queue attempts, leases, GitHub API status and Cloud Run health. Do not purge the queue. Reconcile Check external_id before redelivery. Escalate exhausted retries manually; automated recovery and distributed quotas remain release gates. Configure a separate billing budget and notifications in Cloud Billing; budgets are not hard cost caps. No billing changes in this release.
