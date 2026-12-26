# taskboard

本地任务看板和清单校验工具。项目里放一份 `taskboard.json`，用一条命令启动只读看板。任务数据和方案文档留在各自的项目中，字段规则由工具统一提供。

## 使用

需要 Node.js 24。无需安装，在项目目录直接运行。

```sh
npx taskboard-cli dev                                  # 启动看板并打开浏览器
npx taskboard-cli dev --port 8765 --no-open            # 固定端口，只输出地址
npx taskboard-cli dev --config path/to/taskboard.json  # 指定配置文件
npx taskboard-cli check                                # 校验任务清单，失败时退出码为 1
npx taskboard-cli sync-blockers                        # 校验通过后，按阻塞记录同步任务状态
```

在脚本中建议固定版本，例如 `npx --yes taskboard-cli@0.1.0 check`。也可以执行 `npm install -g taskboard-cli`，之后直接使用 `taskboard` 命令。npm 上名为 `taskboard` 的包与本项目无关。

未指定 `--config` 时读取当前目录的 `taskboard.json`。最小配置只需名称和任务清单，完整写法见[示例](example/)。

```json
{ "title": "我的项目", "tasks": "tasks.json" }
```

## 配置

路径都相对配置文件所在目录，不能指向目录外。修改配置后需重启看板，修改任务清单会自动刷新页面。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 页面显示的项目名称 |
| `tasks` | 是 | 任务清单 |
| `plans` | 否 | 开发方案目录。设置后任务的 `plan` 必须直接位于其中，并使用独立预览地址 |
| `prefix` | 否 | 任务编号前缀，默认 `E-` |
| `modules` | 否 | 模块标签颜色，可选 `blue`、`purple`、`teal`、`orange`、`pink`，其余模块为灰色 |
| `checkMarkdown` | 否 | `check` 是否同时检查仓库内全部 Markdown，默认 `false` |
| `port` | 否 | 固定端口，默认自动选择空闲端口，`--port` 优先 |

字段规则见[任务 Schema](tasks.schema.json)，所有项目共用，随工具版本更新。清单中的 `$schema` 可选，只供编辑器显示字段说明和补全，不影响校验。更新时间固定使用北京时间，`sync-blockers` 也按此写入。`check` 用 Git 核对提交和列出文档，项目需是 Git 仓库。

## 安全边界

服务只监听 `127.0.0.1`，拒绝其他域名、跨站来源和写请求。只能读取清单明确引用、且实际位于项目目录内的文件。本机其他进程仍可访问，请勿转发端口。

## 开发

```sh
npm ci             # 安装依赖并构建
npm install -g .   # 可选，让全局 taskboard 命令使用本目录的源码
npm run dev        # 用示例数据调试界面，TASKBOARD_CONFIG 可指定其他配置的绝对路径
npm run typecheck
npm run build
npm test           # 页面测试使用构建产物，先运行 build
```

`src/` 是命令、服务和校验，`src/shared/` 由命令行和浏览器共用，`web/` 是 React 页面。

## 许可证

[MIT](LICENSE)
