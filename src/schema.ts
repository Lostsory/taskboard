import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import type { TaskList } from './shared/types.ts';
import { settings, stepComplete, stepStarted, taskCode } from './shared/tasks.ts';
import addFormats from 'ajv-formats';

// 执行顺序和方案目录无法用 Draft-07 表达，清单通过 Schema 校验后再检查。
export function taskRuleErrors(data: TaskList): string[] {
  const errors: string[] = [];
  const { plans } = settings;
  for (const { id, plan, progress } of data.tasks) {
    const name = plan?.split('#')[0];
    if (plans && name && (!name.startsWith(plans) || name.slice(plans.length).includes('/'))) {
      errors.push(`${taskCode(id)} 的方案必须直接放在 ${plans} 目录`);
    }
    const first = progress.findIndex(step => !stepComplete(step));
    if (first < 0) continue;
    const skipped = progress.findIndex((step, i) => i > first && stepStarted(step));
    if (skipped >= 0) {
      errors.push(`${taskCode(id)} 第 ${first + 1} 步未完成，不能勾选第 ${skipped + 1} 步`);
    }
  }
  return errors;
}

// 看板和离线检查都只用自带的 Schema，忽略任务数据中指定的地址。
export function loadTaskValidator() {
  const schema = JSON.parse(readFileSync(new URL('../tasks.schema.json', import.meta.url), 'utf8'));
  // 条件子句继承父节点的类型，enumDescriptions 是编辑器注解。
  const ajv = new Ajv({ allErrors: true, strictTypes: false });
  ajv.addKeyword('enumDescriptions');
  addFormats(ajv);
  return ajv.compile<TaskList>(schema);
}
