# Customer analytics — isolated private preview

Version 0.9.8-analytics.1 (valid SemVer). Disabled by default. No IAM or credentials provisioned by this PR. Existing gateway OAuth sessions remain process-local; no public access or billing.

## Architecture

Deploy a THIRD private Cloud Run service named devpulse-analytics, with its own service account devpulse-analytics@devpulse-mobile.iam.gserviceaccount.com, using the exact immutable image from the successful paired deployment and entrypoint node src/analytics-server.mjs. This process has only /health and /internal/customer-analytics, no internal jobs, queue, signing key, webhook or OAuth client secret. Give it only read permissions to the named devpulse-jobs database (e.g. database-conditioned roles/datastore.viewer, after IAM review). IAM cannot isolate collections inside that database; app-level authorization remains essential. Do not give it editor/write, Vertex, secret access, or worker invocation rights. Grant the existing gateway identity invoker on analytics only, not worker. Never disable invoker IAM or add allUsers/allAuthenticatedUsers. No Firestore IAM on gateway. The dedicated service is manually provisioned; ordinary paired CI deliberately does not deploy it.

Gateway uses its server-memory GitHub user token to list repos, then sends it in Authorization to the fixed configured analytics service, using a Google ID token in X-Serverless-Authorization for Cloud Run IAM. No user token in URLs. Reader rechecks personal account ownership, current user, current installation, current repository and explicit repository read consent before data access. Only one allowlisted owner, first 30 installations/repos, no organizations or collaborators. No app installation token for reads.

## Temporary VIEW permission (not a subscription)

Reader env: DEVPULSE_MODE=analytics, DEVPULSE_PROJECT=devpulse-mobile, DEVPULSE_DATABASE=devpulse-jobs, DEVPULSE_ANALYTICS_OWNER=107137866, DEVPULSE_ANALYTICS_GRANTS JSON in the same format as temporary Professional grants, and DEVPULSE_ANALYTICS_OPT_IN explicit installation/repository string pair list. Use a short expiry (at most 24 hours for smoke, no later than the current worker grant). The independent grant is a temporary permission to view the already stored metrics. It is NOT authoritative worker billing state, cannot grant analysis/AI benefits, and does not change worker configuration. Set both reader permissions only after explicit approval; revoke by deleting consent/grant or disabling reader on withdrawal. Never claim worker-plan synchronization: live usage counts are real, Professional limits are reference values; dashboard labels this distinction. Shared authoritative entitlement/consent storage and synchronized revocation required before any public customer access.

Query at most 21 documents ordered by recordedAt, display up to 20; reject foreign identity, exclude expired records even before TTL deletion, preserve project-specific scores and fixed AI categories. Missing usage docs mean zero; errors are not zeros. No trend claims across PRs. Records may have gaps.

## Activation gates
1. Verify merged paired deployment, actual OAuth login, callback logging/retention, and active worker authorization. Create/verify composite index analysisHistory (installation ASC, repository ASC, recordedAt DESC) in devpulse-jobs. Do not extend expired worker grants without authorization.
2. Review IAM and costs, create dedicated read identity and service with the image digest and entrypoint above; confirm no public invoker, no secrets, no write permissions and /internal/jobs returns 404 for an authorized caller. No gateway permission on worker. Configure reader grants/consent only for the synthetic maintainer repo with short expiry; verify anonymous access denied.
3. Stage gateway with DEVPULSE_CUSTOMER_ANALYTICS=private, DEVPULSE_ANALYTICS_URL set to the actual devpulse-analytics service URL; preserve existing OAuth configuration and verify readiness. Explicitly promote traffic after review. Verify login, authorized owner success, wrong owner/repo denial, revoked GitHub access, read expiry/opt-out and actual values. Disable gateway feature and remove reader permissions after smoke. Reader service requires separately managed updates before broader use.
4. No public release until authoritative shared entitlements/consent, distributed sessions/rate limits, deletion/uninstall, isolated service deployment and security review, cost controls and Marketplace billing are completed.

Real history evidence: Check 144847942903, Firestore screenshot of one Flutter record score 40, one dependency declaration, Gemini lockfile/tests/ci, expiry March 4 2027. Browser session not independently verified.

References: https://docs.cloud.google.com/run/docs/authenticating/service-to-service ; https://docs.cloud.google.com/firestore/native/docs/security/iam ; https://firebase.google.com/docs/firestore/reference/rest/v1/StructuredQuery .
