import type { ProgressStep, Settings, StatusCode, Task, TaskList, View } from './types.ts';

export let settings: Settings = { title: '', prefix: 'E-', plans: '', modules: {} };

/** 读取配置后、使用本模块前调用一次。 */
export function configure(next: Settings) {
  settings = next;
}

export const taskCode = (id: number) => settings.prefix + id;

export const labels: Record<StatusCode, string> = {
  backlog:'待规划', todo:'待开发', in_progress:'进行中', blocked:'受阻',
  pending_review:'待验收', done:'已完成', cancelled:'已取消',
};

export function stepComplete(step: ProgressStep) {
  return 'children' in step ? step.children.every(child => child.completed) : step.completed;
}

// 组内任一项通过即算已开始，用于检查跳步和解除阻塞后的状态。
export function stepStarted(step: ProgressStep) {
  // sync-blockers 在 Schema 校验前读取原始清单，格式问题留给校验器定位。
  if (!step || typeof step !== 'object') return false;
  return 'children' in step
    ? Array.isArray(step.children) && step.children.some(child => child?.completed)
    : step.completed;
}

export const completed = (task: Task) => task.progress.filter(stepComplete).length;

export const priorities = ['P0', 'P1', '未定', 'P2', 'P3'];
const ratio = (t: Task) => t.progress.length ? completed(t) / t.progress.length : -1;
const compare: Record<string, (a: Task, b: Task) => number> = {
  priority: (a, b) => priorities.indexOf(a.priority ?? '未定') - priorities.indexOf(b.priority ?? '未定'),
  progress: (a, b) => ratio(b) - ratio(a),
  // 时区固定，按完整字符串比较到秒。
  updatedAt: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
};

export function visibleTasks({ tasks, currentTask }: TaskList, view: View) {
  const { modules, priorities, statuses, order } = view;
  const query = view.query.trim().toLowerCase();
  const prefix = settings.prefix.toLowerCase();
  const code = /^[1-9]\d*$/.exec(query.startsWith(prefix) ? query.slice(prefix.length) : query);
  const rows = tasks.filter(t =>
    (!modules.length || t.module.some(name => modules.includes(name))) &&
    (!priorities.length || priorities.includes(t.priority ?? '未定')) &&
    (!statuses.length || statuses.includes(t.status)) &&
    (code ? String(t.id) === code[0] : [taskCode(t.id), t.title, t.description, ...t.blockers.map(item => item.title),
      ...t.progress.flatMap(step => 'children' in step ? [step.title, ...step.children.map(child => child.title)] : [step.title])]
      .join(' ').toLowerCase().includes(query)));
  const pinned = (a: Task, b: Task) => Number(b.id === currentTask) - Number(a.id === currentTask);
  return rows.sort(order === 'pinned' ? pinned : compare[order]);
}

// 同一筛选字段可重复出现。URL 是筛选和排序的唯一状态来源。
export function readView(params: URLSearchParams): View {
  const order = params.get('order') ?? '';
  return {
    modules: params.getAll('module'),
    statuses: params.getAll('status'),
    priorities: params.getAll('priority'),
    query: params.get('q') ?? '',
    order: order === 'pinned' || Object.hasOwn(compare, order) ? order : 'updatedAt',
  };
}

export function viewParams(view: View) {
  const params = new URLSearchParams();
  for (const value of view.modules) params.append('module', value);
  for (const value of view.statuses) params.append('status', value);
  for (const value of view.priorities) params.append('priority', value);
  if (view.query) params.set('q', view.query);
  if (view.order !== 'updatedAt') params.set('order', view.order);
  return params;
}

export function referenceUrl(file: string, hash = '') {
  return '/reference?path=' + encodeURIComponent(file) + hash;
}
