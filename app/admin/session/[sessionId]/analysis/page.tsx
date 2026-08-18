'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

interface ComparisonData {
  car_number: string;
  fastest_lap: number | null;
  fastest_lap_time: number | null;
  average_lap_time: number | null;
  average_lap_count: number;
  lap_count: number;
  gap_to_310: number | null;
  gap_s1_to_310: number | null;
  gap_s2_to_310: number | null;
  gap_s3_to_310: number | null;
  best_sector_1: number | null;
  best_sector_2: number | null;
  best_sector_3: number | null;
  best_speed: number | null;
  full_laps?: any[];
  incomplete_laps?: any[];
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
      setSyncing(true); setError(null);
      await fetch(`/api/sessions/${sessionId}/clear-processed-files`, { method: 'POST' });
      const competitorCars = ['1', '3', '8', '44'];
      const createRes = await fetch('/api/cars/create-from-sftp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ car_numbers: competitorCars }),
      });
      if (!createRes.ok) throw new Error((await createRes.json()).error || 'Failed to create cars');

      fetch(`/api/sessions/${sessionId}/lap-times-from-sftp?mode=all-cars`, { method: 'POST' });

      let lastFiles = 0, stall = 0;
      const start = Date.now();
      while (Date.now() - start < 5 * 60 * 1000) {
        const progressRes = await fetch(`/api/sessions/${sessionId}/sync-progress`);
        if (progressRes.ok) {
          const progress = await progressRes.json();
          if (progress.filesProcessed === lastFiles) { stall++; if (stall >= 3) break; }
          else { stall = 0; lastFiles = progress.filesProcessed; }
        }
        await new Promise(r => setTimeout(r, 1000));
      }
      await fetchAnalysis('310,1,3,8,44');
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to import'); }
    finally { setSyncing(false); }
  };

  const fetchAnalysis = async (carList: string = '310,1,3,8,44') => {
    try {
      setLoading(true);
      const [lapRes, driverRes] = await Promise.all([
        fetch(`/api/analysis/lap-comparison?session_id=${sessionId}&cars=${carList}`),
        fetch(`/api/analysis/driver-performance?session_id=${sessionId}`),
      ]);
      if (!lapRes.ok) throw new Error('Failed to fetch analysis');
      setData(await lapRes.json());
      setDriverData(driverRes.ok ? await driverRes.json() : null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load analysis'); }
    finally { setLoading(false); }
  };

  useEffect(() => { fetchAnalysis(); }, [sessionId]);

  const fmt = (seconds?: number | null) => {
    if (!seconds) return '—';
    const m = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${m}:${sec.toFixed(3).padStart(6, '0')}`;
  };

  const fmtGap = (gap?: number | null) => {
    if (gap === null || gap === undefined) return '—';
    return `${gap > 0 ? '+' : ''}${gap.toFixed(3)}s`;
  };

  if (loading) return <div className="loading-state">Loading analysis...</div>;
  if (error || !data) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-root)', display: 'flex', flexDirection: 'column' }}>
      <div className="topbar">
        <button onClick={() => router.push('/admin')} className="btn btn-sm">Home</button>
        <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>Analysis</span>
      </div>
      <div className="empty-state" style={{ color: 'var(--status-danger)' }}>{error || 'No data'}</div>
    </div>
  );

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-root)', display: 'flex', flexDirection: 'column' }}>
      {/* Top bar */}
      <div className="topbar">
        <button onClick={() => router.push('/admin')} className="btn btn-sm">Home</button>
        <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>Performance Analysis</span>
        <div className="topbar-right">
          <button onClick={importCompetitorCars} disabled={syncing} className="btn btn-sm">
            {syncing ? 'Importing...' : 'Import Competitors'}
          </button>
        </div>
      </div>

      {/* View tabs */}
      <div style={{ display: 'flex', gap: 'var(--space-1)', padding: '0 var(--space-6)', background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-subtle)' }}>
        {(['laps', 'drivers'] as const).map(mode => (
          <button key={mode} onClick={() => setViewMode(mode)} style={{
            fontFamily: 'var(--font-ui)', fontSize: 'var(--text-sm)', fontWeight: 500,
            color: viewMode === mode ? 'var(--accent)' : 'var(--text-tertiary)',
            background: 'none', border: 'none', padding: 'var(--space-3) var(--space-4)',
            cursor: 'pointer', borderBottom: viewMode === mode ? '2px solid var(--accent)' : '2px solid transparent',
            marginBottom: -1,
          }}>
            {mode === 'laps' ? 'Lap Comparison' : 'Driver Performance'}
          </button>
        ))}
      </div>

      <div className="page-content">
        {viewMode === 'laps' ? (
          <>
            {/* Summary */}
            <div style={{ marginBottom: 'var(--space-6)' }}>
              <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginTop: 0, marginBottom: 'var(--space-4)' }}>
                Comparison Summary
              </h2>
              <div style={{ overflow: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                <table className="timing-table">
                  <thead>
                    <tr>
                      <th>Car</th>
                      <th className="right">Fastest</th>
                      <th className="right">Lap #</th>
                      <th className="right">Average</th>
                      <th className="right">Laps</th>
                      <th className="right">Gap to #310</th>
                      <th className="right">Best S1</th>
                      <th className="right">Δ S1</th>
                      <th className="right">Best S2</th>
                      <th className="right">Δ S2</th>
                      <th className="right">Best S3</th>
                      <th className="right">Δ S3</th>
                      <th className="right">Top Speed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.sorted?.map((car: ComparisonData) => (
                      <tr key={car.car_number}>
                        <td style={{ fontWeight: 700, color: car.car_number === '310' ? 'var(--accent)' : 'var(--text-primary)' }}>
                          #{car.car_number}
                        </td>
                        <td className="right" style={{ fontWeight: 600 }}>{fmt(car.fastest_lap_time)}</td>
                        <td className="right t-neutral">{car.fastest_lap || '—'}</td>
                        <td className="right">
                          {fmt(car.average_lap_time)}
                          {car.average_lap_count < car.lap_count && (
                            <span className="t-neutral" style={{ fontSize: 'var(--text-xs)', marginLeft: 4 }}>({car.average_lap_count})</span>
                          )}
                        </td>
                        <td className="right t-neutral">{car.lap_count}</td>
                        <td className={`right ${car.gap_to_310 === null || car.gap_to_310 === 0 ? 't-neutral' : car.gap_to_310 < 0 ? 't-best' : car.gap_to_310 < 0.5 ? 't-improve' : 't-slower'}`}>
                          {fmtGap(car.gap_to_310)}
                        </td>
                        <td className="right">{fmt(car.best_sector_1)}</td>
                        <td className={`right ${car.gap_s1_to_310 === null || car.gap_s1_to_310 === 0 ? 't-neutral' : car.gap_s1_to_310 < 0 ? 't-best' : car.gap_s1_to_310 < 0.2 ? 't-improve' : 't-slower'}`} style={{ fontSize: 'var(--text-xs)' }}>
                          {fmtGap(car.gap_s1_to_310)}
                        </td>
                        <td className="right">{fmt(car.best_sector_2)}</td>
                        <td className={`right ${car.gap_s2_to_310 === null || car.gap_s2_to_310 === 0 ? 't-neutral' : car.gap_s2_to_310 < 0 ? 't-best' : car.gap_s2_to_310 < 0.2 ? 't-improve' : 't-slower'}`} style={{ fontSize: 'var(--text-xs)' }}>
                          {fmtGap(car.gap_s2_to_310)}
                        </td>
                        <td className="right">{fmt(car.best_sector_3)}</td>
                        <td className={`right ${car.gap_s3_to_310 === null || car.gap_s3_to_310 === 0 ? 't-neutral' : car.gap_s3_to_310 < 0 ? 't-best' : car.gap_s3_to_310 < 0.2 ? 't-improve' : 't-slower'}`} style={{ fontSize: 'var(--text-xs)' }}>
                          {fmtGap(car.gap_s3_to_310)}
                        </td>
                        <td className="right">{car.best_speed?.toFixed(1) || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Detailed per-car */}
            <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginBottom: 'var(--space-4)' }}>
              Detailed Lap Times
            </h2>
            {data.sorted?.map((car: any) => (
              <div key={car.car_number} className="panel" style={{ marginBottom: 'var(--space-4)' }}>
                <div className="panel-header">
                  <h3 className="panel-title" style={{ color: car.car_number === '310' ? 'var(--accent)' : 'var(--text-primary)' }}>
                    #{car.car_number}
                  </h3>
                </div>

                {car.full_laps?.length > 0 && (
                  <div style={{ padding: 'var(--space-3) var(--space-4)' }}>
                    <div className="label" style={{ marginBottom: 'var(--space-2)', color: 'var(--timing-session-best)' }}>
                      Full Laps ({car.full_laps.length})
                    </div>
                    <div style={{ overflow: 'auto' }}>
                      <table className="timing-table">
                        <thead>
                          <tr>
                            <th>Lap</th>
                            <th className="right">S1</th>
                            <th className="right">S2</th>
                            <th className="right">S3</th>
                            <th className="right">Total</th>
                            <th className="right">Gap to Best</th>
                            <th>Driver</th>
                            <th>Tyre</th>
                          </tr>
                        </thead>
                        <tbody>
                          {car.full_laps.map((lap: any) => {
                            const gap = lap.total ? lap.total - (car.fastest_lap_time || 0) : 0;
                            return (
                              <tr key={lap.lap_number}>
                                <td style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{lap.lap_number}</td>
                                <td className="right">{fmt(lap.s1_seconds)}</td>
                                <td className="right">{fmt(lap.s2_seconds)}</td>
                                <td className="right">{fmt(lap.s3_seconds)}</td>
                                <td className={`right ${gap < 0.1 ? 't-best' : ''}`} style={{ fontWeight: gap < 0.1 ? 700 : 400 }}>
                                  {fmt(lap.total)}
                                </td>
                                <td className={`right ${gap < 0.1 ? 't-best' : gap < 0.5 ? 't-improve' : 't-slower'}`}>
                                  {gap > 0 ? '+' : ''}{gap.toFixed(3)}s
                                </td>
                                <td className="t-neutral">{lap.driver_name || '—'}</td>
                                <td className="t-neutral">{lap.tire_set_id ? 'Set' : '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {car.incomplete_laps?.length > 0 && (
                  <div style={{ padding: 'var(--space-3) var(--space-4)', borderTop: '1px solid var(--border-subtle)', opacity: 0.6 }}>
                    <div className="label" style={{ marginBottom: 'var(--space-2)', color: 'var(--timing-improve)' }}>
                      Incomplete Laps ({car.incomplete_laps.length})
                    </div>
                    <div style={{ overflow: 'auto' }}>
                      <table className="timing-table">
                        <thead>
                          <tr>
                            <th>Lap</th>
                            <th className="right">S1</th>
                            <th className="right">S2</th>
                            <th className="right">S3</th>
                            <th className="right">Total</th>
                            <th>Missing</th>
                            <th>Driver</th>
                            <th>Tyre</th>
                          </tr>
                        </thead>
                        <tbody>
                          {car.incomplete_laps.map((lap: any) => (
                            <tr key={lap.lap_number}>
                              <td style={{ color: 'var(--text-secondary)' }}>{lap.lap_number}</td>
                              <td className="right">{fmt(lap.s1_seconds)}</td>
                              <td className="right">{fmt(lap.s2_seconds)}</td>
                              <td className="right">{fmt(lap.s3_seconds)}</td>
                              <td className="right">{fmt(lap.total)}</td>
                              <td style={{ color: 'var(--status-danger)' }}>{lap.missing_sectors?.join(', ') || '—'}</td>
                              <td className="t-neutral">{lap.driver_name || '—'}</td>
                              <td className="t-neutral">{lap.tire_set_id ? 'Set' : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {!car.full_laps?.length && !car.incomplete_laps?.length && (
                  <div className="panel-body" style={{ color: 'var(--text-disabled)' }}>No lap data</div>
                )}
              </div>
            ))}
          </>
        ) : (
          <>
            <h2 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, marginTop: 0, marginBottom: 'var(--space-4)' }}>
              Driver Performance — Car #310
            </h2>
            {driverData?.drivers?.length > 0 ? (
              <div style={{ overflow: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                <table className="timing-table">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th className="right">Best S1</th>
                      <th className="right">Best S2</th>
                      <th className="right">Best S3</th>
                      <th className="right">Theoretical Best</th>
                      <th className="right">Laps</th>
                    </tr>
                  </thead>
                  <tbody>
                    {driverData.drivers.map((driver: any) => {
                      const theoretical = (driver.best_s1 || 0) + (driver.best_s2 || 0) + (driver.best_s3 || 0);
                      return (
                        <tr key={driver.driver_name}>
                          <td style={{ fontWeight: 600, color: 'var(--accent)' }}>{driver.driver_name}</td>
                          <td className="right">
                            {fmt(driver.best_s1)}
                            {driver.best_s1_lap && <span className="t-neutral" style={{ fontSize: 'var(--text-xs)', marginLeft: 4 }}>L{driver.best_s1_lap}</span>}
                          </td>
                          <td className="right">
                            {fmt(driver.best_s2)}
                            {driver.best_s2_lap && <span className="t-neutral" style={{ fontSize: 'var(--text-xs)', marginLeft: 4 }}>L{driver.best_s2_lap}</span>}
                          </td>
                          <td className="right">
                            {fmt(driver.best_s3)}
                            {driver.best_s3_lap && <span className="t-neutral" style={{ fontSize: 'var(--text-xs)', marginLeft: 4 }}>L{driver.best_s3_lap}</span>}
                          </td>
                          <td className="right t-best" style={{ fontWeight: 700 }}>{fmt(theoretical)}</td>
                          <td className="right t-neutral">{driver.lap_count}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">No driver data available</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
