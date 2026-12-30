#!/usr/bin/env node

// Syncs the three ngrok-operator changelogs into snippets/k8s/:
// the operator image, the ngrok-operator Helm chart, and the ngrok-crds chart.
// Each one is read at its own latest stable (non-rc) release tag, so release
// candidates and unreleased changes on main don't reach the docs.
// Set OPERATOR_REF (for example `main`) to read all three from one ref instead.

const { execFileSync } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');

const REPO = 'ngrok/ngrok-operator';
const SNIPPETS_DIR = path.join(__dirname, '..', '..', 'snippets', 'k8s');

const CHANGELOGS = [
  {
    name: 'operator',
    tagPrefix: 'ngrok-operator-',
    file: 'CHANGELOG.md',
    output: '_changelog.mdx',
    page: '/gateway/k8s/changelog',
  },
  {
    name: 'Helm chart',
    tagPrefix: 'helm-chart-ngrok-operator-',
    file: 'helm/ngrok-operator/CHANGELOG.md',
    output: '_helm-chart-changelog.mdx',
    page: '/gateway/k8s/changelog/helm-chart',
  },
  {
    name: 'ngrok-crds chart',
    tagPrefix: 'helm-chart-ngrok-crds-',
    file: 'helm/ngrok-crds/CHANGELOG.md',
    output: '_crds-chart-changelog.mdx',
    page: '/gateway/k8s/changelog/crds-chart',
  },
];

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// Latest stable tag for a prefix, from the tag list of `git ls-remote --tags`.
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

// GitHub and Mintlify slug headings differently: GitHub turns "## 0.22.2" into
// #0222, Mintlify into #0-22-2. Map one to the other for a changelog's headings.
function headingAnchors(markdown) {
  const anchors = new Map();
  for (const [, heading] of markdown.matchAll(/^#{2,6} +(.+?) *$/gm)) {
    const lower = heading.toLowerCase();
    const github = lower.replace(/[^\w\- ]/g, '').replace(/ /g, '-');
    const mintlify = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!anchors.has(github)) anchors.set(github, mintlify);
  }
  return anchors;
}

// The upstream changelogs link to each other and to repo files with relative
// paths, which resolve on GitHub but 404 once copied into this repo. Links to
// another synced changelog point at its docs page; anything else points at
// GitHub at the same ref. `anchors` maps each changelog file to its
// headingAnchors().
function rewriteLinks(markdown, changelog, ref, anchors) {
  const blobBase = `https://github.com/${REPO}/blob/${ref}`;
  const rawBase = `https://raw.githubusercontent.com/${REPO}/${ref}`;
  const dir = path.posix.dirname(changelog.file);

  return markdown.replace(
    /(!?)\[([^\]]*)\]\(\s*([^)\s]+)([^)]*)\)/g,
    (match, image, text, target, trailer) => {
      // Leave anything already absolute, protocol-relative, or an anchor alone.
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) {
        return match;
      }
      const [filePart, anchor] = target.split('#');
      const repoPath = filePart.startsWith('/')
        ? filePart.slice(1)
        : path.posix.normalize(path.posix.join(dir, filePart));
      const hash = anchor ? `#${anchor}` : '';
      const linked = CHANGELOGS.find((c) => c.file === repoPath);
      if (linked && !image) {
        const pageAnchor = anchor ? `#${anchors.get(linked.file).get(anchor) || anchor}` : '';
        return `[${text}](${linked.page}${pageAnchor}${trailer})`;
      }
      const base = image ? rawBase : blobBase;
      return `${image}[${text}](${base}/${repoPath}${hash}${trailer})`;
    }
  );
}

// Drop the "# Changelog" title and Keep a Changelog preamble; the docs page
// introduces the changelog itself. Version entries start at the first "## ".
function stripPreamble(markdown) {
  const start = markdown.search(/^## /m);
  return start === -1 ? markdown : markdown.slice(start);
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`${url}: HTTP ${res.statusCode} ${res.statusMessage}`));
          return;
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => resolve(data));
      })
      .on('error', reject);
  });
}

async function main() {
  const override = process.env.OPERATOR_REF;
  const tags = override
    ? ''
    : execFileSync('git', ['ls-remote', '--tags', '--refs', `https://github.com/${REPO}`], {
        encoding: 'utf8',
      });

  // Fetch everything before writing anything, so a failure leaves all three
  // snippets as they were.
  const fetched = [];
  const anchors = new Map();
  for (const changelog of CHANGELOGS) {
    const ref = override || latestStableTag(tags, changelog.tagPrefix);
    console.log(`Fetching ${changelog.name} changelog at ${ref}...`);
    const markdown = await fetchText(`https://raw.githubusercontent.com/${REPO}/${ref}/${changelog.file}`);
    fetched.push({ changelog, ref, markdown });
    anchors.set(changelog.file, headingAnchors(markdown));
  }

  fs.mkdirSync(SNIPPETS_DIR, { recursive: true });
  for (const { changelog, ref, markdown } of fetched) {
    const content = rewriteLinks(stripPreamble(markdown), changelog, ref, anchors);
    const outputPath = path.join(SNIPPETS_DIR, changelog.output);
    fs.writeFileSync(outputPath, content, 'utf8');
    console.log(`Wrote ${path.relative(process.cwd(), outputPath)}`);
  }
}

main().catch((error) => {
  console.error('Error syncing changelogs:', error.message);
  process.exit(1);
});
