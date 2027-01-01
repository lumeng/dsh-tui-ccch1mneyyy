# Fork Maintenance Guide

[简体中文](fork-maintenance.md)

This guide defines the branch model, upstream synchronization, release packaging, profile ownership, and mirror boundaries for the `dsh-tui-lumeng` fork. The strict upstream mirror refers to the **local `main` branch**; a mirror host's `main` may retain old history because force-pushing is forbidden.

## Branch model

| Branch | Purpose and maintenance rule |
| --- | --- |
| `main` | Mirrors only `ccch1mneyyy/dsh-TUI` `main`. It must not contain fork-only changes, merge commits, or planning-ignore commits; routine updates are fast-forward-only. |
| `lumeng/main-fork` | Permanent fork integration branch for the effort feature, ported AITOOL-28 fixes, release scripts, and maintenance documentation. Never rebase or force-push published history. |
| `fix/*`, `feat/*` | Short-lived upstream-PR branches. Retain their PR evidence rather than treating them as long-term fork integration branches. |
| `feature/launch-scoped-effort` | Integration-branch record already contained in `lumeng/main-fork`; retain it without deletion. |
| `feature/AITOOL-28_dsh-tui-ccch1mneyyy_compatibility_dsh-v0.3.0-rc.4` | Historical compatibility line, kept separate and unmerged. Its fixes were ported into `lumeng/main-fork`; do not merge the old branch directly. |

The original effort commit on `feat/launch-scoped-effort` also remains separate as upstream-PR evidence; the integrated effort commit on `lumeng/main-fork` has a different identity. Do not delete any of these branches to “clean up” history.

## Upstream synchronization

The primary checkout maintains only the strict mirror. Do not replace routine synchronization with `reset --hard`; the one-time mirror migration is already complete.

```sh
# Primary checkout
git switch main
git fetch origin-original main
git merge --ff-only origin-original/main

# Required: local main has no diff from upstream
git diff --exit-code origin-original/main main
```

If fast-forwarding is rejected, inspect `main` for local commits instead of force-pushing or rewriting history. When the fork needs newer upstream content, merge it separately in the fork worktree:

```sh
# lumeng/main-fork worktree
git fetch origin-original main
git merge origin-original/main
```

Run this merge only when the fork needs new upstream content, and validate any conflict resolution separately. The `origin-original` push URL is `no_push`; never push to it.

## Local ignores and worktrees

- Shared `.git/info/exclude` covers `.agents/worktrees/` on this machine only.
- The global ignore covers `**/.agents/planning/`.
- The tracked `.gitignore` on `lumeng/main-fork` retains the rules needed for fork work; upstream `main` does not carry these fork-only rules.
- Preserve existing checkout and worktree paths so worktree registrations and profile `file:` dependencies remain valid.

Useful checks:

```sh
git worktree list
git status --short
git check-ignore -v .agents/worktrees/<worktree-name>
git check-ignore -v .agents/planning
```

Place new worktrees under `.agents/worktrees/`, with a separate branch for each task:

```sh
git worktree add .agents/worktrees/<worktree-name> -b <branch> <start-point>
```

## Fork release packaging

Build from a clean `lumeng/main-fork` checkout. Normal `lib/` and the bundled dependencies under `node_modules` must already exist; the script does not compile or clean them in the source checkout.

```sh
npm run release:fork
shasum -a 256 dist/lumeng-dsh-tui-lumeng-0.22.2.tgz

# Build again from the same commit; both SHA-256 values must match
npm run release:fork
shasum -a 256 dist/lumeng-dsh-tui-lumeng-0.22.2.tgz

npm run verify:fork-release
```

The release script obtains tracked source with `git archive HEAD`, so committed scripts and manifests are what enter the build. It copies normal `lib/` and bundled dependencies into temporary staging, rewrites package identity only there, and packs `dist/lumeng-dsh-tui-lumeng-<version>.tgz`. The current source version is `0.22.2`; the filename follows the source `package.json`.

- The source manifest remains `@deepseek-harness-tui/dsh-tui`; only the packaged manifest becomes `@lumeng/dsh-tui-lumeng`.
- The packaged executables are `dsh-tui-lumeng` and `dstl`, both targeting `./bin/dsh-tui.js`.
- Cordis row IDs, the settings namespace, and the generic `dsh-tui` profile name are not renamed globally.
- The script verifies unchanged source status and normal `lib/` fingerprints, replaces only the same-named target tarball, and preserves all other tarballs.
- `dist/*.tgz` is ignored and must not be added to Git; regenerate each release from a committed snapshot.

The verification script checks the manifest, executable names, bundle exports, `cordis.patch.yml`, required package contents, fork feature markers, legacy identity remnants, and source-tree cleanliness.

## Profile ownership

| Profile | Only permitted package and rule |
| --- | --- |
| `tui-ccch1mneyyy` | Official `@deepseek-harness-tui/dsh-tui`; never replace it with a fork package. The DSH TUI pointer remains on this official profile. |
| `tui-ccch1mneyyy-fork` | Keep the existing `@lumeng/dsh-tui-ccch1mneyyy` package and old tarballs; do not migrate this profile to the new identity. |
| `tui-lumeng` | The only profile assigned to `@lumeng/dsh-tui-lumeng`, using the newly generated `dist/lumeng-dsh-tui-lumeng-<version>.tgz` plus the base bundle. |

This ownership rule does not imply that the live `tui-lumeng` migration is complete when the guide is read. Perform the actual migration through the DSH profile/plugin workflow and validate it separately; never change the other two profiles, the pointer, or old tarballs to install the new package.

## Mirror and push boundaries

- `origin` aggregates several push URLs. For diagnosis or release, use the single-host remotes `origin-github`, `origin-gitlab`, `origin-azure`, `origin-gitee`, and `origin-aliyun` so one failure cannot hide the other results.
- Push only to verified `dsh-tui-lumeng` mirrors and never force-push. Example for the fork branch:

  ```sh
  git push origin-github lumeng/main-fork:lumeng/main-fork
  ```

- When a mirror retains old fork `main` history, pushing strict upstream `main` is rejected as non-fast-forward. Record that result instead of forcing it; remote mirror `main` branches are therefore not promised to be strict upstream mirrors.
- The Bitbucket free account has a known 1 GB storage limit. Current maintenance policy does not attempt Bitbucket pushes and records “not attempted” in validation evidence; never report missing Bitbucket branches as successfully published.
- A rejection or unreachable mirror affects only that mirror's recorded outcome. It does not change the local branch model or authorize history rewriting.

After each maintenance run, verify that local `main` matches upstream, fork feature commits remain reachable from `lumeng/main-fork`, every worktree is clean, release verification passes, and profile ownership remains intact; record the actual result for every mirror.
