'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import s from './session.module.css';

interface LapTime {
  id: string;
  car_number: string;
  lap_number: number;
  s1_seconds?: number;
  s2_seconds?: number;
  s3_seconds?: number;
  total_lap_seconds?: number;
  s1_speed_kmh?: number;
  s2_speed_kmh?: number;
  s3_speed_kmh?: number;
  driver_name?: string;
  driver_index?: number | null;
  tire_compound?: string;
  tire_set_id?: string | null;
  comment?: string | null;
  session_id?: string;
  imported_at: string;
  pit_in_seconds?: number | null;
  pit_out_seconds?: number | null;
}

interface Outing {
  index: number;
  laps: LapTime[];
}

interface RaceControlMessage {
  id: string;
  session_id: string;
  timestamp: string | null;
  message: string;
  message_type: string | null;
}

interface CarLaps { [carNumber: string]: LapTime[]; }

interface Car {
  id: string;
  car_number: number;
  driver_1_name?: string;
  driver_2_name?: string;
}

interface TireSet {
  id: string;
  car_id: string;
  set_number: number;
  compound: 'slick' | 'wet';
  condition?: string;
  total_mileage_km?: number;
  race_id?: string;
}

export default function SessionDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const [sessionName, setSessionName] = useState('');
  const [raceId, setRaceId] = useState<string | null>(null);
  const [lapTimes, setLapTimes] = useState<CarLaps>({});
  const [cars, setCars] = useState<Car[]>([]);
  const [tireSets, setTireSets] = useState<TireSet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [newLapsCount, setNewLapsCount] = useState(0);
  const [isMounted, setIsMounted] = useState(false);
  const [syncProgress, setSyncProgress] = useState({ filesProcessed: 0, totalFiles: 0, percentage: 0 });
  const [fuelData, setFuelData] = useState<any>({});
  const [showFuelForm, setShowFuelForm] = useState<string | null>(null);
  const [startingFuel, setStartingFuel] = useState<{ [carNumber: string]: number }>({});
  const [showScanCars, setShowScanCars] = useState(false);
  const [availableCars, setAvailableCars] = useState<any>(null);
  const [syncMode, setSyncMode] = useState<'my-cars' | 'all-cars'>('my-cars');
  const [raceControlMessages, setRaceControlMessages] = useState<RaceControlMessage[]>([]);
  const [showRaceControl, setShowRaceControl] = useState(false);
  const [editingComment, setEditingComment] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const syncModeRef = useRef<'my-cars' | 'all-cars'>('my-cars');
  const [fuelConsumptionPerCar, setFuelConsumptionPerCar] = useState<{ [carNumber: string]: number | null }>({});

  // Countdown timer state
  const [sessionSchedule, setSessionSchedule] = useState<{
    scheduled_start: string | null;
    scheduled_end: string | null;
    delay_minutes: number;
    estimated_lap_time_seconds: number | null;
  }>({ scheduled_start: null, scheduled_end: null, delay_minutes: 0, estimated_lap_time_seconds: null });
  const [countdown, setCountdown] = useState<{ remaining: number; status: 'before' | 'live' | 'ended' | 'red-flag'; estLaps: number | null } | null>(null);

  // Sibling sessions for navbar
  const [siblingSessions, setSiblingSessions] = useState<{ id: string; session_name: string }[]>([]);

  // Entry list driver map (from SFTP) — covers all cars including competitors
  const [entryListDrivers, setEntryListDrivers] = useState<Map<string, { driver_1: string | null; driver_2: string | null }>>(new Map());

  // ---- Data fetchers (unchanged logic) ----
  const fetchLapTimes = useCallback(async () => {
    try {
      const response = await fetch(`/api/lap-times?session_id=${sessionId}&t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to fetch lap times');
      const data = await response.json();
      const grouped = data.reduce((acc: CarLaps, lap: LapTime) => {
        if (!acc[lap.car_number]) acc[lap.car_number] = [];
        acc[lap.car_number].push(lap);
        return acc;
      }, {});
      Object.keys(grouped).forEach(carNum => {
        grouped[carNum].sort((a: LapTime, b: LapTime) => a.lap_number - b.lap_number);
      });
      setLapTimes(prev => {
        const merged = { ...grouped };
        Object.keys(prev).forEach(carNum => {
          if (merged[carNum]) {
            merged[carNum] = merged[carNum].map((newLap: LapTime) => {
              const oldLap = prev[carNum].find(l => l.id === newLap.id);
              return { ...newLap, driver_name: newLap.driver_name || oldLap?.driver_name || null, tire_set_id: newLap.tire_set_id || oldLap?.tire_set_id || null };
            });
          }
        });
        return merged;
      });
      setLastUpdated(new Date());
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to fetch lap times'); }
    finally { setLoading(false); }
  }, [sessionId]);

  const raceIdRef = useRef<string | null>(null);
  useEffect(() => { raceIdRef.current = raceId; }, [raceId]);

  const fetchCars = useCallback(async (rid?: string) => {
    try {
      const effectiveRaceId = rid || raceIdRef.current;
      const tireUrl = effectiveRaceId ? `/api/tire-sets?race_id=${effectiveRaceId}` : '/api/tire-sets';
      const [carsRes, tireSetsRes] = await Promise.all([fetch('/api/cars'), fetch(tireUrl)]);
      if (!carsRes.ok || !tireSetsRes.ok) throw new Error('Failed to fetch data');
      setCars(await carsRes.json());
      setTireSets(await tireSetsRes.json());
    } catch (err) { console.error('Failed to fetch cars:', err); }
  }, []);

  const fetchRaceControlMessages = useCallback(async () => {
    try {
      const response = await fetch(`/api/race-control-messages?session_id=${sessionId}`);
      if (!response.ok) throw new Error('Failed to fetch messages');
      const data = await response.json();
      setRaceControlMessages(Array.isArray(data) ? data : []);
    } catch (err) { console.error('Failed to fetch race control messages:', err); }
  }, [sessionId]);

  const updateLapComment = useCallback(async (lapId: string, comment: string | null) => {
    try {
      const response = await fetch(`/api/lap-times/${lapId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment, sessionId }),
      });
      if (!response.ok) throw new Error('Failed to update comment');
      setLapTimes(prev => {
        const updated = { ...prev };
        Object.keys(updated).forEach(carNum => {
          updated[carNum] = updated[carNum].map(lap => lap.id === lapId ? { ...lap, comment } : lap);
        });
        return updated;
      });
      setEditingComment(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to update comment'); }
  }, [sessionId]);

  const updateLapTime = useCallback(async (lapId: string, field: 'driver_name' | 'tire_set_id', value: string | null) => {
    try {
      const response = await fetch(`/api/lap-times/${lapId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value, sessionId }),
      });
      if (!response.ok) throw new Error((await response.json()).error || 'Failed to update');
      const responseData = await response.json();
      const updatedLap = Array.isArray(responseData) ? responseData[0] : responseData;
      await fetchCars();
      setLapTimes(prev => {
        const updated = { ...prev };
        Object.keys(updated).forEach(carNum => {
          const idx = updated[carNum].findIndex(l => l.id === lapId);
          if (idx < 0) return;
          const target = updated[carNum][idx];
          updated[carNum][idx] = { ...target, ...updatedLap };
          if (field === 'tire_set_id') {
            const oldTire = target.tire_set_id;
            for (let i = idx + 1; i < updated[carNum].length; i++) {
              const lap = updated[carNum][i];
              if (lap.tire_set_id && lap.tire_set_id !== oldTire && lap.tire_set_id !== value) break;
              updated[carNum][i] = { ...lap, tire_set_id: value || undefined };
            }
          }
        });
        return updated;
      });
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to update'); }
  }, [fetchCars, sessionId]);

  const fetchFuelData = useCallback(async (carNumber: string) => {
    try {
      const response = await fetch(`/api/fuel-calculator?session_id=${sessionId}&car_number=${carNumber}`);
      if (!response.ok) throw new Error('Failed to fetch fuel data');
      const data = await response.json();
      setFuelData((prev: any) => ({ ...prev, [carNumber]: data }));
    } catch (err) { console.error('[fetchFuelData] Error:', err); }
  }, [sessionId]);

  const fetchCarFuelConsumption = useCallback(async (carNumber: string) => {
    try {
      const response = await fetch(`/api/car-fuel-consumption?session_id=${sessionId}&car_number=${carNumber}`);
      if (!response.ok) throw new Error('Failed to fetch fuel consumption');
      const data = await response.json();
      setFuelConsumptionPerCar((prev: any) => ({ ...prev, [carNumber]: data.fuel_consumption_per_lap ?? null }));
    } catch (err) { console.error('Failed to fetch fuel consumption:', err); }
  }, [sessionId]);

  const saveCarFuelConsumption = useCallback(async (carNumber: string, consumption: number | null) => {
    try {
      const response = await fetch('/api/car-fuel-consumption', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, car_number: carNumber, fuel_consumption_per_lap: consumption }),
      });
      if (!response.ok) throw new Error('Failed to save fuel consumption');
      setFuelConsumptionPerCar((prev: any) => ({ ...prev, [carNumber]: consumption }));
      await fetchFuelData(carNumber);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save fuel consumption'); }
  }, [sessionId, fetchFuelData]);

  const saveStartingFuel = useCallback(async (carNumber: string, fuel: number) => {
    try {
      const response = await fetch('/api/car-fuel-initial', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, car_number: carNumber, initial_fuel_liters: fuel }),
      });
      if (!response.ok) throw new Error('Failed to save starting fuel');
      await fetchFuelData(carNumber);
    } catch (err) { console.error('Failed to save starting fuel:', err); }
  }, [sessionId, fetchFuelData]);

  const fetchStartingFuel = useCallback(async () => {
    try {
      const response = await fetch(`/api/car-fuel-initial?session_id=${sessionId}`);
      if (!response.ok) throw new Error('Failed to fetch starting fuel');
      const data = await response.json();
      const fuelMap: { [carNumber: string]: number } = {};
      data.forEach((item: any) => { fuelMap[item.car_number] = item.initial_fuel_liters; });
      setStartingFuel(fuelMap);
      Object.keys(fuelMap).forEach(carNum => { fetchFuelData(carNum); fetchCarFuelConsumption(carNum); });
    } catch (err) { console.error('Failed to fetch starting fuel:', err); }
  }, [sessionId, fetchFuelData, fetchCarFuelConsumption]);

  const addFuelAtLap = useCallback(async (carNumber: string, lapNumber: number, fuelAdded: number) => {
    try {
      const currentFuel = (fuelData[carNumber]?.laps?.find((l: any) => l.lap_number === lapNumber)?.fuel_in_car || 0) + fuelAdded;
      const response = await fetch('/api/fuel-logs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId, car_number: carNumber, lap_number: lapNumber, fuel_added_liters: fuelAdded, fuel_total_liters: currentFuel }),
      });
      if (!response.ok) throw new Error('Failed to add fuel');
      await fetchFuelData(carNumber);
      setShowFuelForm(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to add fuel'); }
  }, [sessionId, fuelData, fetchFuelData]);

  const scanAvailableCars = useCallback(async () => {
    try {
      setError(null);
      const sessionResponse = await fetch(`/api/sessions?id=${sessionId}`);
      if (!sessionResponse.ok) throw new Error('Failed to get session info');
      const sessions = await sessionResponse.json();
      const session = sessions[0];
      if (!session?.race_id) throw new Error('Session has no associated race');
      const response = await fetch(`/api/sftp/scan-available-cars?race_id=${session.race_id}`);
      if (!response.ok) throw new Error((await response.json()).error || 'Failed to scan cars');
      setAvailableCars(await response.json());
      setShowScanCars(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to scan available cars'); }
  }, [sessionId]);

  const createCarsFromSFTP = useCallback(async (carNumbers: string[]) => {
    try {
      setError(null);
      const response = await fetch('/api/cars/create-from-sftp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ car_numbers: carNumbers }),
      });
      if (!response.ok) throw new Error('Failed to create cars');
      setShowScanCars(false);
      await fetchCars();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create cars'); }
  }, [fetchCars]);

  const mergeLapsIntoState = useCallback((newLaps: LapTime[]) => {
    if (newLaps.length === 0) return;
    setLapTimes(prev => {
      const merged = { ...prev };
      for (const lap of newLaps) {
        const carNum = lap.car_number;
        if (!merged[carNum]) merged[carNum] = [];
        const existing = merged[carNum].findIndex(l => l.lap_number === lap.lap_number);
        if (existing >= 0) {
          const p = merged[carNum][existing];
          merged[carNum][existing] = { ...lap, id: p.id, driver_name: p.driver_name, tire_set_id: p.tire_set_id, comment: p.comment, imported_at: p.imported_at };
        } else {
          merged[carNum].push({ ...lap, id: lap.session_id + '-' + lap.car_number + '-' + lap.lap_number, imported_at: new Date().toISOString() });
          merged[carNum].sort((a, b) => a.lap_number - b.lap_number);
        }
      }
      return merged;
    });
  }, []);

  const startSSESync = useCallback(async (mode: 'my-cars' | 'all-cars') => {
    try {
      setIsSyncing(true); setIsPolling(true); setError(null);
      setSyncProgress({ filesProcessed: 0, totalFiles: 0, percentage: 0 });
      const response = await fetch(`/api/sessions/${sessionId}/lap-times-from-sftp?mode=${mode}`, { method: 'POST' });
      if (!response.ok || !response.body) throw new Error('Failed to start sync stream');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        let eventType = '';
        for (const line of lines) {
          if (line.startsWith('event: ')) { eventType = line.slice(7); }
          else if (line.startsWith('data: ') && eventType) {
            try {
              const data = JSON.parse(line.slice(6));
              if (eventType === 'batch') {
                mergeLapsIntoState(data.laps || []);
                if (data.messages?.length > 0) {
                  setRaceControlMessages(prev => {
                    const ids = new Set(prev.map(m => `${m.timestamp}|${m.message}`));
                    const newMsgs = data.messages.filter((m: any) => !ids.has(`${m.timestamp}|${m.message}`)).map((m: any, i: number) => ({ ...m, id: m.id || `sse-${Date.now()}-${i}` }));
                    return [...prev, ...newMsgs];
                  });
                }
                setSyncProgress({ filesProcessed: data.filesProcessed, totalFiles: data.totalFiles, percentage: data.percentage });
              } else if (eventType === 'progress') {
                setSyncProgress({ filesProcessed: data.filesProcessed, totalFiles: data.totalFiles, percentage: data.percentage });
              } else if (eventType === 'error') { setError(data.error); }
              else if (eventType === 'done') { setSyncProgress({ filesProcessed: data.filesProcessed, totalFiles: data.filesProcessed, percentage: 100 }); }
            } catch { /* ignore parse errors */ }
            eventType = '';
          }
        }
      }
      setIsSyncing(false);
      setLastUpdated(new Date());
      await fetchLapTimes();
      await fetchCars();
      Object.keys(startingFuel).forEach(carNum => { fetchFuelData(carNum); });
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to sync SFTP'); setIsSyncing(false); }
  }, [sessionId, mergeLapsIntoState, fetchLapTimes, fetchCars, fetchFuelData, startingFuel]);

  useEffect(() => { syncModeRef.current = syncMode; }, [syncMode]);

  useEffect(() => {
    setIsMounted(true);
    fetch(`/api/sessions?id=${sessionId}`).then(r => r.json()).then(async (data) => {
      const sess = data?.[0];
      if (sess?.session_name) setSessionName(sess.session_name);
      if (sess?.race_id) {
        setRaceId(sess.race_id);
        // Fetch sibling sessions
        try {
          const sibRes = await fetch(`/api/sessions?race_id=${sess.race_id}`);
          if (sibRes.ok) {
            const sibData = await sibRes.json();
            setSiblingSessions(Array.isArray(sibData) ? sibData.map((s: any) => ({ id: s.id, session_name: s.session_name })) : []);
          }
        } catch { /* ignore */ }
      }
      fetchCars(sess?.race_id);

      // Fetch schedule data + race lap time + entry list
      let estLapTime: number | null = null;
      if (sess?.race_id) {
        try {
          const racesRes = await fetch('/api/races');
          const races = await racesRes.json();
          const race = Array.isArray(races) ? races.find((r: any) => r.id === sess.race_id) : null;
          estLapTime = race?.estimated_lap_time_seconds || null;
        } catch { /* ignore */ }

        // Fetch entry list for driver names
        try {
          const entryRes = await fetch(`/api/entry-list?race_id=${sess.race_id}`);
          if (entryRes.ok) {
            const entryData = await entryRes.json();
            if (entryData.entries?.length > 0) {
              const map = new Map<string, { driver_1: string | null; driver_2: string | null }>();
              for (const e of entryData.entries) {
                map.set(e.car_number, { driver_1: e.driver_1, driver_2: e.driver_2 });
              }
              setEntryListDrivers(map);
            }
          }
        } catch { /* non-fatal */ }
      }
      setSessionSchedule({
        scheduled_start: sess?.scheduled_start || null,
        scheduled_end: sess?.scheduled_end || null,
        delay_minutes: sess?.delay_minutes || 0,
        estimated_lap_time_seconds: estLapTime,
      });
    }).catch(() => { fetchCars(raceId || undefined); });
    fetchLapTimes(); fetchStartingFuel(); fetchRaceControlMessages();
  }, [fetchLapTimes, fetchCars, fetchStartingFuel, fetchRaceControlMessages]);

  useEffect(() => {
    if (!isPolling || isSyncing) return;
    const interval = setInterval(() => { startSSESync(syncModeRef.current); }, 15000);
    return () => clearInterval(interval);
  }, [isPolling, isSyncing, startSSESync]);

  useEffect(() => {
    if (newLapsCount > 0) { const timer = setTimeout(() => setNewLapsCount(0), 3000); return () => clearTimeout(timer); }
  }, [newLapsCount]);

  // Countdown timer tick
  // For qualifying sessions, red flags pause the timer
  const isQualifying = /qual/i.test(sessionName);

  // Compute total red-flag-stopped seconds from race control messages (for qualifying)
  const redFlagPauseSeconds = React.useMemo(() => {
    if (!isQualifying) return 0;
    // Find pairs of red flag → green/chequered flag to compute paused durations
    const flagMsgs = raceControlMessages
      .filter(m => m.message_type === 'flag')
      .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));

    let totalPauseMs = 0;
    let redStart: number | null = null;

    for (const msg of flagMsgs) {
      const isRed = /^red/i.test(msg.message);
      const isResume = /^green/i.test(msg.message) || /^chequered/i.test(msg.message);
      const ts = msg.timestamp ? new Date(msg.timestamp).getTime() : null;
      if (!ts || isNaN(ts)) continue;

      if (isRed && redStart === null) {
        redStart = ts;
      } else if (isResume && redStart !== null) {
        totalPauseMs += ts - redStart;
        redStart = null;
      }
    }

    // If still red-flagged (no resume), pause from red start to now
    if (redStart !== null) {
      totalPauseMs += Date.now() - redStart;
    }

    return Math.floor(totalPauseMs / 1000);
  }, [isQualifying, raceControlMessages]);

  // Is the session currently red-flagged?
  const isCurrentlyRedFlagged = React.useMemo(() => {
    if (!isQualifying) return false;
    const flagMsgs = raceControlMessages
      .filter(m => m.message_type === 'flag')
      .sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
    if (flagMsgs.length === 0) return false;
    const lastFlag = flagMsgs[flagMsgs.length - 1];
    return /^red/i.test(lastFlag.message);
  }, [isQualifying, raceControlMessages]);

  useEffect(() => {
    if (!sessionSchedule.scheduled_end) { setCountdown(null); return; }

    const parseAsLocal = (iso: string) => {
      const stripped = iso.replace(/([+-]\d{2}(:\d{2})?|Z)$/, '');
      return new Date(stripped).getTime();
    };

    const tick = () => {
      const now = Date.now();
      const delay = (sessionSchedule.delay_minutes || 0) * 60000;
      const start = sessionSchedule.scheduled_start ? parseAsLocal(sessionSchedule.scheduled_start) + delay : null;
      const end = parseAsLocal(sessionSchedule.scheduled_end!) + delay + (redFlagPauseSeconds * 1000);

      let status: 'before' | 'live' | 'ended' | 'red-flag';
      let remaining: number;

      if (start && now < start) {
        status = 'before';
        remaining = Math.max(0, Math.floor((start - now) / 1000));
      } else if (now >= end) {
        status = 'ended';
        remaining = 0;
      } else {
        status = isCurrentlyRedFlagged ? 'red-flag' : 'live';
        remaining = Math.max(0, Math.floor((end - now) / 1000));
      }

      const estLapTime = sessionSchedule.estimated_lap_time_seconds;
      const estLaps = (status === 'live' && estLapTime && estLapTime > 0)
        ? Math.floor(remaining / estLapTime)
        : null;

      setCountdown({ remaining, status, estLaps });
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [sessionSchedule, redFlagPauseSeconds, isCurrentlyRedFlagged]);

  // ---- Formatters ----
  const fmt = (seconds?: number | null) => {
    if (!seconds) return '—';
    const m = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return `${m}:${sec.toFixed(3).padStart(6, '0')}`;
  };

  const fmtSpeed = (speed?: number | null) => speed ? speed.toFixed(1) : '—';

  const calcTotal = (s1?: number | null, s2?: number | null, s3?: number | null) => {
    const total = (s1 || 0) + (s2 || 0) + (s3 || 0);
    return total > 0 ? total : null;
  };

  const fuelColor = (level: number) => level < 3 ? 'fuel-gauge-critical' : level < 8 ? 'fuel-gauge-low' : 'fuel-gauge-ok';

  // Group laps into outings: an outing starts at a pit-out lap and ends at a pit-in lap
  const groupIntoOutings = (laps: LapTime[]): Outing[] => {
    if (laps.length === 0) return [];
    const outings: Outing[] = [];
    let currentLaps: LapTime[] = [];
    let outingIndex = 1;

    for (const lap of laps) {
      // A pit-out on this lap means we start a new outing
      if (lap.pit_out_seconds != null && currentLaps.length > 0) {
        outings.push({ index: outingIndex++, laps: currentLaps });
        currentLaps = [];
      }
      currentLaps.push(lap);
    }

    // Push the last outing
    if (currentLaps.length > 0) {
      outings.push({ index: outingIndex, laps: currentLaps });
    }

    return outings;
  };

  return (
    <div className={s.shell}>
      {/* Top bar */}
      <div className="topbar">
        <button onClick={() => router.push('/admin')} className="btn btn-sm">Home</button>
        <div className={s.sessionNav}>
          {siblingSessions.map(sib => (
            <button
              key={sib.id}
              onClick={() => { if (sib.id !== sessionId) router.push(`/admin/session/${sib.id}`); }}
              className={`${s.sessionNavItem} ${sib.id === sessionId ? s.sessionNavActive : ''}`}
            >
              {sib.session_name}
            </button>
          ))}
          {siblingSessions.length === 0 && (
            <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>
              {sessionName || 'Session'}
            </span>
          )}
        </div>
        {isPolling && !isSyncing && <div className="live-dot" />}
        {isSyncing && (
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)', color: 'var(--status-warning)' }}>
            SYNCING {syncProgress.percentage}%
          </span>
        )}
        <div className="topbar-right">
          <span className="topbar-user" style={{ fontSize: 'var(--text-xs)' }}>
            {Object.values(lapTimes).reduce((sum, laps) => sum + laps.length, 0)} laps
          </span>
          <span className="topbar-user" style={{ fontSize: 'var(--text-xs)' }}>
            {isMounted ? lastUpdated.toLocaleTimeString() : '...'}
          </span>
          <button onClick={() => router.push(`/admin/session/${sessionId}/analysis`)} className="btn btn-primary btn-sm">
            Analysis
          </button>
        </div>
      </div>

      {/* Control strip */}
      <div className={s.controlStrip}>
        <button onClick={() => startSSESync(syncMode)} disabled={isSyncing} className="btn btn-sm">
          {isSyncing ? 'Syncing...' : `Sync ${syncMode === 'all-cars' ? 'All' : 'My Cars'}`}
        </button>
        <button onClick={async () => {
          try { setIsSyncing(true); setError(null); await fetch(`/api/sessions/${sessionId}/clear-processed-files`, { method: 'POST' }); await startSSESync(syncMode); }
          catch (err) { setError(err instanceof Error ? err.message : 'Failed'); setIsSyncing(false); }
        }} disabled={isSyncing} className="btn btn-sm">
          Re-read All
        </button>
        <button onClick={scanAvailableCars} disabled={isSyncing} className="btn btn-sm">
          Scan Cars
        </button>
        <button onClick={() => setShowRaceControl(!showRaceControl)}
          className={`btn btn-sm ${showRaceControl ? 'btn-primary' : ''}`}>
          Race Control ({raceControlMessages.length})
        </button>
        <button onClick={() => setIsPolling(!isPolling)}
          className={`btn btn-sm ${isPolling ? 'btn-primary' : ''}`}>
          {isPolling ? 'Stop Polling' : 'Start Polling'}
        </button>
        <button onClick={fetchLapTimes} className="btn btn-sm">Refresh</button>
      </div>

      {error && (
        <div style={{ padding: '0 var(--space-6)' }}>
          <div className="alert alert-error">{error}
            <button onClick={() => setError(null)} className="btn btn-sm btn-icon" style={{ marginLeft: 'auto' }}>✕</button>
          </div>
        </div>
      )}

      {/* Sync progress */}
      {isSyncing && (
        <div className={s.syncBar}>
          <div className={s.syncLabel}>Processing: {syncProgress.filesProcessed} files</div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${syncProgress.percentage}%` }} />
          </div>
          <div className={s.syncNote}>Importing timing data from SFTP</div>
        </div>
      )}

      {/* Race control */}
      {showRaceControl && (
        <div className={s.rcPanel}>
          <div className={s.rcTitle}>Race Control Messages</div>
          {raceControlMessages.length === 0 ? (
            <div style={{ color: 'var(--text-disabled)', fontSize: 'var(--text-sm)' }}>No messages yet</div>
          ) : (
            <div className={s.rcList}>
              {raceControlMessages.map(msg => (
                <div key={msg.id} className="rc-message">
                  <span className="rc-message-time">{msg.timestamp ? msg.timestamp.split(' ').pop() : '--:--:--'}</span>
                  <span className="rc-message-text">{msg.message}</span>
                  {msg.message_type && msg.message_type !== 'flag' && (
                    <span className="rc-message-type">{msg.message_type}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Timing data */}
      <div>
        {loading && Object.keys(lapTimes).length === 0 ? (
          <div className="loading-state">Loading timing data...</div>
        ) : Object.keys(lapTimes).length === 0 ? (
          <div className="empty-state">No lap times recorded — sync from SFTP to import</div>
        ) : (
          Object.entries(lapTimes)
            .filter(([carNumber]) => carNumber === '310')
            .map(([carNumber, laps]) => {
              const car = cars.find(c => String(c.car_number) === carNumber);
              const carTireSets = tireSets.filter(ts => ts.car_id === car?.id);
              const entryDrivers = entryListDrivers.get(carNumber);
              const d1 = car?.driver_1_name || entryDrivers?.driver_1 || null;
              const d2 = car?.driver_2_name || entryDrivers?.driver_2 || null;
              const drivers = [d1, d2].filter((d): d is string => Boolean(d));

              return (
                <div key={carNumber} className={s.carSection}>
                  {/* Car info + countdown row */}
                  <div className={s.carTopRow}>
                    {/* Left: car + tyres */}
                    <div className={s.carTopLeft}>
                      <div className={s.carHeader}>
                        <div className={s.carNum}>#{carNumber}</div>
                        <div>
                          <div className={s.carLabel}>Car</div>
                          {drivers.length > 0 && <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
                            {d1}{d2 ? ` / ${d2}` : ''}
                          </div>}
                        </div>
                      </div>

                      {/* Tire strip */}
                      {carTireSets.length > 0 && (
                        <div className={s.tireStrip}>
                          {carTireSets.map(ts => {
                            const km = ts.total_mileage_km || 0;
                            const condition = km === 0 ? 'new' : km < 20 ? 'good' : km < 50 ? 'used' : km < 150 ? 'worn' : 'end-of-life';
                            const conditionColor = km === 0 ? 'var(--flag-green)' : km < 20 ? 'var(--flag-green)' : km < 50 ? 'var(--status-warning)' : km < 150 ? 'var(--timing-slower)' : 'var(--status-danger)';
                            return (
                            <div key={ts.id} className={s.tireChip}>
                              <div className={s.tireChipHeader}>
                                <span className={s.tireChipSet}>SET {ts.set_number}</span>
                                <span className={`tag ${ts.compound === 'slick' ? 'tag-slick' : 'tag-wet'}`}>{ts.compound}</span>
                              </div>
                              <div className={s.tireChipMileage}>
                                <strong>{km.toFixed(1)}</strong> km
                              </div>
                              <div className={s.tireChipCondition} style={{ color: conditionColor }}>{condition}</div>
                            </div>
                          );})}
                        </div>
                      )}
                    </div>

                    {/* Right: countdown */}
                    {countdown && (
                      <div className={s.countdownBlock} data-status={countdown.status}>
                        <div className={s.countdownLabel}>
                          {countdown.status === 'before' ? 'SESSION STARTS IN' : countdown.status === 'red-flag' ? '🔴 RED FLAG — STOPPED' : countdown.status === 'live' ? 'TIME REMAINING' : 'SESSION ENDED'}
                        </div>
                        <div className={s.countdownTime}>
                          {countdown.remaining > 0 ? (
                            <>
                              {Math.floor(countdown.remaining / 3600) > 0 && (
                                <>{Math.floor(countdown.remaining / 3600)}<span className={s.countdownSep}>:</span></>
                              )}
                              {String(Math.floor((countdown.remaining % 3600) / 60)).padStart(2, '0')}
                              <span className={s.countdownSep}>:</span>
                              {String(countdown.remaining % 60).padStart(2, '0')}
                            </>
                          ) : (
                            'FINISHED'
                          )}
                        </div>
                        {countdown.estLaps !== null && countdown.estLaps > 0 && (
                          <div className={s.countdownLaps}>~{countdown.estLaps} laps remaining</div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Fuel status bar */}
                  {(() => {
                    const fuelLaps = fuelData[carNumber]?.laps;
                    const lastLapFuel = fuelLaps?.length > 0 ? fuelLaps[fuelLaps.length - 1]?.fuel_in_car ?? 0 : (startingFuel[carNumber] ?? 0);
                    const maxFuel = 120;
                    const pct = Math.max(0, Math.min(100, (lastLapFuel / maxFuel) * 100));
                    const barColor = lastLapFuel < 10 ? 'var(--status-danger)' : lastLapFuel < 25 ? 'var(--status-warning)' : 'var(--flag-green)';
                    return (
                      <div className={s.fuelStatusBar}>
                        <div className={s.fuelStatusLabel}>
                          <span>FUEL</span>
                          <span className={s.fuelStatusValue} style={{ color: barColor }}>{lastLapFuel.toFixed(1)} L</span>
                        </div>
                        <div className={s.fuelStatusTrack}>
                          <div className={s.fuelStatusFill} style={{ width: `${pct}%`, background: barColor }} />
                        </div>
                      </div>
                    );
                  })()}

                  {/* Timing table grouped by outings */}
                  <div className={s.tableWrap}>
                    <table className="timing-table">
                      <thead>
                        <tr>
                          <th>Lap</th>
                          <th>Driver</th>
                          <th>Tyres</th>
                          <th className="right">Fuel</th>
                          <th className="right">S1</th>
                          <th className="right">S1 Spd</th>
                          <th className="right">S2</th>
                          <th className="right">S2 Spd</th>
                          <th className="right">S3</th>
                          <th className="right">S3 Spd</th>
                          <th className="right">Total</th>
                          <th>Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {groupIntoOutings(laps).map((outing) => {
                          const outingLapCount = outing.laps.length;
                          const hasPitIn = outing.laps[outingLapCount - 1]?.pit_in_seconds != null;
                          const hasPitOut = outing.laps[0]?.pit_out_seconds != null;
                          return (
                          <React.Fragment key={`outing-${outing.index}`}>
                            {/* Pit stop row between outings (outing 2+) */}
                            {outing.index > 1 && (
                              <tr className={s.pitStopRow}>
                                <td colSpan={12}>
                                  <div className={s.pitStopContent}>
                                    <span className={s.pitStopLabel}>🔧 PIT STOP</span>
                                    <div className={s.pitStopControls}>
                                      <div className={s.pitStopField}>
                                        <label>Fuel Added (L)</label>
                                        <div className={s.pitStopInputRow}>
                                          <input type="number" placeholder="0" id={`pit-fuel-${carNumber}-${outing.index}`}
                                            defaultValue="" />
                                          <button onClick={() => {
                                            const input = document.getElementById(`pit-fuel-${carNumber}-${outing.index}`) as HTMLInputElement;
                                            const v = parseFloat(input.value);
                                            if (v > 0) {
                                              // Add fuel at the pit-in lap (last lap of previous outing)
                                              const pitInLap = outing.laps[0].lap_number;
                                              addFuelAtLap(carNumber, pitInLap, v);
                                            }
                                          }} className="btn btn-primary btn-sm">Add</button>
                                        </div>
                                      </div>
                                      <div className={s.pitStopField}>
                                        <label>Tyres</label>
                                        {(() => {
                                          const firstLap = outing.laps[0];
                                          const selected = carTireSets.find(ts => ts.id === firstLap?.tire_set_id);
                                          return (
                                            <select value={firstLap?.tire_set_id || ''} onChange={e => {
                                              if (firstLap) updateLapTime(firstLap.id, 'tire_set_id', e.target.value || null);
                                            }}
                                              className={s.pitStopSelect}
                                              style={{ color: selected?.compound === 'slick' ? '#f87171' : selected?.compound === 'wet' ? '#60a5fa' : undefined }}>
                                              <option value="">— no change —</option>
                                              {carTireSets.map(ts => <option key={ts.id} value={ts.id}>Set {ts.set_number} ({ts.compound})</option>)}
                                            </select>
                                          );
                                        })()}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                            <tr className={s.outingHeader}>
                              <td colSpan={12}>
                                <div className={s.outingHeaderContent}>
                                  <div>
                                    <span className={s.outingLabel}>Outing {outing.index}</span>
                                    <span className={s.outingMeta}>
                                      {outingLapCount} lap{outingLapCount !== 1 ? 's' : ''}
                                      {hasPitOut && <span className={s.outingPitBadge}>PIT OUT</span>}
                                      {hasPitIn && <span className={s.outingPitBadge}>PIT IN</span>}
                                    </span>
                                  </div>
                                  {outing.index === 1 && (
                                    <div className={s.pitStopControls}>
                                      <div className={s.pitStopField}>
                                        <label>Starting Fuel (L)</label>
                                        <input type="number" value={startingFuel[carNumber] ?? ''}
                                          onChange={e => { const v = parseFloat(e.target.value) || 0; setStartingFuel(prev => ({ ...prev, [carNumber]: v })); saveStartingFuel(carNumber, v); }}
                                          placeholder="0" className={s.pitStopSelect} style={{ width: 80 }} />
                                      </div>
                                      <div className={s.pitStopField}>
                                        <label>Starting Tyres</label>
                                        {(() => {
                                          const firstLap = outing.laps[0];
                                          const selected = carTireSets.find(ts => ts.id === firstLap?.tire_set_id);
                                          return (
                                            <select value={firstLap?.tire_set_id || ''} onChange={e => {
                                              if (firstLap) updateLapTime(firstLap.id, 'tire_set_id', e.target.value || null);
                                            }}
                                              className={s.pitStopSelect}
                                              style={{ color: selected?.compound === 'slick' ? '#f87171' : selected?.compound === 'wet' ? '#60a5fa' : undefined }}>
                                              <option value="">—</option>
                                              {carTireSets.map(ts => <option key={ts.id} value={ts.id}>Set {ts.set_number} ({ts.compound})</option>)}
                                            </select>
                                          );
                                        })()}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {outing.laps.map((lap, lapIdx) => {
                              const isPitInLap = lap.pit_in_seconds != null;
                              const isPitOutLap = lap.pit_out_seconds != null;
                              const tireSet = carTireSets.find(ts => ts.id === lap.tire_set_id);
                              return (
                              <tr key={lap.id} className={`${s.newLap} ${isPitInLap ? s.pitInRow : ''} ${isPitOutLap ? s.pitOutRow : ''}`}>
                                <td style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>
                                  {lap.lap_number}
                                  {isPitInLap && <span className={s.pitIndicator} title="Pit In">⬇</span>}
                                  {isPitOutLap && <span className={s.pitIndicator} title="Pit Out">⬆</span>}
                                </td>
                                <td>
                                  <select value={lap.driver_name || ''} onChange={e => updateLapTime(lap.id, 'driver_name', e.target.value || null)} className={s.inlineSelect}>
                                    <option value="">—</option>
                                    {drivers.map(d => <option key={d} value={d}>{d}</option>)}
                                  </select>
                                </td>
                                <td>
                                  {tireSet ? (
                                    <span className={s.tireDisplay} style={{ color: tireSet.compound === 'slick' ? '#f87171' : tireSet.compound === 'wet' ? '#60a5fa' : undefined }}>
                                      {tireSet.set_number} ({tireSet.compound})
                                    </span>
                                  ) : (
                                    <span className={s.tireDisplay} style={{ color: 'var(--text-disabled)' }}>—</span>
                                  )}
                                </td>
                                <td className="right">
                                  {(() => {
                                    const lapFuel = fuelData[carNumber]?.laps?.find((f: any) => f.lap_number === lap.lap_number);
                                    const fuelInCar = lapFuel?.fuel_in_car ?? 0;
                                    return <span className={fuelColor(fuelInCar)}>{fuelInCar.toFixed(1)}</span>;
                                  })()}
                                </td>
                                <td className="right">{fmt(lap.s1_seconds)}</td>
                                <td className="right t-neutral">{fmtSpeed(lap.s1_speed_kmh)}</td>
                                <td className="right">{fmt(lap.s2_seconds)}</td>
                                <td className="right t-neutral">{fmtSpeed(lap.s2_speed_kmh)}</td>
                                <td className="right">{fmt(lap.s3_seconds)}</td>
                                <td className="right t-neutral">{fmtSpeed(lap.s3_speed_kmh)}</td>
                                <td className={`right ${s.totalTime}`}>{fmt(calcTotal(lap.s1_seconds, lap.s2_seconds, lap.s3_seconds))}</td>
                                <td className={s.commentCell}>
                                  {editingComment === lap.id ? (
                                    <div className={s.commentEdit}>
                                      <input value={commentDraft} onChange={e => setCommentDraft(e.target.value)} autoFocus
                                        onKeyDown={e => { if (e.key === 'Enter') updateLapComment(lap.id, commentDraft || null); else if (e.key === 'Escape') setEditingComment(null); }} />
                                      <button onClick={() => updateLapComment(lap.id, commentDraft || null)}>✓</button>
                                    </div>
                                  ) : (
                                    <span onClick={() => { setEditingComment(lap.id); setCommentDraft(lap.comment || ''); }}
                                      className={`${s.commentDisplay} ${lap.comment ? s.hasComment : ''}`}>
                                      {lap.comment || '+ note'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );})}
                          </React.Fragment>
                        );})}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
        )}
      </div>

      {/* Scan cars modal */}
      {showScanCars && availableCars && (
        <div className="overlay">
          <div className="modal">
            <h2>Available Cars on SFTP</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', marginBottom: 'var(--space-4)' }}>
              Found {availableCars.available_cars?.length || 0} cars.
              {availableCars.new_cars?.length > 0 && ` ${availableCars.new_cars.length} new.`}
            </p>

            {availableCars.new_cars?.length > 0 && (
              <div style={{ marginBottom: 'var(--space-4)' }}>
                <div className="label" style={{ marginBottom: 'var(--space-2)' }}>New Cars</div>
                <div className={s.scanGrid}>
                  {availableCars.new_cars.map((n: string) => (
                    <span key={n} className={`${s.scanChip} ${s.scanChipNew}`}>#{n}</span>
                  ))}
                </div>
                <button onClick={() => createCarsFromSFTP(availableCars.new_cars)} className="btn btn-primary btn-sm" style={{ marginTop: 'var(--space-3)' }}>
                  Import {availableCars.new_cars.length} Cars
                </button>
              </div>
            )}

            {availableCars.existing_cars?.length > 0 && (
              <div style={{ marginBottom: 'var(--space-4)' }}>
                <div className="label" style={{ marginBottom: 'var(--space-2)' }}>Already Imported</div>
                <div className={s.scanGrid}>
                  {availableCars.existing_cars.map((n: string) => (
                    <span key={n} className={`${s.scanChip} ${s.scanChipExisting}`}>#{n}</span>
                  ))}
                </div>
              </div>
            )}

            <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', cursor: 'pointer', marginBottom: 'var(--space-4)' }}>
              <input type="checkbox" checked={syncMode === 'all-cars'} onChange={e => setSyncMode(e.target.checked ? 'all-cars' : 'my-cars')} />
              Sync all cars (including new ones)
            </label>

            <div className="form-actions">
              <button onClick={() => setShowScanCars(false)} className="btn btn-sm">Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
