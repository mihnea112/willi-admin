import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { listSFTPDirectory, getFileContent } from '@/lib/sftp';
import { parseStringPromise } from 'xml2js';
import JSZip from 'jszip';

function msToSeconds(ms: number): number {
  return Math.round((ms / 1000) * 1000) / 1000;
}

async function parseTimingFile(
  fileContent: Buffer,
  fileName: string,
  sessionId: string,
  dbCarNumbers?: Set<string>,
  carDriverMap?: Map<string, { driver_1: string | null; driver_2: string | null }>,
  myCarsOnly?: Set<string>,
  existingLapMap?: Map<string, any>
) {
  try {
    let xmlString: string;

    // Check if file is a ZIP
    if (fileName.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(fileContent);
      const xmlFiles = Object.keys(zip.files).filter(f => f.toLowerCase().endsWith('.xml'));

      if (xmlFiles.length === 0) {
        return { lapsAdded: 0, messagesAdded: 0, error: 'No XML file found in ZIP' };
      }

      const xmlFile = await zip.files[xmlFiles[0]].async('string');
      xmlString = xmlFile;
    } else {
      xmlString = fileContent.toString('utf-8');
    }

    const parsed = await parseStringPromise(xmlString);

    // Parse race control messages from <MSGE> tags
    const messagesToInsert: any[] = [];

    if (parsed.FILE?.MSGE) {
      const msgeList = Array.isArray(parsed.FILE.MSGE) ? parsed.FILE.MSGE : [parsed.FILE.MSGE];
      for (const msg of msgeList) {
        const timestamp = msg.DT?.[0] || null;
        const text = msg.ME?.[0] || '';
        const messageType = msg.MT?.[0] || null;
        // Only save messages that mention car 310
        const mentionsCar310 = text.includes('#310') || text.includes(' 310 ') || text.endsWith(' 310');
        if (text && mentionsCar310) {
          messagesToInsert.push({
            session_id: sessionId,
            timestamp,
            message: text,
            message_type: messageType,
            import_file_name: fileName,
          });
        }
      }
    }

    // Parse flag events from <FLAG> tags
    if (parsed.FILE?.FLAG) {
      const flagList = Array.isArray(parsed.FILE.FLAG) ? parsed.FILE.FLAG : [parsed.FILE.FLAG];
      for (const flag of flagList) {
        const timestamp = flag.DT?.[0] || null;
        const flagColor = flag.FL?.[0] || '';
        const flagLevel = flag.LV?.[0] || '';
        const flagIndex = flag.FI?.[0] || '';
        const text = `${flagColor} flag — ${flagLevel}${flagIndex ? ` ${flagIndex}` : ''}`;
        messagesToInsert.push({
          session_id: sessionId,
          timestamp,
          message: text,
          message_type: 'flag',
          import_file_name: fileName,
        });
      }
    }

    // Upsert race control messages
    if (messagesToInsert.length > 0) {
      const { error: msgError } = await supabase
        .from('race_control_messages')
        .upsert(messagesToInsert, { onConflict: 'session_id,timestamp,message' });
      if (msgError) console.error('Error saving race control messages:', msgError);
    }

    if (!parsed.FILE?.PASS) {
      return { lapsAdded: 0, messagesAdded: messagesToInsert.length, error: null };
    }

    const passList = Array.isArray(parsed.FILE.PASS) ? parsed.FILE.PASS : [parsed.FILE.PASS];

    // Get all unique car numbers from this file
    const fileCarNumbers = new Set(passList.map((p: any) => String(p.BB?.[0])));

    // Only process cars that exist in the database
    const carsToProcess = dbCarNumbers
      ? (Array.from(fileCarNumbers) as string[]).filter((carNum: string) => dbCarNumbers.has(carNum))
      : (Array.from(fileCarNumbers) as string[]);

    const collectedLaps: any[] = [];

    for (const carNumber of carsToProcess) {
      const carPasses = passList.filter((pass: any) => String(pass.BB?.[0]) === carNumber);

      const lapSectorMap = new Map<number, { [key: string]: { time: number; velocity: string; timestamp: string } }>();
      const lapDriverIndex = new Map<number, number>();
      // Collect PI/PO events with LP=0 to assign to correct laps afterwards
      const pitEventsLp0: { station: string; time: number; velocity: string; timestamp: string }[] = [];

      carPasses.forEach((pass: any) => {
        const lapNumber = parseInt(pass.LP?.[0] || '0');
        const station = String(pass.ST?.[0] || '');
        const sectorTime = parseInt(pass.IT?.[0] || '0');
        const velocity = pass.VE?.[0] || '0';
        const timestamp = pass.DT?.[0] || '';
        const driverIndex = parseInt(pass.DR?.[0] || '0');

        // Log all PI/PO events regardless of lap number
        if (station === 'PI' || station === 'PO') {
          console.log(`[PIT] Car ${carNumber}: ${station} LP=${lapNumber} IT=${sectorTime} DT=${timestamp}`);
        }

        // For LP=0: save PI/PO events separately, skip everything else
        if (lapNumber === 0) {
          if ((station === 'PI' || station === 'PO') && timestamp) {
            pitEventsLp0.push({ station, time: sectorTime, velocity, timestamp });
          }
          return;
        }
        if (driverIndex > 0) lapDriverIndex.set(lapNumber, driverIndex);
        if (station === 'S2') return;

        if (['I1', 'I2', 'I3', 'F', 'PI', 'PO'].includes(station)) {
          if (!lapSectorMap.has(lapNumber)) lapSectorMap.set(lapNumber, {});
          lapSectorMap.get(lapNumber)![station] = { time: sectorTime, velocity, timestamp };
        }
      });

      // Assign LP=0 PI/PO events to the correct laps by matching timestamps
      if (pitEventsLp0.length > 0) {
        // Build a sorted list of lap numbers with their timestamps for matching
        const lapTimestamps: { lapNumber: number; timestamp: string }[] = [];
        for (const [lapNumber, sectorData] of lapSectorMap) {
          // Use the latest timestamp from this lap's sectors
          const ts = sectorData['F']?.timestamp || sectorData['I3']?.timestamp || sectorData['I2']?.timestamp || sectorData['I1']?.timestamp || '';
          if (ts) lapTimestamps.push({ lapNumber, timestamp: ts });
        }
        lapTimestamps.sort((a, b) => a.lapNumber - b.lapNumber);

        for (const pitEvent of pitEventsLp0) {
          if (pitEvent.station === 'PI') {
            // PI: assign to the last lap whose finish timestamp is <= the PI timestamp
            // (the car pits at the end of this lap)
            let bestLap = lapTimestamps.length > 0 ? lapTimestamps[lapTimestamps.length - 1].lapNumber : null;
            for (let i = lapTimestamps.length - 1; i >= 0; i--) {
              if (lapTimestamps[i].timestamp <= pitEvent.timestamp) {
                bestLap = lapTimestamps[i].lapNumber;
                break;
              }
            }
            if (bestLap !== null) {
              if (!lapSectorMap.has(bestLap)) lapSectorMap.set(bestLap, {});
              lapSectorMap.get(bestLap)!['PI'] = pitEvent;
            }
          } else if (pitEvent.station === 'PO') {
            // PO: assign to the first lap whose start timestamp is >= the PO timestamp
            // (the car exits pits at the start of this lap)
            let bestLap: number | null = null;
            for (const lt of lapTimestamps) {
              const lapStartTs = lapSectorMap.get(lt.lapNumber)?.['I1']?.timestamp || '';
              if (lapStartTs && lapStartTs >= pitEvent.timestamp) {
                bestLap = lt.lapNumber;
                break;
              }
            }
            // Fallback: if no lap starts after PO, find first lap after the PI that preceded this PO
            if (bestLap === null) {
              for (const lt of lapTimestamps) {
                if (lt.timestamp >= pitEvent.timestamp) {
                  bestLap = lt.lapNumber;
                  break;
                }
              }
            }
            if (bestLap !== null) {
              if (!lapSectorMap.has(bestLap)) lapSectorMap.set(bestLap, {});
              lapSectorMap.get(bestLap)!['PO'] = pitEvent;
            }
          }
        }
      }

      for (const [lapNumber, sectorData] of lapSectorMap) {
        const s1Time = sectorData['I1']?.time || sectorData['PI']?.time || 0;
        const s2Time = sectorData['I2']?.time || 0;
        const s3Time = sectorData['I3']?.time || sectorData['F']?.time || sectorData['PO']?.time || 0;
        const pitInTime = sectorData['PI']?.time || 0;
        const pitOutTime = sectorData['PO']?.time || 0;
        // PI/PO may have no IT value but still have a timestamp — detect by presence
        const hasPitIn = !!sectorData['PI'];
        const hasPitOut = !!sectorData['PO'];
        const totalTime = s1Time + s2Time + s3Time;

        const hasS1 = !!(sectorData['I1'] || sectorData['PI']);
        const hasS2 = !!sectorData['I2'];
        const hasS3 = !!(sectorData['I3'] || sectorData['F'] || sectorData['PO']);
        const isFullLap = hasS1 && hasS2 && hasS3
          && s1Time > 0 && msToSeconds(s1Time) < 120
          && s2Time > 0 && msToSeconds(s2Time) < 120
          && s3Time > 0 && msToSeconds(s3Time) < 120;

        const drIdx = lapDriverIndex.get(lapNumber) || 0;
        let resolvedDriverName: string | null = null;
        if (drIdx > 0 && carDriverMap) {
          const carDrivers = carDriverMap.get(String(carNumber));
          if (carDrivers) {
            resolvedDriverName = drIdx === 1 ? carDrivers.driver_2 : carDrivers.driver_1;
          }
        }

        if (totalTime > 0) {
          const key = `${sessionId}|${carNumber}|${lapNumber}`;
          const existing = existingLapMap?.get(key);

          collectedLaps.push({
            session_id: sessionId,
            car_number: String(carNumber),
            lap_number: lapNumber,
            driver_index: drIdx > 0 ? drIdx : null,
            s1_seconds: s1Time > 0 ? msToSeconds(s1Time) : null,
            s2_seconds: s2Time > 0 ? msToSeconds(s2Time) : null,
            s3_seconds: s3Time > 0 ? msToSeconds(s3Time) : null,
            total_lap_seconds: msToSeconds(totalTime),
            s1_speed_kmh: sectorData['I1']?.velocity ? parseFloat(sectorData['I1'].velocity) : null,
            s2_speed_kmh: sectorData['I2']?.velocity ? parseFloat(sectorData['I2'].velocity) : null,
            s3_speed_kmh: sectorData['I3']?.velocity || sectorData['F']?.velocity ? parseFloat(sectorData['I3']?.velocity || sectorData['F']?.velocity) : null,
            s1_timestamp: sectorData['I1']?.timestamp || null,
            s2_timestamp: sectorData['I2']?.timestamp || null,
            s3_timestamp: sectorData['I3']?.timestamp || sectorData['F']?.timestamp || null,
            pit_in_seconds: pitInTime > 0 ? msToSeconds(pitInTime) : hasPitIn ? 0 : null,
            pit_out_seconds: pitOutTime > 0 ? msToSeconds(pitOutTime) : hasPitOut ? 0 : null,
            is_full_lap: isFullLap,
            import_file_name: fileName,
            driver_name: existing?.driver_name || resolvedDriverName || null,
          });
        }
      }
    }

    // Propagate tire_set_id: new laps inherit from the previous lap in the same outing
    if (collectedLaps.length > 0 && existingLapMap) {
      const lapsByCarSorted = new Map<string, typeof collectedLaps>();
      for (const lap of collectedLaps) {
        if (!lapsByCarSorted.has(lap.car_number)) lapsByCarSorted.set(lap.car_number, []);
        lapsByCarSorted.get(lap.car_number)!.push(lap);
      }
      for (const [carNumber, carLaps] of lapsByCarSorted) {
        carLaps.sort((a, b) => a.lap_number - b.lap_number);
        for (const lap of carLaps) {
          const key = `${sessionId}|${carNumber}|${lap.lap_number}`;
          const existing = existingLapMap.get(key);
          if (existing?.tire_set_id) {
            lap.tire_set_id = existing.tire_set_id;
            continue;
          }
          // Don't inherit across pit-out (new outing)
          if (lap.pit_out_seconds != null) continue;
          // Look for tire_set_id from previous lap
          const prevKey = `${sessionId}|${carNumber}|${lap.lap_number - 1}`;
          const prevExisting = existingLapMap.get(prevKey);
          const prevInBatch = carLaps.find(l => l.lap_number === lap.lap_number - 1);
          const prevTire = prevExisting?.tire_set_id || prevInBatch?.tire_set_id || null;
          if (prevTire) {
            lap.tire_set_id = prevTire;
          }
        }
      }
    }

    // Single bulk upsert for all laps in this file
    let lapsAdded = 0;
    if (collectedLaps.length > 0) {
      const { error } = await supabase
        .from('lap_times')
        .upsert(collectedLaps, { onConflict: 'session_id,car_number,lap_number' });
      if (error) {
        console.error(`Error bulk upserting laps for ${fileName}:`, error);
      } else {
        lapsAdded = collectedLaps.length;
      }
    }

    return { lapsAdded, messagesAdded: messagesToInsert.length, laps: collectedLaps, messages: messagesToInsert };
  } catch (err) {
    console.error('Error parsing file:', err);
    return { lapsAdded: 0, messagesAdded: 0, laps: [], messages: [], error: err instanceof Error ? err.message : 'Parse error' };
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const syncMode = request.nextUrl.searchParams.get('mode') || 'my-cars';

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: any) => {
        if (closed) return;
        try {
          controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        try { controller.close(); } catch {}
      };

      try {
        const { data: session, error: sessionError } = await supabase
          .from('sessions')
          .select('race_id, session_name')
          .eq('id', sessionId)
          .single();

        if (sessionError || !session) {
          send('error', { error: 'Session not found' });
          finish();
          return;
        }

        const { data: race, error: raceError } = await supabase
          .from('races')
          .select('id, director')
          .eq('id', session.race_id)
          .single();

        if (raceError || !race || !race.director) {
          send('error', { error: 'Race directory not configured' });
          finish();
          return;
        }

        const { data: dbCars } = await supabase
          .from('cars')
          .select('car_number, driver_1_name, driver_2_name');

        const dbCarNumbers = syncMode === 'all-cars' ? undefined : new Set(dbCars?.map(c => String(c.car_number)) || []);

        const carDriverMap = new Map<string, { driver_1: string | null; driver_2: string | null }>();
        dbCars?.forEach(c => {
          carDriverMap.set(String(c.car_number), {
            driver_1: c.driver_1_name || null,
            driver_2: c.driver_2_name || null,
          });
        });

        // Parse ENTRY/EVENT LIST from SFTP to get driver names for ALL cars (including competitors)
        try {
          const raceDir = race.director.endsWith('/') ? race.director.slice(0, -1) : race.director;
          const raceDirFiles = await listSFTPDirectory(raceDir);
          // Entry list files are inside session folders, not the race dir
          let allFiles = [...raceDirFiles];
          const firstSessionDir = raceDirFiles.find(f => f.type === 'directory');
          if (firstSessionDir) {
            try {
              const sessionFiles = await listSFTPDirectory(firstSessionDir.path || `${raceDir}/${firstSessionDir.name}`);
              allFiles.push(...sessionFiles);
            } catch { /* ignore */ }
          }
          const entryListFiles = allFiles
            .filter(f => f.type === 'file' && f.name.toUpperCase().startsWith('ENTRY_LIST'))
            .sort((a, b) => {
              const vA = a.name.match(/_V_(\d+)\./i);
              const vB = b.name.match(/_V_(\d+)\./i);
              return (vA ? parseInt(vA[1]) : 0) - (vB ? parseInt(vB[1]) : 0);
            });

          const latestEntryList = entryListFiles.length > 0 ? entryListFiles[entryListFiles.length - 1] : null;
          if (latestEntryList) {
            console.log(`Parsing entry list: ${latestEntryList.name}`);
            const entryContent = await getFileContent(latestEntryList.path) as Buffer;
            let entryXml: string;

            if (latestEntryList.name.toLowerCase().endsWith('.zip')) {
              const zip = await JSZip.loadAsync(entryContent);
              const xmlFiles = Object.keys(zip.files).filter(f => f.toLowerCase().endsWith('.xml'));
              if (xmlFiles.length > 0) {
                entryXml = await zip.files[xmlFiles[0]].async('string');
              } else {
                entryXml = '';
              }
            } else {
              entryXml = entryContent.toString('utf-8');
            }

            if (entryXml) {
              const entryParsed = await parseStringPromise(entryXml);
              const entries = entryParsed?.FILE?.ENTR || [];
              const entryList = Array.isArray(entries) ? entries : [entries];

              for (const entry of entryList) {
                const bib = String(entry.Bib?.[0] || '');
                if (!bib) continue;

                // Only add if not already in carDriverMap (don't override our DB data)
                if (!carDriverMap.has(bib)) {
                  const d1First = entry.Driver1?.[0]?.First?.[0] || '';
                  const d1Last = entry.Driver1?.[0]?.Last?.[0] || '';
                  const d2First = entry.Driver2?.[0]?.First?.[0] || '';
                  const d2Last = entry.Driver2?.[0]?.Last?.[0] || '';

                  carDriverMap.set(bib, {
                    driver_1: (d1First && d1Last) ? `${d1First} ${d1Last}` : d1First || d1Last || null,
                    driver_2: (d2First && d2Last) ? `${d2First} ${d2Last}` : d2First || d2Last || null,
                  });
                }
              }
              console.log(`Entry list loaded: ${entryList.length} entries, carDriverMap now has ${carDriverMap.size} cars`);
            }
          }
        } catch (entryErr) {
          console.error('Failed to parse entry list (non-fatal):', entryErr);
        }

        const sessionDir = `${race.director}${race.director.endsWith('/') ? '' : '/'}${session.session_name}`;
        const sftpFiles = await listSFTPDirectory(sessionDir);

        const extractVersion = (name: string) => {
          const match = name.match(/_V_(\d+)\./i);
          return match ? parseInt(match[1]) : 0;
        };
        const xmlFiles = sftpFiles.filter(
          (f) => f.type === 'file' && f.name.includes('EVENT_LIST_TOTAL')
        ).sort((a, b) => extractVersion(a.name) - extractVersion(b.name));

        // Each EVENT_LIST_TOTAL file contains ALL laps up to that point,
        // so we only need the latest file (highest version number)
        const latestFile = xmlFiles.length > 0 ? xmlFiles[xmlFiles.length - 1] : null;
        const filesToProcess = latestFile ? [latestFile] : [];
        const skippedFiles: typeof xmlFiles = [];

        const totalFiles = filesToProcess.length;
        console.log(`Found ${xmlFiles.length} total files. Processing latest: ${filesToProcess[0]?.name || 'none'} (version ${latestFile ? extractVersion(latestFile.name) : 'n/a'})`);
        send('progress', { filesProcessed: 0, totalFiles, percentage: 0 });

        // Fetch existing laps once for the entire sync
        const { data: existingLaps } = await supabase
          .from('lap_times')
          .select('session_id, car_number, lap_number, driver_name, tire_set_id, comment, pit_out_seconds')
          .eq('session_id', sessionId);
        const existingLapMap = new Map<string, any>();
        existingLaps?.forEach((lap: any) => {
          existingLapMap.set(`${lap.session_id}|${lap.car_number}|${lap.lap_number}`, lap);
        });

        let totalLapsAdded = 0;
        let totalMessagesAdded = 0;
        let filesProcessed = 0;
        const CONCURRENT_FILES = 5;
        const processedFilesToInsert: any[] = [];

        for (let i = 0; i < filesToProcess.length; i += CONCURRENT_FILES) {
          const batch = filesToProcess.slice(i, i + CONCURRENT_FILES);

          const batchResults = await Promise.all(
            batch.map(async (file) => {
              try {
                const content = await getFileContent(file.path);
                const result = await parseTimingFile(content as Buffer, file.name, sessionId, dbCarNumbers, carDriverMap, dbCarNumbers, existingLapMap);

                processedFilesToInsert.push({
                  session_id: sessionId,
                  file_name: file.name,
                  file_path: file.path,
                });

                return result;
              } catch (err) {
                console.error(`Error processing ${file.name}:`, err);
                return { lapsAdded: 0, messagesAdded: 0, laps: [], messages: [] };
              }
            })
          );

          const batchLaps: any[] = [];
          const batchMessages: any[] = [];

          for (const result of batchResults) {
            totalLapsAdded += result.lapsAdded || 0;
            totalMessagesAdded += result.messagesAdded || 0;
            if (result.laps) batchLaps.push(...result.laps);
            if (result.messages) batchMessages.push(...result.messages);
          }

          filesProcessed = Math.min(i + CONCURRENT_FILES, totalFiles);
          const percentage = totalFiles > 0 ? Math.round((filesProcessed / totalFiles) * 100) : 100;

          send('batch', {
            laps: batchLaps,
            messages: batchMessages,
            filesProcessed,
            totalFiles,
            percentage,
          });
        }

        // Mark all new files (processed + skipped) as done
        const allFilesToMark = [
          ...processedFilesToInsert,
          ...skippedFiles.map(f => ({ session_id: sessionId, file_name: f.name, file_path: f.path })),
        ];
        if (allFilesToMark.length > 0) {
          const { error: insertError } = await supabase
            .from('session_processed_files')
            .upsert(allFilesToMark, { onConflict: 'session_id,file_name' });
          if (insertError) console.error('Error inserting processed files:', insertError);
        }

        send('done', {
          filesProcessed: filesToProcess.length,
          filesSkipped: 0,
          totalLapsAdded,
          totalMessagesAdded,
        });

        finish();
      } catch (error) {
        console.error('SFTP sync error:', error);
        send('error', { error: error instanceof Error ? error.message : 'Failed to sync' });
        finish();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}
