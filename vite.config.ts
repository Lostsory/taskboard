import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { createApi } from './src/api.ts';
import { loadConfig } from './src/config.ts';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// 仅供修改界面时使用，接口与正式服务共用同一份实现。
function api(): Plugin {
  return {
    name: 'taskboard-api',
    configureServer(server) {
      const { handle, close } = createApi(loadConfig(process.env.TASKBOARD_CONFIG ?? local('./example/taskboard.json')));
      server.httpServer?.on('close', close);
      server.middlewares.use(async (req, res, next) => { if (!await handle(req, res)) next(); });
    },
  };
}

export default defineConfig({
  root: local('./web'),
  publicDir: false,
  plugins: [react(), api()],
  build: { outDir: local('./dist/web'), emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    cors: false,
    fs: { strict: true, allow: [local('./web'), local('./src/shared'), local('./node_modules')] },
  },
});
