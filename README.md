# devcontainer-pi-local

A sample [dev container](https://containers.dev) that runs the [Pi coding agent](https://pi.dev)
(`@earendil-works/pi-coding-agent`) with the `pi-local-models` extension, pointed at a local OpenAI-compatible
model server.

Please read our blog post:
https://wwws.nightwatchcybersecurity.com/2027/01/01/good-enough-local-sandboxing/

## Use it

1. Copy [`.devcontainer/`](.devcontainer) into your project.
2. **OPTIONAL**: In `devcontainer.json`, change these if needed: `PI_VERSION`, `PI_LOCAL_MODELS_VERSION` and `LOCAL_LLM_URL` under `containerEnv`.
3. Open the project in a dev container (VS Code "Reopen in Container", or `devcontainer up --workspace-folder .`).
4. Run `pi`. Use `/local-models` to see discovered models and `/local-models-refresh` if the model server
   started after Pi.

| Setting | Default | Meaning |
| --- | --- | --- |
| `PI_VERSION` | `latest` | npm version or dist-tag of `@earendil-works/pi-coding-agent`. Use an exact version to pin. |
| `PI_LOCAL_MODELS_VERSION` | `latest` | npm version or dist-tag of the `pi-local-models` extension. |
| `LOCAL_LLM_URL` | `http://host.docker.internal:8000/v1` | Model server URL, as seen from the container, 8000 for Splash and 1234 for LM Studio. |

To change a setting, edit `devcontainer.json` and rebuild the container.

## What it does

This is roughly based on the official guidance from Pi with the following modifications:
https://docs.earendil.com/pi/latest/containerization

- Uses `mcr.microsoft.com/devcontainers/javascript-node:24-bookworm` instead of `24-bookworm-slim`.
- Uses a per-project Docker volume, `pi-agent-${devcontainerId}` mounted at `/home/node/.pi/agent`, so Pi settings, sessions and extensions survive container rebuilds.
- Adds `--add-host=host.docker.internal:host-gateway` so the host machine is reachable from the container on Linux.

## Requirements and limits

- The port and URL of the model server on the host must match the configuration in the container.
- For some engines like Splash, you need to add `host.docker.internal` to allowed hosts.
- No firewall is set up - if you need better isolation, reconfigure the container.
- Versions of Pi and the local models package default to `latest`, but you can pin them via configuration if necessary.

## Testing

```bash
npm ci        # once, installs the pinned devcontainer CLI and mock server
npm run lint  # shellcheck on post_create.sh
npm test      # builds the container and checks it
```

`npm test` runs `test/devcontainer.test.mjs` with Node's built-in test runner. It builds the container with
`devcontainer up` and runs one test per check with `devcontainer exec`:

- Default URL: `LOCAL_LLM_URL` in `devcontainer.json` is `http://host.docker.internal:8000/v1`.
- Model server: it starts a mock OpenAI-compatible server ([aimock](https://github.com/CopilotKit/aimock)) on the
  host, on a free port and on all interfaces. Inside the container it checks that Pi finds the mock's models
  (`pi --list-models`) and gets a reply (`pi -p hello`). This covers `host.docker.internal`, the `--add-host` line,
  and the extension's URL handling. The test points the extension at the mock by overriding `LOCAL_LLM_URL`.
  These two tests also fail if Pi, the extension, the config file or the agent directory are missing or broken, and a
  failing `post_create.sh` already fails `devcontainer up`.
- Persistence: it writes a file into `~/.pi/agent`, rebuilds the container (same label, so the same volume), and checks
  the file is still there. It runs last, because it replaces the container.

The tests use the CLI and aimock versions pinned in `package.json`. The container gets a unique label, so the run
does not touch containers you opened from VS Code, and it removes its own container, volume and image when it
finishes. It needs Node 22.12 or newer (the devcontainer CLI requires it), Docker and network access. CI runs
the same commands, on Node 24, on every push to `main`, on pull requests, and once a week (Monday 06:00 UTC). The
weekly run catches breaking Pi or extension releases, because the sample installs `latest`. `shellcheck` must be
installed for `npm run lint`.

To try Pi against your own model server, start it on the host on port 8000 (bound to `0.0.0.0`), then run
`pi --list-models` in the container.

## Layout

| Path | Role |
| --- | --- |
| `.devcontainer/` | The sample to copy: `devcontainer.json` and `post_create.sh`. |
| `test/devcontainer.test.mjs` | Builds and checks the sample. Runs locally (`npm test`) and in CI. |
| `package.json`, `package-lock.json` | Pin the devcontainer CLI and the mock server used by the tests. Dependabot keeps them current. |
| `.github/` | The CI workflow and Dependabot settings. |

## License

Copyright 2027 Nightwatch Cybersecurity Research. Licensed under Apache 2.0. See [LICENSE](LICENSE).
