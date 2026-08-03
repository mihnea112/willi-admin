import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

interface FuelData {
  lap_number: number;
  fuel_in_car: number;
  fuel_consumed: number;
  fuel_added: number;
}

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const carNumber = request.nextUrl.searchParams.get('car_number');

    // Fetch starting fuel from database
    const { data: fuelInitial } = await supabase
      .from('car_fuel_initial')
      .select('initial_fuel_liters')
      .eq('session_id', sessionId)
      .eq('car_number', carNumber)
      .single();

    const startingFuel = fuelInitial?.initial_fuel_liters || 0;

    if (!sessionId || !carNumber) {
      return NextResponse.json(
        { error: 'session_id and car_number are required' },
        { status: 400 }
      );
    }

    // Get race info for fuel consumption
    const { data: sessionData } = await supabase
      .from('sessions')
      .select('race_id')
      .eq('id', sessionId)
      .single();

    if (!sessionData) {
      return NextResponse.json(
        { error: 'Session not found' },
        { status: 404 }
      );
    }

    // First check for car-specific fuel consumption for this session
    let fuelConsumption = null;
    let fuelSource = 'default';

    try {
      const { data: carSessionFuel, error: carFuelError } = await supabase
        .from('car_session_fuel_consumption')
        .select('fuel_consumption_per_lap')
        .eq('session_id', sessionId)
        .eq('car_number', carNumber)
        .single();

      if (!carFuelError && carSessionFuel?.fuel_consumption_per_lap) {
        fuelConsumption = carSessionFuel.fuel_consumption_per_lap;
        fuelSource = 'car-specific';
      }
    } catch (err) {
      console.log('[fuel-calculator] car_session_fuel_consumption table not available, using race default');
    }

    // If no car-specific consumption, fall back to race default
    if (fuelConsumption === null || fuelConsumption === undefined) {
      const { data: raceData } = await supabase
        .from('races')
        .select('estimated_fuel_consumption_per_lap')
        .eq('id', sessionData.race_id)
        .single();

      fuelConsumption = raceData?.estimated_fuel_consumption_per_lap || 0;
      fuelSource = 'race-default';
    }

    console.log('[fuel-calculator] Session ID:', sessionId);
    console.log('[fuel-calculator] Car:', carNumber);
    console.log('[fuel-calculator] Fuel consumption:', fuelConsumption, `(from ${fuelSource})`);
    console.log('[fuel-calculator] Starting fuel:', startingFuel);

    // Get all laps for this car in this session
    const { data: laps } = await supabase
      .from('lap_times')
      .select('lap_number')
      .eq('session_id', sessionId)
      .eq('car_number', carNumber)
      .order('lap_number', { ascending: true });

    // Get fuel logs for this car in this session
    const { data: fuelLogs } = await supabase
      .from('fuel_logs')
      .select('*')
      .eq('session_id', sessionId)
      .eq('car_number', carNumber)
      .order('lap_number', { ascending: true });

    // Calculate fuel at each lap
    const fuelData: FuelData[] = [];
    let currentFuel = startingFuel;
    const fuelLogMap = new Map(fuelLogs?.map(log => [log.lap_number, log]) || []);

    if (laps) {
      for (const lap of laps) {
        const lapNum = lap.lap_number;

        // Check if fuel was added at this lap
        const fuelLog = fuelLogMap.get(lapNum);
        const fuelAdded = fuelLog?.fuel_added_liters || 0;

        // Add fuel if it was added at this lap
        if (fuelAdded > 0) {
          currentFuel += fuelAdded;
        }

        // Consume fuel for this lap
        currentFuel -= fuelConsumption;

        fuelData.push({
          lap_number: lapNum,
          fuel_in_car: Math.max(0, currentFuel),
          fuel_consumed: fuelConsumption,
          fuel_added: fuelAdded,
        });
      }
    }

    return NextResponse.json({
      starting_fuel: startingFuel,
      fuel_consumption_per_lap: fuelConsumption,
      laps: fuelData,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to calculate fuel' },
      { status: 500 }
    );
  }
}
