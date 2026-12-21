// Static Cloudflare Pages version of the Part 107 trainer API.
// Same method names and response shapes as the Space server actions
// (server/src/actions.ts), but all state lives in localStorage on the
// learner's device — there is no server and no network calls on Pages.
// Progress, mocks, bookmarks and the Pro preview therefore work offline
// and per-device; they do not sync across devices.
import { BUILD_DATE, FRESHNESS_SUMMARY } from "./buildInfo";

export type ApiResponse<T, K extends keyof T> = T[K] extends (...args: never[]) => Promise<infer R> ? R : never;

export interface Attempt {
  id: number; mode: string; topic: string;
  total: number; correct: number; durationSec: number; createdAt: string;
}
export interface ProgressRow {
  questionId: string; topic: string; seen: number; correct: number;
  wrong: number; streak: number; bookmarked: boolean; dueAt: number; lastAt: number;
}
export interface Settings {
  language: string; testDate: string; experience: string; dailyGoal: number; pro: boolean;
}
export interface Freshness { checkedAt: number; summary: string; error: string; }
export interface State {
  attempts: Attempt[]; progress: ProgressRow[]; settings: Settings;
  freshness: Freshness; reportCount: number;
}

const KEY = "part107-static-state-v1";
const DAY = 24 * 60 * 60 * 1000;
const INTERVALS = [1, 3, 7, 16, 35];

interface Stored {
  attempts: Attempt[]; progress: ProgressRow[];
  settings: Settings; reports: { questionId: string; note: string }[];
  nextAttemptId: number;
}

function defaults(): Stored {
  return {
    attempts: [],
    progress: [],
    settings: { language: "en", testDate: "", experience: "", dailyGoal: 20, pro: false },
    reports: [],
    nextAttemptId: 1,
  };
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<Stored>;
    return { ...defaults(), ...parsed, settings: { ...defaults().settings, ...(parsed.settings ?? {}) } };
  } catch {
    return defaults();
  }
}

function save(s: Stored) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full/blocked: keep in-memory only */ }
}

function freshness(): Freshness {
  return { checkedAt: new Date(`${BUILD_DATE}T12:00:00Z`).getTime(), summary: FRESHNESS_SUMMARY, error: "" };
}

export const api = {
  async getState(_args: Record<string, never>): Promise<State> {
    const s = load();
    return {
      attempts: s.attempts,
      progress: s.progress,
      settings: s.settings,
      freshness: freshness(),
      reportCount: s.reports.length,
    };
  },

  async submitSession(args: {
    mode: string; topic: string; durationSec: number;
    answers: { questionId: string; topic: string; correct: boolean }[];
  }): Promise<{ ok: boolean; correct: number; total: number }> {
    const s = load();
    const correct = args.answers.filter((a) => a.correct).length;
    const now = Date.now();
    const byId = new Map(s.progress.map((r) => [r.questionId, r]));
    for (const a of args.answers) {
      const prev = byId.get(a.questionId);
      const streak = a.correct ? (prev?.streak ?? 0) + 1 : 0;
      const dueAt = now + (a.correct ? (INTERVALS[Math.min(streak - 1, INTERVALS.length - 1)] ?? 1) : 1) * DAY;
      const row: ProgressRow = {
        questionId: a.questionId, topic: a.topic,
        seen: (prev?.seen ?? 0) + 1,
        correct: (prev?.correct ?? 0) + (a.correct ? 1 : 0),
        wrong: (prev?.wrong ?? 0) + (a.correct ? 0 : 1),
        streak, bookmarked: prev?.bookmarked ?? false, dueAt, lastAt: now,
      };
      if (prev) {
        const i = s.progress.findIndex((r) => r.questionId === a.questionId);
        s.progress[i] = row;
      } else {
        s.progress.push(row);
      }
      byId.set(a.questionId, row);
    }
    s.attempts.unshift({
      id: s.nextAttemptId++, mode: args.mode, topic: args.topic,
      total: args.answers.length, correct, durationSec: args.durationSec,
      createdAt: new Date(now).toISOString(),
    });
    s.attempts = s.attempts.slice(0, 60);
    save(s);
    return { ok: true, correct, total: args.answers.length };
  },

  async toggleBookmark(args: { questionId: string; topic: string }): Promise<{ bookmarked: boolean }> {
    const s = load();
    const existing = s.progress.find((r) => r.questionId === args.questionId);
    if (existing) {
      existing.bookmarked = !existing.bookmarked;
      save(s);
      return { bookmarked: existing.bookmarked };
    }
    s.progress.push({
      questionId: args.questionId, topic: args.topic, seen: 0, correct: 0, wrong: 0,
      streak: 0, bookmarked: true, dueAt: 0, lastAt: 0,
    });
    save(s);
    return { bookmarked: true };
  },

  async updateSettings(args: { language: "en" | "es" | "de"; testDate: string; experience: string; dailyGoal: number }): Promise<{ ok: boolean }> {
    const s = load();
    s.settings = { ...s.settings, ...args };
    save(s);
    return { ok: true };
  },

  // Defensive quality: never lose progress — export / restore the whole
  // local state (attempts, progress, settings, reports) as JSON.
  async exportData(_args: Record<string, never>): Promise<{ json: string }> {
    return { json: JSON.stringify(load()) };
  },
  async importData(args: { json: string }): Promise<{ ok: boolean }> {
    try {
      const parsed = JSON.parse(args.json) as Partial<Stored>;
      if (!parsed || !Array.isArray(parsed.attempts) || !Array.isArray(parsed.progress) || !parsed.settings) return { ok: false };
      const d = defaults();
      const next: Stored = { ...d, ...parsed, settings: { ...d.settings, ...(parsed.settings ?? {}) } };
      save(next);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  },

  async setPro(args: { pro: boolean }): Promise<{ ok: boolean; pro: boolean }> {
    const s = load();
    s.settings.pro = args.pro;
    save(s);
    return { ok: true, pro: args.pro };
  },

  async reportQuestion(args: { questionId: string; note: string }): Promise<{ ok: boolean }> {
    const s = load();
    s.reports.push({ questionId: args.questionId, note: args.note });
    save(s);
    return { ok: true };
  },

  async resetProgress(_args: Record<string, never>): Promise<{ ok: boolean }> {
    const s = load();
    s.attempts = [];
    s.progress = [];
    save(s);
    return { ok: true };
  },

  // Static build: freshness is baked in at build time (see buildInfo.ts).
  // This keeps the button working and shows the build-time snapshot.
  async refreshFreshness(_args: Record<string, never>): Promise<{ ok: boolean; checkedAt: number; summary: string; error: string }> {
    const f = freshness();
    return { ok: true, checkedAt: f.checkedAt, summary: f.summary, error: f.error };
  },
};
