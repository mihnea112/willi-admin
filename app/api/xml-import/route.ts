import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { XMLRacingParser } from '@/lib/xml-parser';
import { bulkImportLaps } from '@/lib/racing-utils';
import { BulkLapImportDTO } from '@/types/racing';

// POST XML file for import
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const sessionId = formData.get('session_id') as string;
    const carId = formData.get('car_id') as string;

    if (!file || !sessionId) {
      return NextResponse.json(
        { error: 'File and session_id are required' },
        { status: 400 }
      );
    }

    // Read file content
    const xmlString = await file.text();

    // Parse XML
    const parser = new XMLRacingParser();
    const parseResult = await parser.processXMLFile(xmlString, '', sessionId);

    if (!parseResult.success || !parseResult.data) {
      return NextResponse.json(
        { error: parseResult.error || 'Failed to parse XML' },
        { status: 400 }
      );
    }

    const { lapsByCarAndSession, totalLaps } = parseResult.data;

    // If carId is specified, import only that car's laps
    if (carId) {
      const carKey = Object.keys(lapsByCarAndSession).find(key => key);
      if (!carKey) {
        return NextResponse.json(
          { error: 'No lap data found for specified car' },
          { status: 400 }
        );
      }

      const carLaps = lapsByCarAndSession[carKey];
      const importData: BulkLapImportDTO = {
        session_id: sessionId,
        car_id: carId,
        laps: carLaps.map((lap: any) => ({
          lap_number: lap.lap_number,
          fuel_level_liters: lap.fuel_level,
          lap_time_seconds: lap.lap_time,
          speed_kmh: lap.speed,
          tire_set_id: undefined, // Will be assigned separately
        })),
      };

      const result = await bulkImportLaps(importData);

      // Log import
      await supabase.from('xml_imports').insert([
        {
          session_id: sessionId,
          file_name: file.name,
          total_laps_imported: result.success,
          import_status: result.failed === 0 ? 'success' : 'error',
          error_message: result.errors.length > 0 ? result.errors.join('; ') : null,
        },
      ]);

      return NextResponse.json(
        {
          success: true,
          imported: result.success,
          failed: result.failed,
          errors: result.errors,
          fileName: file.name,
        },
        { status: 201 }
      );
    }

    // Import all cars' laps
    let totalImported = 0;
    let totalFailed = 0;
    const allErrors: string[] = [];

    for (const [carNumber, laps] of Object.entries(lapsByCarAndSession)) {
      // Find car by number in the session's race
      const { data: cars } = await supabase
        .from('cars')
        .select('id')
        .eq('car_number', parseInt(carNumber))
        .limit(1);

      if (!cars || cars.length === 0) {
        allErrors.push(`Car ${carNumber} not found in database`);
        continue;
      }

      const carId = cars[0].id;
      const importData: BulkLapImportDTO = {
        session_id: sessionId,
        car_id: carId,
        laps: (laps as any[]).map(lap => ({
          lap_number: lap.lap_number,
          fuel_level_liters: lap.fuel_level,
          lap_time_seconds: lap.lap_time,
          speed_kmh: lap.speed,
          tire_set_id: undefined,
        })),
      };

      const result = await bulkImportLaps(importData);
      totalImported += result.success;
      totalFailed += result.failed;
      allErrors.push(...result.errors);
    }

    // Log import
    await supabase.from('xml_imports').insert([
      {
        session_id: sessionId,
        file_name: file.name,
        total_laps_imported: totalImported,
        import_status: totalFailed === 0 ? 'success' : 'error',
        error_message: allErrors.length > 0 ? allErrors.slice(0, 5).join('; ') : null,
      },
    ]);

    return NextResponse.json(
      {
        success: true,
        imported: totalImported,
        failed: totalFailed,
        errors: allErrors,
        fileName: file.name,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to process XML import' },
      { status: 500 }
    );
  }
}

// GET import history
export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');

    let query = supabase.from('xml_imports').select('*');

    if (sessionId) {
      query = query.eq('session_id', sessionId);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) throw error;

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch import history' },
      { status: 500 }
    );
  }
}
