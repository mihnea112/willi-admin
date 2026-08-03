'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import styles from '../../../admin.module.css';

interface ComparisonData {
  car_number: string;
  fastest_lap: number | null;
  fastest_lap_time: number | null;
  average_lap_time: number | null;
  lap_count: number;
  gap_to_310: number | null;
  best_sector_1: number | null;
  best_sector_2: number | null;
  best_sector_3: number | null;
  best_speed: number | null;
}

export default function AnalysisPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const [data, setData] = useState<any>(null);
  const [driverData, setDriverData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [viewMode, setViewMode] = useState<'laps' | 'drivers'>('laps');

  const importCompetitorCars = async () => {
    try {
      setSyncing(true);
      setError(null);

      console.log('[import] Starting import of cars 1,3,8,44');

      // Clear processed files cache so we re-scan all files for new cars
      console.log('[import] Clearing processed files cache to re-scan all files');
      const clearRes = await fetch(
        `/api/sessions/${sessionId}/clear-processed-files`,
        { method: 'POST' }
      );
      if (clearRes.ok) {
        console.log('[import] Processed files cache cleared');
      }

      // Create competitor cars if they don't exist
      const competitorCars = ['1', '3', '8', '44'];
      console.log('[import] Creating cars:', competitorCars);

      const createRes = await fetch('/api/cars/create-from-sftp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ car_numbers: competitorCars }),
      });

      console.log('[import] Create cars response status:', createRes.status);

      if (!createRes.ok) {
        const errorData = await createRes.json();
        throw new Error(errorData.error || 'Failed to create cars');
      }

      const createData = await createRes.json();
      console.log('[import] Cars created:', createData);

      // Trigger SFTP sync with all-cars mode
      console.log('[import] Starting SFTP sync with all-cars mode');

      // Start sync (it runs asynchronously in background)
      const syncPromise = fetch(
        `/api/sessions/${sessionId}/lap-times-from-sftp?mode=all-cars`,
        { method: 'POST' }
      );

      // Poll progress until sync completes
      let lastFilesProcessed = 0;
      let stallCount = 0;
      const startTime = Date.now();
      const maxWaitTime = 5 * 60 * 1000; // 5 minutes max

      while (Date.now() - startTime < maxWaitTime) {
        const progressRes = await fetch(`/api/sessions/${sessionId}/sync-progress`);
        if (progressRes.ok) {
          const progress = await progressRes.json();
          console.log(`[import] Progress: ${progress.filesProcessed} files, ${progress.totalLaps} laps`);

          // Check if progress stopped changing (sync likely complete)
          if (progress.filesProcessed === lastFilesProcessed) {
            stallCount++;
            if (stallCount >= 3) {
              console.log('[import] Sync complete (no progress change)');
              break;
            }
          } else {
            stallCount = 0;
            lastFilesProcessed = progress.filesProcessed;
          }
        }

        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      console.log('[import] Refreshing analysis with new data');
      // Show all cars after importing
      await fetchAnalysis('310,1,3,8,44');

      setError(null);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to import competitor cars';
      console.error('[import] Error:', errorMsg);
      setError(errorMsg);
    } finally {
      setSyncing(false);
    }
  };

  const fetchAnalysis = async (carList: string = '310,1,3,8,44') => {
    try {
      setLoading(true);
      const [lapResponse, driverResponse] = await Promise.all([
        fetch(`/api/analysis/lap-comparison?session_id=${sessionId}&cars=${carList}`),
        fetch(`/api/analysis/driver-performance?session_id=${sessionId}`)
      ]);

      if (!lapResponse.ok) throw new Error('Failed to fetch lap analysis');

      const lapResult = await lapResponse.json();
      const driverResult = driverResponse.ok ? await driverResponse.json() : null;

      setData(lapResult);
      setDriverData(driverResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analysis');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalysis();
  }, [sessionId]);

  const formatTime = (seconds?: number | null) => {
    if (!seconds) return '-';
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}:${secs.toFixed(3).padStart(6, '0')}`;
  };

  const formatTotal = (seconds?: number | null) => {
    if (!seconds || seconds <= 0) return '-';
    const minutes = Math.floor(seconds / 60);
    const remainingSecs = seconds % 60;
    const wholeSecs = Math.floor(remainingSecs);
    const milliseconds = Math.round((remainingSecs - wholeSecs) * 1000);
    return `${minutes}:${wholeSecs.toString().padStart(2, '0')}:${milliseconds.toString().padStart(3, '0')}`;
  };

  const formatGap = (gap?: number | null) => {
    if (gap === null || gap === undefined) return '-';
    const sign = gap > 0 ? '+' : '';
    return `${sign}${gap.toFixed(3)}s`;
  };

  if (loading) {
    return (
      <div className={styles.container}>
        <div style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>
          Loading analysis...
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={styles.container}>
        <div style={{ padding: '2rem', textAlign: 'center', color: '#ff6b6b' }}>
          {error || 'No data available'}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button
            onClick={() => router.back()}
            className={styles.button}
            style={{ padding: '0.5rem 1rem', fontSize: '0.9rem' }}
          >
            ← Back
          </button>
          <h1 style={{ margin: 0 }}>Performance Analysis</h1>
          <button
            onClick={importCompetitorCars}
            disabled={syncing}
            className={`${styles.button} ${styles.primaryButton}`}
            style={{ padding: '0.5rem 1rem', fontSize: '0.9rem', marginLeft: 'auto' }}
          >
            {syncing ? '⏳ Importing...' : '🔄 Import Cars 1,3,8,44'}
          </button>
        </div>
      </div>

      {/* View Mode Tabs */}
      <div style={{ padding: '1rem 2rem 0 2rem', display: 'flex', gap: '1rem', borderBottom: '1px solid #333' }}>
        <button
          onClick={() => setViewMode('laps')}
          style={{
            padding: '0.75rem 1.5rem',
            backgroundColor: viewMode === 'laps' ? '#c0001e' : 'transparent',
            color: viewMode === 'laps' ? '#fff' : '#999',
            border: 'none',
            cursor: 'pointer',
            fontSize: '1rem',
            borderRadius: '4px 4px 0 0',
            transition: 'all 0.2s ease',
          }}
        >
          📊 Lap Comparison
        </button>
        <button
          onClick={() => setViewMode('drivers')}
          style={{
            padding: '0.75rem 1.5rem',
            backgroundColor: viewMode === 'drivers' ? '#c0001e' : 'transparent',
            color: viewMode === 'drivers' ? '#fff' : '#999',
            border: 'none',
            cursor: 'pointer',
            fontSize: '1rem',
            borderRadius: '4px 4px 0 0',
            transition: 'all 0.2s ease',
          }}
        >
          👤 Driver Performance
        </button>
      </div>

      <div style={{ padding: '2rem' }}>
        {viewMode === 'laps' ? (
          <>
            {/* Lap Comparison View */}
            {/* Summary Table */}
            <div style={{ marginBottom: '2rem' }}>
              <h2 style={{ color: '#c0001e', marginTop: 0 }}>Comparison Summary</h2>
          <div style={{ overflowX: 'auto' }}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Car</th>
                  <th>Fastest Lap</th>
                  <th>Lap #</th>
                  <th>Average</th>
                  <th>Laps</th>
                  <th>Gap to #310</th>
                  <th>Best S1</th>
                  <th>Best S2</th>
                  <th>Best S3</th>
                  <th>Top Speed</th>
                </tr>
              </thead>
              <tbody>
                {data.sorted?.map((car: ComparisonData) => (
                  <tr key={car.car_number}>
                    <td style={{ fontWeight: 'bold', color: car.car_number === '310' ? '#c0001e' : '#fff' }}>
                      #{car.car_number}
                    </td>
                    <td>{formatTime(car.fastest_lap_time)}</td>
                    <td>{car.fastest_lap || '-'}</td>
                    <td>{formatTime(car.average_lap_time)}</td>
                    <td>{car.lap_count}</td>
                    <td style={{ color: car.gap_to_310 ? (car.gap_to_310 > 0 ? '#ff6b6b' : '#6dff6d') : '#999' }}>
                      {formatGap(car.gap_to_310)}
                    </td>
                    <td>{formatTime(car.best_sector_1)}</td>
                    <td>{formatTime(car.best_sector_2)}</td>
                    <td>{formatTime(car.best_sector_3)}</td>
                    <td>{car.best_speed?.toFixed(1) || '-'} km/h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detailed Lap Times */}
        <div>
          <h2 style={{ color: '#c0001e', marginTop: 0 }}>Detailed Lap Times</h2>
          {data.sorted?.map((car: any) => (
            <div key={car.car_number} style={{ marginBottom: '2rem', padding: '1rem', backgroundColor: '#111', borderRadius: '6px', border: '1px solid #333' }}>
              <h3 style={{ margin: '0 0 1rem 0', color: car.car_number === '310' ? '#c0001e' : '#999' }}>
                Car #{car.car_number}
              </h3>

              {/* Full Laps Section */}
              {car.full_laps?.length > 0 ? (
                <div style={{ marginBottom: '1.5rem' }}>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', color: '#6dff6d' }}>
                    ✓ Full Laps ({car.full_laps.length})
                  </h4>
                  <div style={{ overflowX: 'auto' }}>
                    <table className={styles.table} style={{ fontSize: '0.9rem' }}>
                      <thead>
                        <tr>
                          <th>Lap</th>
                          <th>S1</th>
                          <th>S2</th>
                          <th>S3</th>
                          <th>Total</th>
                          <th>Gap to Best</th>
                          <th>Driver</th>
                          <th>Tire</th>
                        </tr>
                      </thead>
                      <tbody>
                        {car.full_laps.map((lap: any) => {
                          const gapToBest = lap.total ? lap.total - (car.fastest_lap_time || 0) : 0;
                          return (
                            <tr key={lap.lap_number}>
                              <td>{lap.lap_number}</td>
                              <td>{formatTime(lap.s1_seconds)}</td>
                              <td>{formatTime(lap.s2_seconds)}</td>
                              <td>{formatTime(lap.s3_seconds)}</td>
                              <td style={{ fontWeight: gapToBest < 0.1 ? 'bold' : 'normal', color: gapToBest < 0.1 ? '#6dff6d' : '#fff' }}>
                                {formatTime(lap.total)}
                              </td>
                              <td style={{ color: gapToBest < 0.1 ? '#6dff6d' : gapToBest < 0.5 ? '#ffeb3b' : '#ff6b6b' }}>
                                {gapToBest > 0 ? '+' : ''}{gapToBest.toFixed(3)}s
                              </td>
                              <td style={{ fontSize: '0.85rem', color: '#999' }}>{lap.driver_name || '-'}</td>
                              <td style={{ fontSize: '0.85rem', color: '#999' }}>{lap.tire_set_id ? 'Set' : '-'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Incomplete Laps Section */}
              {car.incomplete_laps?.length > 0 ? (
                <div>
                  <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', color: '#ffeb3b' }}>
                    ⚠ Incomplete Laps ({car.incomplete_laps.length})
                  </h4>
                  <div style={{ overflowX: 'auto' }}>
                    <table className={styles.table} style={{ fontSize: '0.9rem', opacity: 0.7 }}>
                      <thead>
                        <tr>
                          <th>Lap</th>
                          <th>S1</th>
                          <th>S2</th>
                          <th>S3</th>
                          <th>Total</th>
                          <th>Missing</th>
                          <th>Driver</th>
                          <th>Tire</th>
                        </tr>
                      </thead>
                      <tbody>
                        {car.incomplete_laps.map((lap: any) => (
                          <tr key={lap.lap_number} style={{ opacity: 0.6 }}>
                            <td>{lap.lap_number}</td>
                            <td>{formatTime(lap.s1_seconds)}</td>
                            <td>{formatTime(lap.s2_seconds)}</td>
                            <td>{formatTime(lap.s3_seconds)}</td>
                            <td>{formatTime(lap.total)}</td>
                            <td style={{ color: '#ff6b6b' }}>{lap.missing_sectors?.join(', ') || '-'}</td>
                            <td style={{ fontSize: '0.85rem', color: '#999' }}>{lap.driver_name || '-'}</td>
                            <td style={{ fontSize: '0.85rem', color: '#999' }}>{lap.tire_set_id ? 'Set' : '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {car.full_laps?.length === 0 && car.incomplete_laps?.length === 0 ? (
                <div style={{ color: '#666' }}>No lap data</div>
              ) : null}
            </div>
          ))}
            </div>
          </>
        ) : (
          <>
            {/* Driver Performance View */}
            <div>
              <h2 style={{ color: '#c0001e', marginTop: 0 }}>Driver Performance (Car #310)</h2>
              {driverData?.drivers && driverData.drivers.length > 0 ? (
                <div style={{ overflowX: 'auto' }}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Driver</th>
                        <th>Best S1</th>
                        <th>Best S2</th>
                        <th>Best S3</th>
                        <th>Theoretical Best</th>
                        <th>Laps</th>
                      </tr>
                    </thead>
                    <tbody>
                      {driverData.drivers.map((driver: any) => {
                        const theoreticalBest = (driver.best_s1 || 0) + (driver.best_s2 || 0) + (driver.best_s3 || 0);
                        return (
                          <tr key={driver.driver_name}>
                            <td style={{ fontWeight: 'bold', color: '#c0001e' }}>{driver.driver_name}</td>
                            <td>
                              {formatTime(driver.best_s1)}
                              {driver.best_s1_lap && <span style={{ color: '#999', fontSize: '0.85rem' }}> (Lap {driver.best_s1_lap})</span>}
                            </td>
                            <td>
                              {formatTime(driver.best_s2)}
                              {driver.best_s2_lap && <span style={{ color: '#999', fontSize: '0.85rem' }}> (Lap {driver.best_s2_lap})</span>}
                            </td>
                            <td>
                              {formatTime(driver.best_s3)}
                              {driver.best_s3_lap && <span style={{ color: '#999', fontSize: '0.85rem' }}> (Lap {driver.best_s3_lap})</span>}
                            </td>
                            <td style={{ fontWeight: 'bold', color: '#6dff6d' }}>
                              {formatTime(theoreticalBest)}
                            </td>
                            <td style={{ color: '#999' }}>{driver.lap_count}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ color: '#666', padding: '2rem' }}>
                  No driver data available for this session
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
