// 离线校验任务清单（Schema 约束、依赖无环、路径与提交可定位），可选检查全仓 Markdown 标题、相对链接与锚点。
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, relative, resolve, sep } from 'node:path';

import type { TaskList } from './shared/types.ts';
import type { Config } from './config.ts';
import { stepStarted, taskCode } from './shared/tasks.ts';
import { loadTaskValidator, taskRuleErrors } from './schema.ts';
import MarkdownIt from 'markdown-it';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSlug from 'rehype-slug';
import { visit } from 'unist-util-visit';

const md = new MarkdownIt({ html: true });

type DocLink = { lineNo: number; raw: string };
type DocumentInfo = { anchors: Set<string>; links: DocLink[]; headingsChecked: boolean };
type CommitOwners = Map<string, (string | number)[]>;
/** 有错误时输出诊断并返回 false。sync 为真时，仅在校验通过后写回阻塞状态。 */
export function runCheck(config: Config, sync = false): boolean {
  const ROOT = config.root;
  const TASKS_REL = config.tasks;
  const TASKS_PATH = resolve(ROOT, TASKS_REL);
  const errors: string[] = [];
  const fail = (scope: string, msg: string) => errors.push(`${scope}: ${msg}`);

  // 始终使用自带的 Schema，不根据任务文件中的地址下载或加载其他文件。
  function checkSchema(data: unknown) {
    const validate = loadTaskValidator();
    if (!validate(data)) {
      for (const error of validate.errors ?? []) {
        const { instancePath, keyword, params, message } = error;
        const field = params.missingProperty ?? params.additionalProperty;
        const scope = TASKS_REL + instancePath + (field ? '/' + field : '');
        fail(scope, 'Schema 校验失败（' + keyword + '）' + message);
      }
    } else {
      for (const error of taskRuleErrors(data)) fail(TASKS_REL, error);
    }
  }

  // 目标和可选标题分别解析，避免截断尖括号内的路径、嵌套括号和转义字符。
  function collectInlineLinks(line: string, relPath: string, lineNo: number, links: DocLink[]) {
    const open = /!?\[[^\]]*\]\(\s*/g;
    while (open.exec(line)) {
      const start = open.lastIndex;
      const dest = md.helpers.parseLinkDestination(line, start, line.length);
      if (!dest.ok) continue;
      let end = dest.pos;
      while (/\s/.test(line[end])) end++;
      if (end > dest.pos && line[end] !== ')') {
        const title = md.helpers.parseLinkTitle(line, end, line.length);
        if (title.ok) {
          end = title.pos;
          while (/\s/.test(line[end])) end++;
        }
      }
      if (line[end] === ')') {
        links.push({ lineNo, raw: dest.str });
        open.lastIndex = end + 1;
      } else if (end > dest.pos && line.includes(')', end)) {
        fail(relPath + ':' + lineNo, 'Markdown 链接路径含空格时请用尖括号包裹');
      }
    }
  }

  // 抹除行内反引号片段（保留等长空格与原换行），避免误解析代码中的方括号或 HTML 标签。
  function maskInlineCode(line: string) {
    return line.replace(/(`+)([\s\S]*?)\1/g, m => ' '.repeat(m.length));
  }

  // 与 React Markdown 预览使用同一套 GFM 和标题锚点插件。
  const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeSlug);
  const docCache = new Map<string, DocumentInfo>();

  function inspectMarkdown(absPath: string, checkHeadings = false) {
    let cached = docCache.get(absPath);
    if (cached && (!checkHeadings || cached.headingsChecked)) return cached;

    const relPath = relative(ROOT, absPath).split(sep).join('/');
    const source = readFileSync(absPath, 'utf8');
    const lines = source.split(/\r?\n/);
    const anchors = new Set<string>();
    visit(markdown.runSync(markdown.parse(source)), 'element', node => {
      if (typeof node.properties.id === 'string') anchors.add(node.properties.id);
    });
    const links: DocLink[] = [];

    let fence = null;
    let prevLevel = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNo = i + 1;
      const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) {
          fence = { char: marker[0], len: marker.length };
          continue;
        }
        if (marker[0] === fence.char && marker.length >= fence.len && /^\s*[`~]+\s*$/.test(line)) {
          fence = null;
          continue;
        }
      }
      if (fence) continue;

      for (const idMatch of line.matchAll(/\b(?:id|name)\s*=\s*["']([^"']+)["']/gi)) {
        anchors.add(idMatch[1]);
        anchors.add(idMatch[1].toLowerCase());
      }

      const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        if (checkHeadings) {
          if (prevLevel === 0 && level !== 1) {
            fail(`${relPath}:${lineNo}`, `首级标题应从 # 开始（当前为 h${level}）`);
          } else if (prevLevel > 0 && level > prevLevel + 1) {
            fail(`${relPath}:${lineNo}`, `标题层级跳级（h${prevLevel} -> h${level}）`);
          }
        }
        prevLevel = level;
      }

      const masked = maskInlineCode(line);
      const defMatch = /^\s*\[[^\]]+\]:\s*(<[^>]+>|\S+)/.exec(masked);
      if (defMatch) {
        links.push({ lineNo, raw: defMatch[1].replace(/^<|>$/g, '') });
        continue;
      }

      collectInlineLinks(masked, relPath, lineNo, links);
    }

    cached = { anchors, links, headingsChecked: checkHeadings || Boolean(cached?.headingsChecked) };
    docCache.set(absPath, cached);
    return cached;
  }

  function decodePart(text: string, scope: string) {
    try {
      return decodeURIComponent(text);
    } catch {
      fail(scope, `无法解码的 URI 片段 "${text}"`);
      return null;
    }
  }

  function verifyLocalTarget(scope: string, baseDir: string, rawTarget: string, currentDoc: string | null = null) {
    if (/^(?:https?:|mailto:|tel:|data:)/i.test(rawTarget)) return false;
    const hashIndex = rawTarget.indexOf('#');
    const rawPath = (hashIndex === -1 ? rawTarget : rawTarget.slice(0, hashIndex)).split('?')[0];
    const rawAnchor = hashIndex === -1 ? '' : rawTarget.slice(hashIndex + 1);

    let targetAbs;
    if (!rawPath) {
      if (!currentDoc) {
        fail(scope, `缺少文件路径 "${rawTarget}"`);
        return true;
      }
      targetAbs = currentDoc;
    } else {
      const decodedPath = decodePart(rawPath, scope);
      if (decodedPath === null) return true;
      targetAbs = resolve(baseDir, decodedPath);
    }

    const relToRoot = relative(ROOT, targetAbs);
    if (relToRoot.startsWith('..') || relToRoot.includes(`..${sep}`)) {
      fail(scope, `链接越出仓库根目录 "${rawTarget}"`);
      return true;
    }
    if (!existsSync(targetAbs)) {
      fail(scope, `目标路径不存在 "${rawTarget}"`);
      return true;
    }

    if (rawAnchor) {
      const decodedAnchor = decodePart(rawAnchor, scope);
      if (decodedAnchor === null) return true;
      const st = statSync(targetAbs);
      if (!st.isFile() || extname(targetAbs).toLowerCase() !== '.md') {
        fail(scope, `仅 Markdown 文件支持标题锚点 "${rawTarget}"`);
        return true;
      }
      const { anchors } = inspectMarkdown(targetAbs, false);
      if (!anchors.has(decodedAnchor) && !anchors.has(decodedAnchor.toLowerCase())) {
        fail(scope, `未找到标题锚点 "#${decodedAnchor}"（目标 ${relative(ROOT, targetAbs).split(sep).join('/')}）`);
      }
    }
    return true;
  }

  function verifyCommits(commitOwners: CommitOwners) {
    const hashes = [...commitOwners.keys()];
    if (!hashes.length) return;
    const input = hashes.map(h => `${h}^{commit}`).join('\n') + '\n';
    const res = spawnSync('git', ['cat-file', '--batch-check=%(objecttype)'], {
      cwd: ROOT, input, encoding: 'utf8',
    });
    if (res.status !== 0) {
      fail(TASKS_REL, `无法调用 git 校验提交哈希: ${res.stderr?.trim() || res.error?.message || res.status}`);
      return;
    }
    const lines = res.stdout.trim().split(/\r?\n/);
    for (let i = 0; i < hashes.length; i++) {
      const hash = hashes[i];
      const out = lines[i] ?? '';
      if (out !== 'commit') {
        const owners = commitOwners.get(hash)!.join(', ');
        fail(`${TASKS_REL} (${owners})`, `Git 提交不可定位或不唯一 "${hash}"（${out || '无输出'}）`);
      }
    }
  }

  function dependencyIds(value: unknown): number[] {
    return Array.isArray(value) ? value.filter(Number.isSafeInteger) : [];
  }

  function stringItems(value: unknown): string[] {
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
  }

  // 仅显式同步时调整状态。普通校验和看板读取始终只读。
  let pendingWrite: { original: string; data: TaskList } | undefined;
  function syncBlockers(data: TaskList, original: string) {
    if (!Array.isArray(data?.tasks)) return;
    const updatedAt = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium',
    }).format(new Date()).replace(' ', 'T') + '+08:00';
    for (const task of data.tasks) {
      if (!Array.isArray(task?.blockers) || !task.blockers.length || !Array.isArray(task.progress)) continue;
      const blocked = task.blockers.some(item => item?.resolved === false);
      if (blocked === (task.status === 'blocked')) continue;
      if (!['backlog', 'todo', 'in_progress', 'pending_review', 'blocked'].includes(task.status)) continue;
      task.status = blocked ? 'blocked' : task.progress.some(stepStarted) ? 'in_progress' : 'todo';
      task.updatedAt = updatedAt;
      pendingWrite = { original, data };
    }
  }

  function checkTasks() {
    if (!existsSync(TASKS_PATH)) {
      fail(TASKS_REL, '任务清单文件不存在');
      return { taskCount: 0, linkCount: 0 };
    }
    let data: unknown;
    try {
      const original = readFileSync(TASKS_PATH, 'utf8');
      data = JSON.parse(original);
      if (sync) syncBlockers(data as TaskList, original);
    } catch (err) {
      fail(TASKS_REL, `JSON 解析失败: ${String(err)}`);
      return { taskCount: 0, linkCount: 0 };
    }
    checkSchema(data);
    // 即使部分字段无效，也继续收集其他任务和文档的诊断。
    if (!data || typeof data !== 'object' || !('tasks' in data) || !Array.isArray(data.tasks)) return { taskCount: 0, linkCount: 0 };

    const byId = new Map<number, Record<string, unknown>>();
    const commitOwners: CommitOwners = new Map();
    let linkCount = 0;

    for (let idx = 0; idx < data.tasks.length; idx++) {
      const t = data.tasks[idx];
      const label = t && typeof t.id === 'number' ? `${TASKS_REL}#${taskCode(t.id)}` : `${TASKS_REL}[${idx}]`;
      if (!t || typeof t !== 'object' || Array.isArray(t)) continue;
      if (typeof t.id === 'number') {
        if (byId.has(t.id)) fail(label, '任务 ID 重复 "' + t.id + '"');
        else byId.set(t.id, t);
      }

      if (Array.isArray(t.blockers)) {
        const titles = new Set<string>();
        for (const blocker of t.blockers) {
          if (typeof blocker?.title !== 'string') continue;
          const title = blocker.title.trim();
          if (titles.has(title)) fail(label, '同一阻塞条件请原位更新 resolved，不要重复添加：' + title);
          titles.add(title);
        }
      }
      if (typeof t.plan === 'string' && verifyLocalTarget(label + '.plan', ROOT, t.plan)) {
        linkCount++;
      }
      for (const ref of stringItems(t.references)) {
        if (/^(?:\/|\.{1,2}\/)/.test(ref)) {
          fail(label, 'references 仓库路径应从根目录起算（不带前导 / 或 ./） "' + ref + '"');
          continue;
        }
        if (verifyLocalTarget(label + '.references', ROOT, ref)) linkCount++;
      }
      for (const hash of stringItems(t.commits)) {
        // 即使 Schema 报错，也不能把无效输入拼进 git 的批处理请求。
        if (!/^[0-9a-f]{7,40}$/.test(hash)) continue;
        const list = commitOwners.get(hash) ?? [];
        list.push(typeof t.id === 'number' ? t.id : idx);
        commitOwners.set(hash, list);
      }
    }

    if ('currentTask' in data && typeof data.currentTask === 'number') {
      const cur = byId.get(data.currentTask);
      if (!cur) {
        fail(TASKS_REL, `currentTask "${data.currentTask}" 在 tasks 中不存在`);
      } else if (cur.status === 'done' || cur.status === 'cancelled') {
        fail(TASKS_REL, `currentTask "${data.currentTask}" 已处于终态（${cur.status}），请切换到下一项或设为 null`);
      }
    }

    // 检查依赖存在性、状态兼容性与有向图无环。
    for (const [id, t] of byId) {
      for (const depId of dependencyIds(t.dependencies)) {
        const dep = byId.get(depId);
        if (!dep) {
          fail(`${TASKS_REL}#${taskCode(id)}`, `依赖任务不存在 "${depId}"`);
        } else if (dep.status === 'cancelled' && t.status !== 'cancelled') {
          fail(`${TASKS_REL}#${taskCode(id)}`, `依赖了已取消的任务 "${depId}"`);
        } else if (t.status === 'done' && dep.status !== 'done') {
          fail(`${TASKS_REL}#${taskCode(id)}`, `任务已标记 done，但前置依赖 "${depId}" 仍为 ${dep.status}`);
        }
      }
    }

    const state = new Map<number, number>(); // 0/undefined: 未访问, 1: 访问中, 2: 已完成
    const stack: number[] = [];
    function dfs(id: number) {
      state.set(id, 1);
      stack.push(id);
      const t = byId.get(id)!;
      for (const depId of dependencyIds(t.dependencies)) {
        if (!byId.has(depId)) continue;
        const st = state.get(depId) ?? 0;
        if (st === 1) {
          const cycle = [...stack.slice(stack.indexOf(depId)), depId].join(' -> ');
          fail(TASKS_REL, `任务依赖存在循环: ${cycle}`);
        } else if (st === 0) {
          dfs(depId);
        }
      }
      stack.pop();
      state.set(id, 2);
    }
    for (const id of byId.keys()) {
      if ((state.get(id) ?? 0) === 0) dfs(id);
    }

    verifyCommits(commitOwners);
    return { taskCount: data.tasks.length, linkCount };
  }

  function checkAllMarkdown() {
    const res = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '*.md'], {
      cwd: ROOT, encoding: 'utf8',
    });
    if (res.status !== 0) {
      fail('git ls-files', res.stderr?.trim() || '无法列出 Markdown 文件');
      return { docCount: 0, linkCount: 0 };
    }
    const files = res.stdout.split('\0').filter(Boolean)
      .map(rel => resolve(ROOT, rel))
      .filter(abs => existsSync(abs) && statSync(abs).isFile());

    let linkCount = 0;
    for (const abs of files) {
      const rel = relative(ROOT, abs).split(sep).join('/');
      const { links } = inspectMarkdown(abs, true);
      const dir = dirname(abs);
      for (const { lineNo, raw } of links) {
        if (verifyLocalTarget(`${rel}:${lineNo}`, dir, raw, abs)) linkCount++;
      }
    }
    return { docCount: files.length, linkCount };
  }

  const taskStats = checkTasks();
  const mdStats = config.checkMarkdown ? checkAllMarkdown() : { docCount: 0, linkCount: 0 };

  if (errors.length) {
    for (const err of errors) console.error(`❌ ${err}`);
    console.error(`共发现 ${errors.length} 处任务清单或文档校验错误。`);
    return false;
  } else {
    if (pendingWrite) {
      const { original, data } = pendingWrite;
      if (readFileSync(TASKS_PATH, 'utf8') !== original) throw Error('任务清单已变化，请重新同步');
      const output = JSON.stringify(data, null, 2).replace(/"module": \[[^\]]+\]/g,
        value => value.replace(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']'));
      writeFileSync(TASKS_PATH, output + '\n');
      console.log('已按阻塞记录同步任务状态。');
    }
    const totalLinks = taskStats.linkCount + mdStats.linkCount;
    console.log(`✅ 任务清单${config.checkMarkdown ? '与文档' : ''}校验通过（${taskStats.taskCount} 项任务，${mdStats.docCount} 份文档，${totalLinks} 处本地引用与锚点）`);
    return true;
  }
}
