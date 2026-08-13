import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { listSFTPDirectory, getFileContent } from '@/lib/sftp';
import { parseStringPromise } from 'xml2js';
import JSZip from 'jszip';

export interface EntryListDriver {
  car_number: string;
  car_model: string | null;
  car_class: string | null;
  team: string | null;
  driver_1: string | null;
  driver_2: string | null;
  driver_3: string | null;
  driver_4: string | null;
}

/**
 * GET /api/entry-list?race_id=xxx
 * Fetches the ENTRY_LIST from SFTP for a given race and returns all entries with driver names.
 * Searches race dir, parent, grandparent, and all session subdirectories.
 */
export async function GET(request: NextRequest) {
  try {
    const raceId = request.nextUrl.searchParams.get('race_id');
    if (!raceId) {
      return NextResponse.json({ error: 'race_id is required' }, { status: 400 });
    }

    const { data: race, error: raceError } = await supabase
      .from('races')
      .select('id, director')
      .eq('id', raceId)
      .single();

    if (raceError || !race?.director) {
      return NextResponse.json({ error: 'Race not found or no SFTP path configured' }, { status: 404 });
    }

    const raceDir = race.director.endsWith('/') ? race.director.slice(0, -1) : race.director;
    const raceDirFiles = await listSFTPDirectory(raceDir);

    // Collect files from multiple directories to find ENTRY_LIST
    let allFiles = [...raceDirFiles];

    // Check parent directory
    const parentDir = raceDir.substring(0, raceDir.lastIndexOf('/'));
    if (parentDir) {
      try {
        const parentFiles = await listSFTPDirectory(parentDir);
        allFiles.push(...parentFiles);
      } catch { /* ignore */ }

      // Grandparent
      const grandparentDir = parentDir.substring(0, parentDir.lastIndexOf('/'));
      if (grandparentDir) {
        try {
          const gpFiles = await listSFTPDirectory(grandparentDir);
          allFiles.push(...gpFiles);
        } catch { /* ignore */ }
      }
    }

    // Check all session subdirectories
    const sessionDirs = raceDirFiles.filter(f => f.type === 'directory');
    for (const dir of sessionDirs) {
      try {
        const dirPath = dir.path || `${raceDir}/${dir.name}`;
        const sessionFiles = await listSFTPDirectory(dirPath);
        const entryFiles = sessionFiles.filter(f => f.type === 'file' && f.name.toUpperCase().startsWith('ENTRY_LIST'));
        if (entryFiles.length > 0) {
          allFiles.push(...entryFiles);
          break; // Found entry list files, no need to check other sessions
        }
      } catch { /* ignore */ }
    }

    // Filter for ENTRY_LIST files only (not EVENT_LIST_TOTAL which are timing-only)
    const entryListFiles = allFiles
      .filter(f => f.type === 'file' && f.name.toUpperCase().startsWith('ENTRY_LIST'))
      .sort((a, b) => {
        const vA = a.name.match(/_V_(\d+)\./i);
        const vB = b.name.match(/_V_(\d+)\./i);
        return (vA ? parseInt(vA[1]) : 0) - (vB ? parseInt(vB[1]) : 0);
      });

    const latestEntryList = entryListFiles.length > 0 ? entryListFiles[entryListFiles.length - 1] : null;
    if (!latestEntryList) {
      return NextResponse.json({ entries: [], message: 'No ENTRY_LIST file found on SFTP' });
    }

    const entryContent = await getFileContent(latestEntryList.path) as Buffer;
    let entryXml: string;

    if (latestEntryList.name.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(entryContent);
      const xmlFiles = Object.keys(zip.files).filter(f => f.toLowerCase().endsWith('.xml'));
      if (xmlFiles.length === 0) {
        return NextResponse.json({ entries: [], message: 'No XML found in entry list ZIP' });
      }
      entryXml = await zip.files[xmlFiles[0]].async('string');
    } else {
      entryXml = entryContent.toString('utf-8');
    }

    const parsed = await parseStringPromise(entryXml);
    const rawEntries = parsed?.FILE?.ENTR || [];
    const entryList = Array.isArray(rawEntries) ? rawEntries : [rawEntries];

    const entries: EntryListDriver[] = entryList.map((entry: any) => {
      const driverName = (driverTag: any) => {
        if (!driverTag?.[0]) return null;
        const first = driverTag[0].First?.[0] || '';
        const last = driverTag[0].Last?.[0] || '';
        if (first && last) return `${first} ${last}`;
        return first || last || null;
      };

      return {
        car_number: String(entry.Bib?.[0] || ''),
        car_model: entry.Car?.[0] || null,
        car_class: entry.Class?.[0] || null,
        team: entry.Team?.[0] || null,
        driver_1: driverName(entry.Driver1),
        driver_2: driverName(entry.Driver2),
        driver_3: driverName(entry.Driver3),
        driver_4: driverName(entry.Driver4),
      };
    }).filter((e: EntryListDriver) => e.car_number);

    return NextResponse.json({
      entries,
      file: latestEntryList.name,
      count: entries.length,
    });
  } catch (error) {
    console.error('[entry-list] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch entry list' },
      { status: 500 }
    );
  }
}
