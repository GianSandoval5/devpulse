# DevPulse — Mobile Intelligence

An experimental, open-source GitHub App for mobile repository hygiene by Gian Sandoval / Flutter Piura.

## v0.1 MVP

On same-repository pull requests, DevPulse reads the Git tree through GitHub REST and publishes a neutral Check Run. It heuristically detects root-level Flutter and React Native projects and scores five file-presence signals (README, lockfile, tests, GitHub Actions, static analysis configuration). No repository code is executed. No AI or external analysis service is used.

This is not a security scan, architectural audit, test coverage measurement, or production readiness certificate. Fork PRs, monorepos, truncated trees and unsupported configurations are not scored. The prototype processes webhooks synchronously; durable queue, replay protection/idempotency, load testing and end-to-end GitHub verification are required before public rollout.

## Setup

1. Run `npm test` with Node.js 22+. No dependencies required.
2. Register a GitHub App at https://github.com/settings/apps/new. Set the homepage to your actual project URL. Set an HTTPS webhook endpoint ending in `/webhook` and a strong random secret. Restrict installation to your own account initially.
3. Repository permissions: Contents read-only; Pull requests read-only; Checks read/write; Metadata read-only (automatic). Subscribe to Pull request events. Generate an App private key.
4. Copy `.env.example` to `.env` locally and configure App ID, webhook secret and path to the private key stored outside the repository. Never commit credentials. Use a secure secret mount when hosting.
5. Run `node --env-file=.env src/server.mjs` or deploy the provided Dockerfile. Expose the service through HTTPS. `/health` returns a basic liveness response.
6. Install the app on a test repository, open a same-repository PR and inspect the Checks tab. If a delivery fails, inspect GitHub's recent webhook deliveries. Do not require this neutral check for merging.

## Español

DevPulse es una integración experimental para revisar señales básicas de mantenimiento en repositorios móviles. Analiza la presencia de archivos sin ejecutar código del repositorio, y publica un resultado informativo en los Checks del PR. El puntaje no certifica seguridad, arquitectura o calidad. Para instalarlo sigue los seis pasos anteriores; comienza con un repositorio de pruebas propio. No publiques credenciales ni habilites instalaciones públicas hasta validar la integración real y fortalecer la operación de webhooks.

## Roadmap

- [ ] Live GitHub App integration and webhook delivery validation
- [ ] Durable jobs, deduplication, observability and rate-limit handling
- [ ] Better framework detection and monorepo support
- [ ] Architecture rules and dependency diagnostics with evidence
- [ ] Public beta and Marketplace listing when eligible

MIT license.
