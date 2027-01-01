# SDK releases

All four packages in `packages/` ship together. Update their versions in one commit, then run **Publish SDK** manually in GitHub Actions for a dry run.

Publish a stable GitHub Release for that commit with a matching tag such as `v0.1.0`. The workflow checks the versions, runs the tests, packs with pnpm to resolve workspace dependencies, and publishes to npm with provenance. Rerun a partial release to skip versions already on npm.

Each package needs an npm trusted publisher for `Melbourneandrew/remote-cua`, workflow `publish.yml`, with publish permission. Configure this once after the first manual publish. No npm token is stored in GitHub.
