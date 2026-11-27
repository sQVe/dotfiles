# Classifier models

In codemode scripts, use TypeSafe's direct Jev model for `models.classify()`:
`models.getModelOfType("classifier", "typesafe", "jev-latest")`. Fall back to
`openrouter/~typesafe/jev-latest` only when the direct call returns `stopReason: "error"`.

# Notification UI mock

The notification mock, in the `notification-ui-mock` worktree and the TMS-269 to TMS-271 slices,
exists to settle how the UI looks. Skip the code-quality and code-review passes on that work unless
the owner asks for one. Tests, typecheck, lint, and a browser pass still run, and the owner still
decides whether anything is pushed or published.
