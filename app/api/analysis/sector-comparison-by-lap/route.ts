import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

interface LapSectorData {
  car_number: string;
  s1_seconds?: number;
  s2_seconds?: number;
  s3_seconds?: number;
  s1_speed_kmh?: number;
  s2_speed_kmh?: number;
  s3_speed_kmh?: number;
}

interface LapComparison {
  lap_number: number;
  cars: LapSectorData[];
}

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const cars = request.nextUrl.searchParams.get('cars') || '310,1,3,8,44';

    if (!sessionId) {
      return NextResponse.json(
        { error: 'session_id is required' },
        { status: 400 }
      );
    }

    const carArray = cars.split(',').map(c => c.trim());

    // Fetch lap times for all cars
    const { data: allLaps, error } = await supabase
      .from('lap_times')
      .select('*')
      .eq('session_id', sessionId)
      .in('car_number', carArray)
      .order('lap_number', { ascending: true })
      .order('car_number', { ascending: true });

    if (error) throw error;

    // Group by lap number
    const lapMap = new Map<number, LapSectorData[]>();

    (allLaps || []).forEach(lap => {
      const lapNum = lap.lap_number;

      if (!lapMap.has(lapNum)) {
        lapMap.set(lapNum, []);
      }

      // S1 is already the interval time from PO to I1 (for outlaps) or I3 to I1 (for regular laps)
      const s1 = lap.s1_seconds || lap.pit_in_seconds || undefined;
      const s2 = lap.s2_seconds || undefined;
      // For S3: use s3_seconds if available, or fall back to pit_out_seconds for incomplete laps
      const s3 = lap.s3_seconds || lap.pit_out_seconds || undefined;

      lapMap.get(lapNum)!.push({
        car_number: lap.car_number,
        s1_seconds: s1,
        s2_seconds: s2,
        s3_seconds: s3,
        s1_speed_kmh: lap.s1_speed_kmh || undefined,
        s2_speed_kmh: lap.s2_speed_kmh || undefined,
        s3_speed_kmh: lap.s3_speed_kmh || undefined,
      });
    });

    // Convert to sorted array
    const comparisons: LapComparison[] = Array.from(lapMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lapNumber, carData]) => ({
        lap_number: lapNumber,
        cars: carData.sort((a, b) => {
          // Put car 310 first, then others in numeric order
          if (a.car_number === '310') return -1;
          if (b.car_number === '310') return 1;
          return parseInt(a.car_number) - parseInt(b.car_number);
        }),
      }));

    return NextResponse.json({
      session_id: sessionId,
      cars: carArray,
      lap_comparisons: comparisons,
    });
  } catch (error) {
    console.error('[sector-comparison-by-lap] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to compare sectors by lap' },
      { status: 500 }
    );
  }
}
