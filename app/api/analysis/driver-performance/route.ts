import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');

    if (!sessionId) {
      return NextResponse.json(
        { error: 'session_id is required' },
        { status: 400 }
      );
    }

    // Get all laps for car 310 in this session
    const { data: laps, error } = await supabase
      .from('lap_times')
      .select('driver_name, lap_number, s1_seconds, s2_seconds, s3_seconds')
      .eq('session_id', sessionId)
      .eq('car_number', '310')
      .not('driver_name', 'is', null);

    if (error) {
      console.error('Supabase error:', error);
      throw error;
    }

    // Group laps by driver and calculate best sectors
    const driverMap = new Map<string, any>();

    laps?.forEach((lap: any) => {
      const driver = lap.driver_name || 'Unknown';

      if (!driverMap.has(driver)) {
        driverMap.set(driver, {
          driver_name: driver,
          best_s1: null,
          best_s1_lap: null,
          best_s2: null,
          best_s2_lap: null,
          best_s3: null,
          best_s3_lap: null,
          lap_count: 0,
        });
      }

      const driverData = driverMap.get(driver);
      driverData.lap_count += 1;

      // Update best S1
      if (lap.s1_seconds && (!driverData.best_s1 || lap.s1_seconds < driverData.best_s1)) {
        driverData.best_s1 = lap.s1_seconds;
        driverData.best_s1_lap = lap.lap_number;
      }

      // Update best S2
      if (lap.s2_seconds && (!driverData.best_s2 || lap.s2_seconds < driverData.best_s2)) {
        driverData.best_s2 = lap.s2_seconds;
        driverData.best_s2_lap = lap.lap_number;
      }

      // Update best S3
      if (lap.s3_seconds && (!driverData.best_s3 || lap.s3_seconds < driverData.best_s3)) {
        driverData.best_s3 = lap.s3_seconds;
        driverData.best_s3_lap = lap.lap_number;
      }
    });

    // Convert map to array and sort by theoretical best time
    const drivers = Array.from(driverMap.values()).sort((a, b) => {
      const aBest = (a.best_s1 || 0) + (a.best_s2 || 0) + (a.best_s3 || 0);
      const bBest = (b.best_s1 || 0) + (b.best_s2 || 0) + (b.best_s3 || 0);
      return aBest - bBest;
    });

    return NextResponse.json({
      session_id: sessionId,
      car_number: '310',
      drivers: drivers,
    });
  } catch (error) {
    console.error('Driver performance error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch driver performance' },
      { status: 500 }
    );
  }
}
