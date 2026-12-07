#!/usr/bin/env node

/**
 * Writes the required OAuth scopes into each API reference page from
 * data/generated/api-scopes.json.
 *
 * The ngrok monorepo dumps the scopes of each API operation as JSON
 * (`nd gen docs`). Each page in api-reference/ names its operation in its
 * `openapi:` frontmatter, such as `openapi: get /endpoints`. This script puts
 * the scopes in a marked block at the top of the page body.
 *
 * The OpenAPI operation description also lists the scopes. Mintlify renders
 * either the operation description and no body, or the frontmatter
 * description and the body. Each case shows the scopes once.
 *
 * Changes only the marked block. The rest of each page stays as written.
 *
 * Usage:
 *   node custom/scripts/generate-api-scopes.js           write the pages
 *   node custom/scripts/generate-api-scopes.js --check   fail if any page is stale
 */

const fs = require("fs");
const path = require("path");
const { root, loadData, writeOrCheck } = require("./lib/generated-docs");

const pagesDir = path.join(root, "api-reference");

const START = "{/* api-scopes:start. Generated from data/generated/api-scopes.json by custom/scripts/generate-api-scopes.js. Don't edit. */}";
const END = "{/* api-scopes:end */}";
const BLOCK = /\{\/\* api-scopes:start[\s\S]*?\{\/\* api-scopes:end \*\/\}\n*/;
const FRONTMATTER = /^---\n[\s\S]*?\n---(?:\n|$)/;

// The condition text comes from the monorepo. Escape the characters that MDX
// reads as JSX or expressions.
const escapeMdx = (text) => text.replace(/[{}<>]/g, (c) => `\\${c}`);

function scopesLine(op) {
  const parts = [];
  if (op.required_scopes.length) parts.push(op.required_scopes.map((s) => `\`${s}\``).join(", "));
  for (const c of op.conditional_scopes) parts.push(`\`${c.scope}\` when ${escapeMdx(c.when)}`);
  return parts.length ? `**Required scopes:** ${parts.join(", and ")}` : null;
}

function pages(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return pages(file);
    return entry.name.endsWith(".mdx") ? [file] : [];
  });
}

// The Auto-generate Docs PR workflow also runs the error, CLI, and event
// scripts. A monorepo push without this file must not stop them, so only
// --check fails on it.
if (!fs.existsSync(path.join(root, "data/generated/api-scopes.json")) && !process.argv.includes("--check")) {
  console.warn("data/generated/api-scopes.json is missing, so no API reference page changed.");
  process.exit(0);
}

const operations = new Map(loadData("api-scopes", 1).map((op) => [`${op.method} ${op.path}`, op]));
const want = new Map();
const unknown = [];

for (const file of pages(pagesDir)) {
  const text = fs.readFileSync(file, "utf8");
  const frontmatter = text.match(FRONTMATTER);
  const openapi = frontmatter && frontmatter[0].match(/^openapi:\s*(\S+)\s+(\S+)\s*$/m);
  if (!openapi) continue;

  const op = operations.get(`${openapi[1].toLowerCase()} ${openapi[2]}`);
  if (!op) {
    unknown.push(file);
    continue;
  }

  const head = frontmatter[0];
  const body = text.slice(head.length).replace(BLOCK, "");
  const line = scopesLine(op);
  if (!line) {
    want.set(file, head + body);
    continue;
  }
  const rest = body.trim() ? `\n${body.replace(/^\n+/, "")}` : "";
  want.set(file, `${head.endsWith("\n") ? head : `${head}\n`}${START}\n${line}\n${END}\n${rest}`);
}

// A page for an operation that the data doesn't have is not this script's to
// fix. Name it, but don't fail: the operation may be new and not in the data yet.
if (unknown.length) {
  console.warn("These pages name an operation that isn't in data/generated/api-scopes.json:");
  for (const f of unknown) console.warn(`  ${path.relative(root, f)}`);
}

writeOrCheck({ name: "API reference", script: "generate-api-scopes", want });
