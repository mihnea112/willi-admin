import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { listSFTPDirectory, getFileContent } from '@/lib/sftp';
import { parseStringPromise } from 'xml2js';
import JSZip from 'jszip';

async function parseTimingFile(fileContent: Buffer, fileName: string): Promise<Set<string>> {
  try {
    let xmlString: string;

    if (fileName.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(fileContent);
      const xmlFiles = Object.keys(zip.files).filter(f => f.toLowerCase().endsWith('.xml'));

      if (xmlFiles.length === 0) {
        return new Set();
      }

      const xmlFile = await zip.files[xmlFiles[0]].async('string');
      xmlString = xmlFile;
    } else {
      xmlString = fileContent.toString('utf-8');
    }

    const parsed = await parseStringPromise(xmlString);

    if (!parsed.FILE?.PASS) {
      return new Set();
    }

    const passList = Array.isArray(parsed.FILE.PASS) ? parsed.FILE.PASS : [parsed.FILE.PASS];
    const carNumbers: Set<string> = new Set(passList.map((p: any) => String(p.BB?.[0])));

    return carNumbers;
  } catch (err) {
    console.error('[scan-cars] Error parsing file:', err);
    return new Set();
  }
}

export async function GET(request: NextRequest) {
  try {
    const raceId = request.nextUrl.searchParams.get('race_id');

    if (!raceId) {
      return NextResponse.json(
        { error: 'race_id is required' },
        { status: 400 }
      );
    }

    // Get race to get director path
    const { data: race } = await supabase
      .from('races')
      .select('director')
      .eq('id', raceId)
      .single();

    if (!race?.director) {
      return NextResponse.json(
        { error: 'Race has no SFTP director path' },
        { status: 400 }
      );
    }

    // List SFTP files
    const files = await listSFTPDirectory(race.director);
    const zipFiles = files.filter(f => f.name?.toLowerCase().endsWith('.zip'));

    const allCars = new Set<string>();

    // Scan each file for car numbers
    for (const file of zipFiles) {
      try {
        const content = await getFileContent(`${race.director}${file.name}`);
        const cars = await parseTimingFile(content as Buffer, file.name!);
        cars.forEach(car => allCars.add(car));
      } catch (err) {
        console.error(`[scan-cars] Error processing file ${file.name}:`, err);
      }
    }

    // Get existing cars in database
    const { data: existingCars } = await supabase
      .from('cars')
      .select('car_number');

    const existingCarNumbers = new Set((existingCars || []).map(c => String(c.car_number)));

    // Find new cars
    const newCars = Array.from(allCars)
      .filter(carNum => !existingCarNumbers.has(carNum))
      .sort();

    return NextResponse.json({
      available_cars: Array.from(allCars).sort(),
      existing_cars: Array.from(existingCarNumbers).sort(),
      new_cars: newCars,
      total_files_scanned: zipFiles.length,
    });
  } catch (error) {
    console.error('[scan-cars] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to scan cars' },
      { status: 500 }
    );
  }
}
