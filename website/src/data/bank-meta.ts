// Bank metadata only — no question text. Imported by the initial bundle so
// the 600-question bank itself (./questions) can load lazily on first use
// (practice/mock/chart session start), keeping it out of initial JS.
// Counts must match ./questions — unit tests assert the real bank split.
export type Topic = "Regulations" | "Operations" | "Airspace" | "Weather" | "Loading";
export interface Question {
  id: string; topic: Topic; acs: string; text: string;
  choices: [string, string, string]; correct: number;
  explanation: string; citation: string; chart?: boolean;
}
export const BANK_TARGET = 600;
export const FREE_COUNT = 100;
export const TOPICS: Topic[] = ["Regulations", "Operations", "Airspace", "Weather", "Loading"];
export const TOPIC_WEIGHT: Record<Topic, number> = { Regulations: 48, Operations: 25, Airspace: 20, Weather: 5, Loading: 2 };
export const MOCK_COUNTS: Record<Topic, number> = { Regulations: 29, Operations: 15, Airspace: 12, Weather: 3, Loading: 1 };
export const TOPIC_COUNTS: Record<Topic, number> = { Regulations: 288, Operations: 150, Airspace: 120, Weather: 30, Loading: 12 };
// Free pool = every 6th question of 600 (see FREE_QUESTIONS in ./questions).
export const FREE_TOPIC_COUNTS: Record<Topic, number> = { Regulations: 48, Operations: 25, Airspace: 20, Weather: 6, Loading: 1 };
export function shuffle<T>(arr: T[]): T[] { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i] as T; a[i] = a[j] as T; a[j] = t; } return a; }
export function buildMockFrom(questions: Question[]): Question[] {
  const out: Question[] = [];
  for (const topic of TOPICS) out.push(...shuffle(questions.filter(q => q.topic === topic)).slice(0, MOCK_COUNTS[topic]));
  return shuffle(out);
}
