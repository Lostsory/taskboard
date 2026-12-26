import { useRef } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Task, View } from '../src/shared/types.ts';
import { useTasks } from './useTasks.ts';
import { taskCode, labels, priorities, readView, settings, viewParams, visibleTasks } from '../src/shared/tasks.ts';
import { Blockers, Modules, Progress, Status, TaskDetails, UpdatedAt } from './Task.tsx';
import MultiFilter from './MultiFilter.tsx';

function Toolbar({ tasks, view, change }: {
  tasks: Task[];
  view: View;
  change: (filters: Partial<View>) => void;
}) {
  return <div className="tools">
    <strong>
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="1" y="2" width="16" height="14" rx="2"/><path d="M1 7h16M1 11.5h16M6 7v9"/>
      </svg>表格视图
    </strong>
    <input id="query" type="search" aria-label="搜索任务" placeholder="搜索任务名称、编号或关键词"
      value={view.query} onChange={e => change({ query: e.target.value })} />
    <MultiFilter id="module" title="模块" choices={tasks.flatMap(t => t.module)}
      selected={view.modules} change={modules => change({ modules })} />
    <MultiFilter id="status" title="状态" choices={Object.keys(labels).filter(key => tasks.some(t => t.status === key))}
      selected={view.statuses} change={statuses => change({ statuses })} />
    <MultiFilter id="priority" title="优先级" choices={priorities.filter(key => tasks.some(t => (t.priority ?? '未定') === key))}
      selected={view.priorities} change={priorities => change({ priorities })} />
    <select id="order" aria-label="任务排序" value={view.order} onChange={e => change({ order: e.target.value })}>
      <option value="updatedAt">最近更新</option>
      <option value="pinned">主线置顶</option>
      <option value="priority">高优先级在前</option>
      <option value="progress">进度从高到低</option>
    </select>
  </div>;
}

function TaskTable({ rows, currentTask, select }: {
  rows: Task[];
  currentTask: number | null;
  select: (id: number) => void;
}) {
  return <table aria-label="研发任务">
    <colgroup>
      {[48, undefined, 105, 302, 100, 100, 90, 145, 176].map((width, i) =>
        <col key={i} className={width ? undefined : 'title'} style={{ width }} />)}
    </colgroup>
    <thead><tr><th>#</th><th>任务名称</th><th>编号</th><th>模块</th><th>状态</th><th>未解决项</th><th>优先级</th><th>进度</th><th>更新时间</th></tr></thead>
    <tbody>{rows.map((t, i) =>
      <tr key={t.id} aria-current={t.id === currentTask} onClick={() => select(t.id)}>
        <td>{i + 1}</td>
        <td><button title={t.title} aria-haspopup="dialog">{t.title}</button></td>
        <td>{taskCode(t.id)}</td>
        <td><Modules task={t} /></td>
        <td><Status task={t} /></td>
        <td><Blockers task={t} compact /></td>
        <td>{t.priority ?? '未定'}</td>
        <td><Progress task={t} compact /></td>
        <td><UpdatedAt value={t.updatedAt} /></td>
      </tr>
    )}</tbody>
  </table>;
}

export default function Board() {
  const { data, notice } = useTasks();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = readView(params);
  const grid = useRef<HTMLDivElement>(null);
  function select(next: number | null) {
    if (next) {
      navigate({ pathname: '/tasks/' + taskCode(next), search: location.search },
        { state: { fromList: !id } });
    } else if (location.state?.fromList) {
      navigate(-1);
    } else {
      navigate({ pathname: '/', search: location.search }, { replace: true });
    }
  }
  if (!data) return <main role="status">{notice}</main>;
  const selected = data.tasks.find(t => taskCode(t.id) === id);
  const rows = visibleTasks(data, view);
  function change(filters: Partial<View>) {
    grid.current?.scrollTo({ top: 0 });
    setParams(viewParams({ ...view, ...filters }), { replace: 'query' in filters });
  }
  const home = () => {
    grid.current?.scrollTo(0, 0);
    navigate(data.currentTask ? '/tasks/' + taskCode(data.currentTask) : '/');
  }
  return <>
    <header>
      <strong>{settings.title}</strong><span>研发空间</span>
      <button id="home" onClick={home}>{data.currentTask ? '回到主线 · ' + taskCode(data.currentTask) : '重置筛选'}</button>
    </header>
    <main>
      <h1>研发任务</h1>
      <div id="notice" role="status">{notice}</div>
      {id && !selected && <div role="alert">找不到任务 {id}。<Link to={'/' + location.search}>返回列表</Link></div>}
      <details><summary id="stage">{data.stage}</summary><p id="mainline">{data.mainline}</p></details>
      <Toolbar tasks={data.tasks} view={view} change={change} />
      <div className="grid" ref={grid}>
        <TaskTable rows={rows} currentTask={data.currentTask} select={select} />
        {!rows.length && <div id="empty">没有匹配的任务</div>}
      </div>
      <div id="count" aria-live="polite">{rows.length} / {data.tasks.length} 条记录 · 点击任务查看详情</div>
    </main>
    {selected && <TaskDetails task={selected} data={data} notice={notice} select={select} />}
  </>;
}
