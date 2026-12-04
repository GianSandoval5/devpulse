# Private beta release gate

Status: phase 1 deployed (run 47246464871); phase 2 queue/worker/store implementation pending cloud integration tests. No public installation authorization.

## Completed in code
- HMAC validation before parsing, explicit payload schema, same-repository PR scope.
- Bounded request body and concurrent body reads; two active analysis jobs per instance.
- Bounded TTL memory deduplication keyed by installation, repo, PR and immutable base/head.
- Best-effort completed Check lookup by app ID and external_id; no cross-instance atomic claim.
- Bounded GitHub responses/timeouts, redirects disabled, structured operational event logs.
- Privacy notice and private beta status page.

## Remaining before public beta
1. Provision and validate the implemented durable queue (Cloud Tasks) and a separate authenticated worker service. The public ingress must acknowledge only after durable acceptance; authenticate worker requests via Cloud Run IAM, never a public unsigned route. Use dedicated service identities and narrow queue/worker permissions.
2. Provision and validate conditional Firestore leases and retry status implemented in v0.9.1. Handle crashes before and after Check creation; reconcile by external_id. Bound retention and document deletion. Test replay, out-of-order events and concurrent instances.
3. Implement per-installation quotas, GitHub rate-limit handling, bounded backoff, redelivery and operational alerts. GitHub failed deliveries require recovery rather than assuming automatic retries.
4. Test the current deployment using same-repository mobile PR fixtures (including monorepo, duplicate deliveries and malformed signatures), browser interaction and controlled load. Set Cloud Run scaling and spend alerts.
5. Confirm repository-owner opt-in, data retention/log access, private support/security contact, final privacy and terms, and applicable marketplace requirements. No generative AI processing until separate consent, privacy and budget review.
6. Keep GitHub App private until all gates pass; publish only after maintainer review.

The existing deployment pipeline does not provision Cloud Tasks, a transactional store or worker IAM. These require separate reviewed cloud configuration and may incur cost.

## Private rollout evidence
- v0.9.1 deployed: workflow 47248240298.
- Private worker anonymous request denied (403); queue RUNNING and TTL ACTIVE, operator screenshots.
- Direct task smoke: Check 144783429626 and Firestore completed; repeated task produced no additional Check for the same external_id.
- Gateway queue-mode activation: public health 200; real synthetic mixed PR #13 Check 144786354015. Confirm the corresponding Firestore document before marking the full gateway job verified.
- v0.9.2 paired deployment succeeded (run 47258644252); post-deployment real job validation remains required. Public beta remains blocked.

- v0.9.3 telemetry and alert templates added in source; notification channel, policy provisioning and alert delivery remain pending.
