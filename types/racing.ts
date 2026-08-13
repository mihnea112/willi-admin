// Racing Admin Types

export type TireCompound = 'slick' | 'wet';
export type TireCondition = 'new' | 'used' | 'worn';
export type SessionType = 'practice' | 'qualifying' | 'race' | 'warmup';
export type ImportStatus = 'pending' | 'success' | 'error';

export interface Race {
  id: string;
  name: string;
  event_date: string;
  location: string;
  director: string | null; // SFTP directory path
  track_length_km: number | null;
  estimated_fuel_consumption_per_lap: number | null;
  estimated_lap_time_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface Session {
  id: string;
  race_id: string;
  session_name: string;
  session_type: SessionType;
  track_length_km: number;
  estimated_fuel_consumption_per_lap: number;
  start_time: string | null;
  end_time: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  delay_minutes: number;
  created_at: string;
  updated_at: string;
}

export interface Car {
  id: string;
  car_number: number;
  driver_1_name: string;
  driver_2_name: string;
  created_at: string;
  updated_at: string;
}

export interface TireSet {
  id: string;
  car_id: string;
  set_number: number;
  compound: TireCompound;
  condition: TireCondition;
  mounted_lap: number | null;
  removed_lap: number | null;
  total_laps_used: number | null;
  total_mileage_km: number | null;
  created_at: string;
  updated_at: string;
}

export interface Lap {
  id: string;
  session_id: string;
  car_id: string;
  lap_number: number;
  tire_set_id: string | null;
  fuel_level_liters: number | null;
  lap_time_seconds: number | null;
  speed_kmh: number | null;
  created_at: string;
  updated_at: string;
}

export interface FuelLog {
  id: string;
  car_id: string;
  session_id: string;
  lap_number: number | null;
  fuel_added_liters: number;
  total_fuel_liters: number;
  timestamp_lap: number | null;
  created_at: string;
}

export interface CarFuelInitial {
  id: string;
  car_id: string;
  session_id: string;
  initial_fuel_liters: number;
  created_at: string;
  updated_at: string;
}

export interface TireUsage {
  id: string;
  tire_set_id: string;
  lap_id: string;
  lap_number: number;
  mileage_added_km: number | null;
  created_at: string;
}

export interface XmlImport {
  id: string;
  session_id: string;
  file_name: string;
  total_laps_imported: number;
  import_status: ImportStatus;
  error_message: string | null;
  created_at: string;
}

// DTO Types for API requests
export interface CreateRaceDTO {
  name: string;
  event_date: string;
  location: string;
  director?: string; // SFTP directory path
  track_length_km?: number;
}

export interface CreateSessionDTO {
  race_id: string;
  session_name: string;
  session_type: SessionType;
  track_length_km: number;
  estimated_fuel_consumption_per_lap: number;
}

export interface CreateCarDTO {
  car_number: number;
  driver_1_name: string;
  driver_2_name: string;
}

export interface CreateTireSetDTO {
  car_id: string;
  set_number: number;
  compound: TireCompound;
  condition?: TireCondition;
}

export interface CreateFuelInitialDTO {
  car_id: string;
  session_id: string;
  initial_fuel_liters: number;
}

export interface CreateFuelLogDTO {
  car_id: string;
  session_id: string;
  lap_number?: number;
  fuel_added_liters: number;
  total_fuel_liters: number;
  timestamp_lap?: number;
}

export interface CreateLapDTO {
  session_id: string;
  car_id: string;
  lap_number: number;
  tire_set_id?: string;
  fuel_level_liters?: number;
  lap_time_seconds?: number;
  speed_kmh?: number;
}

export interface BulkLapImportDTO {
  session_id: string;
  car_id: string;
  laps: Array<{
    lap_number: number;
    tire_set_id?: string;
    fuel_level_liters?: number;
    lap_time_seconds?: number;
    speed_kmh?: number;
  }>;
}
