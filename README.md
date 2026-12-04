# DevPulse — Mobile Intelligence

An experimental, open-source GitHub App for mobile repository hygiene by Gian Sandoval / Flutter Piura.

## v0.2 — Evidence and actionable diagnostics

On same-repository pull requests, DevPulse reads the Git tree through GitHub REST and publishes a neutral Check Run. It heuristically detects root-level Flutter and React Native projects and scores five file-presence signals (README, lockfile, tests, GitHub Actions, static analysis configuration). Each rule now lists up to three matching paths and a suggested action when evidence is missing. Mixed root-level framework markers are treated as ambiguous, and symlinks are excluded. No repository code is executed. No AI or external analysis service is used.

This is not a security scan, architectural audit, test coverage measurement, or production readiness certificate. Fork PRs, unsupported root layouts, ambiguous mixed framework markers and truncated trees are not scored. Monorepos are not reliably supported. Matching files may be unrelated to the mobile project. The prototype processes webhooks synchronously; durable queue, replay protection/idempotency, load testing and end-to-end GitHub verification are required before public rollout.

## v0.4 — Interactive dashboard

The public root page offers a browser-local file-path explorer with Flutter and React Native examples, evidence, and Markdown export. It shares the same analyzer as the webhook, does not fetch repositories or store user inputs, and does not expose private repository history. The GitHub App remains private. The explorer accepts regular file paths and, since v0.6, optional manifest text processed locally.

## v0.5 — Architecture Inspector

Six independent structural naming signals (Clean Architecture, Feature First, MVVM, layer separation, state management and dependency injection) are reported in GitHub Checks, the browser explorer and Markdown exports. Clean Architecture requires domain, data and presentation/UI evidence in a common directory scope. Generated and test files are excluded from structural evidence. Evidence is capped at three paths per signal. These are naming heuristics, not architectural validation; dependency direction, actual imports, state behavior and DI lifetimes are not examined. No architecture score is assigned; the existing hygiene score is unchanged. Monorepos remain unsupported.

## v0.6 — Dependency Doctor

Optional browser-local manifest inspection and GitHub Checks read a single regular root manifest (package.json or pubspec.yaml) from the PR head tree, at most 128 KiB. Reports classify declared versions and sources, identify unconstrained declarations and overrides, and cap findings. Raw specifier values, URLs and manifest contents are not published. JSON is parsed natively; Dart support is a conservative block-mapping subset of YAML, with partial/invalid statuses rather than claims of complete parsing. No dependency installation, registry requests, resolved versions, or vulnerability scanning. A bounded manifest fetch failure does not prevent structural reporting. Existing app permissions suffice.

## v0.7 — Code Review foundation

GitHub Checks can inspect a bounded immutable base/head comparison on supported mobile PRs. Only added lines in eligible mobile source paths are searched for debug logging, TODO/FIXME, dynamic evaluation and cleartext HTTP naming signals. Reports contain bounded path/line evidence and fixed recommendations, never source snippets. Test-file changes are advisory only. Missing or oversized patches and incomplete comparisons are reported as partial/unavailable; the existing hygiene report is preserved. The browser demo does not fetch diffs. No generative AI is enabled. Before any Vertex AI integration, require explicit repository opt-in, scoped service identity, budget/rate limits, redaction and data-handling review, untrusted-input isolation, schema-validated output, and tests. Do not send private code to an external model by default.

## v0.8 — Monorepo Support

Detects up to four Flutter/React Native candidates at manifest-bearing directory scopes. Every regular file belongs to its nearest manifest-bearing ancestor, including unsupported packages; nested projects cannot inflate parent scores. Each candidate receives a separate hygiene/architecture report. GitHub Checks fetch bounded per-project manifests and scope a single immutable diff comparison; the browser lets users switch between candidates and export the complete inventory. Manual manifest text is accepted only for single-candidate input. No aggregate score, shared CI/lockfile inheritance, workspace dependency graph, or guaranteed framework identification. Vendor/build/generated scopes are excluded. Ambiguous and omitted candidates are explicitly reported.

## v0.9 — Private beta hardening (phase 1)

Validates signed PR payload fields, bounds incoming requests and GitHub response sizes, limits concurrent analysis per instance, and suppresses repeated job keys in a bounded expiring memory cache. Check Runs carry a stable external_id; existing completed checks from this app are consulted before processing. This is best-effort, not distributed exactly-once delivery. Logs contain event names and durations without raw payloads. Public browser pages describe current privacy behavior and private-beta status. See [beta readiness](docs/beta-readiness.md) and [security](SECURITY.md). Do not enable public installations yet.

## v0.9.1 — Durable worker foundation

Optional queue and worker service modes, with synchronous mode still the default. The ingress submits only a minimal validated job to Cloud Tasks, and acknowledges after successful queue creation. The separate worker must be deployed with Cloud Run IAM authentication. Firestore conditional writes provide expiring job leases and completed-state reconciliation. Delivery remains at-least-once, not exactly-once. No cloud resources are provisioned by the normal deployment workflow. See [async rollout](docs/async-rollout.md) for gated provisioning, tests and rollback.

## v0.9.2 — Paired CI/CD

The deployment workflow stages the existing private worker and public queue gateway using one immutable image digest, checks readiness and worker privacy, then promotes worker first. Existing IAM and secrets remain unchanged. Requires the deployer actAs binding on the worker identity. See [deployment](docs/deployment.md). No public launch.

## v0.9.3 — Monitoring & Observability

Allowlisted structured gateway/worker events distinguish queue acceptance, worker completion, duplicate, busy and failed attempts. Error logs include only bounded stages/durations, not source or identifiers. Administrator-reviewed alert templates target processing failures and sustained Cloud Tasks backlog. See [operations](docs/operations.md); notification channels and live alerts require separate configuration. No public operational endpoint or new runtime permissions.

## v0.9.4 — Community quota foundation

Optional worker-side atomic monthly admission counters, job reservations, project cap and global private-beta capacity. Off by default until TTL and live integration verification. Professional billing is not active. See [freemium](docs/freemium.md).

## v0.9.5 — Private subscription manager

Community quotas remain active. Optional short-lived administrator grants allow bounded Professional testing without billing; no grants are enabled by default. Shared monthly usage survives plan changes; old reservations retain the original plan. The public `/plans` page is a clearly labeled preview, not a checkout. Marketplace reconciliation, actual paid activation and AI remain pending. See [freemium](docs/freemium.md).

## v0.9.6 — Optional AI signal priorities

Disabled by default. Professional private grants plus explicit installation/repository opt-in are required. Gemini ranks fixed categories from bounded signal counts, never source or paths. One reserved provider attempt per job, 50 attempts per installation/month and 100 globally during private testing. Failed attempts count; no model retries. Fixed recommendation text, validated enum output and deterministic fallback. See [AI rollout](docs/ai-rollout.md). No AI or billing activation in CI.

## v0.9.7 — Private analysis history foundation

Optional Professional metrics snapshots, separate repository opt-in, create-only job identity and 90-day TTL. No public history API or authenticated dashboard yet. Records are best effort after successful Check publication; gaps are possible and no backfill is performed. See [history rollout](docs/history-rollout.md).

## v0.9.8 — Customer identity preview

Private GitHub App user authorization with PKCE, single-use state, short-lived server-memory sessions and fresh user-token installation/repository checks. Disabled by default. No Firestore read API, billing or customer metrics yet. See [customer rollout](docs/customer-rollout.md).

## Customer analytics preview

Disabled by default. Private personal-account owner only, authenticated repository selection, dedicated read-service reauthorization, monthly usage and up to 20 recent history records. Independent expiring read consent; displayed limits are illustrative tier limits, not verified worker entitlement. No public database access. See [analytics rollout](docs/analytics-rollout.md).

## Setup

1. Run `npm test` with Node.js 22+. No dependencies required.
2. Register a GitHub App at https://github.com/settings/apps/new. Set the homepage to your actual project URL. Set an HTTPS webhook endpoint ending in `/webhook` and a strong random secret. Restrict installation to your own account initially.
3. Repository permissions: Contents read-only; Pull requests read-only; Checks read/write; Metadata read-only (automatic). Subscribe to Pull request events. Generate an App private key.
4. Copy `.env.example` to `.env` locally and configure App ID, webhook secret and path to the private key stored outside the repository. Never commit credentials. Use a secure secret mount when hosting.
5. Run `node --env-file=.env src/server.mjs` or deploy the provided Dockerfile. Expose the service through HTTPS. `/health` returns a basic liveness response.
6. Install the app on a test repository, open a same-repository PR and inspect the Checks tab. If a delivery fails, inspect GitHub's recent webhook deliveries. Do not require this neutral check for merging.

## Español

DevPulse es una integración experimental para revisar señales básicas de mantenimiento en repositorios móviles. Analiza la presencia de archivos sin ejecutar código del repositorio, y publica un resultado informativo en los Checks del PR. La versión 0.2 muestra rutas de evidencia y sugerencias concretas para los criterios faltantes. El puntaje no certifica seguridad, arquitectura o calidad. Para instalarlo sigue los seis pasos anteriores; comienza con un repositorio de pruebas propio. No publiques credenciales ni habilites instalaciones públicas hasta validar la integración real y fortalecer la operación de webhooks.

## Roadmap

- [x] Live GitHub App integration and webhook delivery validation (PR #1)
- [x] Flutter fixture end-to-end scoring (PR #2; 80/100, presence-only)
- [x] Production verification of v0.2 after deployment (check 144716506186)
- [x] Automatic deployment and v0.4 HTTP smoke checks (run 47237300715)
- [ ] Verify v0.5 architecture signals in production
- [x] Initial request limits, payload validation, per-instance deduplication and structured logs (v0.9 source)
- [ ] Durable queue, distributed idempotency, redelivery, per-installation quotas, monitoring and load tests
- [x] Bounded manifest-scope monorepo discovery (v0.8 source)
- [ ] Workspace-aware shared configuration and dependency graph
- [x] Architecture naming signals with evidence (v0.5 source)
- [x] Initial manifest-based dependency diagnostics (v0.6 source)
- [x] Deterministic PR review foundation (v0.7 source)
- [ ] Opt-in AI review, privacy review and cost limits
- [ ] Full YAML parsing, resolved dependency and vulnerability analysis, content-based architecture rules
- [ ] Public beta and Marketplace listing when eligible

MIT license.
