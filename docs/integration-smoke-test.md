# DevPulse integration smoke test

This documentation-only change verifies that a same-repository pull request triggers the DevPulse GitHub App webhook and produces a neutral GitHub Check. Since DevPulse itself is a Node.js backend rather than a mobile project, the expected report is an unsupported-project message, not a numeric score. A separate Flutter or React Native fixture is needed to verify scoring end to end.

## Troubleshooting

After enabling the webhook and granting repository access, push a documentation change to trigger a `pull_request.synchronize` event. In the app's Recent Deliveries, verify the event response and check the commit's Checks tab. A successful ping alone does not prove pull request delivery or Checks API access.

### Installation approval

Retest delivery after accepting the updated installation permissions. Restrict installation access to the test repository and verify a check from DevPulse itself.

### Pull request subscription verification

Trigger a fresh synchronize delivery after enabling the pull request event. Verify the DevPulse Check on this commit.
