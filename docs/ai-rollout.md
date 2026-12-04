# AI signal prioritization — private preview only

Gemini 3.5 Flash-Lite, global Vertex AI REST generateContent, minimal thinking, maximum 256 output tokens, one candidate, no tools, no grounding and no source code. Only bounded counts, framework enums, booleans and fixed maintenance category IDs are sent. The model ranks up to three categories already observed; output is validated and rendered from fixed local text. No code review by the model, no security or architecture certification. Existing deterministic reports remain available if AI fails or is skipped. This is not the future full code-review feature.

## Controls

Requires DEVPULSE_MODE=worker, DEVPULSE_QUOTAS=community, valid current Professional private grant and explicit operator-maintained pair consent (installation ID and repository ID). DEVPULSE_AI=signals enables the preview; default off. DEVPULSE_AI_OPT_IN is a JSON array of up to ten pairs of decimal ID strings. Never enable based solely on repository content or customer payload. Obtain explicit repository administrator consent and review provider processing/retention before adding a pair. Global endpoint does not guarantee regional data residency. Google may retain data under its terms; no zero-retention claim.

One atomic reservation per job key before provider call. At most 50 attempts per installation per UTC month and 100 globally per UTC month in private preview. Ambiguous commits and failures may consume an attempt without a result; retries never send again while marker exists. TTL 90 days. Existing hosted analysis quota also applies. Input prompt max 4096 bytes, response max 32768 bytes, output token cap 256; no retry on provider failure. Request timeout and remaining-worker-time guard are best effort, not a spend cap. Reconcile actual billing and usage before broader availability.

## Activation gates — not performed by CI

1. Verify v0.9.6 deployment and unchanged Community behavior. Review the existing privacy notice, Google Cloud data governance and actual model pricing/availability for the project.
2. Configure TTL expiresAt for aiAttempts, aiUsage and aiGlobal in devpulse-jobs, verify ACTIVE. Enable aiplatform.googleapis.com and grant the narrow prediction permission (aiplatform.endpoints.predict) to the existing private worker identity only after reviewing IAM and billing. Do not grant Vertex access to gateway or deployer. Configure budget alerts; budgets are not hard caps.
3. Obtain explicit consent for a synthetic test repository and temporary Professional grant. Stage new worker revision with DEVPULSE_AI=signals and exact pair opt-in, inspect its configuration and promote only after readiness. No actual grant or opt-in is set by this release.
4. Validate real model response, usage reservation, rejected malformed output, duplicate attempts, quota denial, downgrade, timeout fallback, monitoring and costs. Disable with DEVPULSE_AI=off and explicit worker traffic promotion. Keep existing records.
5. No public AI rollout or paid purchase until privacy, support, payment and operational gates pass.

References: https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-flash-lite ; https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/locations ; https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/zero-data-retention .
