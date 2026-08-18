import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

interface LapData {
  car_number: string;
  lap_number: number;
  s1_seconds?: number;
  s2_seconds?: number;
  s3_seconds?: number;
  total_lap_seconds?: number;
  s1_speed_kmh?: number;
  s2_speed_kmh?: number;
  s3_speed_kmh?: number;
  driver_name?: string;
  tire_set_id?: string;
  pit_in_seconds?: number;
  pit_out_seconds?: number;
  is_full_lap?: boolean;
  is_complete?: boolean; // Whether all 3 sectors have data
}

interface ComparisonResult {
  car_number: string;
  fastest_lap: number | null;
  fastest_lap_time: number | null;
  average_lap_time: number | null;
  average_lap_count: number; // Laps used in average (excluding >10% slower)
  lap_count: number; // Full laps only
  gap_to_310: number | null;
  gap_s1_to_310: number | null;
  gap_s2_to_310: number | null;
  gap_s3_to_310: number | null;
  best_sector_1: number | null;
  best_sector_2: number | null;
  best_sector_3: number | null;
  best_speed: number | null;
  full_laps: LapData[]; // Complete laps with all sectors
  incomplete_laps: LapData[]; // Incomplete laps with missing sectors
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

    // Group by car and analyze
    const carData: { [key: string]: LapData[] } = {};
    const comparisons: { [key: string]: ComparisonResult } = {};

    // Group laps by car
    (allLaps || []).forEach(lap => {
      if (!carData[lap.car_number]) {
        carData[lap.car_number] = [];
      }
      carData[lap.car_number].push(lap);
    });

    // Calculate statistics for each car - ONLY using full laps
    const car310FullLaps = (carData['310'] || []).filter(lap => lap.is_full_lap === true);
    const car310FastestLap = car310FullLaps.reduce((min, lap) => {
      const lapTime = (lap.s1_seconds || 0) + (lap.s2_seconds || 0) + (lap.s3_seconds || 0);
      return lapTime > 0 && (!min || lapTime < min) ? lapTime : min;
    }, null as number | null);

    // Car 310 best sectors for per-sector gap
    const car310BestS1 = Math.min(...car310FullLaps.map(l => l.s1_seconds || Infinity).filter(v => v !== Infinity));
    const car310BestS2 = Math.min(...car310FullLaps.map(l => l.s2_seconds || Infinity).filter(v => v !== Infinity));
    const car310BestS3 = Math.min(...car310FullLaps.map(l => l.s3_seconds || Infinity).filter(v => v !== Infinity));

    // Analyze each car
    for (const carNum of carArray) {
      const allLapsForCar = carData[carNum] || [];

      // Filter to only full laps for comparison
      const fullLaps = allLapsForCar.filter(lap => lap.is_full_lap === true);

      // Separate full and incomplete laps early
      const incompleteLaps = allLapsForCar
        .filter(lap => lap.is_full_lap === false)
        .map(lap => {
          const hasS1 = !!(lap.s1_seconds || lap.pit_in_seconds);
          const hasS2 = !!lap.s2_seconds;
          const hasS3 = !!(lap.s3_seconds || lap.pit_out_seconds);
          const total = (lap.s1_seconds || lap.pit_in_seconds || 0) + (lap.s2_seconds || 0) + (lap.s3_seconds || lap.pit_out_seconds || 0);
          return {
            ...lap,
            total: total > 0 ? total : null,
            is_complete: false,
            missing_sectors: [!hasS1 ? 'S1' : null, !hasS2 ? 'S2' : null, !hasS3 ? 'S3' : null].filter(Boolean),
          };
        });

      if (fullLaps.length === 0) {
        comparisons[carNum] = {
          car_number: carNum,
          fastest_lap: null,
          fastest_lap_time: null,
          average_lap_time: null,
          average_lap_count: 0,
          lap_count: 0,
          gap_to_310: null,
          gap_s1_to_310: null,
          gap_s2_to_310: null,
          gap_s3_to_310: null,
          best_sector_1: null,
          best_sector_2: null,
          best_sector_3: null,
          best_speed: null,
          full_laps: [],
          incomplete_laps: incompleteLaps,
        };
        continue;
      }

      // Format full laps with pit times as fallback
      const fullLapsList = fullLaps
        .map(lap => {
          const s1 = lap.s1_seconds || lap.pit_in_seconds || 0;
          const s2 = lap.s2_seconds || 0;
          const s3 = lap.s3_seconds || lap.pit_out_seconds || 0;
          const total = s1 + s2 + s3;
          return {
            ...lap,
            total,
            is_complete: true,
            s1_seconds: s1 > 0 ? s1 : lap.s1_seconds,
            s2_seconds: s2 > 0 ? s2 : lap.s2_seconds,
            s3_seconds: s3 > 0 ? s3 : lap.s3_seconds,
          };
        })
        .filter(lap => lap.total > 0);

      const fastest = fullLapsList.reduce((min, lap) => (lap.total < min.total ? lap : min), fullLapsList[0]);
      const fastestLapNum = fastest?.lap_number || null;
      const fastestTime = fastest?.total || null;

      // Average: exclude laps >10% slower than fastest
      const threshold = fastestTime ? fastestTime * 1.10 : Infinity;
      const lapsForAvg = fullLapsList.filter(lap => lap.total <= threshold);
      const avgTime = lapsForAvg.length > 0
        ? lapsForAvg.reduce((sum, lap) => sum + lap.total, 0) / lapsForAvg.length
        : null;

      // Best sectors (only from full laps)
      const bestS1 = Math.min(...fullLaps.map(l => l.s1_seconds || l.pit_in_seconds || Infinity).filter(v => v !== Infinity));
      const bestS2 = Math.min(...fullLaps.map(l => l.s2_seconds || Infinity).filter(v => v !== Infinity));
      const bestS3 = Math.min(...fullLaps.map(l => l.s3_seconds || l.pit_out_seconds || Infinity).filter(v => v !== Infinity));
      const bestSpeed = Math.max(...fullLaps.map(l => Math.max(l.s1_speed_kmh || 0, l.s2_speed_kmh || 0, l.s3_speed_kmh || 0)));

      // Gap to car 310 (overall + per sector)
      const gapTo310 = fastestTime && car310FastestLap
        ? fastestTime - car310FastestLap
        : null;
      const gapS1 = (bestS1 !== Infinity && car310BestS1 !== Infinity) ? bestS1 - car310BestS1 : null;
      const gapS2 = (bestS2 !== Infinity && car310BestS2 !== Infinity) ? bestS2 - car310BestS2 : null;
      const gapS3 = (bestS3 !== Infinity && car310BestS3 !== Infinity) ? bestS3 - car310BestS3 : null;

      comparisons[carNum] = {
        car_number: carNum,
        fastest_lap: fastestLapNum,
        fastest_lap_time: fastestTime,
        average_lap_time: avgTime,
        average_lap_count: lapsForAvg.length,
        lap_count: fullLapsList.length,
        gap_to_310: gapTo310,
        gap_s1_to_310: gapS1,
        gap_s2_to_310: gapS2,
        gap_s3_to_310: gapS3,
        best_sector_1: bestS1 === Infinity ? null : bestS1,
        best_sector_2: bestS2 === Infinity ? null : bestS2,
        best_sector_3: bestS3 === Infinity ? null : bestS3,
        best_speed: bestSpeed || null,
        full_laps: fullLapsList,
        incomplete_laps: incompleteLaps,
      };
    }

    // Sort by fastest lap time
    const sorted = Object.values(comparisons).sort((a, b) => {
      if (!a.fastest_lap_time) return 1;
      if (!b.fastest_lap_time) return -1;
      return a.fastest_lap_time - b.fastest_lap_time;
    });

    return NextResponse.json({
      session_id: sessionId,
      car_310_fastest: car310FastestLap,
      comparison: comparisons,
      sorted,
    });
  } catch (error) {
    console.error('[lap-comparison] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to compare laps' },
      { status: 500 }
    );
  }
}
