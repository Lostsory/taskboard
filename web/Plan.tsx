import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { settings } from '../src/shared/tasks.ts';
import { useTasks } from './useTasks.ts';

import MarkdownPreview from './MarkdownPreview.tsx';

export default function Plan() {
  const { name } = useParams();
  const [params] = useSearchParams();
  const { data, notice } = useTasks();
  const location = useLocation();
  const navigate = useNavigate();
  const file = name ? settings.plans + name : params.get('path') ?? '';
  const references = new Set(data?.tasks.flatMap(t => [t.plan, ...t.references])
    .flatMap(path => path ? [path.split('#')[0]] : []));
  const available = file.endsWith('.md') && references.has(file);
  function back() {
    const { boardUrl, depth } = location.state ?? {};
    if (boardUrl && depth > 0 && depth < window.history.length) navigate(-depth);
    else navigate(boardUrl ?? '/', { replace: true });
  }
  return <>
    <header>
      <button onClick={back}>← 返回看板</button>
      <strong className="plan-name">{file.split('/').pop()?.replace(/\.md$/, '')}</strong>
    </header>
    {notice && <div role="status">{notice}</div>}
    {available
      ? <MarkdownPreview key={file} file={file} references={references} />
      : data && <main role="alert">没有找到清单引用的文档。</main>}
  </>;
}
