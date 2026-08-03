import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('[DB] ❌ Missing Supabase credentials:');
  console.error('[DB] ❌ NEXT_PUBLIC_SUPABASE_URL:', supabaseUrl ? '✓ set' : '✗ MISSING');
  console.error('[DB] ❌ SUPABASE_SERVICE_ROLE_KEY:', supabaseKey ? '✓ set' : '✗ MISSING');
}

const supabase = createClient(
  supabaseUrl || '',
  supabaseKey || ''
);

// Convert time string (M:SS.mmm format) to total seconds
function parseTimeToSeconds(timeStr: string): number {
  if (!timeStr || timeStr === '-') return 0;

  try {
    // Format: "M:SS.mmm" or "MM:SS.mmm"
    const parts = timeStr.split(':');
    const minutes = parseInt(parts[0]) || 0;
    const secondsParts = parts[1]?.split('.') || [];
    const seconds = parseInt(secondsParts[0]) || 0;
    const milliseconds = parseInt(secondsParts[1]) || 0;

    // Convert to total seconds with decimal precision
    return minutes * 60 + seconds + (milliseconds / 1000);
  } catch (e) {
    console.warn(`[DB] ⚠️  Could not parse time string: "${timeStr}"`);
    return 0;
  }
}

// Parse speed string (can be "183.396", "183.396 km/h", or empty)
function parseSpeed(speedStr: string | undefined): number | null {
  if (!speedStr || speedStr === '' || speedStr === '-') return null;

  try {
    // Extract just the numeric part, removing " km/h" suffix if present
    const numericPart = speedStr.toString().split(' ')[0];
    const speed = parseFloat(numericPart);
    return isNaN(speed) ? null : speed;
  } catch (e) {
    console.warn(`[DB] ⚠️  Could not parse speed string: "${speedStr}"`);
    return null;
  }
}

export async function saveLapTimesFromParsedData(
  sessionId: string,
  carNumber: string,
  carTiming: any, // CarTiming object with sectors array
  sessionType: string,
  fileName: string
) {
  try {
    if (!carTiming.sectors || carTiming.sectors.length === 0) {
      console.log(`[DB] ⚠️  No sector data for car #${carNumber}`);
      return { success: false, count: 0 };
    }

    // Group sectors by lap number
    // S1, S2, S3 = sector times (seconds)
    // I1, I2, I3 = speed measurements at those checkpoints (km/h)
    const lapMap = new Map<number, any>();

    for (const sector of carTiming.sectors) {
      const lapNum = sector.lap;
      if (!lapMap.has(lapNum)) {
        lapMap.set(lapNum, {
          lap_number: lapNum,
          s1_seconds: null,      // Sector 1 time
          s2_seconds: null,      // Sector 2 time
          s3_seconds: null,      // Sector 3 time
          i1_seconds: null,      // Speed trap at S1 checkpoint
          i2_seconds: null,      // Speed trap at S2 checkpoint
          i3_seconds: null,      // Speed trap at S3 checkpoint
          f_seconds: null,       // Final lap time component
          i1_speed_kmh: null,    // Speed (velocity) at I1
          i2_speed_kmh: null,    // Speed (velocity) at I2
          i3_speed_kmh: null,    // Speed (velocity) at I3
        });
      }

      const lap = lapMap.get(lapNum)!;
      const timeSeconds = timeStringToSeconds(sector.time);
      const speedKmh = parseSpeed(sector.velocity);

      // Map station to data
      // S1/S2/S3 = sector times (seconds)
      // I1/I2/I3 = speed trap measurements (km/h velocity)
      switch (sector.station) {
        case 'S1':
          lap.s1_seconds = timeSeconds;
          lap.i1_seconds = speedKmh;  // Save speed in i1_seconds field
          break;
        case 'S2':
          lap.s2_seconds = timeSeconds;
          lap.i2_seconds = speedKmh;  // Save speed in i2_seconds field
          break;
        case 'S3':
          lap.s3_seconds = timeSeconds;
          lap.i3_seconds = speedKmh;  // Save speed in i3_seconds field
          break;
        case 'F': // Final = S3
          lap.f_seconds = timeSeconds;
          lap.s3_seconds = timeSeconds;
          lap.i3_seconds = speedKmh;  // Save speed in i3_seconds field
          break;
      }
    }

    // Build final records with all data
    const lapRecords = Array.from(lapMap.values()).map(lap => {
      const totalSeconds = (lap.s1_seconds || 0) + (lap.s2_seconds || 0) + (lap.s3_seconds || 0);
      const formattedTime = totalSeconds > 0
        ? `${Math.floor(totalSeconds / 60)}:${(totalSeconds % 60).toFixed(3)}`
        : '-';

      const displayS1 = lap.s1_seconds ? `${lap.s1_seconds.toFixed(3)}s @ ${lap.i1_speed_kmh || '-'} km/h` : '-';
      const displayS2 = lap.s2_seconds ? `${lap.s2_seconds.toFixed(3)}s @ ${lap.i2_speed_kmh || '-'} km/h` : '-';
      const displayS3 = lap.s3_seconds ? `${lap.s3_seconds.toFixed(3)}s @ ${lap.i3_speed_kmh || '-'} km/h` : '-';

      console.log(`[DB] 📊 Lap ${lap.lap_number}: ${formattedTime} | S1:${displayS1} | S2:${displayS2} | S3:${displayS3}`);

      return {
        session_id: sessionId,
        car_number: carNumber,
        lap_number: lap.lap_number,
        lap_time_seconds: totalSeconds > 0 ? totalSeconds : null,
        s1_seconds: lap.s1_seconds,
        s2_seconds: lap.s2_seconds,
        s3_seconds: lap.s3_seconds,
        i1_seconds: lap.i1_seconds,  // Speed at I1 checkpoint
        i2_seconds: lap.i2_seconds,  // Speed at I2 checkpoint
        i3_seconds: lap.i3_seconds,  // Speed at I3 checkpoint
        f_seconds: lap.f_seconds,
        speed_kmh: lap.i1_seconds || lap.i2_seconds || lap.i3_seconds,
        file_name: fileName,
        session_type: sessionType,
      };
    });

    console.log(`[DB] 💾 Upserting ${lapRecords.length} laps with sector times and speeds for car #${carNumber}`);

    const { error } = await supabase
      .from('lap_times')
      .upsert(lapRecords, { onConflict: 'session_id,car_number,lap_number' });

    if (error) {
      console.error(`[DB] ❌ Upsert error:`, error);
      throw error;
    }

    // Log each lap's upsert action (create new row OR update existing)
    for (const lap of lapRecords) {
      const hasS1 = lap.s1_seconds !== null;
      const hasS2 = lap.s2_seconds !== null;
      const hasS3 = lap.s3_seconds !== null;
      const sectors = [hasS1 ? 'S1' : '', hasS2 ? 'S2' : '', hasS3 ? 'S3' : '']
        .filter(Boolean)
        .join('+');

      console.log(`[DB] 🔄 Lap ${lap.lap_number}: ${sectors || 'partial'} → row created/updated`);
    }

    console.log(`[DB] ✅ Successfully upserted ${lapRecords.length} lap times for car #${carNumber}`);
    return { success: true, count: lapRecords.length };
  } catch (error) {
    console.error('[DB] ❌ Failed to save LA Times data:', error);
    throw error;
  }
}

// Keep old function for backward compatibility
export async function saveLapTimes(sessionId: string, carNumber: string, laps: any[], sessionType: string, fileName: string) {
  try {
    console.log(`[DB] 💾 Saving lap times: car #${carNumber}, session=${sessionId}, file=${fileName}, type=${sessionType}, lapCount=${laps.length}`);

    const lapRecords = laps.map(lap => {
      // Calculate total from sector times (ms to seconds conversion)
      const i1Time = (lap.i1_seconds || 0) * 1000; // Convert to ms
      const i2Time = (lap.i2_seconds || 0) * 1000;
      const i3Time = (lap.i3_seconds || 0) * 1000;
      const fTime = (lap.f_seconds || 0) * 1000;

      // F is the final sector (S3)
      const s3Time = fTime > 0 ? fTime : i3Time;
      const totalMs = i1Time + i2Time + s3Time;
      const totalSeconds = totalMs / 1000;

      // Format log output
      const formattedLapTime = totalSeconds > 0
        ? `${Math.floor(totalSeconds / 60)}:${(totalSeconds % 60).toFixed(3)}`
        : '-';

      console.log(`[DB] 📊 Lap ${lap.number}: ${formattedLapTime} (S1:${(i1Time/1000).toFixed(3)}s S2:${(i2Time/1000).toFixed(3)}s S3:${(s3Time/1000).toFixed(3)}s)`);

      return {
        session_id: sessionId,
        car_number: carNumber,
        lap_number: lap.number,
        lap_time_seconds: totalSeconds > 0 ? totalSeconds : parseTimeToSeconds(lap.time),
        s1_seconds: lap.i1_seconds || null,
        s2_seconds: lap.i2_seconds || null,
        s3_seconds: lap.f_seconds || lap.i3_seconds || null,
        i1_seconds: lap.i1_seconds || null,
        i2_seconds: lap.i2_seconds || null,
        i3_seconds: lap.i3_seconds || null,
        f_seconds: lap.f_seconds || null,
        speed_kmh: parseSpeed(lap.speed),
        file_name: fileName,
        session_type: sessionType,
      };
    });

    console.log(`[DB] 📝 Summary: ${lapRecords.length} laps ready to save`);

    // Use upsert to avoid duplicates - one record per lap, updates when more sectors found
    const { error } = await supabase
      .from('lap_times')
      .upsert(lapRecords, { onConflict: 'session_id,car_number,lap_number' });

    if (error) {
      console.error(`[DB] ❌ Upsert error:`, error);
      throw error;
    }

    console.log(`[DB] ✅ Successfully saved ${lapRecords.length} lap times for car #${carNumber}`);
    return { success: true, count: lapRecords.length };
  } catch (error) {
    console.error('[DB] ❌ Failed to save lap times:', error);
    throw error;
  }
}

function timeStringToSeconds(timeStr: string): number {
  if (!timeStr || timeStr === '-') return 0;
  try {
    const parts = timeStr.split(':');
    const minutes = parseInt(parts[0]) || 0;
    const secondsParts = parts[1]?.split('.') || [];
    const seconds = parseInt(secondsParts[0]) || 0;
    const milliseconds = parseInt(secondsParts[1]) || 0;
    return minutes * 60 + seconds + milliseconds / 1000;
  } catch (e) {
    console.warn(`[DB] ⚠️  Could not parse time: "${timeStr}"`);
    return 0;
  }
}

export async function getImportedFile(sessionPath: string, sessionType: string) {
  try {
    console.log(`[DB] 🔍 Getting last imported file: path=${sessionPath}, type=${sessionType}`);

    const { data, error } = await supabase
      .from('session_imports')
      .select('file_name, imported_at')
      .eq('session_path', sessionPath)
      .eq('session_type', sessionType)
      .order('imported_at', { ascending: false })
      .limit(1)
      .single();

    if (error && error.code !== 'PGRST116') {
      console.error(`[DB] ❌ Error getting imported file:`, error);
      throw error;
    }

    if (data) {
      console.log(`[DB] ✅ Found last import: ${data.file_name} (${data.imported_at})`);
    } else {
      console.log(`[DB] ℹ️  No previous imports found for this session`);
    }
    return data || null;
  } catch (error) {
    console.error('[DB] ❌ Failed to get imported file:', error);
    return null;
  }
}

export async function saveSessionImport(sessionPath: string, sessionType: string, fileName: string, carNumber: string, lapCount: number) {
  try {
    console.log(`[DB] 📌 Tracking import: path=${sessionPath}, type=${sessionType}, file=${fileName}, car=#${carNumber}, laps=${lapCount}`);

    const { error } = await supabase
      .from('session_imports')
      .upsert({
        session_path: sessionPath,
        session_type: sessionType,
        file_name: fileName,
        car_number: carNumber,
        lap_count: lapCount,
      }, { onConflict: 'session_path,session_type,file_name,car_number' });

    if (error) {
      console.error(`[DB] ❌ Import tracking error:`, error);
      throw error;
    }

    console.log(`[DB] ✅ Successfully tracked import for car #${carNumber}`);
    return { success: true };
  } catch (error) {
    console.error('[DB] ❌ Failed to save session import:', error);
    throw error;
  }
}

export async function getCachedLapTimes(sessionPath: string, sessionType: string, carNumber: string) {
  try {
    console.log(`[DB] 📦 Retrieving cached laps: car=#${carNumber}, session=${sessionPath}, type=${sessionType}`);

    const { data, error } = await supabase
      .from('lap_times')
      .select('*')
      .eq('session_id', sessionPath)
      .eq('session_type', sessionType)
      .eq('car_number', carNumber)
      .order('lap_number', { ascending: true });

    if (error) {
      console.error(`[DB] ❌ Error retrieving cached laps:`, error);
      throw error;
    }

    const count = data?.length || 0;
    if (count > 0) {
      console.log(`[DB] ✅ Found ${count} cached laps for car #${carNumber}`);
      console.log(`[DB] 📊 First lap: ${data![0].lap_number}, Last lap: ${data![count - 1].lap_number}`);
    } else {
      console.log(`[DB] ℹ️  No cached laps found for car #${carNumber} in this session`);
    }
    return data || [];
  } catch (error) {
    console.error('[DB] ❌ Failed to get cached lap times:', error);
    return [];
  }
}

export async function saveLATimesData(
  sessionId: string,
  carNumber: string,
  laps: Array<{
    lapNumber: number;
    s1Seconds?: number;
    s2Seconds?: number;
    s3Seconds?: number;
    totalLapSeconds?: number;
    s1Speed?: string;
    s2Speed?: string;
    s3Speed?: string;
    s1Timestamp?: string;
    s2Timestamp?: string;
    s3Timestamp?: string;
  }>,
  fileName?: string
) {
  try {
    console.log(`[DB] 💾 Saving LA Times data: car #${carNumber}, session=${sessionId}, lapCount=${laps.length}`);

    const lapRecords = laps.map(lap => ({
      session_id: sessionId,
      car_number: carNumber,
      lap_number: lap.lapNumber,
      s1_seconds: lap.s1Seconds || null,
      s2_seconds: lap.s2Seconds || null,
      s3_seconds: lap.s3Seconds || null,
      total_lap_seconds: lap.totalLapSeconds || null,
      s1_speed_kmh: parseSpeed(lap.s1Speed),
      s2_speed_kmh: parseSpeed(lap.s2Speed),
      s3_speed_kmh: parseSpeed(lap.s3Speed),
      s1_timestamp: lap.s1Timestamp || null,
      s2_timestamp: lap.s2Timestamp || null,
      s3_timestamp: lap.s3Timestamp || null,
      import_file_name: fileName || 'unknown',
    }));

    console.log(`[DB] 📝 LA Times records to upsert:`, lapRecords.slice(0, 2));

    // Upsert to update existing laps or insert new ones
    const { error } = await supabase
      .from('lap_times')
      .upsert(lapRecords, { onConflict: 'session_id,car_number,lap_number' });

    if (error) {
      console.error(`[DB] ❌ LA Times upsert error:`, error);
      throw error;
    }

    console.log(`[DB] ✅ Successfully saved ${lapRecords.length} LA Times laps for car #${carNumber}`);
    return { success: true, count: lapRecords.length };
  } catch (error) {
    console.error('[DB] ❌ Failed to save LA Times data:', error);
    throw error;
  }
}

export async function getLATimesLaps(sessionId: string, carNumber: string) {
  try {
    console.log(`[DB] 🔍 Retrieving LA Times laps: car #${carNumber}, session=${sessionId}`);

    const { data, error } = await supabase
      .from('lap_times')
      .select('*')
      .eq('session_id', sessionId)
      .eq('car_number', carNumber)
      .order('lap_number', { ascending: true });

    if (error) {
      console.error(`[DB] ❌ Error retrieving LA Times laps:`, error);
      throw error;
    }

    const count = data?.length || 0;
    if (count > 0) {
      console.log(`[DB] ✅ Found ${count} LA Times laps for car #${carNumber}`);
    } else {
      console.log(`[DB] ℹ️  No LA Times laps found for car #${carNumber} in this session`);
    }
    return data || [];
  } catch (error) {
    console.error('[DB] ❌ Failed to get LA Times laps:', error);
    return [];
  }
}

export async function getLATimesLap(sessionId: string, carNumber: string, lapNumber: number) {
  try {
    console.log(`[DB] 🔍 Retrieving LA Times lap: car #${carNumber}, session=${sessionId}, lap=${lapNumber}`);

    const { data, error } = await supabase
      .from('lap_times')
      .select('*')
      .eq('session_id', sessionId)
      .eq('car_number', carNumber)
      .eq('lap_number', lapNumber)
      .single();

    if (error && error.code !== 'PGRST116') {
      console.error(`[DB] ❌ Error retrieving LA Times lap:`, error);
      throw error;
    }

    if (data) {
      console.log(`[DB] ✅ Found LA Times lap #${lapNumber}`);
    } else {
      console.log(`[DB] ℹ️  LA Times lap #${lapNumber} not found`);
    }
    return data || null;
  } catch (error) {
    console.error('[DB] ❌ Failed to get LA Times lap:', error);
    return null;
  }
}
