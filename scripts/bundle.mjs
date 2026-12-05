// Builds the plugin's self-contained server: one ESM file with every runtime
// dependency inlined, so an installed plugin needs no `npm install`.
// Also writes THIRD_PARTY_LICENSES.md with the license (and NOTICE, if any)
// of every package that ends up in the bundle, as their licenses require when
// redistributing. Fails if a bundled package has no license text.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginDir = path.join(root, "plugins", "youtube-analytics");
const outDir = path.join(pluginDir, "server");
const outFile = path.join(outDir, "index.mjs");

const result = await build({
  entryPoints: [path.join(root, "src", "index.ts")],
  outfile: outFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // Bundled packages are CommonJS; give them a real `require` for Node built-ins.
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  // An installed plugin gets settings from Claude, never from a stray .env.
  define: { __LOAD_DOTENV__: "false" },
  legalComments: "none", // license texts go to THIRD_PARTY_LICENSES.md instead
  metafile: true,
  logLevel: "warning",
});

// Map every bundled input file to its package directory under node_modules.
const packageDirs = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  const parts = input.split("/");
  const at = parts.lastIndexOf("node_modules");
  if (at === -1) continue;
  const nameParts = parts[at + 1].startsWith("@") ? 2 : 1;
  packageDirs.add(parts.slice(0, at + 1 + nameParts).join("/"));
}

/** The text under a README's "License" heading, if it contains a copyright line and a license grant. */
function readmeLicenseSection(markdown) {
  const match = markdown.match(/^(?:#+\s*)?Licen[cs]e\s*\n(?:[-=]+\s*\n)?([\s\S]*?)(?=\n#+\s|\n[^\n]+\n[-=]{3,}\s*\n|(?![\s\S]))/im);
  const text = match?.[1]
    .replace(/^\[[^\]]+\]:\s*\S+\s*$/gm, "") // drop markdown link definitions
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
  return text && /copyright/i.test(text) && /permission is hereby granted|licensed under/i.test(text) ? text : null;
}

const LICENSE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;
const NOTICE_FILE = /^notice(\.(md|txt))?$/i;
const sections = [];
const missing = [];
for (const dir of [...packageDirs].sort()) {
  const abs = path.join(root, dir);
  const pkg = JSON.parse(fs.readFileSync(path.join(abs, "package.json"), "utf8"));
  const files = fs.readdirSync(abs);
  const licenseFiles = files.filter((f) => LICENSE_FILE.test(f));
  const noticeFiles = files.filter((f) => NOTICE_FILE.test(f));
  const texts = [...licenseFiles, ...noticeFiles].map((f) => fs.readFileSync(path.join(abs, f), "utf8").trim());
  if (licenseFiles.length === 0) {
    // Some packages carry their license only in the README. Accept that only
    // if the section really is the license text (copyright + grant).
    const readme = files.find((f) => /^readme(\.md)?$/i.test(f));
    const section = readme && readmeLicenseSection(fs.readFileSync(path.join(abs, readme), "utf8"));
    if (!section) {
      missing.push(`${pkg.name}@${pkg.version}`);
      continue;
    }
    texts.unshift(section);
  }
  sections.push(`## ${pkg.name}@${pkg.version} (${pkg.license ?? "see text"})\n\n\`\`\`\n${texts.join("\n\n---\n\n")}\n\`\`\``);
}
if (missing.length > 0) {
  console.error(`No license file found for: ${missing.join(", ")}. Add their license text before distributing.`);
  process.exit(1);
}

fs.writeFileSync(
  path.join(outDir, "THIRD_PARTY_LICENSES.md"),
  "# Third-party licenses\n\n" +
    "`index.mjs` in this directory bundles the following packages. Each is distributed under the license reproduced below.\n\n" +
    sections.join("\n\n") +
    "\n",
);

// Only the plugin directory is copied when Claude installs the plugin, so the
// project's own license must travel with it.
fs.copyFileSync(path.join(root, "LICENSE"), path.join(pluginDir, "LICENSE"));

const kb = (fs.statSync(outFile).size / 1024).toFixed(0);
console.log(`Bundled ${path.relative(root, outFile)} (${kb} KB) with ${sections.length} third-party packages.`);
