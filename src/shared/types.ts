export type StatusCode = 'backlog' | 'todo' | 'in_progress' | 'blocked' | 'pending_review' | 'done' | 'cancelled';

export type Step = { title: string; completed: boolean };
export type ProgressStep = Step | { title: string; children: Step[] };

export interface Task {
  id: number;
  title: string;
  module: [string, ...string[]];
  status: StatusCode;
  priority: 'P0' | 'P1' | 'P2' | 'P3' | null;
  description: string;
  plan: string | null;
  progress: ProgressStep[];
  blockers: { title: string; resolved: boolean }[];
  dependencies: number[];
  references: string[];
  commits: string[];
  updatedAt: string;
}

export interface TaskList {
  $schema?: string;
  stage: string;
  mainline: string;
  currentTask: number | null;
  tasks: Task[];
}

/** 由配置文件提供、浏览器和命令行共用的项目设置。 */
export interface Settings {
  title: string;
  prefix: string;
  /** 以 / 结尾，未配置时为空。 */
  plans: string;
  modules: Record<string, string>;
}

export interface View {
  modules: string[];
  statuses: string[];
  priorities: string[];
  query: string;
  order: string;
}
