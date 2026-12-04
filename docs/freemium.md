# Freemium proposal — not activated

Proposed terms for discussion, not a public offer. Community: free, 50 distinct PR analysis jobs and two distinct repositories per UTC calendar month, two mobile candidates per job, no generative AI. Professional: proposed USD 9.99/month or 99.99/year, 1,000 jobs, 15 distinct repositories, four candidates per job, and a separate 50 AI-review allowance only after AI capability and its cost controls are implemented. Pricing, quotas, support commitments and billing terms require maintainer review. No overage charges. Existing private installation remains unchanged.

A job is identified by existing stable installation/repository/PR/base/head key. Duplicate delivery and retries must not consume another allowance. Changed head/base can be a new job. Monthly repository allowance counts distinct repositories with admitted jobs, not selected installation permissions. Browser-local analyzer remains free; it does not consume hosted job quotas. A quota denial should publish an advisory neutral result when feasible without causing a retry storm; never execute expensive analysis after denial. Reserve a bounded budget per installation and globally; count admissions, not successful reports, to prevent abuse. Document this explicitly.

## Implementation gates
1. Transactionally reserve allowance before expensive processing, using server-derived installation identity and UTC month. Persist a deduplication reservation until after the period ends, not just the existing seven-day job TTL. Bind retries to original reservation; protect concurrent instances, month rollover and failure recovery. Apply global and short-window ingress limits independently; quota lookup failures must not silently grant unlimited usage.
2. Obtain verified Marketplace entitlement from account-level purchase state mapped to installations; reconcile with official API and validate signed purchase events, effective dates, upgrades, downgrades, cancellations and free trials. Never grant paid access based on a client-supplied flag. Implement free purchase/cancellation events before listing. Use draft Marketplace test endpoints for verification. No payment handling or checkout yet.
3. Public launch requires privacy, support, terms, operational testing and owner approval. Paid plans require verified publisher organization, minimum 100 GitHub App installations, financial onboarding and listing review under official Marketplace rules. Evaluate ownership transfer separately; it may require updates to app configuration and permissions.
4. Estimate actual Cloud Run, Tasks, Firestore, GitHub API and Gemini usage before final pricing. AI is not available yet; set token and spending safeguards before enabling. No unlimited paid usage.
5. Keep pricing page and purchase buttons unpublished until offer is reviewed and capabilities exist. Pure plan functions in this draft do not enforce quotas and do not provide a billing system.

References:
- https://docs.github.com/en/apps/github-marketplace/creating-apps-for-github-marketplace/requirements-for-listing-an-app
- https://docs.github.com/en/apps/github-marketplace/selling-your-app-on-github-marketplace/pricing-plans-for-github-marketplace-apps
- https://docs.github.com/en/apps/github-marketplace/using-the-github-marketplace-api-in-your-app
