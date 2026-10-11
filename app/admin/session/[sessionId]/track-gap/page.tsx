'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import s from './track-gap.module.css';

interface LapTime {
  id: string;
  car_number: string;
  lap_number: number;
  s1_seconds?: number;
  s2_seconds?: number;
  s3_seconds?: number;
  total_lap_seconds?: number;
  driver_name?: string;
  session_id?: string;
  pit_in_seconds?: number | null;
  pit_out_seconds?: number | null;
}

interface CarSummary {
  car_number: string;
  laps: LapTime[];
  lastLap: LapTime | null;
  totalLaps: number;
  bestLapTime: number | null;
  lastLapTime: number | null;
  className: string;
  progress: number; // 0-1 estimated track position
}

type GapType = 'overall' | 'category' | 'track';

function estimateProgress(lap: LapTime | null): number {
  if (!lap) return 0;
  const sectors = [lap.s1_seconds, lap.s2_seconds, lap.s3_seconds];
  const completed = sectors.filter(s => s != null && s > 0).length;
  return completed / 3;
}

function formatGap(seconds: number | null): string {
  if (seconds === null) return '—';
  const abs = Math.abs(seconds);
  const sign = seconds >= 0 ? '+' : '-';
  if (abs >= 60) {
    const mins = Math.floor(abs / 60);
    const secs = abs % 60;
    return `${sign}${mins}:${secs.toFixed(3).padStart(6, '0')}`;
  }
  return `${sign}${abs.toFixed(3)}`;
}

function formatTime(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
  return secs.toFixed(3);
}

export default function SessionTrackGapPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const [carSummaries, setCarSummaries] = useState<CarSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refCarNumber, setRefCarNumber] = useState<string>('');
  const [gapType, setGapType] = useState<GapType>('overall');
  const [hideLapDown, setHideLapDown] = useState(false);
  const [sessionName, setSessionName] = useState('');
  const [isPolling, setIsPolling] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [entryListDrivers, setEntryListDrivers] = useState<Map<string, { driver_1: string | null; driver_2: string | null; class_name: string }>>(new Map());
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [lapRes, sessRes] = await Promise.all([
        fetch(`/api/lap-times?session_id=${sessionId}&t=${Date.now()}`, { cache: 'no-store' }),
        fetch(`/api/sessions?id=${sessionId}`),
      ]);

      if (!lapRes.ok) throw new Error('Failed to fetch lap times');
      const laps: LapTime[] = await lapRes.json();
      const sessions = await sessRes.json();
      const sess = sessions?.[0];
      if (sess?.session_name) setSessionName(sess.session_name);

      // Fetch entry list for class info
      if (sess?.race_id && entryListDrivers.size === 0) {
        try {
          const entryRes = await fetch(`/api/entry-list?race_id=${sess.race_id}`);
          if (entryRes.ok) {
            const entryData = await entryRes.json();
            if (entryData.entries?.length > 0) {
              const map = new Map<string, { driver_1: string | null; driver_2: string | null; class_name: string }>();
              for (const e of entryData.entries) {
                map.set(e.car_number, { driver_1: e.driver_1, driver_2: e.driver_2, class_name: e.class_name || '' });
              }
              setEntryListDrivers(map);
            }
          }
        } catch { /* non-fatal */ }
      }

      // Group by car
      const grouped: Record<string, LapTime[]> = {};
      for (const lap of laps) {
        if (!grouped[lap.car_number]) grouped[lap.car_number] = [];
        grouped[lap.car_number].push(lap);
      }

      // Build summaries sorted by lap count then best lap
      const summaries: CarSummary[] = Object.entries(grouped).map(([carNum, carLaps]) => {
        carLaps.sort((a, b) => a.lap_number - b.lap_number);
        const lastLap = carLaps[carLaps.length - 1] || null;
        const completeLaps = carLaps.filter(l => l.s1_seconds && l.s2_seconds && l.s3_seconds);
        const lapTimes = completeLaps
          .map(l => (l.s1_seconds || 0) + (l.s2_seconds || 0) + (l.s3_seconds || 0))
          .filter(t => t > 0);
        const bestLapTime = lapTimes.length > 0 ? Math.min(...lapTimes) : null;
        const lastComplete = completeLaps[completeLaps.length - 1];
        const lastLapTime = lastComplete ? (lastComplete.s1_seconds || 0) + (lastComplete.s2_seconds || 0) + (lastComplete.s3_seconds || 0) : null;

        return {
          car_number: carNum,
          laps: carLaps,
          lastLap,
          totalLaps: carLaps.length,
          bestLapTime,
          lastLapTime: lastLapTime && lastLapTime > 0 ? lastLapTime : null,
          className: entryListDrivers.get(carNum)?.class_name || '',
          progress: estimateProgress(lastLap),
        };
      });

      // Sort: most laps first, then best lap time
      summaries.sort((a, b) => {
        if (b.totalLaps !== a.totalLaps) return b.totalLaps - a.totalLaps;
        if (a.bestLapTime === null) return 1;
        if (b.bestLapTime === null) return -1;
        return a.bestLapTime - b.bestLapTime;
      });

      setCarSummaries(summaries);
      setLastUpdated(new Date());
      setError(null);

      if (!refCarNumber && summaries.length > 0) {
        setRefCarNumber(summaries[0].car_number);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch data');
    } finally {
      setLoading(false);
    }
  }, [sessionId, refCarNumber, entryListDrivers]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!isPolling) {
      if (pollRef.current) clearInterval(pollRef.current);
      return;
    }
    pollRef.current = setInterval(fetchData, 10000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [isPolling, fetchData]);

  const getGapData = useCallback(() => {
    const refCar = carSummaries.find(c => c.car_number === refCarNumber);
    if (!refCar) return { ref: null, ahead: null, behind: null, aheadGap: null, behindGap: null, refPos: 0 };

    const refIdx = carSummaries.indexOf(refCar);

    if (gapType === 'overall') {
      const ahead = refIdx > 0 ? carSummaries[refIdx - 1] : null;
      const behind = refIdx < carSummaries.length - 1 ? carSummaries[refIdx + 1] : null;
      const aheadGap = ahead?.bestLapTime && refCar.bestLapTime ? refCar.bestLapTime - ahead.bestLapTime : null;
      const behindGap = behind?.bestLapTime && refCar.bestLapTime ? behind.bestLapTime - refCar.bestLapTime : null;
      return { ref: refCar, ahead, behind, aheadGap, behindGap, refPos: refIdx + 1 };
    }

    if (gapType === 'category') {
      const sameClass = carSummaries.filter(c => c.className === refCar.className);
      const classIdx = sameClass.indexOf(refCar);
      const ahead = classIdx > 0 ? sameClass[classIdx - 1] : null;
      const behind = classIdx < sameClass.length - 1 ? sameClass[classIdx + 1] : null;
      const aheadGap = ahead?.bestLapTime && refCar.bestLapTime ? refCar.bestLapTime - ahead.bestLapTime : null;
      const behindGap = behind?.bestLapTime && refCar.bestLapTime ? behind.bestLapTime - refCar.bestLapTime : null;
      return { ref: refCar, ahead, behind, aheadGap, behindGap, refPos: classIdx + 1 };
    }

    // Track gap — nearest by estimated track position
    const refProgress = refCar.progress + refCar.totalLaps;
    let nearestAhead: { car: CarSummary; dist: number } | null = null;
    let nearestBehind: { car: CarSummary; dist: number } | null = null;

    for (const car of carSummaries) {
      if (car.car_number === refCarNumber) continue;
      const carProgress = car.progress + car.totalLaps;
      const diff = carProgress - refProgress;

      if (diff > 0 && (!nearestAhead || diff < nearestAhead.dist)) {
        nearestAhead = { car, dist: diff };
      }
      if (diff < 0 && (!nearestBehind || Math.abs(diff) < Math.abs(nearestBehind.dist))) {
        nearestBehind = { car, dist: diff };
      }
    }

    const ahead = nearestAhead?.car || null;
    const behind = nearestBehind?.car || null;
    const aheadGap = ahead?.lastLapTime && refCar.lastLapTime ? ahead.lastLapTime - refCar.lastLapTime : null;
    const behindGap = behind?.lastLapTime && refCar.lastLapTime ? refCar.lastLapTime - behind.lastLapTime : null;

    return { ref: refCar, ahead, behind, aheadGap, behindGap, refPos: refIdx + 1 };
  }, [carSummaries, refCarNumber, gapType]);

  const gapData = getGapData();

  const renderCard = (
    car: CarSummary | null,
    direction: 'ahead' | 'center' | 'behind',
    gap: number | null,
    position?: number
  ) => {
    if (!car) {
      return (
        <div className={`${s.gapCard} ${s.empty}`}>
          <div className={`${s.gapDirection} ${direction === 'ahead' ? s.ahead : s.behind}`}>
            {direction === 'ahead' ? 'AHEAD' : 'BEHIND'}
          </div>
          <div className={s.carNumber}>—</div>
          <div className={s.gapTime}>—</div>
        </div>
      );
    }

    const entry = entryListDrivers.get(car.car_number);
    const driverName = entry?.driver_1 || '';
    const lapDiff = direction !== 'center' && gapData.ref
      ? car.totalLaps - gapData.ref.totalLaps
      : 0;
    const lapPrefix = Math.abs(lapDiff) > 0 && !hideLapDown ? `${Math.abs(lapDiff)}L ` : '';

    return (
      <div className={`${s.gapCard} ${direction === 'center' ? s.center : direction === 'ahead' ? s.ahead : s.behind}`}>
        <div className={`${s.gapDirection} ${direction === 'ahead' ? s.ahead : direction === 'behind' ? s.behind : s.ref}`}>
          {direction === 'ahead' ? 'AHEAD' : direction === 'behind' ? 'BEHIND' : 'REFERENCE'}
        </div>
        {position !== undefined && (
          <div className={s.carPosition}>P{position}</div>
        )}
        <div className={s.carNumber}>#{car.car_number}</div>
        <div className={s.carName}>{driverName || '—'}</div>
        {car.className && <div className={s.carClass}>{car.className}</div>}
        <div className={s.carMeta}>
          <span>{car.totalLaps} laps</span>
          <span>Best: {formatTime(car.bestLapTime)}</span>
        </div>
        {direction !== 'center' && (
          <>
            <div className={`${s.gapTime} ${direction === 'ahead' ? s.ahead : s.behind}`}>
              {lapPrefix}{formatGap(gap)}
            </div>
            <div className={s.gapLabel}>
              {gapType === 'overall' ? 'Overall Gap (Best Lap)' : gapType === 'category' ? 'Class Gap (Best Lap)' : 'Track Gap (Last Lap)'}
            </div>
          </>
        )}
        {direction === 'center' && (
          <div className={s.carMeta}>
            <span>Last: {formatTime(car.lastLapTime)}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={s.shell}>
      <div className="topbar">
        <button onClick={() => router.push('/admin')} className="btn btn-sm">Home</button>
        <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>
          {sessionName || 'Session'} — Track Gap
        </span>
        <div className="topbar-right">
          <button onClick={() => router.push(`/admin/session/${sessionId}`)} className="btn btn-sm">Timing</button>
          <button onClick={() => router.push(`/admin/session/${sessionId}/track-map`)} className="btn btn-sm">Track Map</button>
          <button className="btn btn-sm btn-primary" disabled>Track Gap</button>
          <button onClick={() => router.push(`/admin/session/${sessionId}/analysis`)} className="btn btn-sm">Analysis</button>
        </div>
      </div>

      <div className={s.controls}>
        <div className={s.controlGroup}>
          <span className={s.controlLabel}>Car</span>
          <select
            className={s.controlSelect}
            value={refCarNumber}
            onChange={e => setRefCarNumber(e.target.value)}
          >
            <option value="">— select —</option>
            {carSummaries.map((car, i) => (
              <option key={car.car_number} value={car.car_number}>
                P{i + 1} #{car.car_number} ({car.totalLaps} laps)
              </option>
            ))}
          </select>
        </div>

        <div className={s.controlGroup}>
          <span className={s.controlLabel}>Gap Type</span>
          <select
            className={s.controlSelect}
            value={gapType}
            onChange={e => setGapType(e.target.value as GapType)}
          >
            <option value="overall">Overall</option>
            <option value="category">Category</option>
            <option value="track">Track</option>
          </select>
        </div>

        {gapType === 'track' && (
          <label className={s.controlToggle}>
            <input type="checkbox" checked={hideLapDown} onChange={e => setHideLapDown(e.target.checked)} />
            Hide lap-down prefix
          </label>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
          <button onClick={() => setIsPolling(!isPolling)} className={`btn btn-sm ${isPolling ? 'btn-primary' : ''}`}>
            {isPolling ? 'Stop Polling' : 'Auto-refresh'}
          </button>
          <button onClick={fetchData} className="btn btn-sm">Refresh</button>
          {lastUpdated && (
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
              {lastUpdated.toLocaleTimeString()}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div style={{ padding: 'var(--space-3) var(--space-6)' }}>
          <div className="alert alert-error">{error}</div>
        </div>
      )}

      {loading ? (
        <div className={s.emptyState}>Loading...</div>
      ) : gapData.ref ? (
        <div className={s.gapContainer}>
          {renderCard(gapData.ahead, 'ahead', gapData.aheadGap)}
          <div className={s.connector}>‹</div>
          {renderCard(gapData.ref, 'center', null, gapData.refPos)}
          <div className={s.connector}>›</div>
          {renderCard(gapData.behind, 'behind', gapData.behindGap)}
        </div>
      ) : (
        <div className={s.emptyState}>
          {carSummaries.length > 0 ? 'Select a reference car' : 'No lap data available'}
        </div>
      )}
    </div>
  );
}
