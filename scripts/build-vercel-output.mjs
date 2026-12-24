// Builds a self-contained Vercel Build Output API tree in `.vercel/output`.
//
// Vercel's current Node.js runtime disables require(esm), while NestJS 12 is
// ESM-only. It also decomposes TypeScript source files instead of bundling
// them, which leaves extensionless relative imports unresolved under Node ESM.
// To avoid depending on that runtime behavior, we:
//   1. Compile api/index.ts and backend/src with tsc (preserving decorator
//      metadata required by NestJS dependency injection) to intermediate ESM.
//   2. Bundle the result and all runtime dependencies into one ESM function
//      with esbuild.
//   3. Copy Drizzle migrations and the built SPA, then emit the Build Output
//      config/routes and function metadata.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vercelDir = path.join(root, ".vercel");
const outputDir = path.join(vercelDir, "output");
const tempTsDir = path.join(vercelDir, "tmp-ts");
const functionsDir = path.join(outputDir, "functions");
const functionDir = path.join(functionsDir, "api.func");
const frontendDistDir = path.join(root, "frontend", "dist");
const migrationsDir = path.join(root, "backend", "drizzle");
const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");

if (!existsSync(path.join(frontendDistDir, "index.html"))) {
  throw new Error("frontend/dist is missing; run the frontend build before the Vercel bundler");
}
if (!existsSync(path.join(migrationsDir, "meta", "_journal.json"))) {
  throw new Error("backend/drizzle/meta/_journal.json is missing");
}

rmSync(outputDir, { recursive: true, force: true });
rmSync(tempTsDir, { recursive: true, force: true });
mkdirSync(functionDir, { recursive: true });

try {
  execFileSync(process.execPath, [tscBin, "-p", path.join(root, "tsconfig.vercel.json")], {
    cwd: root,
    stdio: "inherit",
  });

  // The bundle is ESM; define CommonJS globals for bundled dependencies that
  // use __dirname/__filename or dynamic require() of Node built-ins.
  const banner = [
    'import { fileURLToPath as __msFileURLToPath } from "node:url";',
    'import { dirname as __msDirname } from "node:path";',
    'import { createRequire as __msCreateRequire } from "node:module";',
    "const __filename = __msFileURLToPath(import.meta.url);",
    "const __dirname = __msDirname(__filename);",
    "const require = __msCreateRequire(import.meta.url);",
  ].join("\n");

  await build({
    entryPoints: [path.join(tempTsDir, "api", "index.js")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    outfile: path.join(functionDir, "index.mjs"),
    banner: { js: banner },
    // Optional NestJS features and native/optional driver peers are never used
    // by this app; leaving them external avoids bundle-time resolution errors.
    external: [
      "@nestjs/microservices",
      "@nestjs/microservices/*",
      "@nestjs/websockets",
      "@nestjs/websockets/*",
      "class-transformer",
      "class-validator",
      "pg-native",
      "bufferutil",
      "utf-8-validate",
    ],
    logLevel: "info",
  });
} finally {
  rmSync(tempTsDir, { recursive: true, force: true });
}

// Migration runner resolves `<cwd>/drizzle` or `<__dirname>/drizzle`; with
// this file both resolve under the function root.
cpSync(migrationsDir, path.join(functionDir, "drizzle"), { recursive: true });
cpSync(frontendDistDir, path.join(outputDir, "static"), { recursive: true });

writeFileSync(
  path.join(functionDir, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs24.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      maxDuration: 60,
    },
    null,
    2,
  ) + "\n",
);

writeFileSync(
  path.join(outputDir, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        // API requests reach the single function with the original URL pathname.
        { src: "^/api(?:/.*)?$", dest: "/api" },
        { handle: "filesystem" },
        // SPA deep links fall back to index.html after static files miss.
        { src: "^/(.*)$", dest: "/index.html" },
      ],
    },
    null,
    2,
  ) + "\n",
);

console.log("Built Vercel Build Output API tree at .vercel/output");
