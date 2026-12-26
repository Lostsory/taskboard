import { useEffect, useRef, useState } from 'react';
import { labels, settings } from '../src/shared/tasks.ts';

interface FilterProps {
  id: 'status' | 'module' | 'priority';
  title: string;
  choices: string[];
  selected: string[];
  change: (values: string[]) => void;
}

export default function MultiFilter({ id, title, choices, selected, change }: FilterProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = id === 'status' ? 'options' : id + '-options';
  const caption = (value: string) => id === 'status' && Object.hasOwn(labels, value)
    ? labels[value as keyof typeof labels] : value;
  const text = selected.map(caption);
  const summary = text.join('、') || '全部' + title;
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (e.target instanceof Node && !root.current?.contains(e.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function close() {
    setOpen(false);
    button.current?.focus();
  }
  return <div className="filter" ref={root}
    onKeyDown={e => { if (e.key === 'Escape') close(); }}
    onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <button ref={button} id={id} aria-expanded={open} aria-controls={menu}
      title={summary} aria-label={'筛选' + title + '，' + summary} onClick={() => setOpen(!open)}>
      {text.length > 1 ? title + ' · ' + text.length : summary}
    </button>
    <div className="options" id={menu} role="group" aria-label={title + '（可多选）'} hidden={!open}>
      <button className="reset" disabled={!selected.length} onClick={() => { change([]); close(); }}>
        全部{title}<small>重置</small>
      </button>
      {[...new Set([...choices, ...selected])].map(value =>
        <label key={value}>
          <input type="checkbox" value={value} checked={selected.includes(value)}
            onChange={e => change(e.target.checked ? [...selected, value] : selected.filter(v => v !== value))} />
          <mark className={id === 'status' ? value : id === 'module' ? 'module ' + (settings.modules[value] ?? '') : ''}>{caption(value)}</mark>
        </label>
      )}
    </div>
  </div>;
}
