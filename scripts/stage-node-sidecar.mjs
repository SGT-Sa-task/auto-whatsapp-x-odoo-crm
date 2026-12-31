import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const sidecarDir = path.join(repoRoot, "node-sidecar");
const sidecarDistDir = path.join(sidecarDir, "dist");
const resourcesDir = path.join(repoRoot, "src-tauri", "resources");
const tmpStageDir = path.join(resourcesDir, ".tmp-node-sidecar-stage");
const outDir = path.join(resourcesDir, "node-sidecar");

const REQUIRED_ENTRIES = ["chrome-playwright.js", "wa-baileys.js"];
const REQUIRED_PACKAGES = [
  "playwright-core",
  "@whiskeysockets/baileys",
  "pino",
];
const FORBIDDEN_PACKAGES = [
  "vue",
  "vue-router",
  "vue-tsc",
  "pinia",
  "vite",
  "tailwindcss",
  "@tailwindcss",
  "@tauri-apps",
  "typescript",
  "esbuild",
  "@esbuild",
  "tsx",
];

function fail(message) {
  console.error(`[stage-node-sidecar] ERROR: ${message}`);
  process.exit(1);
}

for (const entry of REQUIRED_ENTRIES) {
  const fullPath = path.join(sidecarDistDir, entry);
  if (!fs.existsSync(fullPath)) {
    fail(
      `Missing built sidecar entrypoint: ${fullPath}. Run 'npm run sidecar:build' first.`,
    );
  }
}

fs.rmSync(tmpStageDir, { recursive: true, force: true });
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(tmpStageDir, "node-sidecar"), { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

fs.copyFileSync(
  path.join(repoRoot, "package.json"),
  path.join(tmpStageDir, "package.json"),
);
fs.copyFileSync(
  path.join(repoRoot, "package-lock.json"),
  path.join(tmpStageDir, "package-lock.json"),
);
fs.copyFileSync(
  path.join(sidecarDir, "package.json"),
  path.join(tmpStageDir, "node-sidecar", "package.json"),
);

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
console.log(
  "[stage-node-sidecar] Installing runtime dependencies for node-sidecar...",
);
const installResult = spawnSync(
  npmCmd,
  [
    "ci",
    "--omit=dev",
    "--workspace=node-sidecar",
    "--include-workspace-root=false",
    "--no-audit",
    "--no-fund",
  ],
  {
    cwd: tmpStageDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);

if (installResult.status !== 0) {
  fs.rmSync(tmpStageDir, { recursive: true, force: true });
  fail(`npm ci failed with exit code ${installResult.status ?? "unknown"}`);
}

const stagedModulesSrc = path.join(tmpStageDir, "node_modules");
const stagedModulesDest = path.join(outDir, "node_modules");
const outDistDir = path.join(outDir, "dist");

if (!fs.existsSync(stagedModulesSrc)) {
  fs.rmSync(tmpStageDir, { recursive: true, force: true });
  fail(`Expected staged node_modules at ${stagedModulesSrc}`);
}

// Remove workspace self-symlink so Tauri bundler does not encounter a dangling symlink.
const selfLink = path.join(stagedModulesSrc, "sgt-node-sidecar");
if (fs.existsSync(selfLink) || fs.lstatSync(selfLink, { throwIfNoEntry: false })) {
  fs.rmSync(selfLink, { recursive: true, force: true });
}

// Move node_modules & copy dist/*.js into final resource folder.
fs.renameSync(stagedModulesSrc, stagedModulesDest);
fs.mkdirSync(outDistDir, { recursive: true });
for (const entry of REQUIRED_ENTRIES) {
  fs.copyFileSync(
    path.join(sidecarDistDir, entry),
    path.join(outDistDir, entry),
  );
}
fs.writeFileSync(
  path.join(outDir, "package.json"),
  JSON.stringify(
    {
      name: "sgt-node-sidecar-runtime",
      private: true,
      type: "module",
    },
    null,
    2,
  ) + "\n",
);

fs.rmSync(tmpStageDir, { recursive: true, force: true });

// Prune any packages unreachable from node-sidecar runtime dependencies
// (e.g. esbuild@0.28.2 pulled transitively by root vue-router in package-lock.json).
const sidecarPkg = JSON.parse(
  fs.readFileSync(path.join(sidecarDir, "package.json"), "utf8"),
);
const keep = new Set();
const queue = Object.keys(sidecarPkg.dependencies ?? {});
while (queue.length > 0) {
  const pkgName = queue.pop();
  if (!pkgName || keep.has(pkgName)) continue;
  const pkgJsonPath = path.join(stagedModulesDest, ...pkgName.split("/"), "package.json");
  if (!fs.existsSync(pkgJsonPath)) continue;
  keep.add(pkgName);
  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  for (const dep of Object.keys({
    ...(pkgJson.dependencies ?? {}),
    ...(pkgJson.optionalDependencies ?? {}),
  })) {
    if (!keep.has(dep)) queue.push(dep);
  }
}

for (const entry of fs.readdirSync(stagedModulesDest)) {
  if (entry === ".bin" || entry === ".package-lock.json") continue;
  if (entry.startsWith("@")) {
    const scopeDir = path.join(stagedModulesDest, entry);
    for (const sub of fs.readdirSync(scopeDir)) {
      const fullName = `${entry}/${sub}`;
      if (!keep.has(fullName)) {
        fs.rmSync(path.join(scopeDir, sub), { recursive: true, force: true });
      }
    }
    if (fs.readdirSync(scopeDir).length === 0) {
      fs.rmSync(scopeDir, { recursive: true, force: true });
    }
  } else if (!keep.has(entry)) {
    fs.rmSync(path.join(stagedModulesDest, entry), {
      recursive: true,
      force: true,
    });
  }
}
const binDir = path.join(stagedModulesDest, ".bin");
if (fs.existsSync(binDir)) {
  fs.rmSync(binDir, { recursive: true, force: true });
}

// Verify required runtime packages exist and no forbidden UI/dev packages leaked.
for (const pkg of REQUIRED_PACKAGES) {
  const pkgPath = path.join(stagedModulesDest, ...pkg.split("/"));
  if (!fs.existsSync(pkgPath)) {
    fail(`Missing required runtime package in staging: ${pkg}`);
  }
}

const leaked = [];
for (const pkg of FORBIDDEN_PACKAGES) {
  const pkgPath = path.join(stagedModulesDest, ...pkg.split("/"));
  if (fs.existsSync(pkgPath)) {
    leaked.push(pkg);
  }
}
if (leaked.length > 0) {
  fail(
    `Forbidden UI/dev packages leaked into staged node_modules: ${leaked.join(", ")}`,
  );
}

console.log(
  `[stage-node-sidecar] Staged clean runtime bundle at ${outDir}`,
);
