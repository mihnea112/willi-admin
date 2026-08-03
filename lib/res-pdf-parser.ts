import { calculatePoints, getCategory, SessionType, CategoryType } from './res-scoring';

export interface ParsedResult {
  position: number | null;
  carNumber: string;
  driverName: string;
  className: string;
  category: CategoryType;
  totalLaps: number | null;
  totalTime: string | null;
  bestLap: string | null;
  status: 'classified' | 'dns' | 'dnf' | 'dq' | 'nc';
  points: number;
}

export interface ParsedSession {
  eventName: string;
  sessionName: string;
  circuit: string;
  date: string;
  sessionType: SessionType;
  results: ParsedResult[];
}

// Canonical class names
const KNOWN_CLASSES = [
  'Logan Cup 3', 'Logan Cup 2', 'Logan Cup 1', 'Logan Cup',
  'RES 6', 'RES 5', 'RES 4', 'RES 3', 'RES 2', 'RES 1',
  '318 TI Cup', '318TI Cup', 'BMW 325 Cup', '325 Cup', 'Proto GT',
];

// Normalize class names so that slight variations map to one canonical form
function normalizeClassName(cls: string): string {
  const c = cls.trim();
  if (/^318[\s-]?TI\s*Cup$/i.test(c)) return '318 TI Cup';
  if (/^(BMW\s*)?325\s*Cup$/i.test(c)) return '325 Cup';
  if (/^Logan\s*Cup\s*3$/i.test(c)) return 'Logan Cup 3';
  if (/^Logan\s*Cup\s*(1|2)?$/i.test(c)) return 'Logan Cup 1'; // bare "Logan Cup" and Cup 1/2 all → Cup 1
  if (/^RES\s*6$/i.test(c)) return 'RES 6';
  if (/^RES\s*5$/i.test(c)) return 'RES 5';
  if (/^RES\s*4$/i.test(c)) return 'RES 4';
  if (/^RES\s*3$/i.test(c)) return 'RES 3';
  if (/^RES\s*2$/i.test(c)) return 'RES 2';
  if (/^RES\s*1$/i.test(c)) return 'RES 1';
  if (/^Proto\s*GT$/i.test(c)) return 'Proto GT';
  return c;
}

const NC_STATUSES = ['DNS', 'DNF', 'DQ', 'NC'];

function timeToSeconds(t: string | null): number {
  if (!t) return 999999;
  const parts = t.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

// Generate Open class results: all classified drivers in overall finishing order
function computeOpenClassResults(
  results: ParsedResult[],
  hasOverallPositions: boolean,
  sessionType: SessionType
): ParsedResult[] {
  const classified = results.filter(r => r.status === 'classified' && (r.category === 'Touring' || r.category === 'GT'));
  if (classified.length < 2) return [];

  let ordered: ParsedResult[];
  if (hasOverallPositions) {
    ordered = [...classified].sort((a, b) => (a.position ?? 999) - (b.position ?? 999));
  } else {
    // MyLaps per-class: derive overall order from laps DESC then time ASC
    ordered = [...classified].sort((a, b) => {
      const lapsDiff = (b.totalLaps ?? 0) - (a.totalLaps ?? 0);
      if (lapsDiff !== 0) return lapsDiff;
      return timeToSeconds(a.totalTime) - timeToSeconds(b.totalTime);
    });
  }

  const n = ordered.length;
  return ordered.map((r, i) => ({
    ...r,
    position: i + 1,
    category: 'Open' as CategoryType,
    points: calculatePoints(sessionType, n, i + 1, 'classified'),
  }));
}

function detectSessionType(text: string): SessionType {
  if (/sprint/i.test(text)) return 'sprint';
  return 'race';
}

// --- Chronelec (Software Elite) parser ---
// Rows are tab-separated: pos \t carNo \t name[class] [\t class] \t time \t laps \t bestLap \t category
function parseChronelec(text: string): ParsedSession {
  const lines = text.split('\n');

  let eventName = '';
  let sessionName = '';
  let circuit = '';
  let date = '';

  // Header is first few lines
  for (let i = 0; i < Math.min(6, lines.length); i++) {
    const l = lines[i].trim();
    if (!eventName && l.match(/RES/i)) eventName = l;
    else if (!date && l.match(/\d{4}/)) date = l;
    if (l.includes('km)')) circuit = l.split('\t')[0].trim().replace(/\s*\(.*/, '').trim();
    if (l.match(/SPRINT|RACE/i) && !l.match(/Software/i)) sessionName = l.split('\t')[0].trim();
  }

  const sessionType = detectSessionType(sessionName || text);
  const results: ParsedResult[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || !/^\d+\s*\t/.test(line)) continue;

    // Must end with a category
    const catMatch = line.match(/\t(Touring|Logan Cup|GT)\s*$/);
    if (!catMatch) continue;
    const rawCategory = catMatch[1] as CategoryType;

    // Best lap: M:SS.mmm before category
    const bestLapMatch = line.match(/\t(\d{1,2}:\d{2}\.\d{3})\s*\t(?:Touring|Logan Cup|GT)/);
    if (!bestLapMatch) continue;
    const bestLap = bestLapMatch[1];

    // Total time: HH:MM:SS.mmm
    const timeMatch = line.match(/(\d{2}:\d{2}:\d{2}\.\d{3})/);
    if (!timeMatch) continue;
    const totalTime = timeMatch[1];
    const timeIdx = line.indexOf(totalTime);

    // Laps: integer after total time (may have (C) prefix)
    const afterTime = line.slice(timeIdx + totalTime.length);
    const lapsMatch = afterTime.match(/\(?C?\)?\s*(\d+)/);
    const totalLaps = lapsMatch ? parseInt(lapsMatch[1]) : null;

    // Position and car number from start
    const parts = line.split('\t');
    const position = parseInt(parts[0]);
    const carNumber = (parts[1] ?? '').trim();

    // Name+class section: between car number field and total time
    const carEnd = line.indexOf(parts[1]) + parts[1].length;
    let nameClassRaw = line.slice(carEnd, timeIdx).replace(/\t/g, ' ').trim();
    nameClassRaw = nameClassRaw.replace(/\(C\)/g, '').trim();

    let className = '';
    let driverName = nameClassRaw;
    for (const cls of KNOWN_CLASSES) {
      if (nameClassRaw.endsWith(cls)) {
        className = cls;
        driverName = nameClassRaw.slice(0, -cls.length).trim();
        break;
      }
    }
    if (!className) continue;
    className = normalizeClassName(className);

    results.push({
      position,
      carNumber,
      driverName,
      className,
      category: rawCategory,
      totalLaps,
      totalTime,
      bestLap,
      status: 'classified',
      points: 0,
    });
  }

  // Calculate per-class points for Chronelec (no points in PDF)
  const classCounts = new Map<string, number>();
  results.forEach(r => classCounts.set(r.className, (classCounts.get(r.className) ?? 0) + 1));

  const classPos = new Map<string, number>();
  results.forEach(r => {
    const pos = (classPos.get(r.className) ?? 0) + 1;
    classPos.set(r.className, pos);
    r.points = calculatePoints(sessionType, classCounts.get(r.className) ?? 0, pos, r.status);
  });

  // Append Open class results (Chronelec already has overall positions)
  const openResults = computeOpenClassResults(results, true, sessionType);
  return { eventName, sessionName, circuit, date, sessionType, results: [...results, ...openResults] };
}

// --- MyLaps (Orbits) parser ---
// Text is extracted column-by-column, not row-by-row
function parseMyLaps(text: string): ParsedSession {
  const lines = text.split('\n').map(l => l.trim());

  // Extract column sections
  const COLUMN_HEADERS = ['Pos', 'No.', 'Name', 'Class', 'Laps', 'Diff', 'Total Tm', 'Best Tm', 'Points', 'Gap'];
  const sections: Record<string, string[]> = {};
  let current = '';

  for (const line of lines) {
    if (line === '') continue;
    if (COLUMN_HEADERS.includes(line)) { current = line; sections[current] = []; continue; }
    if (line.startsWith('Sorted on') || line.startsWith('-- ')) break;
    if (current) sections[current].push(line);
  }

  // Extract metadata from end of text
  let eventName = '';
  let sessionName = '';
  let circuit = '';
  let date = '';
  const revLines = [...lines].reverse();
  for (const l of revLines) {
    if (!l || l.startsWith('--') || l.match(/^\d{2}-[A-Za-z]+-\d{2} \d/)) continue;
    if (l.match(/km\b/)) circuit = l.replace(/\d{2}-[A-Za-z]+-\d{2}.*/, '').trim();
    else if (l.match(/Race.*started/i)) { /* skip */ }
    else if (l.match(/sprint|race \d/i) && !sessionName) sessionName = l;
    else if ((l.match(/Sambata|Duminica|\d{1,2}\s+\w+\s+\d{4}/i)) && !date) date = l;
    else if (l.match(/^RES\b/) && !eventName) eventName = l;
  }

  const sessionType = detectSessionType(sessionName || text);
  const posSection = sections['Pos'] ?? [];
  const isPerClass = KNOWN_CLASSES.some(cls => posSection.includes(cls));

  const numbers = sections['No.'] ?? [];
  const names = sections['Name'] ?? [];
  const laps = sections['Laps'] ?? [];
  const totals = sections['Total Tm'] ?? [];
  const bests = sections['Best Tm'] ?? [];
  const pointsCol = sections['Points'] ?? [];

  // Build ordered sequence from Pos column
  const sequence: Array<{ cls: string; position: number | null; status: string }> = [];
  let currentClass = '';
  let inNC = false;

  for (const val of posSection) {
    if (KNOWN_CLASSES.includes(val)) { currentClass = normalizeClassName(val); inNC = false; continue; }
    if (val === 'Not classified') { inNC = true; continue; }
    const num = parseInt(val);
    if (!inNC && !isNaN(num)) {
      sequence.push({ cls: currentClass, position: num, status: 'classified' });
    } else if (inNC || NC_STATUSES.includes(val)) {
      const statusVal = NC_STATUSES.includes(val) ? val.toLowerCase() : 'nc';
      sequence.push({ cls: currentClass, position: null, status: statusVal });
      if (!NC_STATUSES.includes(val)) {
        // "Not classified" text itself, next val will be the status marker
      }
    }
  }

  // Zip columns - Laps/Total/Best only for classified rows
  let classifiedIdx = 0;
  const results: ParsedResult[] = sequence.map((entry, i) => {
    const isClassified = entry.status === 'classified';
    const className = normalizeClassName(isPerClass ? entry.cls : ((sections['Class'] ?? [])[i] ?? ''));
    const category = getCategory(className);
    const result: ParsedResult = {
      position: entry.position,
      carNumber: numbers[i] ?? '',
      driverName: names[i] ?? '',
      className,
      category,
      totalLaps: isClassified && laps[classifiedIdx] ? parseInt(laps[classifiedIdx]) : null,
      totalTime: isClassified ? totals[classifiedIdx] ?? null : null,
      bestLap: isClassified ? bests[classifiedIdx] ?? null : null,
      status: entry.status as ParsedResult['status'],
      points: parseInt(pointsCol[i] ?? '0') || 0,
    };
    if (isClassified) classifiedIdx++;
    return result;
  });

  // For sprint sessions, points column is 0 in PDF → recalculate per class
  if (sessionType === 'sprint') {
    const classCounts = new Map<string, number>();
    results.filter(r => r.status === 'classified').forEach(r =>
      classCounts.set(r.className, (classCounts.get(r.className) ?? 0) + 1)
    );
    const classPos = new Map<string, number>();
    results.forEach(r => {
      if (r.status === 'classified') {
        const pos = (classPos.get(r.className) ?? 0) + 1;
        classPos.set(r.className, pos);
        r.points = calculatePoints(sessionType, classCounts.get(r.className) ?? 0, pos, r.status);
      }
    });
  }

  // Append Open class results
  const openResults = computeOpenClassResults(results, !isPerClass, sessionType);
  return { eventName, sessionName, circuit, date, sessionType, results: [...results, ...openResults] };
}

export async function parsePDF(buffer: Buffer): Promise<ParsedSession> {
  // pdf-parse v2 uses browser APIs internally; polyfill for Node.js
  if (typeof globalThis.ProgressEvent === 'undefined') {
    (globalThis as any).ProgressEvent = class ProgressEvent extends Event {
      loaded: number; total: number; lengthComputable: boolean;
      constructor(type: string, opts: any = {}) {
        super(type);
        this.loaded = opts.loaded ?? 0;
        this.total = opts.total ?? 0;
        this.lengthComputable = opts.lengthComputable ?? false;
      }
    };
  }
  const { PDFParse } = await import('pdf-parse');
  const arr = new Uint8Array(buffer);
  const parser = new (PDFParse as any)({ data: arr });
  const result = await parser.getText();
  const text: string = result.text;

  if (text.includes('Software Elite') || text.includes('chronelec')) {
    return parseChronelec(text);
  }
  return parseMyLaps(text);
}
