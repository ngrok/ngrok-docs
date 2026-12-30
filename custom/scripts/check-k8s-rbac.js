#!/usr/bin/env node

// Checks that gateway/k8s/installation/permissions.mdx matches the RBAC that
// the ngrok-operator Helm chart grants. It renders the chart with `helm
// template` at the latest stable chart tag, with every feature that adds
// permissions turned on, once in the default all-namespace mode and once with
// watchNamespace set. Then, for each component's ServiceAccount, it compares
// every rule bound to it with the page's tables, checks that each table row sits
// under the Role or ClusterRole the section names, and checks that role's scope.
//
// Set OPERATOR_REF (a tag or branch, for example `main`) to check another ref.
// Without it, charts older than 1.0 are skipped, since the page describes 1.0.
// Needs `git` and `helm` on PATH. Exits 1 and lists every difference on drift.

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
// gray-matter bundles js-yaml; reuse its parser instead of adding a dependency.
const parseYaml = require('gray-matter').engines.yaml.parse;

const REPO = 'ngrok/ngrok-operator';
const TAG_PREFIX = 'helm-chart-ngrok-operator-';
const PAGE = path.join(__dirname, '..', '..', 'gateway', 'k8s', 'installation', 'permissions.mdx');

// The page assumes this release name and namespace.
const RELEASE = 'ngrok-operator';
const NAMESPACE = 'ngrok-operator';
const WATCH_NAMESPACE = 'rbac-check-watched';

// Values that turn on every RBAC template. The rest of the gates default to on.
// The credentials secret only satisfies the chart's private endpoints validation.
const MAX_VALUES = [
  'installCRDs=false',
  'ngrok.features.privateEndpoints.enabled=true',
  'ngrok.credentials.secret.name=rbac-check',
];

// Every value that RBAC templates read. A new one may gate permissions that
// MAX_VALUES doesn't turn on, so the check fails until it's added here.
const KNOWN_RBAC_VALUES = new Set([
  'components.privateEndpointForwarder.serviceAccount.annotations',
  'components.privateEndpointForwarder.serviceAccount.create',
  'crdAccessRoles.annotations',
  'crdAccessRoles.create',
  'ngrok.features.cleanup.enabled',
  'ngrok.features.ingress.enabled',
  'ngrok.features.ingress.watchNamespace',
  'ngrok.features.privateEndpoints.enabled',
]);

// The page's H2 section for each component's ServiceAccount.
const COMPONENTS = {
  'API manager': `${RELEASE}`,
  Agent: `${RELEASE}-agent`,
  'Private endpoint forwarder': `${RELEASE}-private-endpoint-forwarder`,
  'Cleanup hook': `${RELEASE}-cleanup`,
};

// API groups named by the #### headings that split a table by group.
const GROUP_HEADINGS = {
  'Core API': '',
};

function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// Latest stable tag for a prefix, from the tag list of `git ls-remote --tags`.
// Copied from fetch-k8s-changelog.js.
function latestStableTag(lsRemoteOutput, prefix) {
  const pattern = new RegExp(`^${prefix.replace(/[.-]/g, '\\$&')}(\\d+\\.\\d+\\.\\d+)$`);
  const versions = lsRemoteOutput
    .split('\n')
    .map((line) => line.split('refs/tags/')[1])
    .map((tag) => tag && tag.match(pattern))
    .filter(Boolean)
    .map((m) => m[1])
    .sort(compareVersions);
  if (versions.length === 0) {
    throw new Error(`No stable release tag found for ${prefix}*`);
  }
  return `${prefix}${versions[versions.length - 1]}`;
}

const ruleKey = (group, resource, verbs) => `${resource}${group ? ` (${group})` : ''}: ${[...verbs].sort().join(', ')}`;

// Rules the chart binds to each ServiceAccount, and where each role lives.
function renderChart(chartDir, extraValues) {
  const args = ['template', RELEASE, chartDir, '--namespace', NAMESPACE];
  for (const value of [...MAX_VALUES, ...extraValues]) args.push('--set', value);
  const docs = run('helm', args)
    .split(/^---$/m)
    .map((doc) => parseYaml(doc))
    .filter((doc) => doc && doc.kind);

  const roles = new Map();
  for (const doc of docs) {
    if (doc.kind !== 'Role' && doc.kind !== 'ClusterRole') continue;
    const rules = new Set();
    for (const rule of doc.rules || []) {
      for (const group of rule.apiGroups) {
        for (const resource of rule.resources) rules.add(ruleKey(group, resource, rule.verbs));
      }
    }
    roles.set(`${doc.kind}/${doc.metadata.name}`, {
      kind: doc.kind,
      name: doc.metadata.name,
      namespace: doc.metadata.namespace,
      rules,
    });
  }

  const bound = new Map();
  for (const doc of docs) {
    if (doc.kind !== 'RoleBinding' && doc.kind !== 'ClusterRoleBinding') continue;
    const role = roles.get(`${doc.roleRef.kind}/${doc.roleRef.name}`);
    if (!role) throw new Error(`${doc.kind} ${doc.metadata.name} references missing ${doc.roleRef.kind} ${doc.roleRef.name}`);
    for (const subject of doc.subjects) {
      if (!bound.has(subject.name)) bound.set(subject.name, []);
      bound.get(subject.name).push(role);
    }
  }
  return { roles: [...roles.values()], bound };
}

// The page's table rows, grouped by section, with the roles and scope the
// section's lead line names, such as "Role `x` in the release namespace."
function parsePage(markdown) {
  const sections = [];
  let component = null;
  let section = null;
  let group = null;
  for (const line of markdown.split('\n')) {
    const heading = line.match(/^(#{2,4}) (.+)$/);
    if (heading) {
      const [, level, text] = heading;
      if (level === '##') {
        component = COMPONENTS[text] ? text : null;
        section = component ? { component, title: text, roles: [], scope: null, rows: [] } : null;
        if (section) sections.push(section);
      } else if (level === '###' && component) {
        section = { component, title: `${component} → ${text}`, roles: [], scope: null, rows: [] };
        sections.push(section);
      }
      if (level === '####') {
        const named = text.match(/\(`([^`]+)`\)$/);
        group = named ? named[1] : GROUP_HEADINGS[text];
        if (group === undefined) throw new Error(`Unknown API group heading: ${line}`);
      } else {
        group = null;
      }
      continue;
    }
    if (!section) continue;
    if (/^(Role|ClusterRole|Always a ClusterRole|These rules are in)\b/.test(line)) {
      section.roles.push(...[...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((n) => n.startsWith(`${RELEASE}-`)));
      if (line.includes('following `watchNamespace`')) section.scope = 'watch';
      else if (line.includes('in the release namespace')) section.scope = 'release';
      else if (/^(ClusterRole|Always a ClusterRole)\b/.test(line)) section.scope = 'cluster';
    }
    if (!line.startsWith('| `')) continue;
    const [resourceCell, verbsCell] = line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    const [, resources, rowGroup] = resourceCell.match(/^(.*?)(?: \(`([^`]+)`\))?$/);
    const verbs = verbsCell.split(',').map((verb) => verb.trim());
    for (const [, resource] of resources.matchAll(/`([^`]+)`/g)) {
      section.rows.push(ruleKey(rowGroup || group || '', resource, verbs));
    }
  }
  return sections.filter((s) => s.rows.length > 0);
}

function expectedPlacement(scope, mode) {
  if (scope === 'release') return { kind: 'Role', namespace: NAMESPACE };
  if (scope === 'cluster') return { kind: 'ClusterRole' };
  if (scope === 'watch') return mode === 'watchNamespace' ? { kind: 'Role', namespace: WATCH_NAMESPACE } : { kind: 'ClusterRole' };
  return null;
}

function check(render, mode, sections) {
  const problems = [];
  for (const [component, serviceAccount] of Object.entries(COMPONENTS)) {
    const chartRules = new Set((render.bound.get(serviceAccount) || []).flatMap((role) => [...role.rules]));
    const pageRules = new Set(sections.filter((s) => s.component === component).flatMap((s) => s.rows));
    for (const rule of chartRules) {
      if (!pageRules.has(rule)) problems.push(`${mode}: ${serviceAccount} has "${rule}", which the page doesn't list under ${component}`);
    }
    for (const rule of pageRules) {
      if (!chartRules.has(rule)) problems.push(`${mode}: the page lists "${rule}" under ${component}, but the chart doesn't grant it to ${serviceAccount}`);
    }
  }

  for (const section of sections) {
    const serviceAccount = COMPONENTS[section.component];
    const named = (render.bound.get(serviceAccount) || []).filter((role) => section.roles.includes(role.name));
    const expected = expectedPlacement(section.scope, mode);
    for (const rule of section.rows) {
      const holders = named.filter((role) => role.rules.has(rule));
      if (holders.length === 0) {
        problems.push(`${mode}: "${rule}" in "${section.title}" isn't in the role the section names (${section.roles.join(', ') || 'none named'})`);
        continue;
      }
      if (expected && !holders.some((role) => role.kind === expected.kind && (!expected.namespace || role.namespace === expected.namespace))) {
        const where = holders.map((role) => `${role.kind} ${role.name}${role.namespace ? ` in ${role.namespace}` : ''}`).join(', ');
        problems.push(`${mode}: "${rule}" in "${section.title}" is in ${where}, not a ${expected.kind}${expected.namespace ? ` in ${expected.namespace}` : ''} as the section says`);
      }
    }
  }
  return problems;
}

// Values read by templates that render a Role or ClusterRole.
function rbacValues(templatesDir) {
  const found = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.(yaml|tpl)$/.test(entry.name)) {
        const text = fs.readFileSync(file, 'utf8');
        if (!/^kind: (Cluster)?Role$/m.test(text)) continue;
        for (const [, value] of text.matchAll(/\.Values\.([\w.]+)/g)) {
          if (!found.has(value)) found.set(value, path.relative(templatesDir, file));
        }
      }
    }
  };
  walk(templatesDir);
  return found;
}

function main() {
  let ref = process.env.OPERATOR_REF;
  if (!ref) {
    ref = latestStableTag(run('git', ['ls-remote', '--tags', '--refs', `https://github.com/${REPO}`, `refs/tags/${TAG_PREFIX}*`]), TAG_PREFIX);
    if (compareVersions(ref.slice(TAG_PREFIX.length), '1.0.0') < 0) {
      console.log(`Skipping: the latest stable chart is ${ref}, and the permissions page describes 1.0 and later.`);
      return;
    }
  }
  console.log(`Checking ${path.relative(process.cwd(), PAGE)} against ${REPO}@${ref}`);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'k8s-rbac-'));
  try {
    run('git', ['clone', '--quiet', '--depth', '1', '--branch', ref, `https://github.com/${REPO}`, workDir], { stdio: 'pipe' });
    const chartDir = path.join(workDir, 'helm', 'ngrok-operator');

    const problems = [];
    for (const [value, file] of rbacValues(path.join(chartDir, 'templates'))) {
      if (!KNOWN_RBAC_VALUES.has(value)) {
        problems.push(`templates/${file} reads .Values.${value}, which may gate permissions; turn it on in MAX_VALUES if needed and add it to KNOWN_RBAC_VALUES`);
      }
    }

    run('helm', ['dependency', 'build', chartDir], { stdio: 'pipe' });
    const sections = parsePage(fs.readFileSync(PAGE, 'utf8'));
    problems.push(...check(renderChart(chartDir, []), 'default', sections));
    problems.push(...check(renderChart(chartDir, [`ngrok.features.ingress.watchNamespace=${WATCH_NAMESPACE}`]), 'watchNamespace', sections));

    if (problems.length > 0) {
      console.error(`The permissions page doesn't match the chart (${problems.length}):\n${problems.map((p) => `- ${p}`).join('\n')}`);
      process.exitCode = 1;
      return;
    }
    const rows = sections.reduce((n, s) => n + s.rows.length, 0);
    console.log(`OK: ${rows} table rows match the chart in both modes.`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main();
