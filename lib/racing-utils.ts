import { supabase } from './supabase-client';
import {
  CreateLapDTO,
  CreateFuelLogDTO,
  BulkLapImportDTO,
  TireSet,
  Lap
} from '@/types/racing';

// Calculate tire mileage
export function calculateTireMileage(
  trackLengthKm: number,
  mountedLap: number,
  removedLap: number | null
): number {
  const lapsUsed = (removedLap || 0) - mountedLap;
  return trackLengthKm * Math.max(0, lapsUsed);
}

// Calculate fuel consumption
export function calculateFuelConsumption(
  estimatedConsumption: number,
  lapsCompleted: number
): number {
  return estimatedConsumption * lapsCompleted;
}

// Get current fuel level based on consumption and refueling
export async function getCurrentFuelLevel(
  carId: string,
  sessionId: string,
  lapNumber: number
): Promise<number> {
  // Get initial fuel
  const { data: initialFuel } = await supabase
    .from('car_fuel_initial')
    .select('initial_fuel_liters')
    .eq('car_id', carId)
    .eq('session_id', sessionId)
    .single();

  if (!initialFuel) return 0;

  let currentFuel = initialFuel.initial_fuel_liters;

  // Get all fuel logs up to current lap
  const { data: fuelLogs } = await supabase
    .from('fuel_log')
    .select('fuel_added_liters')
    .eq('car_id', carId)
    .eq('session_id', sessionId)
    .lte('lap_number', lapNumber)
    .order('lap_number');

  if (fuelLogs) {
    for (const log of fuelLogs) {
      currentFuel += log.fuel_added_liters;
    }
  }

  return currentFuel;
}

// Create lap with tire set assignment
export async function createLapWithTire(lapData: CreateLapDTO): Promise<string | null> {
  const { data, error } = await supabase
    .from('laps')
    .insert([lapData])
    .select('id')
    .single();

  if (error) {
    console.error('Error creating lap:', error);
    return null;
  }

  return data?.id || null;
}

// Bulk import laps from XML
export async function bulkImportLaps(
  importData: BulkLapImportDTO
): Promise<{ success: number; failed: number; errors: string[] }> {
  const errors: string[] = [];
  let successCount = 0;
  let failedCount = 0;

  for (const lap of importData.laps) {
    try {
      const lapDto: CreateLapDTO = {
        session_id: importData.session_id,
        car_id: importData.car_id,
        lap_number: lap.lap_number,
        tire_set_id: lap.tire_set_id,
        fuel_level_liters: lap.fuel_level_liters,
        lap_time_seconds: lap.lap_time_seconds,
        speed_kmh: lap.speed_kmh,
      };

      const { error } = await supabase
        .from('laps')
        .insert([lapDto]);

      if (error) {
        failedCount++;
        errors.push(`Lap ${lap.lap_number}: ${error.message}`);
      } else {
        successCount++;
      }
    } catch (err) {
      failedCount++;
      errors.push(`Lap ${lap.lap_number}: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }

  return { success: successCount, failed: failedCount, errors };
}

// Update tire mileage after lap
export async function updateTireMileage(
  tireSetId: string,
  trackLengthKm: number
): Promise<void> {
  // Get current tire info
  const { data: tire } = await supabase
    .from('tire_sets')
    .select('*')
    .eq('id', tireSetId)
    .single();

  if (!tire) return;

  const newMileage = (tire.total_mileage_km || 0) + trackLengthKm;
  const newLapsUsed = (tire.total_laps_used || 0) + 1;

  await supabase
    .from('tire_sets')
    .update({
      total_mileage_km: newMileage,
      total_laps_used: newLapsUsed,
    })
    .eq('id', tireSetId);
}

// Get tire set history for a car
export async function getTireHistory(carId: string) {
  const { data, error } = await supabase
    .from('tire_sets')
    .select('*')
    .eq('car_id', carId)
    .order('set_number');

  if (error) {
    console.error('Error fetching tire history:', error);
    return [];
  }

  return data || [];
}

// Get fuel consumption history for a car
export async function getFuelHistory(carId: string, sessionId: string) {
  const { data, error } = await supabase
    .from('fuel_log')
    .select('*')
    .eq('car_id', carId)
    .eq('session_id', sessionId)
    .order('lap_number');

  if (error) {
    console.error('Error fetching fuel history:', error);
    return [];
  }

  return data || [];
}

// Get all laps for a session and car with tire info
export async function getLapsWithTires(sessionId: string, carId: string) {
  const { data, error } = await supabase
    .from('laps')
    .select(`
      *,
      tire_sets:tire_set_id(*)
    `)
    .eq('session_id', sessionId)
    .eq('car_id', carId)
    .order('lap_number');

  if (error) {
    console.error('Error fetching laps:', error);
    return [];
  }

  return data || [];
}

// Calculate average lap time
export async function getAverageLapTime(sessionId: string, carId: string): Promise<number> {
  const { data, error } = await supabase
    .from('laps')
    .select('lap_time_seconds')
    .eq('session_id', sessionId)
    .eq('car_id', carId)
    .not('lap_time_seconds', 'is', null);

  if (error || !data) return 0;

  const times = data.map(l => l.lap_time_seconds).filter(Boolean);
  if (times.length === 0) return 0;

  return times.reduce((a, b) => a + b, 0) / times.length;
}

// Format lap time to readable format
export function formatLapTime(seconds: number): string {
  if (!seconds) return '--:--';
  const minutes = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(3);
  return `${minutes}:${secs}`;
}

// Calculate total distance covered
export async function getTotalDistance(sessionId: string, carId: string, trackLengthKm: number): Promise<number> {
  const { data, error } = await supabase
    .from('laps')
    .select('lap_number')
    .eq('session_id', sessionId)
    .eq('car_id', carId)
    .order('lap_number', { ascending: false })
    .limit(1)
    .single();

  if (error || !data) return 0;

  return data.lap_number * trackLengthKm;
}
