# Fork 维护指南

<!-- cspell:words lumeng ccch mneyyy AITOOL deepseek Cordis cordis dstl shortsha gitee aliyun -->

[English](fork-maintenance.en.md)

本文规定 `dsh-tui-lumeng` fork 的分支、上游同步、发布打包、profile 归属和镜像边界。`main` 的严格上游镜像指**本地分支**；各 fork 镜像上的 `main` 可能因禁止强推而保留旧历史。

## 分支模型

| 分支 | 用途与维护规则 |
| --- | --- |
| `main` | 仅镜像 `ccch1mneyyy/dsh-TUI` 的 `main`。不得提交 fork 专属改动、merge commit 或规划忽略提交；日常更新只允许 fast-forward。 |
| `lumeng/main-fork` | 永久 fork 集成与开发分支，承载 effort 功能、移植的 AITOOL-28 修复、发布脚本和维护文档。dev 构建来自其移动的 HEAD；已发布历史不得 rebase 或强推。 |
| `lumeng/release/<version>` | 从 `lumeng/main-fork` 的指定提交切出的发布分支（例如 `lumeng/release/0.1.0`）。发布 tarball 从这些分支构建，而不是从移动的集成分支 HEAD 构建。 |
| `fix/*`、`feat/*` | 短寿命上游 PR 分支。保留其 PR 证据，不作为长期 fork 集成分支。 |
| `feature/launch-scoped-effort` | 已包含于 `lumeng/main-fork` 的集成分支记录，保留而不删除。 |
| `feature/AITOOL-28_dsh-tui-ccch1mneyyy_compatibility_dsh-v0.3.0-rc.4` | 旧兼容线，保持独立且未合并。其修复经移植进入 `lumeng/main-fork`，不得把旧分支直接合并进来。 |

`feat/launch-scoped-effort` 的原始 effort 提交同样作为上游 PR 证据独立保留；`lumeng/main-fork` 中的集成功能提交是另一提交身份。维护时不得删除任何上述分支来“清理”历史。

## 上游同步

主 checkout 只维护严格镜像。不要用日常 `reset --hard` 代替同步；一次性镜像迁移已经完成。

```sh
# 主 checkout
git switch main
git fetch origin-original main
git merge --ff-only origin-original/main

# 必须成立：本地 main 与上游没有差异
git diff --exit-code origin-original/main main
```

如果 fast-forward 被拒绝，先检查 `main` 是否出现本地提交，不要强推或重新写入历史。需要把新上游内容引入 fork 时，在 fork worktree 单独合并：

```sh
# lumeng/main-fork worktree
git fetch origin-original main
git merge origin-original/main
```

该合并只在 fork 需要新上游内容时进行；冲突解决必须单独验证。`origin-original` 的 push URL 是 `no_push`，永远不要向它推送。

## 本地忽略与 worktree

- 共享 `.git/info/exclude` 只在本机覆盖 `.agents/worktrees/`。
- 全局 ignore 覆盖 `**/.agents/planning/`。
- `lumeng/main-fork` 的 tracked `.gitignore` 保留 fork 所需规则；上游 `main` 不携带这些 fork 专属规则。
- 保留现有 checkout 和 worktree 路径，避免破坏 worktree 注册及 profile 的 `file:` 依赖。

常用检查：

```sh
git worktree list
git status --short
git check-ignore -v .agents/worktrees/<worktree-name>
git check-ignore -v .agents/planning
```

新 worktree 放在 `.agents/worktrees/` 下，并为每个任务使用独立分支：

```sh
git worktree add .agents/worktrees/<worktree-name> -b <branch> <start-point>
```

## Fork 发布打包

发布构建使用干净的 `lumeng/release/<version>` worktree；dev 构建使用干净的
`lumeng/main-fork` worktree。正常 `lib/` 和 `node_modules` 中的 bundled
dependencies 必须已经存在；脚本不会替源 checkout 编译或清理它们。

```sh
# tui-lumeng 的发布产物，来自 lumeng/release/0.1.0
npm run release:fork
shasum -a 256 dist/lumeng-dsh-tui-lumeng-0.1.0.tgz

# tui-lumeng-dev 的 dev 产物，来自移动的 lumeng/main-fork HEAD
npm run release:fork
mkdir -p dist-dev
cp dist/lumeng-dsh-tui-lumeng-0.1.0.tgz \
  dist-dev/lumeng-dsh-tui-lumeng-0.1.0-dev.<shortsha>.tgz

# 验证发布产物
npm run verify:fork-release
```

发布脚本使用 `git archive HEAD` 取得 tracked source，因此提交后的脚本和
manifest 才会进入构建。它在临时目录中复制正常 `lib/` 和 bundled
dependencies，只重写 staging 中的包身份，然后打包为
`dist/lumeng-dsh-tui-lumeng-<version>.tgz`。当前源版本为 `0.1.0`，独立于上游
release；版本号跟随源 `package.json`。

- 源 manifest 始终是 `@deepseek-harness-tui/dsh-tui`；包内 manifest 才是
  `@lumeng/dsh-tui-lumeng`。
- 包内可执行名为 `dsh-tui-lumeng` 和 `dstl`，都指向 `./bin/dsh-tui.js`。
- Cordis row id、设置 namespace 和通用 profile 名 `dsh-tui` 不做全局改名。
- 脚本验证源状态及正常 `lib/` 指纹不变，只替换同名目标 tarball，保留其他
  tarball。
- dev 产物放在 `dist-dev/`，文件名带明确的 `...-dev.<shortsha>.tgz` 后缀，
  移动的 dev 构建不会覆盖发布 tarball。同一提交的 release 与 dev 产物可以
  有相同内容哈希，但仍是不同 artifact。
- `dist/*.tgz` 和 `dist-dev/*.tgz` 都被忽略，不应把 tarball 加入 Git；每次
  发布都从已提交快照重新生成。

验证脚本检查 manifest、可执行名、bundle exports、`cordis.patch.yml`、所需包
内容、fork 功能标记、旧身份残留和源树干净性。

## Profile 归属

| Profile | 包与维护规则 |
| --- | --- |
| `tui-ccch1mneyyy` | 只能使用官方 `@deepseek-harness-tui/dsh-tui`；不得改装 fork 包。无论 pointer 指向哪里，它始终保持官方 release。 |
| `tui-lumeng` | `@lumeng/dsh-tui-lumeng` 的发布 profile，使用从 `lumeng/release/<version>` 构建的 tarball 和 base bundle。当前 live pointer 指向 `tui-lumeng`。 |
| `tui-lumeng-dev` | 同名包的开发 profile，按需从移动的 `lumeng/main-fork` HEAD 构建，使用 `dist-dev/lumeng-dsh-tui-lumeng-<version>-dev.<shortsha>.tgz`。通过 `DSH_TUI_PROFILE=tui-lumeng-dev` 或 picker 显式选择；pointer 仍指向发布 profile。 |
| `tui-ccch1mneyyy-fork` | 已退役为 `tui-ccch1mneyyy-fork.bak-20270101`。带 backup 后缀的目录不会进入 picker；旧包和旧 tarball 保留以便回滚。 |

官方 profile 绝不能改装 fork 包。release 与 dev profile 都通过 DSH
profile/plugin 工作流创建，并用 DSH composition 和 launcher dry-run 验证。
旧 tarball 和 backup profile 应保留用于回滚，不要删除；不得把官方 profile
或已退役 backup 迁入新身份。

## 镜像与推送边界

- `origin` 聚合多个 push URL；排查或发布时使用 `origin-github`、`origin-gitlab`、`origin-azure`、`origin-gitee`、`origin-aliyun` 单宿主 remote，避免一个失败遮蔽其他结果。
- 只向已验证的 `dsh-tui-lumeng` 镜像推送，绝不强推。集成分支和发布分支示例：

  ```sh
  git push origin-github lumeng/main-fork:lumeng/main-fork
  git push origin-github lumeng/release/0.1.0:lumeng/release/0.1.0
  ```

- 镜像保留旧 fork `main` 历史时，把严格上游 `main` 做非 fast-forward 推送会被拒绝。记录该结果，不得以强推消除它；因此远程镜像的 `main` 不被承诺为严格上游镜像。
- Bitbucket 免费账户有已知的 1 GB 存储限制。按当前维护决策不尝试 Bitbucket 推送，并在验证证据中明确记录“未尝试”，不要把缺失的 Bitbucket 分支写成发布成功。
- 任一镜像拒绝或不可达都只影响该镜像的记录，不改变本地分支模型，也不授权改写历史。

每次维护结束应复核：本地 `main` 与上游一致、fork 功能提交仍可从 `lumeng/main-fork` 到达、所有 worktree 干净、发布验证通过、profile 归属未越界，并记录每个镜像的实际结果。
