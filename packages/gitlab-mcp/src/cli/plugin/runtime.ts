import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { compareCodeUnits } from './zip';

interface RuntimePackage {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
}

/** Include installed production dependencies only, each at its installed node_modules position. */
export function collectRuntime(root: string, files: Map<string, Buffer>): void {
  const metadata = (dir: string): RuntimePackage =>
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as RuntimePackage;
  const dependencyDirectory = (
    requireFrom: ReturnType<typeof createRequire>,
    name: string,
  ): string => {
    // Package exports need not provide a root entry point (the MCP SDK does not).
    const lookup = requireFrom.resolve.paths(name) ?? [];
    const packageJson = lookup.map((dir) => join(dir, name, 'package.json')).find(existsSync);
    if (!packageJson) throw new Error(`Cannot find runtime dependency ${name}`);
    let dependency = dirname(packageJson);
    while (!existsSync(join(dependency, 'package.json')) || metadata(dependency).name !== name) {
      const next = dirname(dependency);
      if (next === dependency) throw new Error(`Cannot find runtime dependency ${name}`);
      dependency = next;
    }
    return realpathSync(dependency);
  };
  const copy = (source: string, target: string): void => {
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      const legal = /^(?:licen[sc]e|notice|copying)(?:[.-]|$)/i.test(entry.name);
      if (
        ['node_modules', '.git', 'test', 'tests', 'coverage', 'docs'].includes(entry.name) ||
        (!legal && /\.(?:map|md|ts|mts|cts)$/i.test(entry.name))
      )
        continue;
      const from = join(source, entry.name);
      const to = posix.join(target, entry.name);
      if (entry.isDirectory()) copy(from, to);
      else if (entry.isFile()) files.set(to, readFileSync(from));
      else throw new Error(`Runtime package contains an unsupported symbolic link: ${entry.name}`);
    }
  };
  // Node resolves a dependency by walking up from the package that requires it, so keeping every
  // package at its installed path below its node_modules level reproduces the installation's
  // resolution exactly (nested versions and cycles included) with one copy per package.
  // Levels are the node_modules directories the core package looks in, nearest first.
  const levels = (createRequire(join(root, 'package.json')).resolve.paths('runtime') ?? [])
    .filter((dir) => existsSync(dir))
    .map((dir) => realpathSync(dir));
  const installed = new Map<string, number>();
  const collect = (source: string): void => {
    const requireFrom = createRequire(join(source, 'package.json'));
    for (const name of Object.keys(metadata(source).dependencies ?? {}).sort(compareCodeUnits)) {
      const dependency = dependencyDirectory(requireFrom, name);
      if (installed.has(dependency)) continue;
      const level = levels.findIndex((dir) => dependency.startsWith(`${dir}${sep}`));
      if (level < 0)
        throw new Error(
          `Runtime dependency ${name} is not installed in node_modules: ${dependency}`,
        );
      installed.set(dependency, level);
      collect(dependency);
    }
  };
  const place = (): void => {
    // The compiled code looks in runtime/src/node_modules, then in runtime/node_modules: room for
    // the package's own level and the one shared above it (a workspace or an npm installation
    // that nests a conflicting version under the package).
    const used = [...new Set(installed.values())].sort((a, b) => a - b);
    if (used.length > 2)
      throw new Error(`Runtime dependencies span ${used.length} node_modules levels; two at most.`);
    for (const [dependency, level] of installed) {
      const base = level === used.at(-1) ? 'runtime/node_modules' : 'runtime/src/node_modules';
      copy(dependency, posix.join(base, ...relative(levels[level], dependency).split(sep)));
    }
  };
  const compiled = join(root, 'dist', 'src');
  if (!existsSync(join(compiled, 'plugin', 'main.js')))
    throw new Error('Build the core package before building the local plugin.');
  copy(compiled, 'runtime/src');
  const version = metadata(root).version;
  files.set(
    'runtime/package.json',
    Buffer.from(
      JSON.stringify({
        name: 'gitlab-mcp-plugin-runtime',
        version,
        private: true,
        type: 'commonjs',
      }),
    ),
  );
  collect(root);
  place();
  for (const name of ['LICENSE', 'NOTICE']) {
    if (existsSync(join(root, name))) files.set(`runtime/${name}`, readFileSync(join(root, name)));
  }
}
