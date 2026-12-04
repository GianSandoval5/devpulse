# DevPulse deployment

Production uses devpulse-api (public queue ingress) and devpulse-worker (IAM-protected worker), us-east1, project devpulse-mobile. The main-only workflow retains the exact WIF provider restriction to the repository ID, owner ID, branch and workflow filename.

## v0.9.2 rollout
Before merging the dual-deploy workflow, an administrator must grant the existing deployer roles/iam.serviceAccountUser on the existing devpulse-worker identity only. Do not grant Run Admin or change worker invocation IAM to make CI pass. The existing sourceDeveloper role must permit reading worker IAM, deploying revisions, and promoting traffic; any missing permission should be reviewed individually. The original sync-era gateway credential mount is retained for now; remove it and revoke gateway secret access in a separately validated change.

The workflow runs tests, verifies the existing queue/worker identities and worker privacy (IAM policy, invoker-check annotation, anonymous HTTP denial), builds from the reviewed source once and deploys both revisions without traffic using the same immutable image digest. It checks revision readiness, promotes worker first, then gateway, and verifies traffic, worker denial and public health/assets. No resource creation, IAM changes or secret value access in CI. Startup readiness and public health are not authenticated worker or real task smoke tests. Mixed revisions can exist briefly, so preserve task-schema backward compatibility. Failure after promotion can leave a partially upgraded pair; inspect the output, pause and reconcile queued work if needed, and restore the previous pair manually. No automatic rollback or task deletion.

## One-time setup
Use the existing WIF configuration; scripts/setup-gcp-wif.sh includes the new worker actAs binding for fresh setups. For existing installs add only that binding. Dispatch the workflow on main after IAM propagation if required.

## Rollback
Use the prior revision names printed by the workflow. Inspect queue backlog and service state first. Do not switch to sync while async jobs are in flight. Route each service to its reviewed previous revision using Cloud Run traffic management, then verify a real PR. Do not disable IAM checks or delete jobs. See docs/async-rollout.md and docs/beta-readiness.md.

The app remains private. Additional cloud usage may incur charges.

## Staged revision readiness fix

The second deployment attempt (47257678583) successfully created a worker revision at zero traffic but stopped immediately at the service-level readiness check. The revised pipeline assigns unique run/attempt revision names, checks each exact revision's Ready condition with bounded polling, prints sanitized condition types/status/reasons, and checks resolved digest equality before promotion. Cloud Resource Manager API is a prerequisite for the project number check. Do not grant additional IAM roles unless a specific missing permission is demonstrated. The failed attempt did not promote traffic.
