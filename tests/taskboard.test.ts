import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.ts';
import { startServer } from '../src/server.ts';
import { configure, visibleTasks } from '../src/shared/tasks.ts';
import type { TaskList } from '../src/shared/types.ts';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

function project(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'taskboard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(local('../example/taskboard.json'), join(root, 'taskboard.json'));
  cpSync(local('../example/plans'), join(root, 'plans'), { recursive: true });
  // 临时仓库没有示例项目的提交历史，使用固定的任务清单。
  cpSync(local('./fixtures/tasks.json'), join(root, 'tasks.json'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  const file = join(root, 'tasks.json');
  return {
    root, file, config: join(root, 'taskboard.json'),
    edit(change: (data: TaskList) => void) {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      change(data);
      // 模拟编辑器先写临时文件再替换。
      writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
      renameSync(file + '.tmp', file);
    },
  };
}

function cli(root: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [local('../src/cli.ts'), ...args], { cwd: root, encoding: 'utf8' });
  return { status, output: stdout + stderr };
}

async function serve(t: TestContext, config: string) {
  const server = await startServer(loadConfig(config), 0);
  t.after(server.close);
  return server.url;
}

test('默认读取当前目录的配置并校验通过', t => {
  const { root } = project(t);
  const { status, output } = cli(root, 'check');
  assert.equal(status, 0, output);
  assert.match(output, /3 项任务，1 份文档/);
});

test('配置缺失、字段错误和越界路径给出原因', t => {
  const { root, config } = project(t);
  assert.match(cli(root, 'check', '-c', 'none.json').output, /找不到配置文件/);
  const base = JSON.parse(readFileSync(config, 'utf8'));
  for (const [change, message] of [
    [{ taks: 'x' }, /taks/], [{ tasks: '../tasks.json' }, /\/tasks/], [{ tasks: '/etc/hosts' }, /\/tasks/],
    [{ tasks: 'none.json' }, /tasks 指向的文件不存在/], [{ modules: { app: 'red' } }, /\/modules\/app/],
  ] as const) {
    writeFileSync(config, JSON.stringify({ ...base, ...change }));
    const { status, output } = cli(root, 'check');
    assert.equal(status, 1);
    assert.match(output, message);
  }
});

test('校验指出重复编号、跳步、失效依赖、链接和提交', t => {
  const cases: [(data: TaskList) => void, RegExp][] = [
    [d => { d.tasks[2].id = 2; }, /任务 ID 重复 "2"/],
    [d => { d.tasks[1].progress = [{ title: '甲', completed: false }, { title: '乙', completed: true }]; }, /E-2 第 1 步未完成，不能勾选第 2 步/],
    [d => { d.tasks[0].dependencies = [2]; }, /任务依赖存在循环/],
    [d => { d.tasks[1].references = ['plans/登录.md#不存在']; }, /未找到标题锚点/],
    [d => { d.tasks[0].commits = ['0000000']; }, /Git 提交不可定位/],
    [d => { d.currentTask = 1; }, /已处于终态/],
    [d => { d.tasks[1].plan = 'README.md'; }, /E-2 的方案必须直接放在 plans\/ 目录/],
    [d => { d.tasks[1].plan = 'plans/子目录/登录.md'; }, /E-2 的方案必须直接放在 plans\/ 目录/],
  ];
  for (const [change, message] of cases) {
    const { root, edit } = project(t);
    edit(change);
    const { status, output } = cli(root, 'check');
    assert.equal(status, 1, output);
    assert.match(output, message);
  }
});

test('关闭 checkMarkdown 后只校验清单', t => {
  const { root, config } = project(t);
  writeFileSync(join(root, 'bad.md'), '# 甲\n\n### 乙\n');
  assert.equal(cli(root, 'check').status, 1);
  writeFileSync(config, readFileSync(config, 'utf8').replace('"checkMarkdown": true', '"checkMarkdown": false'));
  assert.equal(cli(root, 'check').status, 0);
});

test('sync-blockers 恢复已解除阻塞的任务，check 不写文件', t => {
  const { root, file, edit } = project(t);
  edit(d => { d.tasks[2].blockers[0].resolved = true; });
  const before = readFileSync(file, 'utf8');
  assert.equal(cli(root, 'check').status, 1);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(cli(root, 'sync-blockers').status, 0);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).tasks[2].status, 'todo');
  assert.equal(cli(root, 'check').status, 0);
});

test('编号前缀可配置，搜索同时接受完整编号和数字', t => {
  const { file } = project(t);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const view = { modules: [], statuses: [], priorities: [], order: 'updatedAt' };
  configure({ title: '', prefix: 'APP-', plans: '', modules: {} });
  for (const query of ['app-2', 'APP-2', '2']) {
    assert.deepEqual(visibleTasks(data, { ...view, query }).map(task => task.id), [2]);
  }
});

test('服务提供配置、清单和页面，直接访问详情地址也返回页面', async t => {
  const url = await serve(t, project(t).config);
  assert.deepEqual(await (await fetch(url + 'api/config')).json(),
    { title: '示例项目', prefix: 'E-', plans: 'plans/', modules: { app: 'blue', server: 'teal' } });
  assert.equal((await (await fetch(url + 'api/tasks')).json()).tasks.length, 3);
  const html = { headers: { Accept: 'text/html' } };
  for (const path of ['', 'tasks/E-2', 'reference?path=plans/登录.md']) {
    assert.match(await (await fetch(url + path, html)).text(), /<div id="root">/);
  }
  const script = /src="\/(assets\/[^"]+\.js)"/.exec(await (await fetch(url, html)).text())![1];
  assert.match((await fetch(url + script)).headers.get('content-type')!, /javascript/);
  assert.equal((await fetch(url + 'assets/none.js')).status, 404);
});

test('只开放清单引用的文件，拒绝指向目录外的软链接', async t => {
  const { root, config, edit } = project(t);
  symlinkSync('/etc/hosts', join(root, 'outside'));
  edit(d => { d.tasks[0].references = ['outside', 'plans', '../../../../etc/hosts']; });
  const url = await serve(t, config);
  const read = (path: string) => fetch(url + 'reference?path=' + encodeURIComponent(path));
  assert.match(await (await read('plans/登录.md')).text(), /# 登录方案/);
  assert.equal(await (await read('plans')).text(), '登录.md');
  for (const path of ['taskboard.json', 'outside', '../../../../etc/hosts', '']) {
    assert.equal((await read(path)).status, 404, path);
  }
});

test('拒绝外部域名、跨站来源和写请求', async t => {
  const url = await serve(t, project(t).config);
  const status = (path: string, headers: Record<string, string>, method = 'GET') => new Promise(done =>
    request(url + path, { method, headers }, res => { res.resume(); done(res.statusCode); }).end());
  for (const path of ['api/tasks', 'api/config', 'api/events', '']) {
    assert.equal(await status(path, { Host: 'evil.example:80' }), 403);
    assert.equal(await status(path, { Origin: 'http://evil.example' }), 403);
    assert.equal(await status(path, {}, 'POST'), 403);
  }
});

test('保存清单后推送变化，格式错误返回 422，修复后恢复', async t => {
  const { file, config, edit } = project(t);
  const url = await serve(t, config);
  const reader = (await fetch(url + 'api/events')).body!.pipeThrough(new TextDecoderStream()).getReader();
  async function changed() {
    for (;;) {
      const { value, done } = await reader.read();
      assert(!done);
      if (value.includes('event: tasks')) return;
    }
  }
  const good = readFileSync(file, 'utf8');
  edit(d => { d.stage = '测试版'; });
  await changed();
  assert.equal((await (await fetch(url + 'api/tasks')).json()).stage, '测试版');
  writeFileSync(file, '{');
  await changed();
  assert.equal((await fetch(url + 'api/tasks')).status, 422);
  writeFileSync(file, good);
  await changed();
  assert.equal((await fetch(url + 'api/tasks')).status, 200);
});

test('端口被占用时说明原因', async t => {
  const { config } = project(t);
  const port = Number(new URL(await serve(t, config)).port);
  await assert.rejects(startServer(loadConfig(config), port), /已被占用/);
});
