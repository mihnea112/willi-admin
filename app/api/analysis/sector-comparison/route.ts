import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

interface SectorData {
  lap_number: number;
  time_seconds: number;
  speed_kmh?: number;
  timestamp?: string;
}

interface CarSectorComparison {
  car_number: string;
  driver_name?: string;
  s1_laps: SectorData[];
  s2_laps: SectorData[];
  s3_laps: SectorData[];
  s1_stats: {
    best: number | null;
    worst: number | null;
    average: number | null;
    consistency: number | null; // Standard deviation
  };
  s2_stats: {
    best: number | null;
    worst: number | null;
    average: number | null;
    consistency: number | null;
  };
  s3_stats: {
    best: number | null;
    worst: number | null;
    average: number | null;
    consistency: number | null;
  };
}

function calculateStats(times: number[]) {
  if (times.length === 0) return { best: null, worst: null, average: null, consistency: null };

  const best = Math.min(...times);
  const worst = Math.max(...times);
  const average = times.reduce((a, b) => a + b, 0) / times.length;

  // Calculate standard deviation
  const variance = times.reduce((sum, time) => sum + Math.pow(time - average, 2), 0) / times.length;
  const consistency = Math.sqrt(variance);

  return { best, worst, average, consistency };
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
      .order('car_number', { ascending: true })
      .order('lap_number', { ascending: true });

    if (error) throw error;

    // Group by car and analyze sectors
    const comparisons: { [key: string]: CarSectorComparison } = {};

    for (const carNum of carArray) {
      const carLaps = (allLaps || []).filter(lap => lap.car_number === carNum);

      if (carLaps.length === 0) {
        comparisons[carNum] = {
          car_number: carNum,
          s1_laps: [],
          s2_laps: [],
          s3_laps: [],
          s1_stats: { best: null, worst: null, average: null, consistency: null },
          s2_stats: { best: null, worst: null, average: null, consistency: null },
          s3_stats: { best: null, worst: null, average: null, consistency: null },
        };
        continue;
      }

      // Collect sector data for each lap
      const s1_laps: SectorData[] = [];
      const s2_laps: SectorData[] = [];
      const s3_laps: SectorData[] = [];

      carLaps.forEach(lap => {
        // Sector 1: Use s1_seconds, fall back to pit_in_seconds
        if (lap.s1_seconds && lap.s1_seconds > 0) {
          s1_laps.push({
            lap_number: lap.lap_number,
            time_seconds: lap.s1_seconds,
            speed_kmh: lap.s1_speed_kmh,
            timestamp: lap.s1_timestamp,
          });
        } else if (lap.pit_in_seconds && lap.pit_in_seconds > 0) {
          s1_laps.push({
            lap_number: lap.lap_number,
            time_seconds: lap.pit_in_seconds,
            timestamp: lap.s1_timestamp,
          });
        }

        // Sector 2
        if (lap.s2_seconds && lap.s2_seconds > 0) {
          s2_laps.push({
            lap_number: lap.lap_number,
            time_seconds: lap.s2_seconds,
            speed_kmh: lap.s2_speed_kmh,
            timestamp: lap.s2_timestamp,
          });
        }

        // Sector 3: Use s3_seconds, fall back to pit_out_seconds
        if (lap.s3_seconds && lap.s3_seconds > 0) {
          s3_laps.push({
            lap_number: lap.lap_number,
            time_seconds: lap.s3_seconds,
            speed_kmh: lap.s3_speed_kmh,
            timestamp: lap.s3_timestamp,
          });
        } else if (lap.pit_out_seconds && lap.pit_out_seconds > 0) {
          s3_laps.push({
            lap_number: lap.lap_number,
            time_seconds: lap.pit_out_seconds,
            timestamp: lap.s3_timestamp,
          });
        }
      });

      // Calculate statistics
      const s1_times = s1_laps.map(d => d.time_seconds);
      const s2_times = s2_laps.map(d => d.time_seconds);
      const s3_times = s3_laps.map(d => d.time_seconds);

      comparisons[carNum] = {
        car_number: carNum,
        driver_name: carLaps[0]?.driver_name || undefined,
        s1_laps,
        s2_laps,
        s3_laps,
        s1_stats: calculateStats(s1_times),
        s2_stats: calculateStats(s2_times),
        s3_stats: calculateStats(s3_times),
      };
    }

    return NextResponse.json({
      session_id: sessionId,
      cars: carArray,
      sector_comparisons: comparisons,
    });
  } catch (error) {
    console.error('[sector-comparison] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to compare sectors' },
      { status: 500 }
    );
  }
}
