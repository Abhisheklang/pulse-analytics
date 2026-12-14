// Copies the Prisma CLI and its dependency closure out of the root
// node_modules into a target folder, so the Docker runtime image can
// run `prisma migrate deploy` without carrying devDependencies or a
// second network install. Usage:
//   node scripts/collect-prisma-cli.mjs <target-node-modules-dir>
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(process.argv[2] || join(root, "migrate", "node_modules"));

// Resolve a package the way Node would from a starting directory:
// nested node_modules first, then each parent up to the repo root.
function resolvePackage(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dir === root || dirname(dir) === dir) return null;
    dir = dirname(dir);
  }
}

const copied = new Set();
const queue = [{ name: "prisma", from: root }];
while (queue.length) {
  const { name, from } = queue.shift();
  const source = resolvePackage(name, from);
  if (!source) throw new Error(`Cannot resolve ${name} from ${from}`);
  const dest = join(target, name);
  if (copied.has(dest)) continue;
  copied.add(dest);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(source, dest, { recursive: true, dereference: true });
  const pkg = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  for (const dep of Object.keys(pkg.dependencies || {})) {
    queue.push({ name: dep, from: source });
  }
}
console.log(`Copied ${copied.size} packages to ${target}`);
