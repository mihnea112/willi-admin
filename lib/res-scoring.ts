export type SessionType = 'sprint' | 'race';
export type CategoryType = 'Logan Cup' | 'Touring' | 'GT' | 'Open';

const RACE_POINTS: Record<number, number[]> = {
  1: [1],
  2: [2, 1],
  3: [4, 2, 1],
  4: [6, 4, 2, 1],
  5: [8, 6, 4, 2, 1],
  6: [10, 8, 6, 4, 2, 1],
  7: [12, 10, 8, 6, 4, 2, 1],
  8: [15, 12, 10, 8, 6, 4, 2, 1],
  9: [18, 15, 12, 10, 8, 6, 4, 2, 1],
};
const RACE_10PLUS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

const SPRINT_POINTS: Record<number, number[]> = {
  1: [1],
  2: [2, 1],
  3: [3, 2, 1],
  4: [4, 3, 2, 1],
  5: [5, 4, 3, 2, 1],
  6: [6, 5, 4, 3, 2, 1],
  7: [7, 6, 5, 4, 3, 2, 1],
};
const SPRINT_8PLUS = [8, 7, 6, 5, 4, 3, 2, 1];

export function calculatePoints(
  sessionType: SessionType,
  classifiedCount: number,
  position: number | null,
  status: string
): number {
  if (!position || status !== 'classified') return 0;
  let scoring: number[];
  if (sessionType === 'race') {
    scoring = classifiedCount >= 10 ? RACE_10PLUS : (RACE_POINTS[classifiedCount] ?? []);
  } else {
    scoring = classifiedCount >= 8 ? SPRINT_8PLUS : (SPRINT_POINTS[classifiedCount] ?? []);
  }
  return scoring[position - 1] ?? 0;
}

export function getCategory(className: string): CategoryType {
  const cls = className.trim();
  if (/^RES [456]\b/i.test(cls) || /proto\s*gt/i.test(cls)) return 'GT';
  if (/^Logan Cup [12]?$/i.test(cls.replace(/\s+$/, ''))) return 'Logan Cup';
  return 'Touring';
}
