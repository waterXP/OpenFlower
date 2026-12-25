import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [src, mode] = process.argv.slice(2);
const work = dirname(src);
const read = path => readFileSync(path, 'utf8');
const projects = ['packages/ui', 'apps/web', 'apps/admin', 'apps/api'];
const workspaces = projects.filter(dir => mode === 'full' || dir !== 'apps/api');
const manifests = Object.fromEntries(projects.map(dir => [dir, JSON.parse(read(join(src, dir, 'package.json')))]));
const ui = manifests['packages/ui'];
for (const app of ['apps/web', 'apps/admin']) {
  if (manifests[app].dependencies[ui.name] === 'workspace:*') manifests[app].dependencies[ui.name] = ui.version;
}

function writeWorkspace(base) {
  writeFileSync(join(base, 'package.json'), JSON.stringify({ name: 'openflower-test-build', private: true, workspaces }));
  for (const dir of workspaces) {
    mkdirSync(join(base, dir), { recursive: true });
    writeFileSync(join(base, dir, 'package.json'), JSON.stringify(manifests[dir]));
  }
}

// Resolve each pinned dependency from its app or npm's hoisted tree. Always use the exported UI.
function resolveLinks(base) {
  const links = [];
  try {
    for (const dir of workspaces) {
      const pkg = manifests[dir];
      const modules = join(dir, 'node_modules');
      const locate = name => {
        const local = join(base, modules, name);
        return existsSync(local) ? local : join(base, 'node_modules', name);
      };
      for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
        const source = name === ui.name ? join(src, 'packages/ui') : locate(name);
        if (JSON.parse(read(join(source, 'package.json'))).version !== version) return;
        links.push([source, join(src, modules, name)]);
      }
      if (dir !== 'packages/ui') {
        const bin = dir === 'apps/api' ? 'nest' : 'vite';
        const executable = locate('.bin/' + bin);
        accessSync(executable, constants.X_OK);
        links.push([dirname(executable), join(src, modules, '.bin')]);
      }
    }
    return links;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code) || error instanceof SyntaxError) return;
    throw error;
  }
}

writeWorkspace(src);
const lock = join(src, 'pnpm-lock.yaml');
// In a multi-document lockfile, the last document describes the installed project.
const committedLock = existsSync(lock) ? read(lock).split(/^---$/m).at(-1).trim() : '';
const localLock = 'node_modules/.pnpm/lock.yaml';
const matchesLock = !existsSync(localLock) || read(localLock).trim() === committedLock;
let links = matchesLock && resolveLinks(process.cwd());
if (links) {
  console.log('[test-162] 复用本机项目依赖，跳过安装');
} else {
  // A full cache also serves web-only builds. Source, scripts and release numbers don't affect it.
  const requirements = Object.values(manifests).map(pkg => [pkg.dependencies, pkg.devDependencies]);
  const key = createHash('sha256').update(JSON.stringify([
    process.platform, process.arch, process.versions.modules, requirements, committedLock,
  ])).digest('hex');
  const cache = join(process.cwd(), 'build', 'test-162-deps', key);
  links = resolveLinks(cache);
  if (!links) {
    console.log('[test-162] 缺少匹配的构建依赖，正在使用 npm 安装…');
    const staging = join(work, 'deps');
    mkdirSync(staging);
    writeWorkspace(staging);
    execFileSync('npm', ['install', '--include=dev', '--legacy-peer-deps', '--ignore-scripts',
      '--no-audit', '--no-fund', '--no-package-lock'], { cwd: staging, stdio: 'inherit' });
    if (!resolveLinks(staging)) throw Error('npm 安装后构建依赖不完整');
    mkdirSync(dirname(cache), { recursive: true });
    if (existsSync(cache)) renameSync(cache, join(work, 'stale'));
    renameSync(staging, cache);
    links = resolveLinks(cache);
  } else {
    console.log('[test-162] 复用 npm 构建缓存，跳过安装');
  }
  // Some tools also resolve transitive dependencies hoisted to the workspace root.
  symlinkSync(join(cache, 'node_modules'), join(src, 'node_modules'));
}
for (const [source, target] of links) {
  mkdirSync(dirname(target), { recursive: true });
  symlinkSync(source, target);
}
