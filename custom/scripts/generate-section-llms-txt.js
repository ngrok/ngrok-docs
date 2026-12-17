#!/usr/bin/env node

/**
 * Generates an llms.txt-style index for each large docs section from the
 * navigation in docs.json.
 *
 * The hand-written root llms.txt links to these indexes instead of the
 * /_llms/ indexes Mintlify builds, which are thin, take extra hops, and
 * change paths when Mintlify re-splits them. Each index lists every page in
 * its section, grouped by sidebar group, with a link to the page's Markdown
 * version and its frontmatter description. Like Mintlify, the script skips
 * hidden navigation groups and pages marked noindex or hidden. Every file is
 * named llms.txt because Mintlify only serves other .txt files on Enterprise
 * plans.
 *
 * Written files:
 * - gateway/llms.txt, ai-gateway/llms.txt, integrations/llms.txt: one per tab.
 * - reference/llms.txt: the Reference tab. Menu items with many pages get
 *   their own index at reference/llms/<item>/llms.txt. The Errors item links
 *   to errors/llms.txt, which generate-errors-llms-txt.js writes.
 *
 * Run after the navigation or page descriptions change:
 * node custom/scripts/generate-section-llms-txt.js
 */

const fs = require("fs");
const path = require("path");
const matter = require("gray-matter");
// gray-matter bundles a YAML parser, so the script needs no extra dependency.
const parseYaml = require("gray-matter/lib/engines").yaml.parse;

const root = path.join(__dirname, "../..");
const BASE_URL = "https://ngrok.com/docs";
// A Reference menu item with more pages than this gets its own index.
const SUB_INDEX_MIN_PAGES = 100;

const TABS = [
  {
    tab: "Gateway",
    file: "gateway/llms.txt",
    summary:
      "Every page in the Gateway section of the ngrok docs: endpoints, the ngrok agent, the Kubernetes Operator, Traffic Policy, observability, domains and TCP addresses, identity and access, and the API gateway, device gateway, and site-to-site connectivity use cases.",
  },
  {
    tab: "AI Gateway",
    file: "ai-gateway/llms.txt",
    summary:
      "Every page in the AI Gateway section of the ngrok docs: concepts, getting started with each provider, SDKs, AI agents, guides, migrations, observability, and the AI Gateway API reference.",
  },
  {
    tab: "Integrations",
    file: "integrations/llms.txt",
    summary:
      "Every page in the Integrations section of the ngrok docs: guides for SSO providers, OAuth, webhooks, databases, frameworks, Kubernetes ingress, event destinations, and web servers.",
  },
  {
    tab: "Reference",
    file: "reference/llms.txt",
    summary:
      "Every page in the Reference section of the ngrok docs: the Platform API, the agent API, the CLI, the agent configuration file, SDKs, errors, and changelogs.",
  },
];

// Menu items that link to an index another script writes.
const EXTERNAL_INDEXES = {
  Errors: {
    file: "errors/llms.txt",
    description: "Every `ERR_NGROK_*` error code, grouped by range.",
  },
};

const docsJson = JSON.parse(fs.readFileSync(path.join(root, "docs.json"), "utf8"));

const openapiCache = new Map();
const openapiSummary = (spec, method, route) => {
  if (!spec.startsWith("/")) return null;
  if (!openapiCache.has(spec)) {
    const file = path.join(root, spec);
    openapiCache.set(spec, fs.existsSync(file) ? parseYaml(fs.readFileSync(file, "utf8")) : null);
  }
  return openapiCache.get(spec)?.paths?.[route]?.[method.toLowerCase()]?.summary || null;
};

// The title and description of an indexable page, or null.
const readPage = (page) => {
  const file = [".mdx", ".md"].map((ext) => path.join(root, page + ext)).find(fs.existsSync);
  if (!file) return null;
  const data = matter(fs.readFileSync(file, "utf8")).data;
  if (data.noindex || data.hidden) return null;
  let title = data.title;
  // API reference pages can leave the title to Mintlify, which takes it from
  // the OpenAPI operation. Use the operation summary, or the method and path.
  if (!title && data.openapi) {
    const match = String(data.openapi).match(/^(?:(\S+)\s+)?(GET|POST|PUT|PATCH|DELETE)\s+(\S+)$/i);
    if (match) {
      const [, spec, method, route] = match;
      const summary = spec ? openapiSummary(spec, method, route) : null;
      title = summary ? `${summary} (${method.toUpperCase()} ${route})` : `${method.toUpperCase()} ${route}`;
    }
  }
  return { page, title: title || data.sidebarTitle || page, description: data.description };
};

const linkText = (text) => String(text).replace(/([[\]])/g, "\\$1");
const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();
const pageLine = ({ page, title, description }) =>
  `- [${linkText(title)}](${BASE_URL}/${page}.md)` + (description ? `: ${oneLine(description)}` : "");

// Turns a navigation node into sections: a heading path and the pages listed
// directly under it. A group's pages come before its subgroups.
const collectSections = (node, trail, sections, seen) => {
  if (node.hidden) return;
  const pages = [];
  const children = [];
  for (const child of [...(node.menu || []), ...(node.anchors || []), ...(node.groups || []), ...(node.pages || [])]) {
    if (typeof child === "string") {
      const page = child.replace(/^\//, "");
      if (/^https?:/.test(page) || seen.has(page)) continue;
      const data = readPage(page);
      if (data) {
        seen.add(page);
        pages.push(data);
      }
    } else {
      children.push(child);
    }
  }
  if (pages.length) sections.push({ trail, pages });
  for (const child of children) {
    const name = child.group || child.anchor || child.item;
    // An anchor that repeats its tab's name, or a menu item's anchor (a
    // sidebar label such as "SDKs"), adds nothing to the heading.
    const skip = !name || name === trail[trail.length - 1] || (child.anchor && node.item);
    collectSections(child, skip ? trail : [...trail, name], sections, seen);
  }
  return sections;
};

const renderSections = (sections, fallback) =>
  sections.flatMap(({ trail, pages }) => [
    `## ${trail.length > 1 ? trail.slice(1).join(" / ") : fallback}`,
    "",
    ...pages.map(pageLine),
    "",
  ]);

const pageCount = (sections) => sections.reduce((sum, section) => sum + section.pages.length, 0);

const header = (title, summary) => [
  `# ngrok documentation: ${title}`,
  "",
  `> ${summary} Each link points to the page's Markdown version.`,
  "",
];

const written = [];
const write = (file, lines) => {
  const text = lines.join("\n").replace(/\n+$/, "") + "\n";
  fs.writeFileSync(path.join(root, file), text);
  written.push(file);
};

const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

for (const config of TABS) {
  const tab = docsJson.navigation.tabs.find((t) => t.tab === config.tab);
  if (!tab) throw new Error(`docs.json has no "${config.tab}" tab. Update TABS in ${path.basename(__filename)}.`);

  if (!tab.menu) {
    const sections = collectSections(tab, [config.tab], [], new Set());
    write(config.file, [...header(config.tab, config.summary), ...renderSections(sections, config.tab)]);
    continue;
  }

  // A tab with a menu: each item is a section, and a large one gets its own index.
  const subIndexDir = path.join(path.dirname(config.file), "llms");
  fs.rmSync(path.join(root, subIndexDir), { recursive: true, force: true });
  const indexLines = [];
  const inline = [];
  for (const item of tab.menu) {
    if (item.hidden) continue;
    if (EXTERNAL_INDEXES[item.item]) {
      const { file, description } = EXTERNAL_INDEXES[item.item];
      indexLines.push(`- [${item.item}](${BASE_URL}/${file}): ${description}`);
      continue;
    }
    const sections = collectSections(item, ["", item.item], [], new Set());
    const count = pageCount(sections);
    if (!count) continue;
    if (count > SUB_INDEX_MIN_PAGES) {
      const file = path.join(subIndexDir, slugify(item.item), "llms.txt");
      fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      const groups = [...new Set(sections.map((s) => s.trail[2]).filter(Boolean))];
      const summary = `Every page in the ${item.item} part of the ngrok docs Reference section, grouped by resource: ${groups.join(", ")}.`;
      write(file, [...header(`Reference / ${item.item}`, summary), ...renderSections(sections, item.item)]);
      indexLines.push(`- [${item.item} (${count} pages)](${BASE_URL}/${file}): ${groups.join(", ")}.`);
    } else {
      inline.push(...renderSections(sections, item.item));
    }
  }
  write(config.file, [
    ...header(config.tab, config.summary),
    ...inline,
    "## Indexes",
    "",
    "> Follow each index to reach the pages it lists.",
    "",
    ...indexLines,
  ]);
}

console.log(`Wrote ${written.join(", ")}.`);
