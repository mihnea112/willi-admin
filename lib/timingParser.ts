import { parseStringPromise } from 'xml2js'

export interface SectorTime {
  station: string
  time: string
  lap: number
  velocity?: string
  timestamp: string
}

export interface CarTiming {
  number: string
  driver: string
  team: string
  position: number
  lapTime: string
  gap: string
  lastLap: string
  speed?: string
  status: string
  sectors?: SectorTime[]
}

export interface RaceControlData {
  flag: string
  message: string
  timestamp: string
}

// Convert milliseconds to readable time format
function msToTime(ms: number): string {
  if (!ms || ms === 0) return '-'
  const totalSeconds = Math.floor(ms / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  const milliseconds = ms % 1000
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`
}

export async function parseTimingXML(xmlContent: string, fileModifiedTime?: string) {
  if (fileModifiedTime) {
    console.log(`\n=== Processing file modified at: ${fileModifiedTime} ===`)
  }
  try {
    const parsed = await parseStringPromise(xmlContent)

    // Extract timing data (structure depends on Swiss Timing XML format)
    const cars: CarTiming[] = []
    const raceControl: RaceControlData[] = []

    // Handle EVENT_LIST_TOTAL format (PASS-based records)
    if (parsed.FILE?.PASS) {
      const passList = Array.isArray(parsed.FILE.PASS) ? parsed.FILE.PASS : [parsed.FILE.PASS]

      // Get all unique car numbers
      const allCarNumbers = new Set(passList.map((p: any) => String(p.BB?.[0])))
      console.log(`All cars in file: ${Array.from(allCarNumbers).join(', ')}`)

      // Extract data for car 310 only
      const car310Passes = passList.filter((pass: any) => String(pass.BB?.[0]) === '310')

      console.log(`Looking for car 310... Found ${car310Passes.length} passes`)

      if (car310Passes.length > 0) {
        // Group passes by lap number, but only collect I1, I2, I3, F
        const lapSectorMap = new Map<number, { [key: string]: { time: number; velocity: string; timestamp: string } }>()

        car310Passes.forEach((pass: any, idx: number) => {
          const lapNumber = parseInt(pass.LP?.[0] || '0')
          const station = String(pass.ST?.[0] || '')
          const sectorTime = parseInt(pass.IT?.[0] || '0')
          const velocity = pass.VE?.[0] || ''
          const timestamp = pass.DT?.[0] || ''

          // Log all passes
          console.log(`Pass ${idx}: LP=${lapNumber}, ST=${station}, IT=${sectorTime}, VE=${velocity}, DT=${timestamp}`)

          // Skip pit events (LP=0)
          if (lapNumber === 0) {
            console.log(`  → Skipped: LP=0 is a pit event, not a lap`)
            return
          }

          // Skip non-sector stations (PI, PO, S2, etc)
          if (['PI', 'PO', 'S2'].includes(station)) {
            console.log(`  → Skipped: ${station} is not a sector`)
            return
          }

          // Only collect actual sector times: I1, I2, I3, F
          if (['I1', 'I2', 'I3', 'F'].includes(station)) {
            console.log(`  → Collected: Lap ${lapNumber}, ${station}=${sectorTime}ms`)

            if (!lapSectorMap.has(lapNumber)) {
              lapSectorMap.set(lapNumber, {})
            }

            // Always take the last occurrence (most recent update)
            lapSectorMap.get(lapNumber)![station] = {
              time: sectorTime,
              velocity,
              timestamp,
            }
          }
        })

        // Convert map to sector times
        const lapDataMap = new Map<number, SectorTime[]>()

        lapSectorMap.forEach((sectorData, lapNumber) => {
          const sectors: SectorTime[] = []
          const s1Time = sectorData['I1']?.time || 0
          const s2Time = sectorData['I2']?.time || 0
          const s3Time = sectorData['I3']?.time || sectorData['F']?.time || 0

          // Add S1
          if (s1Time > 0) {
            sectors.push({
              station: 'S1',
              time: msToTime(s1Time),
              lap: lapNumber,
              velocity: sectorData['I1']?.velocity ? `${sectorData['I1'].velocity} km/h` : '',
              timestamp: sectorData['I1']?.timestamp || '',
            })
          }

          // Add S2
          if (s2Time > 0) {
            sectors.push({
              station: 'S2',
              time: msToTime(s2Time),
              lap: lapNumber,
              velocity: sectorData['I2']?.velocity ? `${sectorData['I2'].velocity} km/h` : '',
              timestamp: sectorData['I2']?.timestamp || '',
            })
          }

          // Add S3 (from I3 or F)
          if (s3Time > 0) {
            sectors.push({
              station: 'S3',
              time: msToTime(s3Time),
              lap: lapNumber,
              velocity: sectorData['I3']?.velocity || sectorData['F']?.velocity ? `${sectorData['I3']?.velocity || sectorData['F']?.velocity} km/h` : '',
              timestamp: sectorData['I3']?.timestamp || sectorData['F']?.timestamp || '',
            })
          }

          // Add total lap time (S1 + S2 + S3)
          const totalLapTime = s1Time + s2Time + s3Time
          if (totalLapTime > 0) {
            sectors.push({
              station: 'LAP',
              time: msToTime(totalLapTime),
              lap: lapNumber,
              velocity: '',
              timestamp: '',
            })
          }

          lapDataMap.set(lapNumber, sectors)
        })

        // Sort by lap number
        const sortedLaps = Array.from(lapDataMap.keys()).sort((a, b) => a - b)
        const latestLap = sortedLaps[sortedLaps.length - 1] || 0
        const sectors = lapDataMap.get(latestLap) || []

        cars.push({
          number: '310',
          driver: 'Driver',
          team: '',
          position: 1,
          lapTime: `-`,
          gap: `${sortedLaps.length} laps`,
          lastLap: `Lap ${latestLap}`,
          speed: '',
          status: 'Active',
          sectors: sectors,
        })

        console.log(`Parsed EVENT_LIST_TOTAL: Found car 310 with ${sortedLaps.length} laps (deduped I1, I2, I3)`)
        return { cars, raceControl }
      } else {
        console.log(`Car 310 not found in timing data`)
      }

      return { cars: [], raceControl }
    }

    // Handle MESSAGE (race control) format
    if (parsed.FILE?.MSGE) {
      const msgList = Array.isArray(parsed.FILE.MSGE) ? parsed.FILE.MSGE : [parsed.FILE.MSGE]

      msgList.forEach((msg: any) => {
        raceControl.push({
          flag: msg.TYP?.[0] || 'Message',
          message: msg.TXT?.[0] || '',
          timestamp: msg.DT?.[0] || '',
        })
      })
    }

    // Handle traditional Timing/Car format
    if (parsed.Timing?.Car) {
      const carList = Array.isArray(parsed.Timing.Car) ? parsed.Timing.Car : [parsed.Timing.Car]

      carList.forEach((car: any) => {
        cars.push({
          number: car.$.Number || '',
          driver: car.Driver?.[0]?._ || car.Driver?.[0] || '',
          team: car.Team?.[0]?._ || car.Team?.[0] || '',
          position: parseInt(car.$.Position || '0'),
          lapTime: car.LapTime?.[0]?._ || car.LapTime?.[0] || '',
          gap: car.Gap?.[0]?._ || car.Gap?.[0] || '',
          lastLap: car.LastLap?.[0]?._ || car.LastLap?.[0] || '',
          speed: car.Speed?.[0]?._ || car.Speed?.[0] || '',
          status: car.$.Status || 'Running',
        })
      })
    }

    // Handle RES format (Result list)
    if (parsed.FILE?.RES) {
      const resList = Array.isArray(parsed.FILE.RES) ? parsed.FILE.RES : [parsed.FILE.RES]

      resList.forEach((res: any) => {
        const lapTime = parseInt(res.BestTime?.[0] || '0')
        cars.push({
          number: String(res.Bib?.[0] || ''),
          driver: res.DR?.[0] || '',
          team: '',
          position: parseInt(res.Pos?.[0] || '0'),
          lapTime: lapTime > 0 ? msToTime(lapTime) : '-',
          gap: res.Gap?.[0] || '',
          lastLap: res.LastLap?.[0] || '-',
          speed: res.VE?.[0] ? `${res.VE?.[0]} km/h` : '',
          status: 'Finished',
        })
      })
    }

    console.log(`Parsed XML: Found ${cars.length} cars, ${raceControl.length} messages`)
    return { cars, raceControl }
  } catch (error) {
    console.error('XML parsing error:', error)
    throw error
  }
}

// Filter for Willi Motorsport cars (#310, #127)
export function filterWilliCars(cars: CarTiming[]) {
  const williNumbers = ['310', '127']
  return cars.filter(car => williNumbers.includes(car.number))
}
