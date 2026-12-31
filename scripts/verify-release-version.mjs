import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(path.join(rootDir, "package.json"), "utf8"));
const tag = process.env.GITHUB_REF_NAME ?? process.argv[2];

if (!tag) {
  throw new Error("Release tag is required through GITHUB_REF_NAME or argv[2]");
}

const expectedTag = `v${manifest.version}`;
if (tag !== expectedTag) {
  throw new Error(`Release tag ${tag} does not match package version ${manifest.version}`);
}

const descriptor = JSON.parse(await readFile(path.join(rootDir, "server.json"), "utf8"));
if (!manifest.mcpName || manifest.mcpName !== descriptor.name) {
  throw new Error("MCP Registry name must match package.json mcpName");
}
const npmPackage = descriptor.packages.find((entry) => entry.registryType === "npm");
if (
  descriptor.version !== manifest.version ||
  npmPackage?.identifier !== manifest.name ||
  npmPackage.version !== manifest.version
) {
  throw new Error("MCP Registry npm metadata must match package.json name and version");
}

// docs/ is ignored by Git, so a new note is easy to leave out; the release page is built from it.
const notes = await readFile(path.join(rootDir, `docs/release-notes-${manifest.version}.md`), "utf8")
  .catch(() => { throw new Error(`docs/release-notes-${manifest.version}.md is missing from this commit`); });
if (!notes.startsWith(`# ${tag}\n\n`) || !notes.slice(tag.length + 4).trim()) {
  throw new Error(`Release notes must start with "# ${tag}", an empty line and then the text`);
}

console.log(`Release version verified: ${tag}`);
