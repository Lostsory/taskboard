import { useEffect, useState } from 'react';

import type { TaskList } from '../src/shared/types.ts';

export function useTasks() {
  const [data, setData] = useState<TaskList | null>(null);
  const [notice, setNotice] = useState('正在读取任务清单…');
  useEffect(() => {
    let request: AbortController | undefined;
    async function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch('/api/tasks', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw Error(String(response.status));
        const next = await response.json();
        if (!controller.signal.aborted) {
          setData(next);
          setNotice('');
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setNotice(error instanceof Error && error.message === '422' ? '任务清单暂时无法读取，修复并保存后将自动更新。' : '看板连接中断，请检查本地服务。');
        }
      }
    }
    let events: EventSource | undefined;
    // 浏览器对同一地址的长连接数有限，隐藏的标签页先断开，重新显示时再连接并读取。
    function connect() {
      if (document.hidden) {
        events?.close();
        events = undefined;
      } else if (!events) {
        events = new EventSource('/api/events');
        events.addEventListener('open', load);
        events.addEventListener('tasks', load);
        events.addEventListener('error', () => setNotice('看板连接中断，正在重连…'));
      }
    }
    document.addEventListener('visibilitychange', connect);
    connect();
    return () => {
      request?.abort();
      events?.close();
      document.removeEventListener('visibilitychange', connect);
    };
  }, []);
  return { data, notice };
}
