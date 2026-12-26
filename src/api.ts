import { watch } from 'node:fs';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, dirname, resolve, sep } from 'node:path';
import type { Config } from './config.ts';
import { loadTaskValidator, taskRuleErrors } from './schema.ts';
import type { Settings } from './shared/types.ts';

/** 只接受本机地址和同源请求，防止其他网页借浏览器读取任务。 */
export function trusted({ headers }: IncomingMessage) {
  return /^(127\.0\.0\.1|localhost):\d+$/.test(headers.host ?? '')
    && (!headers.origin || headers.origin === 'http://' + headers.host);
}

/** 只读接口。清单每次从磁盘读取并校验，资料只开放清单明确引用的路径。 */
export function createApi(config: Config) {
  const { root, title, prefix, plans, modules } = config;
  const settings: Settings = { title, prefix, plans, modules };
  const file = resolve(root, config.tasks);
  const validate = loadTaskValidator();

  const clients = new Set<ServerResponse>();
  let timer: NodeJS.Timeout | undefined;
  // 编辑器常以替换文件的方式保存，监听目录才不会丢失后续变化。
  const watcher = watch(dirname(file), (_, name) => {
    if (name !== null && name !== basename(file)) return;
    clearTimeout(timer);
    timer = setTimeout(() => { for (const client of clients) client.write('event: tasks\ndata:\n\n'); }, 50);
  });

  async function readTasks() {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (!validate(data)) {
      const error = validate.errors![0];
      throw Error(error.instancePath + ' ' + error.message);
    }
    const [ruleError] = taskRuleErrors(data);
    if (ruleError) throw Error(ruleError);
    return data;
  }

  // 目录仅列名称，不递归开放子文件。
  async function reference(path: string, references: Set<string>) {
    if (!references.has(path)) return;
    const target = await realpath(resolve(root, path));
    if (!target.startsWith(root + sep)) return;
    const info = await stat(target);
    if (info.isDirectory()) return (await readdir(target)).sort().join('\n');
    if (info.isFile()) return readFile(target);
  }

  /** 返回 false 表示不是接口请求，交给静态页面处理。 */
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith('/api/') && url.pathname !== '/reference') return false;
    // Markdown 的浏览器导航交给 React Router，原文请求仍需通过下方的引用检查。
    if (url.pathname === '/reference' && url.searchParams.get('path')?.endsWith('.md')
      && req.headers.accept?.includes('text/html')) return false;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'");
    const json = (data: unknown) =>
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
    if (req.method !== 'GET' || !trusted(req)) {
      res.writeHead(403).end();
      return true;
    }
    if (url.pathname === '/api/config') {
      json(settings);
      return true;
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write('retry: 1000\n\n');
      clients.add(res);
      res.on('close', () => clients.delete(res));
      return true;
    }
    if (url.pathname !== '/api/tasks' && url.pathname !== '/reference') {
      res.writeHead(404).end();
      return true;
    }
    let data;
    try {
      data = await readTasks();
    } catch (error) {
      console.warn('任务清单暂不可用', String(error));
      res.writeHead(422).end();
      return true;
    }
    if (url.pathname === '/api/tasks') {
      json(data);
      return true;
    }
    const references = new Set(data.tasks.flatMap(t => [t.plan, ...t.references])
      .filter((path): path is string => Boolean(path)).map(path => path.split('#')[0]));
    try {
      const body = await reference(url.searchParams.get('path') ?? '', references);
      if (body !== undefined) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(body);
        return true;
      }
    } catch (error) {
      console.warn('无法读取看板资源', String(error));
    }
    res.writeHead(404).end();
    return true;
  }

  function close() {
    clearTimeout(timer);
    watcher.close();
    for (const client of clients) client.end();
  }

  return { handle, close };
}
