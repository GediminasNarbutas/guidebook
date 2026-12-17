// Turns setup answers and templates into new project files. Never writes .guidebook/config.json, the trust
// record, Claude settings, .claude.json or a plugin file, never overwrites a file, never passes an answer to a shell.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detect, defaultGit } from './detect.mjs';

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'templates');
const SPEC = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'questions.json'), 'utf8'));
const QUESTION_IDS = SPEC.questions.map((q) => q.id);
const KNOWN_IDS = new Set([...QUESTION_IDS, ...SPEC.facts.map((f) => f.id)]);
const DEFAULT_SCANS = SPEC.questions.find((q) => q.id === 'scans').default;
const PINS = JSON.parse(fs.readFileSync(path.join(TEMPLATES, 'pins.json'), 'utf8'));
const OS = { linux: 'ubuntu-latest', windows: 'windows-latest', macos: 'macos-latest' };
const PINNED_RUNTIME = { node: /^26(\.\d+)*$/, python: /^3\.12(\.\d+)*$/ };
const PRESETS = ['node', 'python', 'go', 'docker', 'other'];
const COMMANDS = [['install', 'cmdInstall'], ['lint', 'cmdLint'], ['typecheck', 'cmdTypecheck'], ['test', 'cmdTest'], ['e2e', 'cmdE2e'], ['build', 'cmdBuild']];
const COMMAND_KEYS = [...COMMANDS.map(([, k]) => k), 'startCommand'];
const CHECK = 'node scripts/check.mjs';
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', 'vendor', 'dist']);
const TEST_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$|_test\.go$|(^|\/)test_[^/]*\.py$|_test\.py$)/;

// What exists in the project: the full detect() of detect.mjs, run here and never read from a file.
// Only the remote needs git; every other git question is answered "unknown" so render stays fast.
// A caller (a test) may pass its own object instead: { exists(rel), hasTests, found?: { kind: path }, owner?, planPath?, workflows?, suggest? }.
// planPath: the configured plan path when its file is missing. workflows: every detected workflow path.
// suggest: { ci, release }, detect's candidate paths best first; only the order of the options shown to the owner.
const FOUND_KEYS = ['plan', 'dependabot', 'dockerfile', 'changelog', 'readme', 'security'];
const GITHUB_REMOTE = /^(?:[a-z+]+:\/\/)?(?:git@)?github\.com[:/]([A-Za-z0-9._-]+)\//i;
export function scan(projectDir) {
  const root = path.resolve(projectDir);
  const exists = (rel) => fs.existsSync(path.join(root, ...rel.split('/')));
  const { items } = detect(root, (dir, args) => (args[0] === 'remote' ? defaultGit(dir, args) : null));
  const found = {};
  for (const k of FOUND_KEYS) {
    const it = items[k];
    const v = it.status === 'missing' ? null : Array.isArray(it.value) ? it.value[0] : (it.value ?? it.source);
    found[k] = typeof v === 'string' && v ? v.replace(/\\/g, '/') : null;
  }
  const owner = items.remote.status === 'found' ? GITHUB_REMOTE.exec(items.remote.value.url ?? '')?.[1] ?? null : null;
  let seen = 0;
  const walk = (dir, rel, depth) => {
    if (depth > 6 || seen > 5000) return false;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      seen++;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && walk(path.join(dir, e.name), r, depth + 1)) return true;
      } else if (TEST_FILE.test(r)) return true;
    }
    return false;
  };
  const workflows = items.workflows.status === 'found' ? Object.keys(items.workflows.value) : [];
  const suggest = Object.fromEntries(['ci', 'release'].map((k) => [k, items[k].status === 'found' ? items[k].value : []]));
  const planPath = items.plan.status === 'missing' && typeof items.plan.value === 'string' ? items.plan.value : null;
  return { exists, hasTests: walk(root, '', 0), found, owner, planPath, workflows, suggest };
}

// {{key}} substitution only, in one pass: values are never read as templates.
// `${{ ... }}` is a GitHub expression, not a placeholder: it is left alone.
const KEY = /(?<!\$)\{\{\s*([\w.:/-]+)\s*\}\}/g;
export function fill(template, values) {
  if (/(?<!\$)\{\{/.test(template.replace(KEY, ''))) throw new Error('template has a malformed placeholder');
  return template.replace(KEY, (_, k) => {
    if (!Object.hasOwn(values, k)) throw new Error(`unresolved placeholder {{${k}}}`);
    return String(values[k]);
  });
}

// Like fill, but a line holding only an empty placeholder is dropped (optional workflow blocks).
function fillLines(template, values) {
  return fill(template.replace(/^\{\{(\w+)\}\}\n/gm, (m, k) => (Object.hasOwn(values, k) && values[k] === '' ? '' : m)), values);
}

const domainRuleLines = (a) => str(a.domainRules).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (v) => str(v).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join('; ');
// A task is `- [ ] **<header>.** <details>`: an item is the header, or [header, details]. The header stays within 80 characters.
const tick = (items) => items.map((t) => { const [header, details] = [t].flat(); return `- [ ] **${header}**${details ? ` ${details}` : ''}`; }).join('\n');

function checkSteps(a) {
  const keys = [['lint', 'cmdLint'], ['typecheck', 'cmdTypecheck'], ['test', 'cmdTest'], ['build', 'cmdBuild']];
  if (a.e2eInCi === 'ci') keys.splice(3, 0, ['e2e', 'cmdE2e']);
  return keys.filter(([, k]) => str(a[k]).trim()).map(([n, k]) => [n, a[k]]);
}

function tools(a) {
  const rt = str(a.runtime).trim() || 'see the project files';
  return { node: `Node ${rt}, npm`, python: `Python ${rt}, uv`, go: `Go ${rt}` }[a.preset] ?? 'see the commands in CLAUDE.md';
}

// Where a file kind lives in the project, or null. Detect's path wins; a caller's own object falls back to the fixed path.
const FIXED = { plan: 'docs/PLAN.md', ci: '.github/workflows/ci.yml', release: '.github/workflows/release.yml', dependabot: '.github/dependabot.yml', dockerfile: 'Dockerfile', changelog: 'CHANGELOG.md', readme: 'README.md', security: 'SECURITY.md' };
// The CI and release workflows are the owner's answers only (see resolveWorkflows): null means setup renders its own.
const at = (d, kind) => (kind === 'ci' || kind === 'release' ? d.chosen?.[kind] ?? null
  : d.found?.[kind] ?? (d.found ? null : d.exists(FIXED[kind]) ? FIXED[kind] : null));
// A workflow row setup does not render: its name is held by a file the owner did not name, or (release) there is no CI to query.
const skipCi = (d) => Boolean(d.taken?.ci);
const skipRelease = (d) => Boolean(d.taken?.release) || (skipCi(d) && !d.chosen?.release);
const CI_FILE = /^[A-Za-z0-9._-]+\.ya?ml$/i;
// The file name of the CI workflow the release query asks about: the detected one, else the one setup renders.
function ciFileOf(d) {
  const p = at(d, 'ci');
  if (!p) return 'ci.yml';
  const name = p.split('/').pop();
  if (!CI_FILE.test(name)) throw new Error('the CI workflow file name must match [A-Za-z0-9._-]+.yml or .yaml: rename it, then run setup again');
  return name;
}
// The owner decides which workflow is CI and which releases: ciWorkflow and releaseWorkflow hold a detected
// workflow file name (or path) or `none` (setup renders its own). Without workflow files both are `none`.
// A missing answer throws with the options, detect's suggestions first, so the skill can ask.
const WORKFLOW_FACTS = [['ci', 'ciWorkflow'], ['release', 'releaseWorkflow']];
function resolveWorkflows(a, d) {
  const all = (Array.isArray(d.workflows) ? d.workflows : []).map((p) => String(p).replace(/\\/g, '/'));
  const name = (p) => p.split('/').pop();
  const chosen = {};
  const taken = {};
  const unset = [];
  for (const [kind, fact] of WORKFLOW_FACTS) {
    if (!Object.hasOwn(a, fact) || a[fact] === undefined || a[fact] === null) {
      if (!all.length) { chosen[kind] = null; continue; }
      const first = (d.suggest?.[kind] ?? []).map((p) => String(p).replace(/\\/g, '/')).filter((p) => all.includes(p));
      const options = [...new Set([...first, ...all])].map(name);
      unset.push(`${fact} is not set: answer with one of [${[...options, 'none'].join(', ')}]`);
      continue;
    }
    const want = str(a[fact]);
    const pick = all.find((p) => p === want || name(p) === want);
    if (want !== 'none' && !pick) throw new Error(`${fact} must be a detected workflow file or none, one of: ${[...all.map(name), 'none'].join(', ')}`);
    chosen[kind] = pick ?? null;
    // `none` while a file holds the name setup would use (ci.yml or ci.yaml, any case): setup creates no second file, the plan says so.
    if (want === 'none') {
      const same = new RegExp(`^${kind}\\.ya?ml$`, 'i');
      taken[kind] = all.map(name).find((n) => same.test(n)) ?? (d.exists(FIXED[kind]) ? name(FIXED[kind]) : null);
    }
  }
  if (unset.length) throw new Error(`${unset.join('; ')}`);
  return { ...d, chosen, taken };
}
// The plan row's path: the detected plan, else the configured planPath (relative and inside the project), else docs/PLAN.md.
function planRow(d, projectDir) {
  const p = at(d, 'plan') ?? d.planPath ?? FIXED.plan;
  if (p === FIXED.plan) return p;
  const rel = String(p).replace(/\\/g, '/');
  try {
    if (/^\/|^[A-Za-z]:/.test(rel)) throw new Error('absolute');
    safePath(rel, projectDir);
  } catch {
    throw new Error('planPath in .guidebook/config.json must be a relative path inside the project, and not the config file');
  }
  return path.posix.normalize(rel);
}
const NAME_PART = /^[A-Za-z0-9._-]+$/;
// The module path for `go mod init`: the GitHub owner from the remote and the repository name, else a placeholder the skill asks about.
function modulePath(a, d) {
  const repo = oneLine(a.repoName);
  return typeof d.owner === 'string' && NAME_PART.test(d.owner) && NAME_PART.test(repo) ? `github.com/${d.owner}/${repo}` : '<module path>';
}

// Tasks M0 lists for setup.
const NO_STEPS_TASK = ["Add the project's check commands to `scripts/check.mjs`.", 'None are configured.'];
const LOCK_TASKS = [
  ['node', 'package-lock.json', () => 'Run `npm install --package-lock-only` and commit the lockfile.'],
  ['python', 'uv.lock', () => 'Run `uv lock` and commit `uv.lock`.'],
  ['go', 'go.mod', (a, d) => ['Create `go.mod` and commit it.', `Run \`go mod init ${modulePath(a, d)}\`.`]],
];
// The block of .gitignore entries per preset, and the entry whose absence from an existing .gitignore the plan names.
const GITIGNORE_BLOCK = {
  node: ['node_modules/', 'dist/', 'coverage/', '*.log'],
  python: ['.venv/', '__pycache__/', '*.pyc', '.ruff_cache/', '.pytest_cache/', 'dist/', 'build/', '*.egg-info/'],
  go: ['bin/', '*.test', '*.out'],
};
const GITIGNORE_MAIN = { node: ['node_modules/', /^\/?node_modules\/?$/], python: ['.venv', /^\/?\.venv\/?$/] };
const MAX_GITIGNORE = 256 * 1024;
// The lines of the project's .gitignore, or null when it is missing; an unreadable, oversized or non-regular one reads as no lines.
function readGitignore(projectDir) {
  const full = path.join(path.resolve(projectDir), '.gitignore');
  let st;
  try { st = fs.lstatSync(full); } catch { return null; }
  if (!st.isFile() || st.size > MAX_GITIGNORE) return [];
  try { return fs.readFileSync(full, 'utf8').split(/\r?\n/).map((l) => l.trim()); } catch { return []; }
}
function setupTasks(a, d) {
  const tasks = LOCK_TASKS.filter(([preset, file]) => a.preset === preset && !d.exists(file)).map(([, , task]) => task(a, d));
  const main = GITIGNORE_MAIN[a.preset];
  if (main && Array.isArray(d.gitignore) && !d.gitignore.some((l) => main[1].test(l))) tasks.push(`Add \`${main[0]}\` to \`.gitignore\`.`);
  if (!str(a.check).trim() && !checkSteps(a).length && !d.exists('scripts/check.mjs')) tasks.push(NO_STEPS_TASK);
  if (d.taken?.ci) tasks.push(['Add a CI workflow that runs the check command.', `\`${d.taken.ci}\` holds the name \`ci.yml\`, so setup did not create one.`]);
  if (d.taken?.release) tasks.push(['Add a tag release workflow.', `\`${d.taken.release}\` holds the name \`release.yml\`, so setup did not create one.`]);
  else if (skipRelease(d)) tasks.push(['Add a tag release workflow.', `Setup did not create one, because no CI workflow of its own runs the check command (\`${d.taken.ci}\` holds the name \`ci.yml\`).`]);
  if (at(d, 'ci') && !at(d, 'release')) tasks.push(['Confirm the CI workflow runs on pushes to the default branch.', `\`${ciFileOf(d)}\` must: the release workflow requires a successful run for the tagged commit.`]);
  tasks.push(['Harden the GitHub repository.', 'Ruleset on the default branch, tag protection for `v*`, and private vulnerability reporting where it applies.']);
  if (a.repoVisibility === 'public') tasks.push('Choose a licence and add the LICENSE file.');
  if (['docker', 'other'].includes(a.preset)) tasks.push('Add a dependency audit for this stack to CI.');
  if (a.image === 'yes' && !dockerfileWanted(a) && !at(d, 'dockerfile')) tasks.push(['Write the Dockerfile for the container image.', 'Multi-stage, base image pinned by digest, non-root user, a healthcheck and the start command. Setup only generates one for Node 26 and Python 3.12; then add the image scan job to CI.']);
  return tasks;
}

const scansOf = (a) => (Array.isArray(a.scans) ? a.scans : [
  ...DEFAULT_SCANS.base,
  ...(a.repoVisibility === 'public' ? DEFAULT_SCANS.publicRepo : []),
  ...(a.access === 'public' ? DEFAULT_SCANS.publicAccess : []),
]);
// A start command that begins with a package manager, after any `exec` or VAR=value prefixes.
const PM_PREFIX = '(?:(?:exec|env|[A-Za-z_]\\w*=(?:"[^"]*"|\'[^\']*\'|\\S*))\\s+)*';
const NEEDS_PM = new RegExp(`^${PM_PREFIX}(?:(?:ba|da)?sh\\s+-c\\s+["']?\\s*${PM_PREFIX})?(?:npm|npx|yarn|pnpm|corepack)(?:\\s|$|["'])`);
const dockerfileWanted = (a) => a.image === 'yes' && PINNED_RUNTIME[a.preset]?.test(str(a.runtime).trim()) === true;
// An image is built only when a Dockerfile is rendered or already there.
const imageBuilt = (a, d) => a.image === 'yes' && (dockerfileWanted(a) || at(d, 'dockerfile'));

const ECOSYSTEM = { node: ['npm', 'npm'], python: ['uv', 'python'], go: ['gomod', 'go-modules'] };
const dependabotEntry = ([eco, group]) => `  - package-ecosystem: ${eco}\n    directory: /\n    schedule:\n      interval: weekly\n    groups:\n      ${group}:\n        patterns:\n          - "*"`;

// Values for the workflow, Dockerfile and Dependabot templates. Fragments are filled here, once.
function workflowValues(a, d) {
  const scans = scansOf(a);
  const rt = str(a.runtime).trim();
  const image = imageBuilt(a, d);
  const targets = [...new Set((Array.isArray(a.targets) ? a.targets : []).filter((t) => Object.hasOwn(OS, t)))];
  const base = {
    os: `[${(targets.length ? targets : ['linux']).map((t) => OS[t]).join(', ')}]`,
    defaultBranch: str(a.defaultBranch).trim() || 'main',
    nodeVersion: rt || 'lts/*',
    pythonWith: rt ? `          python-version: "${rt}"` : '',
    goVersionLine: rt ? `go-version: "${rt}"` : 'go-version-file: go.mod',
    cmdInstallLine: str(a.cmdInstall).trim(),
    codeqlLanguages: `${{ node: 'javascript-typescript, ', python: 'python, ', go: 'go, ' }[a.preset] ?? ''}actions`,
    imageName: str(a.imageName).trim(),
    ciFile: at(d, 'release') ? 'ci.yml' : ciFileOf(d),
  };
  const f = (name) => fillLines(part(name), base).replace(/\n+$/, '');
  const jobs = [];
  if (scans.includes('secrets')) jobs.push(f('ci.job.gitleaks.tmpl'));
  if (scans.includes('audit') && ECOSYSTEM[a.preset]) jobs.push(f(`ci.job.audit.${a.preset}.tmpl`));
  if (scans.includes('codeql')) jobs.push(f('ci.job.codeql.tmpl'));
  if (scans.includes('imageScan') && image) jobs.push(f('ci.job.trivy.tmpl'));
  const ecosystems = [ECOSYSTEM[a.preset], dockerfileWanted(a) || at(d, 'dockerfile') ? ['docker', 'docker-images'] : null].filter(Boolean).map(dependabotEntry);
  const port = str(a.port).trim();
  const endpoint = str(a.healthEndpoint).trim();
  const url = `http://127.0.0.1:${port}${endpoint}`;
  const probe = {
    node: ['node', '-e', `fetch('${url}').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))`],
    python: ['python', '-c', `import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('${url}', timeout=3).status == 200 else 1)`],
  }[a.preset] ?? [];
  return {
    ...base,
    ciSetup: ['node', 'python', 'go'].includes(a.preset) ? f(`ci.setup.${a.preset}.tmpl`) : '',
    install: base.cmdInstallLine ? f('ci.install.tmpl') : '',
    jobs: jobs.map((j) => `\n${j}`).join('\n'),
    ecosystems: ecosystems.join('\n'),
    packagesPermission: image ? '      packages: write # push the image to ghcr.io' : '',
    imageSteps: image ? f('release.image.tmpl') : '',
    digestEnv: image ? '          DIGEST: ${{ steps.build.outputs.digest }}' : '',
    digestNote: image ? '          printf \'\\nImage digest: %s\\n\' "$DIGEST" >> "$RUNNER_TEMP/notes.md"' : '',
    port,
    healthcheckJson: JSON.stringify(probe),
    startJson: JSON.stringify(['sh', '-c', str(a.startCommand).trim()]),
  };
}

function deployment(a) {
  const say = (v) => oneLine(v);
  // An empty answer or "not decided" (any case) is no decision yet.
  const decided = (v) => say(v) !== '' && say(v).toLowerCase() !== 'not decided';
  if (!say(a.deployTarget)) return tick(['Decide the deployment target, trigger and rollback with the owner.']);
  const tasks = [
    decided(a.deployTarget) ? ['Write and test the deployment.', `Target: ${say(a.deployTarget)}.`] : 'Decide where the project is deployed.',
    decided(a.deployTrigger) ? ['Set up the deployment trigger.', `Trigger: ${say(a.deployTrigger)}.`] : 'Decide what triggers a deployment.',
    decided(a.deployRollback) ? ['Test the rollback.', `Rollback: ${say(a.deployRollback)}.`] : 'Decide how a deployment is rolled back.',
  ];
  if (say(a.healthEndpoint)) tasks.push(['Check the health endpoint after each deployment.', `Endpoint: ${say(a.healthEndpoint)}.`]);
  return tick(tasks);
}

const SCAN_NAMES = [['codeql', 'CodeQL'], ['audit', 'dependency audit'], ['imageScan', 'image scan'], ['secrets', 'secret scan']];
// "A", "A and B", "A, B and C".
const listOf = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(''));
function securityMilestone(a) {
  const scans = scansOf(a);
  if (!scans.includes('securityMilestone')) return '';
  const named = SCAN_NAMES.filter(([id]) => scans.includes(id)).map(([, n]) => n);
  return `### M2 Security\n\n${tick([
    'Turn on GitHub private vulnerability reporting.',
    ...(named.length ? [['Read the scan results and fix what they report.', `Scans: ${listOf(named)}.`]] : []),
  ])}\n\n`;
}

function values(a, d, date) {
  const name = oneLine(a.repoName) || 'project';
  const check = str(a.check).trim() || CHECK;
  const commandLines = COMMANDS.filter(([, k]) => str(a[k]).trim()).map(([n, k]) => `- ${n[0].toUpperCase()}${n.slice(1)}: \`${oneLine(a[k])}\`\n`).join('');
  const shown = (v) => (Array.isArray(v) ? v.map(oneLine).join(', ') : typeof v === 'string' ? oneLine(v) : v === null || v === undefined ? '' : String(v));
  const lines = QUESTION_IDS.filter((k) => !/token|password|secret/i.test(k) && shown(a[k]) !== '').map((k) => `   - ${k}: ${shown(a[k])}`);
  const decisions = `1. ${date}, owner, guidebook:setup answers:\n${lines.join('\n')}`;
  return {
    name,
    useCase: oneLine(a.useCase) || name,
    check,
    steps: JSON.stringify(checkSteps(a), null, 2),
    setupTasks: tick(setupTasks(a, d)),
    deployment: deployment(a),
    securityMilestone: securityMilestone(a),
    decisions,
    tools: tools(a),
    startLine: str(a.startCommand).trim() ? `- Start: \`${oneLine(a.startCommand)}\`\n` : '',
    gitignorePreset: (GITIGNORE_BLOCK[a.preset] ?? []).join('\n'),
    stack: `${a.preset}${str(a.runtime).trim() ? ` ${oneLine(a.runtime)}` : ''}`,
    commandLines,
    domainRules: domainRuleLines(a).length ? domainRuleLines(a).map((l) => `\n  - ${l}`).join('') : ' none',
    ...workflowValues(a, d),
    reporting: a.repoVisibility === 'public'
      ? 'Use GitHub private vulnerability reporting: open the Security tab of this repository and choose Report a vulnerability. Do not open a public issue.'
      : 'Report it to the repository owner directly. Do not open an issue.',
  };
}

// The answers as stored: the resulting workflow state, so a re-run names setup's own files instead of `none`.
const SETUP_JSON = (a, state = {}) => `${JSON.stringify(Object.fromEntries(Object.entries({ ...a, ...state }).filter(([k]) => KNOWN_IDS.has(k))), null, 2)}\n`;

// A name for package.json and pyproject.toml: the repository name when it is a plain package name.
const pkgName = (a) => (/^[a-z0-9][a-z0-9._-]*$/.test(str(a.repoName).trim()) ? str(a.repoName).trim() : 'app');
const PACKAGE_JSON = (a) => `${JSON.stringify({ name: pkgName(a), private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`;
const PYPROJECT = (a) => {
  const rt = str(a.runtime).trim();
  return `[project]\nname = "${pkgName(a)}"\nversion = "0.1.0"\n${rt ? `requires-python = ">=${rt}"\n` : ''}dependencies = []\n\n[dependency-groups]\ndev = ["ruff"]\n`;
};

// Each entry: output path, template parts (a `.tmpl` file name or inline text), when to render it.
// `propose` entries return content with action `propose` when the file exists. `raw` gives content directly.
const STUB = { node: ['tests/smoke.test.mjs', 'stub.node.tmpl'], python: ['tests/test_smoke.py', 'stub.python.tmpl'], go: ['internal/smoke/smoke_test.go', 'stub.go.tmpl'] };
export const MANIFEST = [
  { kind: 'plan', path: 'docs/PLAN.md', parts: ['plan.md.tmpl'], when: () => true },
  { path: 'docs/OPEN-QUESTIONS.md', parts: ['open-questions.md.tmpl'], when: () => true },
  { kind: 'changelog', path: 'CHANGELOG.md', parts: ['changelog.md.tmpl'], when: () => true },
  { path: 'scripts/check.mjs', parts: ['check.mjs.tmpl'], when: (a) => !str(a.check).trim() },
  { path: '.githooks/pre-push', parts: ['pre-push.tmpl'], when: (a) => a.prePushHook === 'yes' },
  { path: '.guidebook/setup.json', raw: SETUP_JSON, when: () => true },
  { path: 'package.json', raw: PACKAGE_JSON, when: (a, d) => a.preset === 'node' && !d.exists('package.json') },
  { path: 'pyproject.toml', raw: PYPROJECT, when: (a, d) => a.preset === 'python' && !d.exists('pyproject.toml') },
  { kind: 'readme', path: 'README.md', parts: ['# {{name}}\n\n{{useCase}}\n\n', 'readme-develop.md.tmpl'], proposeParts: ['readme-develop.md.tmpl'], propose: true, when: () => true },
  { path: 'CLAUDE.md', parts: ['claude-block.md.tmpl'], propose: true, when: () => true },
  { kind: 'security', path: 'SECURITY.md', parts: ['security.md.tmpl'], when: () => true },
  { kind: 'ci', path: '.github/workflows/ci.yml', parts: ['ci.base.yml.tmpl'], lines: true, when: (a, d) => !skipCi(d) },
  { kind: 'release', path: '.github/workflows/release.yml', parts: ['release.yml.tmpl'], lines: true, when: (a, d) => !skipRelease(d) },
  { kind: 'dependabot', path: '.github/dependabot.yml', parts: ['dependabot.yml.tmpl'], lines: true, when: (a) => scansOf(a).includes('dependabot') },
  { kind: 'dockerfile', path: 'Dockerfile', parts: (a) => [`Dockerfile.${a.preset}.tmpl`], when: (a) => dockerfileWanted(a) },
  { path: '.gitignore', parts: ['gitignore.tmpl'], lines: true, when: () => true },
  { path: '.dockerignore', parts: ['dockerignore.tmpl'], when: (a) => dockerfileWanted(a) },
  ...Object.values(STUB).map(([p, t]) => ({ path: p, parts: [t], when: (a, d) => STUB[a.preset]?.[0] === p && !d.hasTests })),
];

// {{pin:owner/repo}} becomes `owner/repo@<sha> # <version>`; an image pin becomes `image@sha256:<digest>`.
// {{pinver:ref}} gives the version only, for a tool that has no sha (an entry without `sha`).
function resolvePins(text) {
  return text.replace(/\{\{pinver:([\w.:/-]+)\}\}/g, (_, ref) => {
    const pin = PINS.find((p) => p.ref === ref);
    if (!pin) throw new Error(`no pin for ${ref}`);
    return pin.version;
  }).replace(/\{\{pin:([\w.:/-]+)\}\}/g, (_, ref) => {
    const pin = PINS.find((p) => p.sha && (ref === p.ref || (!ref.includes(':') && ref.startsWith(`${p.ref}/`))));
    if (!pin) throw new Error(`no pin for ${ref}`);
    return pin.sha.startsWith('sha256:') ? `${ref}@${pin.sha}` : `${ref}@${pin.sha} # ${pin.version}`;
  });
}

function part(p) {
  if (!p.endsWith('.tmpl')) return p;
  return resolvePins(fs.readFileSync(path.join(TEMPLATES, p), 'utf8').replace(/\r\n/g, '\n'));
}

// The owner's files besides the config: the grant of auto, Claude settings and installed plugins.
const OWNER_FILE = /(^|\/)(guidebook\/trust\.json|\.claude\.json|\.claude\/(settings[^/]*\.json|plugins(\/.*)?))$/;
// Refuses the config and the owner's files (any case or slash style) and any path outside the project.
function safePath(rel, projectDir) {
  const root = path.resolve(projectDir);
  const full = path.resolve(root, String(rel).replace(/\\/g, '/'));
  const flat = full.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
  if (/(^|\/)\.guidebook\/config\.json(:[^/]*)?[. ]*$/.test(flat)) throw new Error('render never writes .guidebook/config.json');
  // Windows opens the same file with trailing dots, spaces or a :stream
  const plain = flat.split('/').map((x) => x.replace(/(?!^):.*$/, '').replace(/(?<=[^. ])[. ]+$/, '')).join('/');
  if (OWNER_FILE.test(plain)) throw new Error(`render never writes ${rel}`);
  const rel2 = path.relative(root, full);
  if (!rel2 || rel2.startsWith('..') || path.isAbsolute(rel2)) throw new Error(`path is outside the project: ${rel}`);
  return full;
}

const today = () => new Date().toISOString().slice(0, 10);

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f\u0085\u2028\u2029]/;
const MARKDOWN = /`|<!--|-->/;
const SECRET = /ghp_[A-Za-z0-9]{20,}|github_pat_|gho_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|Bearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY|:\/\/[^\/\s:@]+:[^\/\s@]+@/;
const MULTI_LINE = new Set(['domainRules']);

// One function for every answer that reaches a rendered file. Errors name the answer, never its value.
function sanitise(a) {
  for (const [k, v] of Object.entries(a)) {
    const items = Array.isArray(v) ? v : [v];
    for (const item of items) {
      if (typeof item !== 'string') continue;
      const text = MULTI_LINE.has(k) ? item.replace(/\r\n/g, '\n') : item;
      if (!MULTI_LINE.has(k) && /[\r\n]/.test(text)) throw new Error(`${k} must be one line: it contains a newline`);
      if (CONTROL.test(text)) throw new Error(`${k} contains a control character`);
      if (!KNOWN_IDS.has(k) && k !== 'check') continue;
      if (MARKDOWN.test(text)) throw new Error(`${k} must not contain a backtick or an HTML comment marker`);
      if (SECRET.test(text)) throw new Error(`${k} looks like a secret: refusing to write it`);
    }
  }
}

function check(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error('answers must be an object');
  if (!PRESETS.includes(a.preset)) throw new Error(`unknown preset: ${a.preset}`);
  sanitise(a);
  for (const k of [...COMMAND_KEYS, 'check', 'runtime', 'imageName', 'port', 'healthEndpoint']) if (str(a[k]).includes('${{')) throw new Error(`${k} must not contain a GitHub expression`);
  if (str(a.runtime).trim() && !/^[\w.+-]+$/.test(str(a.runtime).trim())) throw new Error('runtime may hold only letters, digits and . + - _');
  const branch = str(a.defaultBranch).trim();
  if (branch && (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes('..'))) throw new Error('defaultBranch must match [A-Za-z0-9._/-]+');
  if (a.image === 'yes') {
    const name = str(a.imageName).trim();
    if (!/^[a-z0-9._/-]+$/.test(name) || name.includes('..')) throw new Error('imageName must match [a-z0-9._/-]+');
    const port = str(a.port).trim();
    if (port && !/^\d{1,5}$/.test(port)) throw new Error('port must be digits');
    if (PINNED_RUNTIME[a.preset]) {
      if (!port) throw new Error('port is required for an image');
      if (!str(a.startCommand).trim()) throw new Error('startCommand is required for an image');
      if (!/^\/[\w.~/-]*$/.test(str(a.healthEndpoint).trim())) throw new Error('healthEndpoint must be a path such as /health');
    }
  }
}

const MARKERS = /<!-- guidebook:start -->[\s\S]*?<!-- guidebook:end -->/;
// A proposed content that the file already holds (README: the Develop text; CLAUDE.md: the marker block) changes nothing.
function alreadyThere(rel, content, projectDir) {
  let text;
  try { text = fs.readFileSync(safePath(rel, projectDir), 'utf8').replace(/\r\n/g, '\n'); } catch { return false; }
  const want = content.replace(/\r\n/g, '\n').trim();
  if (!want) return false;
  return MARKERS.test(want) ? MARKERS.exec(text)?.[0] === want.match(MARKERS)[0] : text.includes(want);
}

// The invariant, held here for every row: a kind the project already has is never created again (the row
// shows its path), a row whose own path is on disk is never create, and no path is listed twice.
export function plan(answers, projectDir, scanned = scan(projectDir), opts = {}) {
  check(answers);
  const date = opts.date ?? today();
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error(`invalid date, expected YYYY-MM-DD: ${date}`);
  const detected = { ...resolveWorkflows(answers, scanned), gitignore: readGitignore(projectDir) };
  // Only the generated Node image lacks the package managers; the project's own Dockerfile may use them.
  if (dockerfileWanted(answers) && answers.preset === 'node' && !at(detected, 'dockerfile') && NEEDS_PM.test(str(answers.startCommand).trim())) {
    throw new Error('startCommand must be the direct command, for example node server.mjs: the generated image has no npm, npx, yarn, pnpm or corepack');
  }
  const v = values(answers, detected, date);
  const out = [];
  const listed = new Set();
  for (const e of MANIFEST) {
    if (!e.when(answers, detected)) continue;
    const kindAt = e.kind ? at(detected, e.kind) : null;
    const rowPath = e.kind === 'plan' ? planRow(detected, projectDir) : kindAt ?? e.path;
    const there = kindAt ?? (detected.exists(rowPath) ? rowPath : null);
    // One row per path: a workflow that is both CI and release keeps its CI row only.
    if (listed.has(rowPath.toLowerCase())) continue;
    listed.add(rowPath.toLowerCase());
    safePath(rowPath, projectDir);
    const action = !there ? 'create' : e.propose ? 'propose' : 'exists';
    // An existing release workflow: nothing to render, and the template needs a CI file of its own.
    if (e.kind === 'release' && there) { out.push({ path: rowPath, content: '', action }); continue; }
    const parts = typeof e.parts === 'function' ? e.parts(answers) : e.parts;
    const fillIt = e.lines ? fillLines : fill;
    const content = e.raw ? e.raw(answers) : (action === 'propose' && e.proposeParts ? e.proposeParts : parts).map((p) => fillIt(part(p), v)).join('');
    out.push({ path: rowPath, content, action: action === 'propose' && alreadyThere(rowPath, content, projectDir) ? 'exists' : action });
  }
  // A workflow setup creates is what the project holds from now on: store its name, not the answer `none`.
  const state = {};
  for (const [kind, fact] of WORKFLOW_FACTS) {
    const row = out.find((e) => e.action === 'create' && e.path === FIXED[kind]);
    if (row && MANIFEST.some((m) => m.kind === kind && m.path === row.path)) state[fact] = row.path.split('/').pop();
  }
  const stored = out.find((e) => e.path === '.guidebook/setup.json' && e.action === 'create');
  if (stored) stored.content = SETUP_JSON(answers, state);
  return out;
}

// Refuses a symbolic link or junction in any existing folder on the way to the target,
// and a target whose real folder is outside the real project folder.
function assertNoLinks(full, projectDir) {
  const root = path.resolve(projectDir);
  let cur = root;
  let deepest = root;
  for (const part of path.relative(root, path.dirname(full)).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, part);
    let st;
    try { st = fs.lstatSync(cur); } catch (err) { if (err.code === 'ENOENT') break; throw err; }
    if (st.isSymbolicLink()) throw new Error(`refusing to write through a link: ${path.relative(root, cur)}`);
    deepest = cur;
  }
  const rel = path.relative(fs.realpathSync(root), fs.realpathSync(deepest));
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`path resolves outside the project: ${path.relative(root, full)}`);
}

export function write(list, projectDir) {
  const targets = list.map((e) => ({ e, full: safePath(e.path, projectDir) }));
  for (const { e, full } of targets) if (e.action === 'create') assertNoLinks(full, projectDir);
  const written = [];
  for (const { e, full } of targets) {
    if (e.action !== 'create') continue;
    fs.mkdirSync(path.dirname(full), { recursive: true });
    try {
      fs.writeFileSync(full, e.content, { flag: 'wx', mode: e.path.startsWith('.githooks/') ? 0o755 : 0o644 });
      written.push(e.path);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  return written;
}

export function main(argv) {
  try {
    const [dir, file] = argv.slice(2).filter((x, i, all) => !x.startsWith('--') && all[i - 1] !== '--date');
    if (!dir || !file) throw new Error('usage: render.mjs <projectDir> <answersFile> [--write]');
    const di = argv.indexOf('--date');
    const list = plan(JSON.parse(fs.readFileSync(file, 'utf8')), dir, undefined, di >= 0 ? { date: argv[di + 1] } : {});
    if (argv.includes('--write')) write(list, dir);
    process.stdout.write(`${JSON.stringify(list)}\n`);
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ error: String(err && err.message ? err.message : err) })}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv);
