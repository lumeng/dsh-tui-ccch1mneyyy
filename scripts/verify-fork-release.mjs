#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const upstreamName = '@deepseek-harness-tui/dsh-tui'
const oldForkName = '@lumeng/dsh-tui-ccch1mneyyy'
const forkName = '@lumeng/dsh-tui-lumeng'
const sourceManifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
const version = sourceManifest.version
const tarballPath = join(projectRoot, 'dist', `lumeng-dsh-tui-lumeng-${version}.tgz`)
const temporaryRoot = mkdtempSync(join(tmpdir(), 'dsh-tui-lumeng-verify-'))

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' })
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message ?? result.stderr ?? `${command} exited ${result.status}`)
  }
  return result
}

function walk(root, prefix = '') {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap(entry => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? walk(root, path) : [path]
  })
}

function collectExports(value, targets) {
  if (typeof value === 'string') {
    targets.add(value.replace(/^\.\//u, ''))
  } else if (value !== null && typeof value === 'object') {
    for (const nested of Object.values(value)) collectExports(nested, targets)
  }
}

try {
  assert(sourceManifest.name === upstreamName, `tracked package.json must retain ${upstreamName}`)
  assert(existsSync(tarballPath), `missing release tarball: ${tarballPath}`)
  run('tar', ['-xzf', tarballPath, '-C', temporaryRoot], projectRoot)
  const packageRoot = join(temporaryRoot, 'package')
  const packedFiles = new Set(walk(packageRoot))
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'))
  assert(manifest.name === forkName, `packed package name is ${manifest.name}`)
  assert(manifest.version === version, `packed version is ${manifest.version}`)
  assert(manifest.main === 'lib/bundle/index.js', 'packed main entry changed')
  assert(manifest.dsh?.bundle?.patch === './cordis.patch.yml', 'bundle patch export changed')
  assert(JSON.stringify(manifest.bin) === JSON.stringify({
    'dsh-tui-lumeng': './bin/dsh-tui.js',
    dstl: './bin/dsh-tui.js',
  }), `packed executables are ${JSON.stringify(manifest.bin)}`)

  const exportTargets = new Set()
  collectExports(manifest.exports, exportTargets)
  for (const target of exportTargets) {
    assert(packedFiles.has(target), `package export is missing: ${target}`)
  }
  for (const path of [
    'bin/dsh-tui.js',
    'cordis.yml',
    'cordis.patch.yml',
    'lib/settings.json',
    'lib/types/update.js',
    'lib/bundle/index.js',
    'lib/bundle/dsh-adapter/invariant.js',
    'tui-profile/feed/first-party.json',
    'presets/winbash.mjs',
    'guide/dsh-tui-guide/SKILL.md',
  ]) assert(packedFiles.has(path), `required packaged file is missing: ${path}`)
  assert(statSync(join(packageRoot, 'bin/dsh-tui.js')).mode & 0o111, 'launcher is not executable')
  assert(readFileSync(join(packageRoot, 'bin/dsh-tui.js'), 'utf8').startsWith('#!/usr/bin/env node\n'), 'launcher shebang changed')
  assert(![...packedFiles].some(path => path.startsWith('src/')), 'TypeScript source leaked into the package')
  assert(![...packedFiles].some(path => path.startsWith('lib/types/backends/codex/protocol/generated/')), 'generated Codex declarations leaked into the package')
  const allowedTypeShims = new Set([
    'lib/types/index.js',
    'lib/types/update.js',
    'lib/types/dsh-adapter/host-entry.js',
    'lib/types/dsh-adapter/invariant.js',
    'lib/types/dsh-adapter/migrate/entry.js',
    'lib/types/dsh-adapter/migrate/cli.js',
  ])
  for (const path of packedFiles) {
    if (path.startsWith('lib/types/') && path.endsWith('.js')) {
      assert(allowedTypeShims.has(path), `unbundled lib/types JavaScript leaked: ${path}`)
    }
  }

  const read = path => readFileSync(join(packageRoot, path), 'utf8')
  const binSource = read('bin/dsh-tui.js')
  assert(binSource.includes(`ownPackage?.name === '${forkName}'`), 'launcher own-package check is not fork-aware')
  assert(binSource.includes(`const PACKAGE = '${forkName}'`), 'launcher PACKAGE constant is not fork-aware')
  assert(binSource.includes("join(profileDir, 'node_modules', '@lumeng', 'dsh-tui-lumeng')"), 'profile package path is not fork-aware')
  assert(binSource.includes("join(rescueProfileDir, 'node_modules', '@lumeng', 'dsh-tui-lumeng', 'package.json')"), 'rescue package path is not fork-aware')

  const patch = read('cordis.patch.yml')
  for (const subpath of [
    '/workspaces', '/command-trees', '/model-selection-settings',
    '/settings-sections', '/scenes', '/panels', '/plugin-host', '/extensions',
    '/oauth', '/working-activity',
  ]) assert(patch.includes(`${forkName}${subpath}`), `bundle patch missing ${subpath}`)
  const settings = JSON.parse(read('lib/settings.json'))
  assert(settings.schemaVersion === 1 && settings.packageVersion === version, 'settings version is stale')
  assert(settings.package === forkName, 'settings package identity is wrong')
  const feed = JSON.parse(read('tui-profile/feed/first-party.json'))
  assert(feed.entries?.length === 1 && feed.entries[0].name === forkName, 'first-party feed identity is wrong')

  let bundleText = ''
  for (const path of packedFiles) {
    if (path.startsWith('lib/bundle/') && path.endsWith('.js')) bundleText += read(path)
  }
  for (const token of ['DSH_TUI_EFFORT', 'scrollDrainPending', 'poisonNextFrame']) {
    assert(bundleText.includes(token), `fork feature token missing from bundle: ${token}`)
  }

  for (const path of packedFiles) {
    if (path.endsWith('.md') || path === 'THIRD_PARTY_LICENSES') continue
    const contents = readFileSync(join(packageRoot, path))
    if (contents.includes(0)) continue
    const text = contents.toString('utf8')
    assert(!text.includes(oldForkName), `old fork package identity remains in ${path}`)
    assert(!text.includes('dsh-tui-ccch1mneyyy'), `old fork executable identity remains in ${path}`)
    assert(!text.includes(upstreamName), `upstream package identity remains in runtime file ${path}`)
  }

  assert(run('git', ['status', '--porcelain'], projectRoot).stdout === '', 'source tree is not clean')
  const sha256 = createHash('sha256').update(readFileSync(tarballPath)).digest('hex')
  console.log(JSON.stringify({
    tarball: tarballPath,
    sha256,
    files: packedFiles.size,
    name: manifest.name,
    version: manifest.version,
    executables: Object.keys(manifest.bin),
    bundleExports: exportTargets.size,
    forkFeatureContent: true,
    sourceTreeClean: true,
    trackedManifestPreserved: true,
  }, null, 2))
} finally {
  rmSync(temporaryRoot, { recursive: true, force: true })
}
