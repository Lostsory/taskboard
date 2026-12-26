import { useEffect, useRef } from 'react';

import { Link, useLocation } from 'react-router';
import type { Task, TaskList } from '../src/shared/types.ts';
import { taskCode, labels, completed, referenceUrl, settings, stepComplete } from '../src/shared/tasks.ts';

export function UpdatedAt({ value }: { value: string }) {
  // 清单统一用北京时间，直接截取到分钟。
  return <time dateTime={value}>{value.slice(0, 16).replace('T', ' ')}</time>;
}

export function Modules({ task }: { task: Task }) {
  return <div className="modules">{task.module.map((name, i) =>
    <mark key={name} className={'module ' + (settings.modules[name] ?? '')} title={i ? '协作模块' : '主责模块'}>{name}</mark>
  )}</div>;
}

export function Status({ task }: { task: Task }) {
  return <mark className={task.status}>{labels[task.status]}</mark>;
}

export function Blockers({ task, compact = false }: { task: Task; compact?: boolean }) {
  const pending = task.blockers.filter(item => !item.resolved);
  if (compact) {
    return pending.length ? <mark className="blocked" title={pending.map(item => item.title).join('\n')}>
      {pending.length} 项
    </mark> : null;
  }
  const total = task.blockers.length;
  if (!total) return null;
  return <section aria-label="阻塞条件">
    <h2>阻塞条件 · {total - pending.length} / {total} 已解决</h2>
    {task.blockers.map(({ title, resolved }) =>
      <div key={title} className={resolved ? 'step blocker complete' : 'step blocker'}>
        <b aria-hidden="true">{resolved ? '✓' : '!'}</b>
        {resolved ? <s>{title}</s> : <span>{title}</span>}
        <mark className={resolved ? 'done' : 'blocked'}>{resolved ? '已解决' : '受阻'}</mark>
      </div>
    )}
  </section>;
}

function StepMark({ done }: { done: boolean }) {
  return <b role="img" aria-label={done ? '已完成' : '未完成'}>{done ? '✓' : '○'}</b>;
}

export function Progress({ task, compact = false }: { task: Task; compact?: boolean }) {
  const done = completed(task);
  const total = task.progress.length;
  const bar = total > 0 && <progress aria-label="已完成步骤" className={task.status} value={done} max={total} />;
  if (compact) return total ? <div className="meter">{bar}<span>{done} / {total}</span></div> : '—';
  return <>
    <h2>开发进度 · {done} / {total}</h2>
    {bar || <small>暂无步骤</small>}
    {total > 0 && <ol className="progress-steps" key={task.id}>
      {task.progress.map((step, i) => {
        const finished = stepComplete(step);
        const current = i === done && task.status !== 'cancelled';
        const title = <>
          <StepMark done={finished} />
          <span>{current && task.status === 'blocked' && <mark className="blocked">暂停于此</mark>}{step.title}</span>
        </>;
        return <li key={i} className={finished ? 'complete' : undefined} aria-current={current ? 'step' : undefined}>
          {'children' in step ? <details open>
            <summary className="step">
              {title}
              <small>{step.children.filter(child => child.completed).length} / {step.children.length}</small>
            </summary>
            <ol className="substeps">
              {step.children.map((child, j) =>
                <li key={j} className={child.completed ? 'step complete' : 'step'}>
                  <StepMark done={child.completed} />
                  <span>{child.title}</span>
                </li>
              )}
            </ol>
          </details> : <div className="step">{title}</div>}
        </li>;
      })}
    </ol>}
  </>;
}

function Reference({ path }: { path: string }) {
  const location = useLocation();
  const external = /^https?:\/\//i.test(path);
  if (external && !URL.canParse(path)) return <p>{path}</p>;
  const [file, anchor] = path.split('#');
  const name = file.split('/').filter(Boolean).pop()?.replace(/\.md$/, '') || file;
  const hash = anchor ? '#' + anchor : '';
  const title = [name, anchor].filter(Boolean).join(' · ');
  if (settings.plans && file.startsWith(settings.plans)) {
    return <Link to={'/plans/' + encodeURIComponent(file.slice(settings.plans.length)) + hash}
      state={{ boardUrl: location.pathname + location.search, depth: 1 }} title={path}>{title}</Link>;
  }
  return <a href={external ? path : referenceUrl(file, hash)} title={path} target="_blank" rel="noopener noreferrer">
    {external ? path : title}
  </a>;
}

export function TaskDetails({ task, data, notice, select }: {
  task: Task;
  data: TaskList;
  notice: string;
  select: (id: number | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    el.scrollTop = 0;
  }, [task.id]);
  return <dialog ref={dialog} aria-label="任务详情" onClose={() => select(null)}
    onClick={e => {
      if (e.target === e.currentTarget && e.clientX < e.currentTarget.getBoundingClientRect().left) e.currentTarget.close();
    }}>
    <form method="dialog"><strong>{notice || '任务详情'}</strong><button aria-label="关闭详情">×</button></form>
    <article>
      <div className="row">
        <b>{taskCode(task.id)}</b><Status task={task} />
        {task.id === data.currentTask && <mark>当前主线</mark>}
        {task.priority && <small>{task.priority}</small>}
        <Modules task={task} />
      </div>
      <h1>{task.title}</h1><p>{task.description}</p>
      <Blockers task={task} />
      <Progress task={task} />
      {task.dependencies.length > 0 && <h2>前置任务</h2>}
      {task.dependencies.map(id => {
        const dep = data.tasks.find(t => t.id === id);
        return dep ? <button key={id} onClick={() => select(id)}>{taskCode(id)} · {dep.title} · {labels[dep.status]}</button>
          : <p key={id}>未找到 {taskCode(id)}</p>;
      })}
      {task.plan && <><h2>开发方案</h2><Reference path={task.plan} /></>}
      {task.references.length > 0 && <h2>参考资料与验收证据</h2>}
      {task.references.map(path => <Reference key={path} path={path} />)}
      {task.commits.length > 0 && <p>关联提交 · {task.commits.join('  ')}</p>}
      <footer>更新于 <UpdatedAt value={task.updatedAt} /></footer>
    </article>
  </dialog>;
}
