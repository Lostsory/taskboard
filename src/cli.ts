#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { runCheck } from './check.ts';
import { loadConfig } from './config.ts';
import { startServer } from './server.ts';

const help = `用法：taskboard <命令> [选项]

命令
  dev             启动本地看板
  check           校验任务清单，按配置检查 Markdown
  sync-blockers   校验通过后，按阻塞记录同步任务状态并写回清单

选项
  -c, --config <文件>   配置文件，默认 ./taskboard.json
  -p, --port <端口>     看板端口，默认自动选择空闲端口
      --no-open         启动后不打开浏览器
  -h, --help            显示帮助`;

function openBrowser(url: string) {
  const [command, ...args] = process.platform === 'darwin' ? ['open']
    : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
  spawn(command, [...args, url], { stdio: 'ignore', detached: true })
    .on('error', () => console.warn('无法打开浏览器，请手动访问上面的地址')).unref();
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: 'string', short: 'c', default: 'taskboard.json' },
      port: { type: 'string', short: 'p' },
      'no-open': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command, ...rest] = positionals;
  if (values.help || !command) return console.log(help);
  if (rest.length || !['dev', 'check', 'sync-blockers'].includes(command)) {
    throw Error(`无法识别的命令：${positionals.join(' ')}\n\n${help}`);
  }
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(/^\d+$/.test(values.port!) && port <= 65535)) throw Error(`无效端口：${values.port}`);
  const config = loadConfig(values.config);
  if (command !== 'dev') {
    if (!runCheck(config, command === 'sync-blockers')) process.exitCode = 1;
    return;
  }
  const { url } = await startServer(config, port);
  console.log(`${config.title} 任务看板：${url}\n按 Ctrl+C 停止`);
  if (!values['no-open']) openBrowser(url);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
