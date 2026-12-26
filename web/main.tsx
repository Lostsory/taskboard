import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import Board from './Board.tsx';
import Plan from './Plan.tsx';
import { configure, settings } from '../src/shared/tasks.ts';
import './style.css';

const root = createRoot(document.getElementById('root')!);
try {
  const response = await fetch('/api/config');
  if (!response.ok) throw Error(String(response.status));
  configure(await response.json());
  document.title = settings.title + ' · 研发任务';
  root.render(
    <BrowserRouter useTransitions={false}>
      <Routes>
        <Route path="/" element={<Board />} />
        <Route path="/tasks/:id" element={<Board />} />
        <Route path="/plans/:name" element={<Plan />} />
        <Route path="/reference" element={<Plan />} />
        <Route path="*" element={<main>页面不存在。<Link to="/">返回看板</Link></main>} />
      </Routes>
    </BrowserRouter>
  );
} catch {
  root.render(<main role="alert">无法读取看板配置，请检查本地服务后刷新页面。</main>);
}
