import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { Link, useLocation } from 'react-router';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { referenceUrl } from '../src/shared/tasks.ts';

function documentLink(href: string, file: string, references: Set<string>) {
  if (/^https?:\/\//i.test(href) || href.startsWith('#')) return href;
  if (!href || href.startsWith('/') || /^[\w+.-]+:/.test(href)) return;
  try {
    const target = new URL(href, new URL(file, location.origin));
    const path = decodeURIComponent(target.pathname.slice(1));
    if (target.origin === location.origin && references.has(path)) return referenceUrl(path, target.hash);
  } catch {
    // 无效链接只显示文字。
  }
}

export default function MarkdownPreview({ file, references }: { file: string; references: Set<string> }) {
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const { hash, pathname, search, state } = useLocation();

  useEffect(() => {
    const controller = new AbortController();
    fetch(referenceUrl(file), { signal: controller.signal, headers: { Accept: 'text/plain' } })
      .then(response => {
        if (!response.ok) throw Error(String(response.status));
        return response.text();
      })
      .then(setSource)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [file]);

  useEffect(() => {
    if (!hash || source === null) return;
    try {
      const heading = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (!heading || !container.current?.contains(heading)) return;
      // 异步渲染后浏览器不会自动更新 :target。
      heading.setAttribute('data-highlight', '');
      heading.scrollIntoView();
      return () => heading.removeAttribute('data-highlight');
    } catch {
      // 无效的章节编码不影响正文阅读。
    }
  }, [hash, source]);

  if (failed) return <main role="alert">无法读取文档，请检查文件和任务引用。</main>;
  if (source === null) return <main role="status">正在读取文档…</main>;
  return <div className="plan" ref={container}>
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug]} skipHtml components={{
      img: ({ alt }) => <>{alt}</>,
      a: ({ href, children }) => {
        const url = documentLink(href ?? '', file, references);
        if (!url) return <span title="未列入任务引用">{children}</span>;
        const fragment = url.startsWith('#');
        if (fragment || (url.startsWith('/reference?') && href?.split('#')[0].endsWith('.md'))) {
          // 每次文档跳转都保留浏览器历史，返回看板时一次回到原详情。
          const to = fragment ? pathname + search + url : url;
          const next = state?.boardUrl ? { ...state, depth: state.depth + 1 } : null;
          return <Link to={to} replace={false} state={next}>{children}</Link>;
        }
        return <a href={url} rel="noreferrer">{children}</a>;
      },
    }}>{source}</Markdown>
  </div>;
}
