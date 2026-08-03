import { parseTimingXML } from './timingParser';
import { saveLATimesData, getLATimesLaps } from './db';

interface ParsedLapData {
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
}

export async function importLATimesXML(
  xmlContent: string,
  sessionId: string,
  carNumber: string = '310',
  fileName?: string
) {
  try {
    console.log(`[LA Times Import] 📥 Starting import for car #${carNumber}`);

    // Parse the XML using timingParser
    const { cars } = await parseTimingXML(xmlContent);

    // Find the car we're interested in
    const targetCar = cars.find(car => car.number === carNumber);
    if (!targetCar || !targetCar.sectors) {
      console.log(`[LA Times Import] ⚠️  No sector data found for car #${carNumber}`);
      return { success: false, lapsProcessed: 0 };
    }

    // Convert sector data to lap records
    // Group sectors by lap number
    const lapMap = new Map<number, ParsedLapData>();

    for (const sector of targetCar.sectors) {
      if (!lapMap.has(sector.lap)) {
        lapMap.set(sector.lap, { lapNumber: sector.lap });
      }

      const lap = lapMap.get(sector.lap)!;
      const timeInSeconds = timeStringToSeconds(sector.time);
      const speed = parseSpeedString(sector.velocity);

      // Assign data based on station
      switch (sector.station) {
        case 'S1':
          lap.s1Seconds = timeInSeconds;
          lap.s1Speed = sector.velocity;
          lap.s1Timestamp = sector.timestamp;
          break;
        case 'S2':
          lap.s2Seconds = timeInSeconds;
          lap.s2Speed = sector.velocity;
          lap.s2Timestamp = sector.timestamp;
          break;
        case 'S3':
          lap.s3Seconds = timeInSeconds;
          lap.s3Speed = sector.velocity;
          lap.s3Timestamp = sector.timestamp;
          break;
        case 'LAP':
          lap.totalLapSeconds = timeInSeconds;
          break;
      }
    }

    // Convert map to array
    const lapsToSave = Array.from(lapMap.values());

    // Save to database
    const result = await saveLATimesData(sessionId, carNumber, lapsToSave, fileName);

    console.log(`[LA Times Import] ✅ Import complete: ${result.count} laps saved`);
    return { success: true, lapsProcessed: result.count };
  } catch (error) {
    console.error('[LA Times Import] ❌ Import failed:', error);
    return { success: false, lapsProcessed: 0, error: error instanceof Error ? error.message : 'Unknown error' };
  }
}

// Convert time string like "1:23.456" to seconds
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
    console.warn(`[LA Times] ⚠️  Could not parse time: "${timeStr}"`);
    return 0;
  }
}

// Parse speed string like "183.396 km/h" to number
function parseSpeedString(speedStr?: string): string | undefined {
  if (!speedStr || speedStr === '' || speedStr === '-') return undefined;
  return speedStr;
}

export { getLATimesLaps };
