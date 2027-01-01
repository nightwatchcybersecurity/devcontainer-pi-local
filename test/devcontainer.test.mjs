// Builds the sample .devcontainer and checks it, including a run against a mock model server.
// Run with: npm test. Needs Docker and network access. Uses the pinned CLI from node_modules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LLMock } from '@copilotkit/aimock';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'node_modules', '.bin', 'devcontainer');
// A unique id label keeps this run apart from any container you opened from VS Code.
const LABEL = `devcontainer.test=pi-sample-${randomUUID()}`;
const BUILD_TIMEOUT_MS = 15 * 60 * 1000;
const EXEC_TIMEOUT_MS = 2 * 60 * 1000;

// The mock server runs in this process, so everything that talks to the container must be
// asynchronous. A blocking call (spawnSync) would stop the mock from answering.
let mock;

function run(cmd, args, options = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', ...options });
}

// Runs a shell command inside the test container. Resolves with { status, stdout, stderr }.
function exec(command, { env = {} } = {}) {
  const remoteEnv = Object.entries(env).flatMap(([name, value]) => ['--remote-env', `${name}=${value}`]);
  const args = ['exec', '--workspace-folder', ROOT, '--id-label', LABEL, ...remoteEnv, 'bash', '-c', command];
  return new Promise((resolve) => {
    execFile(CLI, args, { encoding: 'utf8', timeout: EXEC_TIMEOUT_MS }, (error, stdout, stderr) => {
      resolve({ status: error ? (error.code ?? 1) : 0, stdout, stderr });
    });
  });
}

function check(name, command, expectedStdout) {
  test(name, async () => {
    const result = await exec(command);
    assert.equal(result.status, 0, `exit ${result.status}\n${result.stdout}\n${result.stderr}`);
    if (expectedStdout !== undefined) {
      assert.equal(result.stdout.trim(), expectedStdout);
    }
  });
}

// Builds and starts the container. Output of the CLI goes to this process's stderr; stdout carries a JSON result.
function devcontainerUp(extraArgs = []) {
  return new Promise((resolve) => {
    const args = ['up', '--workspace-folder', ROOT, '--id-label', LABEL, ...extraArgs];
    const child = spawn(CLI, args, { stdio: ['ignore', 'pipe', 'inherit'], timeout: BUILD_TIMEOUT_MS });
    let stdout = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.on('close', (exitCode) => {
      let containerId;
      try {
        containerId = JSON.parse(stdout.trim().split('\n').pop()).containerId;
      } catch {
        // The result line is missing when the build fails. exitCode reports that.
      }
      resolve({ exitCode, containerId });
    });
  });
}

function dockerLines(args) {
  const result = run('docker', args);
  return result.status === 0 ? result.stdout.split(/\s+/).filter(Boolean) : [];
}

before(async () => {
  assert.equal(run('docker', ['info']).status, 0, 'Docker is not running.');

  // Listen on all interfaces so the container can reach the host through host.docker.internal.
  mock = new LLMock({ port: 0, host: '0.0.0.0' });
  mock.onMessage('hello', { content: 'Hi from the mock server' });
  await mock.start();

  const up = await devcontainerUp();
  assert.equal(up.exitCode, 0, 'devcontainer up failed');
});

after(async () => {
  if (mock) await mock.stop();

  const ids = dockerLines(['ps', '-aq', '--filter', `label=${LABEL}`]);
  if (ids.length === 0) return;
  // Only remove images the CLI built (vsc-*). Never remove the base image.
  const images = dockerLines(['inspect', '-f', '{{.Config.Image}}', ...ids]).filter((name) => name.startsWith('vsc-'));
  const volumes = dockerLines([
    'inspect', '-f', '{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}} {{end}}{{end}}', ...ids,
  ]);
  run('docker', ['rm', '-f', ...ids]);
  if (volumes.length > 0) run('docker', ['volume', 'rm', ...volumes]);
  if (images.length > 0) run('docker', ['rmi', ...images]);
});

// The two mock server tests below override LOCAL_LLM_URL, so this is the only check of the default in devcontainer.json.
// Pi, the extension, the config file and the agent directory are covered by those tests and by post_create.sh.
check('default local model url is set', 'printenv LOCAL_LLM_URL', 'http://host.docker.internal:8000/v1');

// The extension reads LOCAL_LLM_URL at runtime, so point it at the mock server's port.
function mockEnv() {
  return { LOCAL_LLM_URL: `http://host.docker.internal:${mock.port}/v1` };
}

test('pi discovers models from the mock server', async () => {
  const result = await exec('pi --list-models', { env: mockEnv() });
  assert.equal(result.status, 0, `exit ${result.status}\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /local-model\s+gpt-4o\b/);
});

// Print mode waits for stdin to close when it is not a terminal, so redirect it from /dev/null.
test('pi gets a reply from the mock server', async () => {
  const result = await exec('pi -p hello --model local-model/gpt-4o </dev/null', { env: mockEnv() });
  assert.equal(result.status, 0, `exit ${result.status}\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /Hi from the mock server/);
});

// Runs last, because it replaces the container. The volume is named after the id label, so a rebuilt
// container with the same label gets the same volume.
test('files in the agent directory survive a container rebuild', { timeout: BUILD_TIMEOUT_MS }, async () => {
  const write = await exec('echo persisted > "$HOME/.pi/agent/persist-marker"');
  assert.equal(write.status, 0, `exit ${write.status}\n${write.stdout}\n${write.stderr}`);
  const oldContainers = dockerLines(['ps', '-aq', '--filter', `label=${LABEL}`]);

  const rebuilt = await devcontainerUp(['--remove-existing-container']);
  assert.equal(rebuilt.exitCode, 0, 'devcontainer up --remove-existing-container failed');
  const newContainers = dockerLines(['ps', '-aq', '--filter', `label=${LABEL}`]);
  assert.equal(newContainers.length, 1, 'expected one container after the rebuild');
  assert.notEqual(newContainers[0], oldContainers[0], 'the container was not replaced');

  const read = await exec('cat "$HOME/.pi/agent/persist-marker"');
  assert.equal(read.status, 0, `exit ${read.status}\n${read.stdout}\n${read.stderr}`);
  assert.equal(read.stdout.trim(), 'persisted');
});
