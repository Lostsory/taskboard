import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Ajv from 'ajv';
import { configure } from './shared/tasks.ts';
import type { Settings } from './shared/types.ts';

export interface Config extends Settings {
  /** 配置文件所在目录的真实路径，其他路径都相对它解析。 */
  root: string;
  tasks: string;
  checkMarkdown: boolean;
  port: number;
}

const validate = new Ajv({ allErrors: true })
  .compile<Partial<Config>>(JSON.parse(readFileSync(new URL('../taskboard.schema.json', import.meta.url), 'utf8')));

export function loadConfig(path: string): Config {
  const file = resolve(path);
  if (!existsSync(file)) throw Error(`找不到配置文件 ${file}，可用 --config 指定`);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw Error(`配置文件不是有效的 JSON：${String(error)}`);
  }
  if (!validate(data)) {
    const details = validate.errors!.map(({ instancePath, message, params }) =>
      `${instancePath || '/'} ${message}${params.additionalProperty ? `（${params.additionalProperty}）` : ''}`);
    throw Error(`配置文件有误：\n  ${details.join('\n  ')}`);
  }
  const root = realpathSync(dirname(file));
  const config: Config = {
    root,
    title: data.title!,
    tasks: data.tasks!,
    plans: data.plans ? data.plans.replace(/\/*$/, '/') : '',
    prefix: data.prefix ?? 'E-',
    modules: data.modules ?? {},
    checkMarkdown: data.checkMarkdown ?? false,
    port: data.port ?? 0,
  };
  if (!existsSync(resolve(root, config.tasks))) throw Error(`配置项 tasks 指向的文件不存在：${config.tasks}`);
  configure(config);
  return config;
}
