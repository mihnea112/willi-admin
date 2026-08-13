import { NextRequest, NextResponse } from 'next/server';

interface ParsedSession {
  name: string;
  date: string;
  start_time: string;
  end_time: string;
  duration: string;
  session_type: 'practice' | 'qualifying' | 'race' | 'warmup';
  category: string;
}

/**
 * Parse SRO detailed timetable PDF text.
 * Lines look like: "09:3510:3501:00GT4 European Series Free Practice 100:15"
 * The format is: StartEnd Duration Category Session Interval
 * Times are concatenated with no spaces.
 */
function parseScheduleText(text: string, categoryFilter: string): ParsedSession[] {
  const sessions: ParsedSession[] = [];
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

  let currentDate = '';
  let currentYear = '';

  // Detect year from header like "July 17th - 19th, 2026"
  const yearMatch = text.match(/20[2-3]\d/);
  if (yearMatch) currentYear = yearMatch[0];

  // Month name to number
  const months: Record<string, string> = {
    january: '01', february: '02', march: '03', april: '04',
    may: '05', june: '06', july: '07', august: '08',
    september: '09', october: '10', november: '11', december: '12',
  };

  // Day headers like "Friday, July 17th" or "Thursday, July 16th"
  const dayPattern = /(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+(\w+)\s+(\d{1,2})(?:st|nd|rd|th)?/i;

  // Main pattern: two times concatenated (HH:MMHH:MM) followed by duration, then category + session
  // e.g. "09:3510:3501:00GT4 European Series Free Practice 100:15"
  const linePattern = /^(\d{2}:\d{2})(\d{2}:\d{2})(\d{2}:\d{2})(.+?)(\d{2}:\d{2})$/;

  // Also handle single-time lines for events with only start time
  // e.g. "09:20GT4 European Series Cars ready on pre grid"

  for (const line of lines) {
    // Try to extract date
    const dayMatch = line.match(dayPattern);
    if (dayMatch) {
      const monthName = dayMatch[1].toLowerCase();
      const day = dayMatch[2].padStart(2, '0');
      const month = months[monthName];
      if (month && currentYear) {
        currentDate = `${currentYear}-${month}-${day}`;
      }
      continue;
    }

    // Try the main pattern
    const m = line.match(linePattern);
    if (!m) continue;

    const startTime = m[1];
    const endTime = m[2];
    const duration = m[3];
    const rest = m[4]; // Category + Session name concatenated

    // Check if this line contains our category filter
    if (!rest.toLowerCase().includes(categoryFilter.toLowerCase())) continue;

    // Extract session name: everything after the category
    const catIndex = rest.toLowerCase().indexOf(categoryFilter.toLowerCase());
    const category = rest.substring(catIndex, catIndex + categoryFilter.length);
    const sessionName = rest.substring(catIndex + categoryFilter.length).trim();

    if (!sessionName) continue;

    // Skip non-session entries
    const skipPatterns = [
      /paddock access/i, /scrutineering/i, /briefing/i, /checks/i,
      /cars ready/i, /pre.?grid/i, /grid walk/i, /podium/i,
      /nomination/i, /portraits/i, /track walk/i, /break/i,
      /pit\s*lane/i, /board$/i, /flag/i, /formation/i,
      /sign.?on/i, /weight/i, /tyre declaration/i, /autograph/i,
      /pit\s*walk/i, /presentation/i, /anthem/i, /silence/i,
      /pre.?start/i, /vip/i, /hardship/i,
    ];
    if (skipPatterns.some(p => p.test(sessionName))) continue;

    sessions.push({
      name: sessionName,
      date: currentDate,
      start_time: startTime,
      end_time: endTime,
      duration,
      session_type: inferSessionType(sessionName),
      category,
    });
  }

  return sessions;
}

function inferSessionType(name: string): 'practice' | 'qualifying' | 'race' | 'warmup' {
  const lower = name.toLowerCase();
  if (/race/i.test(lower)) return 'race';
  if (/qual|q[1-4]/i.test(lower)) return 'qualifying';
  if (/warm|formation/i.test(lower)) return 'warmup';
  return 'practice';
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const categoryFilter = (formData.get('category') as string) || 'GT4 European Series';

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      return NextResponse.json({ error: 'File must be a PDF' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Dynamic import for pdf-parse v1 (CJS module)
    const pdf = (await import('pdf-parse')).default;
    const pdfData = await pdf(buffer);
    const text = pdfData.text;

    const sessions = parseScheduleText(text, categoryFilter);

    return NextResponse.json({
      raw_text: text,
      sessions,
      page_count: pdfData.numpages,
      category_filter: categoryFilter,
    });
  } catch (error) {
    console.error('[schedule-upload] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to parse PDF' },
      { status: 500 }
    );
  }
}
