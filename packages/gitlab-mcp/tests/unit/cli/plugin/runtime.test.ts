import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { collectRuntime } from '../../../../src/cli/plugin/runtime';

let root: string;
const write = (path: string, value: string) => {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, value);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'gitlab-runtime-'));
  write('package.json', JSON.stringify({ name: 'fixture', version: '1.2.3' }));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function dependency(
  path: string,
  name: string,
  dependencies: Record<string, string>,
  code: string,
) {
  write(
    `${path}/package.json`,
    JSON.stringify({ name, version: '1.0.0', dependencies, exports: { './value': './index.js' } }),
  );
  write(`${path}/index.js`, code);
}

test('the standalone runtime resolves conflicting dependencies and cyclic package metadata', () => {
  // Execute the exported closure: flattening both shared versions breaks the second consumer.
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { a: '*', b: '*' } }));
  write('dist/src/plugin/main.js', "module.exports = [require('a/value'), require('b/value')];");
  dependency('node_modules/a', 'a', { shared: '*' }, "module.exports = require('shared/value');");
  dependency('node_modules/b', 'b', { shared: '*' }, "module.exports = require('shared/value');");
  dependency('node_modules/shared', 'shared', { a: '*' }, "module.exports = 'first';");
  dependency('node_modules/b/node_modules/shared', 'shared', {}, "module.exports = 'second';");
  write('node_modules/a/LICENSE.md', 'dependency license');
  write('node_modules/a/README.md', 'development documentation');
  write('node_modules/a/index.js.map', '{}');
  write('node_modules/a/tests/private.js', 'not runtime code');
  write('dist/src/plugin/main.ts', 'not compiled code');
  write('LICENSE', 'root license');
  write('NOTICE', 'root notice');
  const files = new Map<string, Buffer>();
  collectRuntime(root, files);
  for (const [path, bytes] of files) write(`exported/${path}`, bytes.toString());
  const requireRuntime = createRequire(join(root, 'exported/runtime/package.json'));
  expect(requireRuntime('./src/plugin/main.js')).toEqual(['first', 'second']);
  expect(files.get('runtime/node_modules/a/LICENSE.md')?.toString()).toBe('dependency license');
  expect(files.get('runtime/LICENSE')?.toString()).toBe('root license');
  expect(files.get('runtime/NOTICE')?.toString()).toBe('root notice');
  expect([...files.keys()].some((path) => /README|\.map$|\.ts$|\/tests\//.test(path))).toBe(false);
});

test('a direct dependency keeps its version when an earlier package needs another one', () => {
  // The runtime's own dependencies have no nested slot: a transitive version that an earlier
  // package placed first must not take theirs, nor be overwritten by it.
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { a: '*', z: '*' } }));
  write('dist/src/plugin/main.js', "module.exports = [require('a/value'), require('z/value')];");
  dependency('node_modules/a', 'a', { z: '*' }, "module.exports = require('z/value');");
  dependency('node_modules/a/node_modules/z', 'z', {}, "module.exports = 'nested';");
  dependency('node_modules/z', 'z', {}, "module.exports = 'direct';");
  const files = new Map<string, Buffer>();
  collectRuntime(root, files);
  for (const [path, bytes] of files) write(`exported/${path}`, bytes.toString());
  const requireRuntime = createRequire(join(root, 'exported/runtime/package.json'));
  expect(requireRuntime('./src/plugin/main.js')).toEqual(['nested', 'direct']);
});

type SourceTree = Record<string, { path: string; dependencies: Record<string, string> }>;

/**
 * Installs `source` (keyed `name@version`, dependencies as name -> version), packages it for a
 * runtime depending on `direct`, and checks every packaged copy resolves each dependency to the
 * version it resolves in the source.
 */
function expectSourceResolution(source: SourceTree, direct: string[]): void {
  write(
    'package.json',
    JSON.stringify({
      version: '1.2.3',
      dependencies: Object.fromEntries(direct.map((name) => [name, '*'])),
    }),
  );
  write('dist/src/plugin/main.js', 'module.exports = {};');
  for (const [id, { path, dependencies }] of Object.entries(source)) {
    const [name, version] = id.split('@');
    const ranges = Object.fromEntries(Object.keys(dependencies).map((dep) => [dep, '*']));
    write(`${path}/package.json`, JSON.stringify({ name, version, dependencies: ranges }));
  }
  const files = new Map<string, Buffer>();
  collectRuntime(root, files);
  const manifests = [...files.keys()].filter((path) => path.endsWith('/package.json'));
  for (const path of manifests) write(`exported/${path}`, files.get(path)!.toString());
  const packages = manifests.filter((path) => path.startsWith('runtime/node_modules/'));
  expect(packages).toHaveLength(Object.keys(source).length);
  for (const path of packages) {
    const { name, version } = JSON.parse(files.get(path)!.toString()) as Record<string, string>;
    const requirePackage = createRequire(join(root, 'exported', path));
    for (const [dep, expected] of Object.entries(source[`${name}@${version}`].dependencies)) {
      const resolved = requirePackage(`${dep}/package.json`) as { version: string };
      expect(`${path} -> ${dep}@${resolved.version}`).toBe(`${path} -> ${dep}@${expected}`);
    }
  }
}

test('a version hoisted from below is not shadowed by its ancestor placing another one later', () => {
  // b@2 sits below a because the root holds b@1; a then needs c@2 while b@2 needs c@1. A c@1
  // hoisted above a would be shadowed for b@2 once a places its own c@2.
  expectSourceResolution(
    {
      'a@1': { path: 'node_modules/a', dependencies: { b: '2', c: '2' } },
      'b@1': { path: 'node_modules/b', dependencies: {} },
      'b@2': { path: 'node_modules/a/node_modules/b', dependencies: { c: '1' } },
      'c@2': { path: 'node_modules/a/node_modules/c', dependencies: {} },
      'c@1': { path: 'node_modules/a/node_modules/b/node_modules/c', dependencies: {} },
    },
    ['a', 'b'],
  );
});

test('a dependency cycle with a conflicting version at every step is packaged finitely', () => {
  // Each package of the cycle needs another version of the next one, kept in its own
  // node_modules. Every package must resolve exactly the version it resolves in the source,
  // and the traversal must end: reserving every level first would nest the cycle forever.
  const source: SourceTree = {
    'x@1': { path: 'node_modules/x', dependencies: { a: '1', b: 'x', c: 'x' } },
    'a@1': { path: 'node_modules/a', dependencies: { b: '1', c: 'a' } },
    'b@1': { path: 'node_modules/b', dependencies: { a: 'b', c: '1' } },
    'c@1': { path: 'node_modules/c', dependencies: { a: '1', b: 'c' } },
    'b@x': { path: 'node_modules/x/node_modules/b', dependencies: {} },
    'c@x': { path: 'node_modules/x/node_modules/c', dependencies: {} },
    'c@a': { path: 'node_modules/a/node_modules/c', dependencies: {} },
    'a@b': { path: 'node_modules/b/node_modules/a', dependencies: {} },
    'b@c': { path: 'node_modules/c/node_modules/b', dependencies: {} },
  };
  expectSourceResolution(source, ['x']);
});

test('a dependency is not hoisted above a nearer installed conflicting version', () => {
  // c@1 sits below d@2 and needs d@1: a d@1 in the shared slot would stay shadowed by the d@2
  // above c@1, so c@1 would load d@2.
  expectSourceResolution(
    {
      'b@1': { path: 'node_modules/b', dependencies: { d: '2' } },
      'd@1': { path: 'node_modules/d', dependencies: {} },
      'c@1': { path: 'node_modules/c', dependencies: { d: '1' } },
      'd@2': { path: 'node_modules/b/node_modules/d', dependencies: { a: '1', c: '1' } },
      'a@1': { path: 'node_modules/b/node_modules/a', dependencies: { c: '2' } },
      'c@2': { path: 'node_modules/b/node_modules/a/node_modules/c', dependencies: {} },
    },
    ['b', 'd'],
  );
});

test('a cycle whose members are shadowed by later placements is packaged finitely', () => {
  // Every fresh copy of c@1 nests its own d@2, which shadows the shared d@1 that b@2 needs;
  // placing packages anew wherever their source version is shadowed repeats the cycle forever.
  expectSourceResolution(
    {
      'a@1': { path: 'node_modules/a', dependencies: { b: '1', c: '2' } },
      'b@1': { path: 'node_modules/b', dependencies: { a: '2' } },
      'c@1': { path: 'node_modules/c', dependencies: { a: '1', d: '2' } },
      'd@1': { path: 'node_modules/d', dependencies: { b: '1' } },
      'a@2': { path: 'node_modules/b/node_modules/a', dependencies: { c: '1' } },
      'c@2': { path: 'node_modules/a/node_modules/c', dependencies: { b: '2' } },
      'b@2': { path: 'node_modules/a/node_modules/c/node_modules/b', dependencies: { d: '1' } },
      'd@2': { path: 'node_modules/c/node_modules/d', dependencies: {} },
    },
    ['a', 'c'],
  );
});

test('a version nested under the package keeps resolving beside the hoisted one', () => {
  // A workspace (or an npm installation) keeps the package's own x@2 in its node_modules while
  // the shared x@1 that a needs is hoisted above it: both names land at the same relative path.
  write(
    'packages/core/package.json',
    JSON.stringify({ version: '1.2.3', dependencies: { a: '*', x: '*' } }),
  );
  write(
    'packages/core/dist/src/plugin/main.js',
    "module.exports = [require('a/value'), require('x/value')];",
  );
  dependency('packages/core/node_modules/x', 'x', {}, "module.exports = 'own';");
  dependency('node_modules/a', 'a', { x: '*' }, "module.exports = require('x/value');");
  dependency('node_modules/x', 'x', {}, "module.exports = 'hoisted';");
  const files = new Map<string, Buffer>();
  collectRuntime(join(root, 'packages/core'), files);
  for (const [path, bytes] of files) write(`exported/${path}`, bytes.toString());
  const requireRuntime = createRequire(join(root, 'exported/runtime/package.json'));
  expect(requireRuntime('./src/plugin/main.js')).toEqual(['hoisted', 'own']);
});

test('dependencies spread over more node_modules levels than the runtime has are rejected', () => {
  // Only the package's own level and one shared level fit the runtime's lookup path.
  write(
    'a/b/package.json',
    JSON.stringify({ version: '1.2.3', dependencies: { x: '*', y: '*', z: '*' } }),
  );
  write('a/b/dist/src/plugin/main.js', 'module.exports = {};');
  dependency('a/b/node_modules/x', 'x', {}, 'module.exports = {};');
  dependency('a/node_modules/y', 'y', {}, 'module.exports = {};');
  dependency('node_modules/z', 'z', {}, 'module.exports = {};');
  expect(() => collectRuntime(join(root, 'a/b'), new Map())).toThrow('span 3 node_modules levels');
});

test('a dependency linked from outside node_modules is rejected', () => {
  // Its installed position, which the runtime reproduces, is not below any node_modules level.
  write('dist/src/plugin/main.js', 'module.exports = {};');
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { linked: '*' } }));
  dependency('packages/linked', 'linked', {}, 'module.exports = {};');
  mkdirSync(join(root, 'node_modules'));
  symlinkSync(join(root, 'packages/linked'), join(root, 'node_modules/linked'), 'junction');
  expect(() => collectRuntime(root, new Map())).toThrow('linked is not installed in node_modules');
});

test('a dependency linked to another directory inside node_modules is rejected', () => {
  // A store layout keeps the package under another path: copied there, nothing answers its name.
  write('dist/src/plugin/main.js', 'module.exports = {};');
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { linked: '*' } }));
  dependency('node_modules/.store/linked', 'linked', {}, 'module.exports = {};');
  symlinkSync(
    join(root, 'node_modules/.store/linked'),
    join(root, 'node_modules/linked'),
    'junction',
  );
  expect(() => collectRuntime(root, new Map())).toThrow('linked is linked to another directory');
});

test('a link to a dependency collected earlier is rejected as well', () => {
  // alpha is collected first at its real path; beta then reaches the same directory through a
  // link, which its packaged copy (without nested node_modules) cannot reproduce.
  write('dist/src/plugin/main.js', 'module.exports = {};');
  write(
    'package.json',
    JSON.stringify({ version: '1.2.3', dependencies: { alpha: '*', beta: '*' } }),
  );
  dependency('node_modules/alpha', 'alpha', {}, 'module.exports = {};');
  dependency('node_modules/beta', 'beta', { alpha: '*' }, 'module.exports = {};');
  mkdirSync(join(root, 'node_modules/beta/node_modules'));
  symlinkSync(
    join(root, 'node_modules/alpha'),
    join(root, 'node_modules/beta/node_modules/alpha'),
    'junction',
  );
  expect(() => collectRuntime(root, new Map())).toThrow('alpha is linked to another directory');
});

test('a missing compiled connector prevents packaging', () => {
  // Publishing an archive without its entry point must fail before producing a runtime.
  expect(() => collectRuntime(root, new Map())).toThrow('Build the core package');
});

test('a missing production dependency prevents packaging', () => {
  // A partial installation cannot produce a purportedly standalone archive.
  write('dist/src/plugin/main.js', 'module.exports = {};');
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { absent: '*' } }));
  expect(() => collectRuntime(root, new Map())).toThrow('Cannot find runtime dependency absent');
});

test('a mismatched installed package is rejected', () => {
  // A directory bearing another package name must not silently satisfy the requested dependency.
  write('dist/src/plugin/main.js', 'module.exports = {};');
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { requested: '*' } }));
  dependency('node_modules/requested', 'another-package', {}, 'module.exports = {};');
  expect(() => collectRuntime(root, new Map())).toThrow('Cannot find runtime dependency requested');
});

test('a runtime dependency cannot introduce a filesystem link into the archive', () => {
  // Junctions also work on Windows without symlink privileges; neither kind is an archive file.
  write('dist/src/plugin/main.js', 'module.exports = {};');
  write('package.json', JSON.stringify({ version: '1.2.3', dependencies: { linked: '*' } }));
  dependency('node_modules/linked', 'linked', {}, 'module.exports = {};');
  mkdirSync(join(root, 'target'));
  symlinkSync(join(root, 'target'), join(root, 'node_modules/linked/alias'), 'junction');
  expect(() => collectRuntime(root, new Map())).toThrow('unsupported symbolic link: alias');
});
