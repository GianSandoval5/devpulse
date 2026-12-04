# Security policy

DevPulse is experimental and the GitHub App is in private beta. Supported testing version: the latest reviewed main deployment.

Report a potential vulnerability privately to the maintainer through GitHub private vulnerability reporting **if enabled**. Otherwise contact the maintainer through their GitHub profile and arrange a private reporting channel before sharing details. Do not include secrets, tokens, private code or exploit details in public issues.

Do not test against repositories or installations you do not control. Report the affected revision, reproduction in your own test repository and expected/actual behavior. There is no guaranteed response SLA.

The app uses signed webhooks and scoped installation tokens. Static diagnostics are advisory; they do not establish code security. Durable processing and distributed idempotency remain release gates.
