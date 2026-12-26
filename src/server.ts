import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi, trusted } from './api.ts';
import type { Config } from './config.ts';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
};

// 启动时读入全部页面文件，请求路径不会用来访问磁盘。
function loadPages() {
  const root = fileURLToPath(new URL('../dist/web', import.meta.url));
  const pages = new Map<string, { type: string; body: Buffer }>();
  try {
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      pages.set('/' + relative(root, path).split(sep).join('/'),
        { type: types[extname(path)] ?? 'application/octet-stream', body: readFileSync(path) });
    }
  } catch {
    // 目录不存在与缺少首页同样处理。
  }
  if (!pages.has('/index.html')) throw Error('页面文件尚未构建，请在 taskboard 仓库运行 npm run build');
  return pages;
}

export async function startServer(config: Config, port = config.port) {
  const pages = loadPages();
  const api = createApi(config);
  const server = createServer(async (req, res) => {
    try {
      if (await api.handle(req, res)) return;
      if (req.method !== 'GET' || !trusted(req)) return void res.writeHead(403).end();
      const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
      const asset = pathname === '/index.html' ? undefined : pages.get(pathname);
      if (!asset && !req.headers.accept?.includes('text/html')) return void res.writeHead(404).end();
      const { type, body } = asset ?? pages.get('/index.html')!;
      res.writeHead(200, {
        'Content-Type': type,
        // 构建产物的文件名含内容哈希，首页需每次重新读取。
        'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'",
      }).end(body);
    } catch (error) {
      console.error('请求处理失败', error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  try {
    await new Promise<void>((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  } catch (error) {
    api.close();
    throw (error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? Error(`端口 ${port} 已被占用`) : error;
  }
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: () => new Promise<void>(done => {
      api.close();
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
}
