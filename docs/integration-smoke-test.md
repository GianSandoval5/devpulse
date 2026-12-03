# DevPulse integration smoke test

This documentation-only change verifies that a same-repository pull request triggers the DevPulse GitHub App webhook and produces a neutral GitHub Check. Since DevPulse itself is a Node.js backend rather than a mobile project, the expected report is an unsupported-project message, not a numeric score. A separate Flutter or React Native fixture is needed to verify scoring end to end.
