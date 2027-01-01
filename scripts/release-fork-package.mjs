#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const upstreamName = '@deepseek-harness-tui/dsh-tui'
const forkName = '@lumeng/dsh-tui-lumeng'
const manifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'))
if (manifest.name !== upstreamName) throw new Error(`source package must remain ${upstreamName}`)

const version = manifest.version
const outputFilename = `lumeng-dsh-tui-lumeng-${version}.tgz`
const distDir = join(projectRoot, 'dist')
const outputPath = join(distDir, outputFilename)
const textExtensions = new Set([
  '.cjs', '.css', '.d.ts', '.html', '.js', '.json', '.map', '.mjs', '.svg',
  '.ts', '.tsx', '.txt', '.yaml', '.yml',
])

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32' && command === 'npm',
  })
  if (result.error || result.status !== 0) {
    throw new Error([
      `${command} ${args.join(' ')} failed (${result.error?.message ?? `exit ${result.status}`})`,
      result.stderr,
      result.stdout,
    ].filter(Boolean).join('\n'))
  }
  return result
}

function gitStatus() {
  return run('git', ['status', '--porcelain'], projectRoot).stdout
}

function walk(root, prefix = '') {
  return readdirSync(join(root, prefix), { withFileTypes: true }).flatMap(entry => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? walk(root, path) : [path]
  })
}

function fingerprintTree(root) {
  if (!existsSync(root)) return '(absent)'
  const hash = createHash('sha256')
  for (const path of walk(root).sort()) {
    const fullPath = join(root, path)
    hash.update(path)
    hash.update(String(statSync(fullPath).mode & 0o777))
    hash.update(readFileSync(fullPath))
  }
  return hash.digest('hex')
}

function hashFile(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function existingTarballHashes() {
  if (!existsSync(distDir)) return new Map()
  return new Map(readdirSync(distDir)
    .filter(name => name.endsWith('.tgz') && name !== outputFilename)
    .map(name => [name, hashFile(join(distDir, name))]))
}

function shouldRewrite(path) {
  if (path.endsWith('.md') || path === 'THIRD_PARTY_LICENSES') return false
  const extension = basename(path).replace(/.*(?=\.)/u, '')
  return textExtensions.has(extension) || path.endsWith('.d.ts')
}

const initialStatus = gitStatus()
const initialLibFingerprint = fingerprintTree(join(projectRoot, 'lib'))
const initialTarballs = existingTarballHashes()
const temporaryRoot = mkdtempSync(join(tmpdir(), 'dsh-tui-lumeng-release-'))
const temporaryTarget = join(distDir, `.${outputFilename}.${process.pid}.tmp`)

try {
  const stageDir = join(temporaryRoot, 'stage')
  const packDir = join(temporaryRoot, 'pack')
  mkdirSync(stageDir, { recursive: true })
  mkdirSync(packDir, { recursive: true })
  const archivePath = join(temporaryRoot, 'source.tar')
  run('git', ['archive', '--format=tar', `--output=${archivePath}`, 'HEAD'], projectRoot)
  run('tar', ['-xf', archivePath, '-C', stageDir], projectRoot)

  cpSync(join(projectRoot, 'lib'), join(stageDir, 'lib'), { recursive: true })
  for (const name of manifest.bundledDependencies ?? manifest.bundleDependencies ?? []) {
    const source = realpathSync(join(projectRoot, 'node_modules', name))
    cpSync(source, join(stageDir, 'node_modules', name), {
      recursive: true,
      filter: path => !relative(source, path).split(/[\\/]/u).includes('node_modules'),
    })
  }

  let rewrittenFiles = 0
  let rewrittenOccurrences = 0
  for (const path of walk(stageDir)) {
    if (!shouldRewrite(path)) continue
    const fullPath = join(stageDir, path)
    const original = readFileSync(fullPath)
    if (original.includes(0)) continue
    const text = original.toString('utf8')
    const occurrences = text.split(upstreamName).length - 1
    if (occurrences === 0) continue
    writeFileSync(fullPath, text.replaceAll(upstreamName, forkName))
    rewrittenFiles += 1
    rewrittenOccurrences += occurrences
  }
  if (rewrittenFiles === 0 || rewrittenOccurrences === 0) {
    throw new Error(`no ${upstreamName} references found in staged source`)
  }

  const binPath = join(stageDir, 'bin/dsh-tui.js')
  let binSource = readFileSync(binPath, 'utf8')
  const pathRewrites = [
    [
      "join(profileDir, 'node_modules', '@deepseek-harness-tui', 'dsh-tui')",
      "join(profileDir, 'node_modules', '@lumeng', 'dsh-tui-lumeng')",
    ],
    [
      "join(rescueProfileDir, 'node_modules', '@deepseek-harness-tui', 'dsh-tui', 'package.json')",
      "join(rescueProfileDir, 'node_modules', '@lumeng', 'dsh-tui-lumeng', 'package.json')",
    ],
  ]
  for (const [before, after] of pathRewrites) {
    if (!binSource.includes(before)) throw new Error(`launcher package path not found: ${before}`)
    binSource = binSource.replaceAll(before, after)
  }
  writeFileSync(binPath, binSource)

  const stagedManifestPath = join(stageDir, 'package.json')
  const stagedManifest = JSON.parse(readFileSync(stagedManifestPath, 'utf8'))
  stagedManifest.name = forkName
  stagedManifest.bin = {
    'dsh-tui-lumeng': './bin/dsh-tui.js',
    dstl: './bin/dsh-tui.js',
  }
  writeFileSync(stagedManifestPath, `${JSON.stringify(stagedManifest, null, 2)}\n`)

  const isolatedEnv = {
    ...process.env,
    HOME: join(temporaryRoot, 'home'),
    npm_config_cache: join(temporaryRoot, 'npm-cache'),
    npm_config_loglevel: 'silent',
    npm_config_update_notifier: 'false',
  }
  mkdirSync(isolatedEnv.HOME, { recursive: true })
  run('npm', [
    'pack', '--ignore-scripts', '--foreground-scripts=false', '--json',
    '--pack-destination', packDir,
  ], stageDir, isolatedEnv)
  const packedPath = join(packDir, outputFilename)
  if (!existsSync(packedPath)) throw new Error(`expected tarball was not produced: ${packedPath}`)
  if (gitStatus() !== initialStatus) {
    throw new Error('source-tree Git status changed during fork packaging')
  }
  if (fingerprintTree(join(projectRoot, 'lib')) !== initialLibFingerprint) {
    throw new Error('normal lib/ contents changed during fork packaging')
  }
  for (const [name, hash] of initialTarballs) {
    if (hashFile(join(distDir, name)) !== hash) {
      throw new Error(`existing fork tarball changed: ${name}`)
    }
  }

  mkdirSync(distDir, { recursive: true })
  copyFileSync(packedPath, temporaryTarget)
  renameSync(temporaryTarget, outputPath)
  console.log(JSON.stringify({
    tarball: relative(projectRoot, outputPath),
    sha256: hashFile(outputPath),
    rewrittenFiles,
    rewrittenOccurrences,
    sourceStatusUnchanged: true,
    normalLibUnchanged: true,
    existingTarballsPreserved: initialTarballs.size,
  }, null, 2))
} finally {
  rmSync(temporaryTarget, { force: true })
  rmSync(temporaryRoot, { recursive: true, force: true })
}
