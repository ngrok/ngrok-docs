// Shared helpers for the scripts that build pages from data/generated/*.json,
// which the ngrok monorepo pushes to this repository.

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../../..");

const readOptional = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

// Reads data/generated/<name>.json and checks it has a schema this repository supports.
function loadData(name, supportedVersion) {
  const file = path.join(root, "data/generated", `${name}.json`);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.schema_version !== supportedVersion) {
    throw new Error(
      `${path.relative(root, file)} has schema_version ${data.schema_version}; ` +
        `this script supports ${supportedVersion}`,
    );
  }
  return data.items;
}

// Writes each file in `want` (a Map of absolute path to contents) and deletes
// each path in `stale`. With --check, writes nothing and exits 1 if any file
// would change or any prose file in `orphans` matches nothing in the data.
//
// When writing, an orphan is only a warning. The monorepo removing an error or
// a command must not stop the auto-generated docs PR; CI fails on that PR
// instead, until someone deletes or renames the prose file.
function writeOrCheck({ name, script, want, stale = [], orphans = [] }) {
  const orphanMessage = () => {
    console.error(`These files in custom/ match nothing in data/generated/, so they aren't published:`);
    for (const f of orphans) console.error(`  ${path.relative(root, f)}`);
    console.error("Delete each one, or rename it if its error or command was renamed.");
  };

  if (process.argv.includes("--check")) {
    const wrong = [...want].filter(([file, body]) => readOptional(file) !== body).map(([file]) => file);
    const problems = [...wrong, ...stale].map((f) => path.relative(root, f));
    if (problems.length) {
      console.error(`These ${name} files don't match the data in data/generated/:`);
      for (const p of problems) console.error(`  ${p}`);
      console.error(`Don't edit generated files. Change the files in custom/, then run: pnpm run ${script}`);
    }
    if (orphans.length) orphanMessage();
    if (problems.length || orphans.length) process.exit(1);
    console.log(`All ${want.size} ${name} files are up to date.`);
    return;
  }

  if (orphans.length) orphanMessage();
  let written = 0;
  for (const [file, body] of want) {
    if (readOptional(file) !== body) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
      written++;
    }
  }
  for (const file of stale) fs.unlinkSync(file);
  console.log(`Wrote ${written} and removed ${stale.length} ${name} files.`);
}

// The files in `dir` that aren't named <prefix><key>.mdx for a key in `keys`:
// prose for something that no longer exists, which would sit unpublished.
function orphanedProse(dir, prefix, keys) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => {
      const key = file.startsWith(prefix) && file.endsWith(".mdx") ? file.slice(prefix.length, -4) : null;
      return key === null || !keys.has(key);
    })
    .map((file) => path.join(dir, file));
}

// Adds a docs.json redirect for each [source, destination] in `redirects`, so
// a page the generator deletes keeps working at its old URL. A source that
// already has a redirect is left alone. An existing redirect that points at a
// new source is repointed, so redirects never chain. The redirects are edited
// as text, so the rest of docs.json keeps its formatting.
function addRedirects(redirects) {
  const file = path.join(root, "docs.json");
  let text = fs.readFileSync(file, "utf8");
  const existing = JSON.parse(text).redirects;
  const sources = new Set(existing.map((r) => r.source));

  for (const [source, destination] of redirects) {
    text = text.replaceAll(`"destination": ${JSON.stringify(source)}`, `"destination": ${JSON.stringify(destination)}`);
  }

  const added = [...redirects].filter(([source]) => !sources.has(source));
  if (added.length) {
    const arrayStart = text.indexOf("[", text.indexOf('"redirects": ['));
    let arrayEnd = arrayStart;
    for (let depth = 0, inString = false; ; arrayEnd++) {
      const char = text[arrayEnd];
      if (inString) {
        if (char === "\\") arrayEnd++;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === "[") depth++;
      else if (char === "]" && --depth === 0) break;
    }
    const entries = added.map(
      ([source, destination]) =>
        `    {\n      "source": ${JSON.stringify(source)},\n      "destination": ${JSON.stringify(destination)}\n    }`,
    );
    const before = text.slice(0, arrayEnd).trimEnd();
    const separator = before.endsWith("[") ? "\n" : ",\n";
    text = before + separator + entries.join(",\n") + "\n  " + text.slice(arrayEnd);
  }

  fs.writeFileSync(file, text);
  for (const [source, destination] of added) console.log(`Redirected ${source} to ${destination}`);
}

module.exports = { root, readOptional, loadData, writeOrCheck, orphanedProse, addRedirects };
