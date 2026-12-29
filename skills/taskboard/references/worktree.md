# 任务工作树

只在用户明确要求建立任务工作树，或明确要求收尾合并时执行。只说“提交一下”或“做完了”不算收尾，不合并也不删除工作树。

明确调用 `start` 即授权在本地 `main` 单独提交新任务的登记。明确调用 `finish` 即授权按任务提交、合入本地 `main` 并删除工作树。仓库对构建、验收和合并的约定继续适用。

运行 `wt --version` 确认已安装 [Worktrunk](https://worktrunk.dev/)，缺少时提示用户在 macOS 执行 `brew install worktrunk`。本技能用 `wt -C <绝对目录>` 指定仓库，由 CLI 自己切换会话目录，无需 Worktrunk 的 shell 集成。命令参数单独传递。

## `start`：建立任务目录

1. 会话已在为该任务分配的工作树中时，直接使用该目录。否则在 `main` 的工作树核对开工条件。
   - `main` 有未提交改动时列给用户，说明它们不会带入新工作树。与本任务有关或涉及任务清单时，等用户处理后再继续。
   - 按[任务维护与续接](../SKILL.md#任务维护与续接)在任务清单查找对应任务，核对状态、步骤、依赖和阻塞。受阻或依赖未完成时说明原因，只有用户明确要处理解除阻塞的事项或插单时才继续。不是 `currentTask` 的任务按插单处理，保留 `currentTask`。
   - 需要登记的新任务按[并行取号](../SKILL.md#并行取号)规则取编号，写入 `main` 的清单，通过清单校验后只提交清单，再建工作树。临时操作无需编号。
2. 从任务描述提炼短名，使用连字符连接英文词。有任务编号时放在最前，例如 `E-123-recording-filter`。同一任务继续使用原短名。用 `git worktree list` 核对是否已有 `task/<任务短名>`。确认同属本任务时，用 `wt -C "$repo" switch --no-cd --format=json "$branch"` 找回目录。新任务用 `wt -C "$repo" switch --create --base main --no-cd --format=json "$branch"`。目录使用 Worktrunk 的默认位置，不传 `--path`。按 JSON 的 `path` 与 `git branch --show-current` 核对实际目录和分支。命名冲突时另取短名，避免覆盖已有目录。
3. 新建或复用工作树后，核对目录和分支，按以下方式进入任务目录。
   - 如果在 Rex 中显式调用了 `start`，先[重命名当前标签页](#重命名当前标签页)。改名不会切换目录。
   - Claude Code 有 `EnterWorktree` 时，传入确认的绝对路径。该工具可能要求批准进入同级目录，遵守用户的选择。没有 `EnterWorktree` 时，可以在工具权限允许的范围内显式使用新路径。若选择工作目录时被用户拒绝，停止进入该目录。
   - Codex 不能自行切换会话目录，在后续命令中显式设置 `workdir`，读写文件也使用新工作树里的绝对路径，并按第 6 步给出 `/cd` 命令。
4. 按项目约定在新工作树安装依赖。锁文件未变且依赖已装好时跳过。不要软链接 `node_modules`，忽略规则未必覆盖软链接，会使 `wt merge` 拒绝合并。不要复制含绝对路径缓存的构建目录，应重新编译。
5. 改动的检查一律在任务目录运行。无法运行时如实说明并保持步骤未勾选，不把改动临时放到 `main` 目录代替验证。
6. 报告目录、分支名、基线提交，以及任务属于主线还是插单。会话目录仍不是新工作树时，每次 `start` 都在本轮最终回复的末尾用单独的代码块给出 `/cd <工作树绝对路径>`，说明会话空闲时粘贴执行即可切换并保留对话，不切换也不影响在新工作树中继续工作。按新工作树内的项目约定继续任务，使用开发板、测试手机等共用设备前遵守项目的设备归属规则。用户只要求建工作树时，到依赖装好为止。

### 重命名当前标签页

只修改发起 `start` 的 Rex 标签页（window），名称使用已核对的完整分支名 `branch`，例如 `task/E-123-recording-filter`。不新开或切换标签页，不改会话名或窗格名。

1. 确定发起调用的完整窗格 ID `block_id`。优先用用户指定的窗格。运行环境能可靠识别当前窗格时，可用 `REX_BLOCK`。后台进程共用时，不依赖 `REX_BLOCK` 或 `rex whoami`。用 `rex block ls -A -q --short=false` 列出窗格，再用 `rex block call -s "$id" -b "$id" process` 核对前台 Agent（`foreground.name`）和调用时的原目录（`foreground.cwd`），只在唯一匹配时采用。
2. 用 `rex block inspect -s "$block_id" "$block_id" --json` 读取 `.block.window_id` 作为 `window_id`。不要根据当前焦点猜测目标。无法唯一定位时跳过改名，说明原因并继续任务。
3. 执行 `rex window rename -s "$block_id" "$window_id" "$branch"`，再用 `rex window inspect -s "$block_id" "$window_id" --json` 核对 `window_id` 和 `label`。改名失败时说明原因，继续任务。

## `finish`：提交、合并并删除任务目录

1. 确认目标并按任务提交。用 `git worktree list --porcelain` 确认任务工作树 `task_dir`、其检出的命名分支 `branch` 和本地 `main` 的工作树 `main_dir`。任务工作树须未锁定，两边均无进行中的 Git 操作，且 `main` 干净。任务目录处于分离头指针状态时，先核对其提交和改动归属，再用 `git -C "$task_dir" switch -c task/<任务短名>` 建立分支。检查任务目录中需要保留的忽略文件，以及待合入的新增路径是否会覆盖 `main` 里的本地忽略文件。
   - 对照任务清单、验收记录和分支提交，核实已暂存、未暂存和未跟踪改动的任务归属。提交按任务分批，共用文件按改动片段拆分。遇到归属不明的改动，保留现场并暂停收尾。
   - 按依赖顺序逐批暂存和验证，本批对应的步骤验证通过即可提交，不要求整个任务完成。仍需实物、真机或现场确认的内容写入提交正文的未验证项，清单中保持未勾选，任务状态如实填写。检查失败的批次不提交。按项目的提交约定检查本批暂存内容，在提交正文标明任务 ID。已提交的改动复用原提交并核对验收证据。确认任务目录干净后继续。
2. 若任务还未合入且与 `main` 分叉，先用 `git merge-tree --write-tree main "$branch"` 检查冲突。有冲突时在任务目录处理。用 `wt -C "$task_dir" step rebase main` 更新任务分支后复跑对应验证。用户明确要求保留原哈希时，按其指定的合入方式执行。合入前，按实际合入的提交更新对应任务的 `commits` 和 `updatedAt`，并用 `git merge-base --is-ancestor <提交> "$branch"` 逐个核对本次写入的哈希。变基前的旧哈希仍能通过清单校验，不能以此代替核对。清单冲突时保留两边的任务。编号重复时，由尚未合入的任务改用新编号，同步其依赖和文档引用，并在提交正文注明原编号。有清单变动时，按[任务字段约定](tasks.md#任务字段)核对并通过清单校验后提交。
3. Claude Code 若通过 `EnterWorktree` 进入，可用 `ExitWorktree` 的 `keep` 模式回到保留的目录。在 Codex 中，从 `main` 或其他保留的目录执行收尾命令。
4. 确认 `main` 和任务目录均干净。若任务分支尚未合入，运行 `wt -C "$main_dir" merge main --branch "$branch" --no-commit --no-rebase --no-remove`。用 `git merge-base --is-ancestor "$branch" refs/heads/main` 确认分支已合入，复核任务目录仍干净。Codex 的会话目录还在任务目录内时，先不删除，用单独的代码块给出 `/cd <main 工作树的绝对路径>`，请用户切回后回复继续，再从本步恢复，避免会话停在已删除的目录。会话目录不在任务目录内时，运行 `wt -C "$main_dir" remove --foreground --no-delete-branch "$task_dir"`。这会保留分支名。推送、PR 和删除分支需要另外指定。
5. 报告合入的任务及提交、仍未完成的步骤和未验证项、`main` 的新提交和已移除的目录。验证、提交、合并或清理失败时，报告卡在哪一步并保留可继续操作的路径。
