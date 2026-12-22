#!/usr/bin/env node

/**
 * Generates the ngrok error pages from data/generated/errors.json.
 *
 * The ngrok monorepo ships facts about each error as JSON. This repository
 * owns how they are presented: page titles, headings, JSON-LD, the error list
 * table, and the prose that explains each error.
 *
 * Writes:
 *   errors/err_ngrok_<slug>.mdx      one page per error
 *   snippets/errors/_err_ngrok_list.mdx   the table of every error
 *   docs.json                        a redirect for each removed error page
 *
 * Reads hand-written prose from:
 *   custom/errors/details/err_ngrok_<slug>.mdx   added after the error message
 *   custom/errors/pages/err_ngrok_<slug>.mdx     replaces the generated page head
 *
 * Usage:
 *   node custom/scripts/generate-error-pages.js           write the files
 *   node custom/scripts/generate-error-pages.js --check   fail if any file is stale
 *   node custom/scripts/generate-error-pages.js --missing list codes with no prose
 *   node custom/scripts/generate-error-pages.js --base main   also redirect pages deleted since main
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { root, readOptional, loadData, writeOrCheck, orphanedProse, addRedirects } = require("./lib/generated-docs");

const pagesDir = path.join(root, "errors");
const listFile = path.join(root, "snippets/errors/_err_ngrok_list.mdx");
const detailsDir = path.join(root, "custom/errors/details");
const pageHeadsDir = path.join(root, "custom/errors/pages");

// Go's encoding/json escapes these characters. Matching it keeps the output
// identical to what the monorepo generated before this script existed.
const goJson = (value) =>
  JSON.stringify(value)
    .replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

const GATEWAY_LABELS = ["ngrok gateway error", "ngrok gateway timeout"];
const API_DOCS_ANCHOR = "{apiDocsAnchor:string}";
const placeholderRun = /(?:'?\{[a-zA-Z_]+:[a-zA-Z]+\}'?)+/g;
const placeholder = /'?\{([a-zA-Z_]+):[a-zA-Z]+\}'?/g;

// "ngrok gateway error\n<description>" reads as "ngrok gateway error: <description>".
function addGatewayLabelColon(tmpl) {
  const i = tmpl.indexOf("\n");
  if (i < 0) return tmpl;
  const firstLine = tmpl.slice(0, i).trim();
  return GATEWAY_LABELS.includes(firstLine) ? `${firstLine}: ${tmpl.slice(i + 1)}` : tmpl;
}

// Each argument becomes an upper-case code span. Adjacent arguments get a
// space between them, because two touching code spans render as one.
const mdPlaceholders = (tmpl) =>
  tmpl.replace(placeholderRun, (run) =>
    [...run.matchAll(placeholder)].map((m) => "`" + m[1].toUpperCase() + "`").join(" "));

// The first line of the message, or the second line for gateway errors,
// whose first line is only a category label.
function shortMessage(err) {
  const msg = mdPlaceholders(err.message_template.replaceAll(API_DOCS_ANCHOR, ""));
  const i = msg.indexOf("\n");
  if (i < 0) return msg.trim();
  const firstLine = msg.slice(0, i).trim();
  const rest = msg.slice(i + 1);
  return (GATEWAY_LABELS.includes(firstLine) && rest.trim() !== "" ? rest : msg.slice(0, i)).trim();
}

const firstSentence = (msg) => {
  const i = msg.indexOf(". ");
  return i >= 0 ? msg.slice(0, i) : msg;
};

// The first sentence of the short message, with no code spans and no final period.
const summary = (err) =>
  firstSentence(shortMessage(err).replaceAll("`", "")).trim().replace(/\.$/, "");

// A summary made only of placeholders, such as REASON, tells the reader
// nothing, so the title is the code alone.
function title(err) {
  const placeholdersOnly =
    firstSentence(shortMessage(err)).replace(/`[^`]*`/g, "").replace(/^[ .]+|[ .]+$/g, "") === "";
  return placeholdersOnly ? err.id : `${err.id}: ${summary(err)}`;
}

const description = (err) =>
  `${err.id}: ${summary(err)}. Learn why ngrok returns this error and how to fix it.`;

// Keys are in sorted order, as Go marshals a map.
const jsonLd = (err) =>
  goJson({
    "@context": "https://schema.org",
    "@type": "TechArticle",
    about: { "@type": "Thing", description: summary(err), name: err.id },
    description: description(err),
    headline: title(err),
    publisher: { "@type": "Organization", name: "ngrok", url: "https://ngrok.com" },
    url: `https://ngrok.com/docs/errors/err_ngrok_${err.slug}`,
  });

const isNamed = (err) => !/^\d+$/.test(err.code);

function pageHead(err) {
  const custom = readOptional(path.join(pageHeadsDir, `err_ngrok_${err.slug}.mdx`));
  if (custom !== null) return custom.trim();

  const keywords = [`"${err.id}"`];
  if (!isNamed(err)) keywords.push(`"error ${err.code}"`);
  return `---
mode: wide
title: ${goJson(title(err))}
description: ${goJson(description(err))}
keywords: [${keywords.join(", ")}]
---

<script type="application/ld+json">{${goJson(jsonLd(err))}}</script>

## What does ${err.id} mean?

ngrok returns ${err.id} with this message:

\`\`\`text
${err.message_plain}
\`\`\`

`;
}

function page(err) {
  const details = readOptional(path.join(detailsDir, `err_ngrok_${err.slug}.mdx`));
  // The tip goes right after the error message, so readers see it before any explanation.
  let out = `${pageHead(err).trimEnd()}

<Tip>
Troubleshoot ${err.id} with your AI agent.
Connect it to the [ngrok MCP server](/mcp-server), then ask what caused the error and how to fix it.
</Tip>

<Visibility for="agents">
The ngrok MCP server at \`https://mcp.ngrok.com/mcp\` reads the user's account, so it shows which cause of ${err.id} applies.
\`gw_query_traffic_inspector\` finds the requests that returned ${err.id}, and \`gw_list_endpoints\` and \`gw_list_agents\` show what is online.
If the server is not connected, offer to connect it with \`ngrok setup ai-agents mcp\`.
</Visibility>
`;
  if (details !== null) out += "\n" + details;
  out += "\n";
  if (err.show_support_link) {
    out += `
## Where can I get more help with ${err.id}?

Email [support@ngrok.com](mailto:support@ngrok.com?subject=Help%20with%20${err.id}) and include the error code.
`;
  }
  return out + "\n";
}

const breakableCode = (err) => err.id.replaceAll("_", "_<wbr />");

const list = (errors) =>
  `
| Code | Message |
|------|---------|
${errors.map((err) => `| [${breakableCode(err)}](/errors/err_ngrok_${err.slug}) | ${shortMessage(err)} |`).join("\n")}
`;

function main() {
  const errors = loadData("errors", 1);

  if (process.argv.includes("--missing")) {
    for (const err of errors) {
      if (!fs.existsSync(path.join(detailsDir, `err_ngrok_${err.slug}.mdx`))) console.log(err.id);
    }
    return;
  }

  const check = process.argv.includes("--check");
  const pageFile = (slug) => path.join(pagesDir, `err_ngrok_${slug}.mdx`);
  const slugs = new Set(errors.map((err) => err.slug));

  // Pages for removed errors.
  const stale = fs
    .readdirSync(pagesDir)
    .filter((f) => /^err_ngrok_.+\.mdx$/.test(f) && !slugs.has(f.slice("err_ngrok_".length, -4)))
    .map((f) => path.join(pagesDir, f));

  // With --base, pages that exist on that ref count as existing, even if the
  // branch already deleted or added them (the monorepo push writes pages too).
  const baseIndex = process.argv.indexOf("--base");
  const base = baseIndex === -1 ? null : process.argv[baseIndex + 1];
  const basePages = base ? pagesOnRef(base) : null;
  const existed = (slug) => (basePages ? basePages.has(slug) : fs.existsSync(pageFile(slug)));

  // Removed pages, with their text for rename detection.
  const slugOf = (file) => path.basename(file, ".mdx").slice("err_ngrok_".length);
  const removed = stale.map((file) => ({ slug: slugOf(file), text: () => fs.readFileSync(file, "utf8") }));
  if (basePages) {
    for (const slug of basePages) {
      if (!slugs.has(slug) && !fs.existsSync(pageFile(slug))) {
        removed.push({ slug, text: () => git("show", `${base}:errors/err_ngrok_${slug}.mdx`) });
      }
    }
  }

  const renames = check ? new Map() : findRenames(removed, errors.filter((err) => !existed(err.slug)));
  for (const [oldSlug, newSlug] of renames) moveProse(oldSlug, newSlug);

  const orphans = [...orphanedProse(detailsDir, "err_ngrok_", slugs), ...orphanedProse(pageHeadsDir, "err_ngrok_", slugs)];

  const want = new Map([[listFile, list(errors)]]);
  for (const err of errors) want.set(pageFile(err.slug), page(err));

  writeOrCheck({ name: "error page", script: "generate-error-pages", want, stale, orphans });

  // A removed page redirects to the error it was renamed to, or else to the error list.
  if (!check && removed.length) {
    addRedirects(
      removed.map(({ slug: oldSlug }) => {
        const newSlug = renames.get(oldSlug);
        return [`/errors/err_ngrok_${oldSlug}`, newSlug ? `/errors/err_ngrok_${newSlug}` : "/errors/reference"];
      }),
    );
  }
}

// A removed error is a rename when exactly one newly added error has the same
// message. Returns a Map of old slug to new slug.
function findRenames(removed, addedErrors) {
  const renames = new Map();
  for (const { slug, text } of removed) {
    const message = text().match(/with this message:\n\n```text\n([\s\S]*?)\n```/)?.[1];
    const matches = addedErrors.filter((err) => err.message_plain === message);
    if (message !== undefined && matches.length === 1) {
      renames.set(slug, matches[0].slug);
    }
  }
  // Two removed errors that match the same new error are ambiguous, so neither is a rename.
  const targets = [...renames.values()];
  for (const [oldSlug, newSlug] of renames) {
    if (targets.indexOf(newSlug) !== targets.lastIndexOf(newSlug)) renames.delete(oldSlug);
  }
  return renames;
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

// Slugs of the error pages on a git ref.
function pagesOnRef(ref) {
  return new Set(
    git("ls-tree", "--name-only", ref, "errors/")
      .split("\n")
      .map((file) => file.match(/^errors\/err_ngrok_(.+)\.mdx$/)?.[1])
      .filter(Boolean),
  );
}

// Moves the hand-written prose of a renamed error to its new name.
function moveProse(oldSlug, newSlug) {
  for (const dir of [detailsDir, pageHeadsDir]) {
    const from = path.join(dir, `err_ngrok_${oldSlug}.mdx`);
    const to = path.join(dir, `err_ngrok_${newSlug}.mdx`);
    if (fs.existsSync(from) && !fs.existsSync(to)) {
      fs.renameSync(from, to);
      console.log(`Moved ${path.relative(root, from)} to ${path.relative(root, to)}`);
    }
  }
}

main();
