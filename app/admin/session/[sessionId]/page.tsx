'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import styles from '../../admin.module.css';
import sessionStyles from './session.module.css';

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
}

interface RaceControlMessage {
  id: string;
  session_id: string;
  timestamp: string | null;
  message: string;
  message_type: string | null;
}

interface CarLaps {
  [carNumber: string]: LapTime[];
}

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
}

export default function SessionDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const [sessionName, setSessionName] = useState<string>('');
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
  const [showFuelConsumptionForm, setShowFuelConsumptionForm] = useState<string | null>(null);

  const fetchLapTimes = useCallback(async () => {
    try {
      // Fetch the lap times from database (real-time as they're saved)
      const response = await fetch(`/api/lap-times?session_id=${sessionId}&t=${Date.now()}`, {
        cache: 'no-store'
      });
      if (!response.ok) throw new Error('Failed to fetch lap times');
      const data = await response.json();

      // Group by car number
      const grouped = data.reduce((acc: CarLaps, lap: LapTime) => {
        if (!acc[lap.car_number]) {
          acc[lap.car_number] = [];
        }
        acc[lap.car_number].push(lap);
        return acc;
      }, {});

      // Debug: log lap 1 if it exists
      if (grouped['310']?.length > 0) {
        const lap1 = grouped['310'].find((l: LapTime) => l.lap_number === 1);
        console.log('[fetchLapTimes] Lap 1 from API:', lap1);
      }

      // Sort laps by lap number for each car
      Object.keys(grouped).forEach(carNum => {
        grouped[carNum].sort((a: LapTime, b: LapTime) => a.lap_number - b.lap_number);
      });

      // Merge with existing lap times to preserve user-assigned drivers
      setLapTimes(prev => {
        const merged = { ...grouped };

        // For each existing car, preserve driver assignments if not updated
        Object.keys(prev).forEach(carNum => {
          if (merged[carNum]) {
            merged[carNum] = merged[carNum].map((newLap: LapTime) => {
              const oldLap = prev[carNum].find(l => l.id === newLap.id);
              // Keep driver assignment from the database, but if old version had a driver and new doesn't, keep it
              return {
                ...newLap,
                driver_name: newLap.driver_name || oldLap?.driver_name || null,
                tire_set_id: newLap.tire_set_id || oldLap?.tire_set_id || null,
              };
            });
          }
        });

        return merged;
      });

      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch lap times');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  // Fetch cars and tire sets
  const fetchCars = useCallback(async () => {
    try {
      const [carsRes, tireSetsRes] = await Promise.all([
        fetch('/api/cars'),
        fetch('/api/tire-sets'),
      ]);
      if (!carsRes.ok || !tireSetsRes.ok) throw new Error('Failed to fetch data');
      const carsData = await carsRes.json();
      const tireSetsData = await tireSetsRes.json();
      setCars(carsData);
      setTireSets(tireSetsData);
    } catch (err) {
      console.error('Failed to fetch cars:', err);
    }
  }, []);

  // Fetch race control messages
  const fetchRaceControlMessages = useCallback(async () => {
    try {
      const response = await fetch(`/api/race-control-messages?session_id=${sessionId}`);
      if (!response.ok) throw new Error('Failed to fetch messages');
      const data = await response.json();
      setRaceControlMessages(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch race control messages:', err);
    }
  }, [sessionId]);

  // Update lap comment
  const updateLapComment = useCallback(async (lapId: string, comment: string | null) => {
    try {
      const response = await fetch(`/api/lap-times/${lapId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comment, sessionId }),
      });
      if (!response.ok) throw new Error('Failed to update comment');

      setLapTimes(prev => {
        const updated = { ...prev };
        Object.keys(updated).forEach(carNum => {
          updated[carNum] = updated[carNum].map(lap =>
            lap.id === lapId ? { ...lap, comment } : lap
          );
        });
        return updated;
      });
      setEditingComment(null);
    } catch (err) {
      console.error('Failed to update comment:', err);
      setError(err instanceof Error ? err.message : 'Failed to update comment');
    }
  }, [sessionId]);

  // Update lap time driver or tire
  const updateLapTime = useCallback(async (lapId: string, field: 'driver_name' | 'tire_set_id', value: string | null) => {
    try {
      const response = await fetch(`/api/lap-times/${lapId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: value, sessionId }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update lap time');
      }

      const responseData = await response.json();
      const updatedLap = Array.isArray(responseData) ? responseData[0] : responseData;
      console.log(`[updateLapTime] Successfully updated ${field}:`, updatedLap);

      // Refresh tire sets to get updated mileage
      await fetchCars();

      // Update local state with the response from server
      setLapTimes(prev => {
        const updated = { ...prev };
        Object.keys(updated).forEach(carNum => {
          const targetIdx = updated[carNum].findIndex(l => l.id === lapId);
          if (targetIdx < 0) return;

          const targetLap = updated[carNum][targetIdx];
          updated[carNum][targetIdx] = { ...targetLap, ...updatedLap };

          // Cascade tire_set_id to subsequent laps until a different tire is found
          if (field === 'tire_set_id') {
            const oldTire = targetLap.tire_set_id;
            for (let i = targetIdx + 1; i < updated[carNum].length; i++) {
              const lap = updated[carNum][i];
              if (lap.tire_set_id && lap.tire_set_id !== oldTire && lap.tire_set_id !== value) {
                break;
              }
              updated[carNum][i] = { ...lap, tire_set_id: value || undefined };
            }
          }
        });
        return updated;
      });
    } catch (err) {
      console.error('Failed to update lap time:', err);
      setError(err instanceof Error ? err.message : 'Failed to update lap time');
    }
  }, [fetchCars, sessionId]);

  // Fetch fuel data for a car
  const fetchFuelData = useCallback(async (carNumber: string) => {
    try {
      const url = `/api/fuel-calculator?session_id=${sessionId}&car_number=${carNumber}`;
      console.log('[fetchFuelData] Calling:', url);
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch fuel data');
      const data = await response.json();
      console.log('[fetchFuelData] Response:', data);
      setFuelData((prev: any) => ({
        ...prev,
        [carNumber]: data,
      }));
    } catch (err) {
      console.error('[fetchFuelData] Error:', err);
    }
  }, [sessionId]);

  // Fetch fuel consumption per lap for a car
  const fetchCarFuelConsumption = useCallback(async (carNumber: string) => {
    try {
      const response = await fetch(`/api/car-fuel-consumption?session_id=${sessionId}&car_number=${carNumber}`);
      if (!response.ok) throw new Error('Failed to fetch fuel consumption');
      const data = await response.json();
      setFuelConsumptionPerCar((prev: any) => ({
        ...prev,
        [carNumber]: data.fuel_consumption_per_lap ?? null,
      }));
    } catch (err) {
      console.error('Failed to fetch fuel consumption:', err);
    }
  }, [sessionId]);

  // Save fuel consumption per lap for a car
  const saveCarFuelConsumption = useCallback(async (carNumber: string, consumption: number | null) => {
    try {
      const response = await fetch('/api/car-fuel-consumption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          car_number: carNumber,
          fuel_consumption_per_lap: consumption,
        }),
      });
      if (!response.ok) throw new Error('Failed to save fuel consumption');

      // Update local state
      setFuelConsumptionPerCar((prev: any) => ({
        ...prev,
        [carNumber]: consumption,
      }));

      // Refresh fuel data to recalculate with new consumption rate
      await fetchFuelData(carNumber);
    } catch (err) {
      console.error('Failed to save fuel consumption:', err);
      setError(err instanceof Error ? err.message : 'Failed to save fuel consumption');
    }
  }, [sessionId, fetchFuelData]);

  // Save starting fuel to database
  const saveStartingFuel = useCallback(async (carNumber: string, fuel: number) => {
    try {
      const response = await fetch('/api/car-fuel-initial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          car_number: carNumber,
          initial_fuel_liters: fuel,
        }),
      });
      if (!response.ok) throw new Error('Failed to save starting fuel');

      // Refresh fuel data after saving
      await fetchFuelData(carNumber);
    } catch (err) {
      console.error('Failed to save starting fuel:', err);
    }
  }, [sessionId, fetchFuelData]);

  // Fetch starting fuel from database
  const fetchStartingFuel = useCallback(async () => {
    try {
      const response = await fetch(`/api/car-fuel-initial?session_id=${sessionId}`);
      if (!response.ok) throw new Error('Failed to fetch starting fuel');
      const data = await response.json();
      const fuelMap: { [carNumber: string]: number } = {};
      data.forEach((item: any) => {
        fuelMap[item.car_number] = item.initial_fuel_liters;
      });
      setStartingFuel(fuelMap);

      // Fetch fuel data and consumption for all cars
      Object.keys(fuelMap).forEach(carNum => {
        fetchFuelData(carNum);
        fetchCarFuelConsumption(carNum);
      });
    } catch (err) {
      console.error('Failed to fetch starting fuel:', err);
    }
  }, [sessionId, fetchFuelData, fetchCarFuelConsumption]);

  // Add fuel at a lap
  const addFuelAtLap = useCallback(async (carNumber: string, lapNumber: number, fuelAdded: number) => {
    try {
      const currentFuel = (fuelData[carNumber]?.laps?.find((l: any) => l.lap_number === lapNumber)?.fuel_in_car || 0) + fuelAdded;

      const response = await fetch('/api/fuel-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          car_number: carNumber,
          lap_number: lapNumber,
          fuel_added_liters: fuelAdded,
          fuel_total_liters: currentFuel,
        }),
      });

      if (!response.ok) throw new Error('Failed to add fuel');

      // Refresh fuel data
      await fetchFuelData(carNumber);
      setShowFuelForm(null);
    } catch (err) {
      console.error('Failed to add fuel:', err);
      setError(err instanceof Error ? err.message : 'Failed to add fuel');
    }
  }, [sessionId, fuelData, fetchFuelData]);

  // Scan available cars from SFTP
  const scanAvailableCars = useCallback(async () => {
    try {
      setError(null);

      // First, get the race_id from the session
      const sessionResponse = await fetch(`/api/sessions?id=${sessionId}`);
      if (!sessionResponse.ok) throw new Error('Failed to get session info');
      const sessions = await sessionResponse.json();
      const session = sessions[0];

      if (!session?.race_id) throw new Error('Session has no associated race');

      // Now scan available cars for this race
      const response = await fetch(`/api/sftp/scan-available-cars?race_id=${session.race_id}`);
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to scan cars');
      }
      const data = await response.json();
      setAvailableCars(data);
      setShowScanCars(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to scan available cars');
    }
  }, [sessionId]);

  // Create cars from SFTP
  const createCarsFromSFTP = useCallback(async (carNumbers: string[]) => {
    try {
      setError(null);
      const response = await fetch('/api/cars/create-from-sftp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ car_numbers: carNumbers }),
      });
      if (!response.ok) throw new Error('Failed to create cars');
      const data = await response.json();
      setShowScanCars(false);
      await fetchCars();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create cars');
    }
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
          const prev = merged[carNum][existing];
          merged[carNum][existing] = {
            ...lap,
            id: prev.id,
            driver_name: prev.driver_name,
            tire_set_id: prev.tire_set_id,
            comment: prev.comment,
            imported_at: prev.imported_at,
          };
        } else {
          merged[carNum].push({
            ...lap,
            id: lap.session_id + '-' + lap.car_number + '-' + lap.lap_number,
            imported_at: new Date().toISOString(),
          });
          merged[carNum].sort((a, b) => a.lap_number - b.lap_number);
        }
      }
      return merged;
    });
  }, []);

  const startSSESync = useCallback(async (mode: 'my-cars' | 'all-cars') => {
    try {
      setIsSyncing(true);
      setIsPolling(true);
      setError(null);
      setSyncProgress({ filesProcessed: 0, totalFiles: 0, percentage: 0 });

      const response = await fetch(`/api/sessions/${sessionId}/lap-times-from-sftp?mode=${mode}`, {
        method: 'POST',
      });

      if (!response.ok || !response.body) {
        throw new Error('Failed to start sync stream');
      }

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
          if (line.startsWith('event: ')) {
            eventType = line.slice(7);
          } else if (line.startsWith('data: ') && eventType) {
            try {
              const data = JSON.parse(line.slice(6));

              if (eventType === 'batch') {
                mergeLapsIntoState(data.laps || []);
                if (data.messages?.length > 0) {
                  setRaceControlMessages(prev => {
                    const existingIds = new Set(prev.map(m => `${m.timestamp}|${m.message}`));
                    const newMsgs = data.messages
                      .filter((m: any) => !existingIds.has(`${m.timestamp}|${m.message}`))
                      .map((m: any, i: number) => ({ ...m, id: m.id || `sse-${Date.now()}-${i}` }));
                    return [...prev, ...newMsgs];
                  });
                }
                setSyncProgress({
                  filesProcessed: data.filesProcessed,
                  totalFiles: data.totalFiles,
                  percentage: data.percentage,
                });
              } else if (eventType === 'progress') {
                setSyncProgress({
                  filesProcessed: data.filesProcessed,
                  totalFiles: data.totalFiles,
                  percentage: data.percentage,
                });
              } else if (eventType === 'error') {
                setError(data.error);
              } else if (eventType === 'done') {
                setSyncProgress({
                  filesProcessed: data.filesProcessed,
                  totalFiles: data.filesProcessed,
                  percentage: 100,
                });
              }
            } catch (e) {
              // ignore parse errors
            }
            eventType = '';
          }
        }
      }

      setIsSyncing(false);
      setLastUpdated(new Date());
      await fetchLapTimes();
      await fetchCars();
      // Refresh fuel for all cars that have starting fuel
      Object.keys(startingFuel).forEach(carNum => {
        fetchFuelData(carNum);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync SFTP');
      setIsSyncing(false);
    }
  }, [sessionId, mergeLapsIntoState, fetchLapTimes, fetchCars, fetchFuelData, startingFuel]);

  // Keep syncMode ref in sync with state
  useEffect(() => {
    syncModeRef.current = syncMode;
  }, [syncMode]);

  // Set mounted flag to prevent hydration mismatch
  useEffect(() => {
    setIsMounted(true);
    fetch(`/api/sessions?id=${sessionId}`)
      .then(r => r.json())
      .then(data => { if (data?.[0]?.session_name) setSessionName(data[0].session_name); })
      .catch(() => {});
    fetchLapTimes();
    fetchCars();
    fetchStartingFuel();
    fetchRaceControlMessages();
  }, [fetchLapTimes, fetchCars, fetchStartingFuel, fetchRaceControlMessages]);

  // Auto-poll: periodically trigger SSE sync to pick up new files
  useEffect(() => {
    if (!isPolling || isSyncing) return;

    const interval = setInterval(() => {
      startSSESync(syncModeRef.current);
    }, 15000);

    return () => clearInterval(interval);
  }, [isPolling, isSyncing, startSSESync]);

  // Reset new laps counter after 3 seconds
  useEffect(() => {
    if (newLapsCount > 0) {
      const timer = setTimeout(() => setNewLapsCount(0), 3000);
      return () => clearTimeout(timer);
    }
  }, [newLapsCount]);

  const formatTime = (seconds?: number | null) => {
    if (!seconds) return '-';
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${minutes}:${secs.toFixed(3).padStart(6, '0')}`;
  };

  const formatSpeed = (speed?: number | null) => {
    if (!speed) return '-';
    return speed.toFixed(1);
  };

  const calculateTotalLapTime = (s1?: number | null, s2?: number | null, s3?: number | null) => {
    const s1_val = s1 || 0;
    const s2_val = s2 || 0;
    const s3_val = s3 || 0;
    const total = s1_val + s2_val + s3_val;
    return total > 0 ? total : null;
  };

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
          <h1 style={{ margin: 0 }}>Session: {sessionName || sessionId}</h1>
          <button
            onClick={() => router.push(`/admin/session/${sessionId}/analysis`)}
            className={`${styles.button} ${styles.primaryButton}`}
            style={{ padding: '0.5rem 1rem', fontSize: '0.9rem', marginLeft: 'auto' }}
          >
            📊 Lap Analysis
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '0 2rem' }}>
          <div className={styles.error}>{error}</div>
        </div>
      )}

      <div className={sessionStyles.controls}>
        <div className={sessionStyles.status}>
          <span className={sessionStyles.statusItem}>
            Last updated: {isMounted ? lastUpdated.toLocaleTimeString() : '...'}
          </span>
          <span className={sessionStyles.statusItem}>
            Total laps: {Object.values(lapTimes).reduce((sum, laps) => sum + laps.length, 0)}
          </span>
          {isSyncing && (
            <span className={sessionStyles.statusItem} style={{ color: '#ffc107', fontWeight: 'bold' }}>
              ⏳ Syncing from SFTP...
            </span>
          )}
          {isPolling && !isSyncing && (
            <span className={sessionStyles.statusItem}>
              🔄 Polling every {isSyncing ? 2 : 5}s
            </span>
          )}
        </div>
        <div className={sessionStyles.controlButtons}>
          <button
            onClick={() => startSSESync(syncMode)}
            disabled={isSyncing}
            className={`${styles.button} ${styles.primaryButton}`}
          >
            {isSyncing ? '⏳ Syncing...' : `📥 Sync ${syncMode === 'all-cars' ? 'All Cars' : 'My Cars'}`}
          </button>
          <button
            onClick={async () => {
              try {
                setIsSyncing(true);
                setError(null);
                await fetch(`/api/sessions/${sessionId}/clear-processed-files`, { method: 'POST' });
                await startSSESync(syncMode);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to re-read all');
                setIsSyncing(false);
              }
            }}
            disabled={isSyncing}
            className={`${styles.button} ${styles.primaryButton}`}
            style={{ fontSize: '0.9rem' }}
          >
            {isSyncing ? '⏳ Re-reading...' : '🔁 Re-read All Files'}
          </button>
          <button
            onClick={scanAvailableCars}
            disabled={isSyncing}
            className={`${styles.button} ${styles.primaryButton}`}
            style={{ fontSize: '0.9rem' }}
          >
            🔍 Scan Available Cars
          </button>
          <button
            onClick={() => setShowRaceControl(!showRaceControl)}
            className={`${styles.button} ${showRaceControl ? styles.primaryButton : ''}`}
            style={{ fontSize: '0.9rem' }}
          >
            🏁 Race Control ({raceControlMessages.length})
          </button>
          <button
            onClick={() => setIsPolling(!isPolling)}
            className={`${styles.button} ${isPolling ? styles.primaryButton : ''}`}
          >
            {isPolling ? '⏸ Stop Polling' : '▶ Start Polling'}
          </button>
          <button
            onClick={fetchLapTimes}
            className={`${styles.button} ${styles.primaryButton}`}
          >
            🔄 Refresh
          </button>
        </div>
      </div>

      {isSyncing && (
        <div style={{ padding: '0 2rem', marginBottom: '2rem' }}>
          <div style={{
            backgroundColor: '#1a1a1a',
            border: '1px solid #333',
            borderRadius: '8px',
            padding: '1.5rem',
          }}>
            <div style={{ marginBottom: '0.5rem', fontSize: '0.9rem', color: '#999' }}>
              Syncing Progress: {syncProgress.filesProcessed} files processed
            </div>
            <div style={{
              width: '100%',
              height: '24px',
              backgroundColor: '#222',
              borderRadius: '4px',
              overflow: 'hidden',
              border: '1px solid #333',
              position: 'relative',
            }}>
              <div style={{
                height: '100%',
                width: `${syncProgress.percentage}%`,
                backgroundColor: '#c0001e',
                transition: 'width 0.3s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
                <span style={{
                  color: '#fff',
                  fontSize: '0.75rem',
                  fontWeight: 'bold',
                  textShadow: '1px 1px 2px rgba(0,0,0,0.5)',
                }}>
                  {syncProgress.percentage}%
                </span>
              </div>
            </div>
            <div style={{
              marginTop: '0.5rem',
              fontSize: '0.85rem',
              color: '#aaa',
              textAlign: 'center',
            }}>
              Processing files... This may take a moment
            </div>
          </div>
        </div>
      )}

      {showRaceControl && (
        <div style={{ padding: '0 2rem', marginBottom: '1rem' }}>
          <div style={{
            backgroundColor: '#1a1a1a',
            border: '1px solid #333',
            borderRadius: '8px',
            padding: '1.5rem',
            maxHeight: '400px',
            overflowY: 'auto',
          }}>
            <h3 style={{ margin: '0 0 1rem 0', color: '#c0001e' }}>Race Control Messages</h3>
            {raceControlMessages.length === 0 ? (
              <p style={{ color: '#666' }}>No race control messages yet. Sync from SFTP to import them.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {raceControlMessages.map(msg => {
                  const isFlag = msg.message_type === 'flag';
                  const isWarning = msg.message_type === 'Warning' || msg.message?.toLowerCase().includes('warning');
                  const flagColor = isFlag && msg.message.toLowerCase().includes('yellow') ? '#ffc107'
                    : isFlag && msg.message.toLowerCase().includes('red') ? '#ff4444'
                    : isFlag && msg.message.toLowerCase().includes('green') ? '#4caf50'
                    : isFlag && msg.message.toLowerCase().includes('safety') ? '#ff9800'
                    : undefined;
                  return (
                    <div
                      key={msg.id}
                      style={{
                        display: 'flex',
                        gap: '1rem',
                        padding: '0.5rem 0.75rem',
                        backgroundColor: '#c41e3a',
                        borderRadius: '4px',
                        borderLeft: '3px solid #8b0000',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ color: '#000', fontSize: '0.8rem', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                        {msg.timestamp ? msg.timestamp.split(' ').pop() : '--:--:--'}
                      </span>
                      <span style={{ color: '#000', fontSize: '0.9rem', fontWeight: '500' }}>
                        {msg.message}
                      </span>
                      {msg.message_type && msg.message_type !== 'flag' && (
                        <span style={{ color: '#000', fontSize: '0.75rem', marginLeft: 'auto' }}>
                          {msg.message_type}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <div className={sessionStyles.tablesContainer}>
        {loading && Object.keys(lapTimes).length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>
            Loading lap times...
          </div>
        ) : Object.keys(lapTimes).length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#999' }}>
            No lap times recorded yet
          </div>
        ) : (
          Object.entries(lapTimes)
            .filter(([carNumber]) => carNumber === '310') // Only show my car
            .map(([carNumber, laps]) => (
            <div key={carNumber} className={sessionStyles.carSection}>
              <h3 className={sessionStyles.carTitle}>Car #{carNumber}</h3>

              {/* Tire Sets Display */}
              <div style={{ marginBottom: '2rem', padding: '0 0 1rem 0', borderBottom: '1px solid #333' }}>
                <h4 style={{ color: '#999', fontSize: '0.9rem', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Tire Sets</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1rem' }}>
                  {tireSets.filter(ts => ts.car_id === cars.find(c => String(c.car_number) === carNumber)?.id).map(tireSet => (
                    <div
                      key={tireSet.id}
                      style={{
                        padding: '1rem',
                        backgroundColor: '#111',
                        border: '1px solid #333',
                        borderRadius: '6px',
                        borderTop: `3px solid ${tireSet.compound === 'slick' ? '#ff6666' : '#6ba3d8'}`,
                      }}
                    >
                      <div style={{ fontSize: '0.9rem', color: '#999' }}>Set {tireSet.set_number}</div>
                      <div style={{
                        fontSize: '1.1rem',
                        fontWeight: 'bold',
                        color: tireSet.compound === 'slick' ? '#ff6666' : '#6ba3d8',
                        marginBottom: '0.5rem',
                      }}>
                        {tireSet.compound}
                      </div>
                      <div style={{ fontSize: '0.85rem', color: '#666' }}>
                        Mileage: <span style={{ color: '#999', fontWeight: 'bold' }}>{(tireSet.total_mileage_km || 0).toFixed(1)} km</span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#555', marginTop: '0.25rem' }}>
                        Condition: {tireSet.condition || 'unknown'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Starting Fuel and Fuel Consumption Input */}
              <div style={{ marginBottom: '1rem', padding: '1rem', backgroundColor: '#111', borderRadius: '6px', border: '1px solid #333', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ color: '#999', fontSize: '0.9rem', marginRight: '1rem', display: 'block', marginBottom: '0.5rem' }}>Starting Fuel (L):</label>
                  <input
                    type="number"
                    value={startingFuel[carNumber] ?? ''}
                    onChange={(e) => {
                      const value = parseFloat(e.target.value) || 0;
                      setStartingFuel(prev => ({ ...prev, [carNumber]: value }));
                      // Save to database
                      saveStartingFuel(carNumber, value);
                    }}
                    placeholder="0"
                    style={{
                      padding: '0.5rem',
                      backgroundColor: '#1a1a1a',
                      border: '1px solid #333',
                      borderRadius: '4px',
                      color: '#fff',
                      width: '100%',
                    }}
                  />
                </div>
                <div>
                  <label style={{ color: '#999', fontSize: '0.9rem', marginRight: '1rem', display: 'block', marginBottom: '0.5rem' }}>Fuel per Lap (L):</label>
                  <input
                    type="number"
                    step="0.1"
                    value={fuelConsumptionPerCar[carNumber] ?? ''}
                    onChange={(e) => {
                      const value = e.target.value ? parseFloat(e.target.value) : null;
                      setFuelConsumptionPerCar(prev => ({ ...prev, [carNumber]: value }));
                      // Save to database
                      if (value !== null) {
                        saveCarFuelConsumption(carNumber, value);
                      }
                    }}
                    placeholder="Leave empty to use session default"
                    style={{
                      padding: '0.5rem',
                      backgroundColor: '#1a1a1a',
                      border: '1px solid #333',
                      borderRadius: '4px',
                      color: fuelConsumptionPerCar[carNumber] !== null && fuelConsumptionPerCar[carNumber] !== undefined ? '#6dff6d' : '#999',
                      width: '100%',
                    }}
                  />
                  <div style={{ fontSize: '0.75rem', color: '#666', marginTop: '0.25rem' }}>
                    {fuelConsumptionPerCar[carNumber] !== null && fuelConsumptionPerCar[carNumber] !== undefined
                      ? `Custom: ${fuelConsumptionPerCar[carNumber].toFixed(2)} L/lap`
                      : 'Using session default'}
                  </div>
                </div>
              </div>

              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Lap #</th>
                    <th>Driver</th>
                    <th>Tires</th>
                    <th>Fuel (L)</th>
                    <th>S1 (s)</th>
                    <th>S1 Speed</th>
                    <th>S2 (s)</th>
                    <th>S2 Speed</th>
                    <th>S3 (s)</th>
                    <th>S3 Speed</th>
                    <th>Total (s)</th>
                    <th>Comment</th>
                  </tr>
                </thead>
                <tbody>
                  {laps.map(lap => {
                    const car = cars.find(c => String(c.car_number) === carNumber);
                    const drivers = [
                      car?.driver_1_name,
                      car?.driver_2_name,
                    ].filter(Boolean);

                    return (
                    <tr key={lap.id} className={sessionStyles.newLap}>
                      <td>{lap.lap_number}</td>
                      <td style={{ fontWeight: '500', color: '#c0001e', padding: '0.5rem' }}>
                        <select
                          value={lap.driver_name || ''}
                          onChange={(e) => updateLapTime(lap.id, 'driver_name', e.target.value || null)}
                          style={{
                            padding: '0.25rem 0.5rem',
                            backgroundColor: '#1a1a1a',
                            color: '#c0001e',
                            border: '1px solid #333',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontWeight: '500',
                          }}
                        >
                          <option value="">-</option>
                          {drivers.map(driver => (
                            <option key={driver} value={driver}>{driver}</option>
                          ))}
                        </select>
                      </td>
                      <td style={{ fontWeight: '500', padding: '0.5rem' }}>
                        {(() => {
                          const carTireSets = tireSets.filter(ts => ts.car_id === car?.id);
                          const selectedTire = carTireSets.find(ts => ts.id === lap.tire_set_id);
                          return (
                            <select
                              value={lap.tire_set_id || ''}
                              onChange={(e) => updateLapTime(lap.id, 'tire_set_id', e.target.value || null)}
                              style={{
                                padding: '0.25rem 0.5rem',
                                backgroundColor: '#1a1a1a',
                                color: selectedTire?.compound === 'slick' ? '#ff6666' : selectedTire?.compound === 'wet' ? '#6ba3d8' : '#999',
                                border: '1px solid #333',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                fontWeight: '500',
                              }}
                            >
                              <option value="">-</option>
                              {carTireSets.map(tireSet => (
                                <option key={tireSet.id} value={tireSet.id}>
                                  Set {tireSet.set_number} ({tireSet.compound})
                                </option>
                              ))}
                            </select>
                          );
                        })()}
                      </td>
                      <td>
                        {(() => {
                          const lapFuel = fuelData[carNumber]?.laps?.find((f: any) => f.lap_number === lap.lap_number);
                          const fuelInCar = lapFuel?.fuel_in_car ?? 0;
                          const isLow = fuelInCar < 5;
                          return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ color: isLow ? '#ff6b6b' : '#999', fontWeight: '500' }}>
                                {fuelInCar.toFixed(1)}
                              </span>
                              <button
                                onClick={() => setShowFuelForm(showFuelForm === `${carNumber}-${lap.lap_number}` ? null : `${carNumber}-${lap.lap_number}`)}
                                style={{
                                  padding: '0.25rem 0.5rem',
                                  backgroundColor: '#1a3a1a',
                                  border: '1px solid #2d7a2d',
                                  borderRadius: '4px',
                                  color: '#6dff6d',
                                  cursor: 'pointer',
                                  fontSize: '0.8rem',
                                }}
                              >
                                +
                              </button>
                              {showFuelForm === `${carNumber}-${lap.lap_number}` && (
                                <div style={{
                                  position: 'absolute',
                                  zIndex: 100,
                                  backgroundColor: '#111',
                                  border: '1px solid #333',
                                  borderRadius: '4px',
                                  padding: '0.5rem',
                                  marginTop: '2rem',
                                }}>
                                  <input
                                    type="number"
                                    placeholder="Liters"
                                    defaultValue="0"
                                    id={`fuel-input-${carNumber}-${lap.lap_number}`}
                                    style={{
                                      padding: '0.5rem',
                                      backgroundColor: '#1a1a1a',
                                      border: '1px solid #333',
                                      borderRadius: '4px',
                                      color: '#fff',
                                      width: '60px',
                                    }}
                                  />
                                  <button
                                    onClick={() => {
                                      const input = document.getElementById(`fuel-input-${carNumber}-${lap.lap_number}`) as HTMLInputElement;
                                      const fuelAdded = parseFloat(input.value);
                                      if (fuelAdded > 0) {
                                        addFuelAtLap(carNumber, lap.lap_number, fuelAdded);
                                      }
                                    }}
                                    style={{
                                      padding: '0.5rem 0.75rem',
                                      backgroundColor: '#2d7a2d',
                                      border: 'none',
                                      borderRadius: '4px',
                                      color: '#6dff6d',
                                      cursor: 'pointer',
                                      fontSize: '0.8rem',
                                      marginLeft: '0.25rem',
                                    }}
                                  >
                                    Add
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td>{formatTime(lap.s1_seconds)}</td>
                      <td>{formatSpeed(lap.s1_speed_kmh)}</td>
                      <td>{formatTime(lap.s2_seconds)}</td>
                      <td>{formatSpeed(lap.s2_speed_kmh)}</td>
                      <td>{formatTime(lap.s3_seconds)}</td>
                      <td>{formatSpeed(lap.s3_speed_kmh)}</td>
                      <td className={sessionStyles.totalTime}>
                        {formatTime(calculateTotalLapTime(lap.s1_seconds, lap.s2_seconds, lap.s3_seconds))}
                      </td>
                      <td style={{ minWidth: '120px' }}>
                        {editingComment === lap.id ? (
                          <div style={{ display: 'flex', gap: '0.25rem' }}>
                            <input
                              type="text"
                              value={commentDraft}
                              onChange={e => setCommentDraft(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  updateLapComment(lap.id, commentDraft || null);
                                } else if (e.key === 'Escape') {
                                  setEditingComment(null);
                                }
                              }}
                              autoFocus
                              style={{
                                padding: '0.2rem 0.4rem',
                                backgroundColor: '#1a1a1a',
                                border: '1px solid #555',
                                borderRadius: '3px',
                                color: '#fff',
                                fontSize: '0.8rem',
                                width: '100%',
                              }}
                            />
                            <button
                              onClick={() => updateLapComment(lap.id, commentDraft || null)}
                              style={{
                                padding: '0.2rem 0.4rem',
                                backgroundColor: '#2d7a2d',
                                border: 'none',
                                borderRadius: '3px',
                                color: '#6dff6d',
                                cursor: 'pointer',
                                fontSize: '0.75rem',
                              }}
                            >
                              ✓
                            </button>
                          </div>
                        ) : (
                          <span
                            onClick={() => {
                              setEditingComment(lap.id);
                              setCommentDraft(lap.comment || '');
                            }}
                            style={{
                              color: lap.comment ? '#ddd' : '#444',
                              cursor: 'pointer',
                              fontSize: '0.8rem',
                              display: 'block',
                              padding: '0.2rem 0',
                            }}
                          >
                            {lap.comment || '+ add note'}
                          </span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>

      {/* Scan Cars Modal */}
      {showScanCars && availableCars && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.7)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000,
        }}>
          <div style={{
            backgroundColor: '#111',
            border: '1px solid #333',
            borderRadius: '8px',
            padding: '2rem',
            maxWidth: '600px',
            maxHeight: '80vh',
            overflowY: 'auto',
          }}>
            <h2 style={{ margin: '0 0 1rem 0', color: '#c0001e' }}>Available Cars in SFTP</h2>

            <div style={{ marginBottom: '1.5rem' }}>
              <p style={{ color: '#999', margin: '0 0 1rem 0' }}>
                Found {availableCars.available_cars?.length || 0} cars in SFTP files.
                {availableCars.new_cars?.length > 0 && ` ${availableCars.new_cars.length} new cars available to import.`}
              </p>

              {availableCars.new_cars?.length > 0 && (
                <div>
                  <h3 style={{ color: '#6dff6d', margin: '0 0 0.5rem 0' }}>New Cars Available:</h3>
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    marginBottom: '1rem'
                  }}>
                    {availableCars.new_cars.map((carNum: string) => (
                      <span key={carNum} style={{
                        backgroundColor: '#1a3a1a',
                        border: '1px solid #2d7a2d',
                        color: '#6dff6d',
                        padding: '0.5rem 0.75rem',
                        borderRadius: '4px',
                        fontSize: '0.9rem',
                      }}>
                        Car #{carNum}
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={() => createCarsFromSFTP(availableCars.new_cars)}
                    style={{
                      padding: '0.75rem 1.5rem',
                      backgroundColor: '#2d7a2d',
                      border: 'none',
                      color: '#6dff6d',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      marginRight: '0.5rem',
                    }}
                  >
                    ✅ Import {availableCars.new_cars.length} Cars
                  </button>
                </div>
              )}

              {availableCars.existing_cars?.length > 0 && (
                <div>
                  <h3 style={{ color: '#999', margin: '0 0 0.5rem 0' }}>Already Imported:</h3>
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                  }}>
                    {availableCars.existing_cars.map((carNum: string) => (
                      <span key={carNum} style={{
                        backgroundColor: '#1a1a1a',
                        border: '1px solid #333',
                        color: '#999',
                        padding: '0.5rem 0.75rem',
                        borderRadius: '4px',
                        fontSize: '0.9rem',
                      }}>
                        Car #{carNum}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ color: '#999', display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={syncMode === 'all-cars'}
                  onChange={(e) => setSyncMode(e.target.checked ? 'all-cars' : 'my-cars')}
                />
                Sync all cars (including new ones)
              </label>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                onClick={() => setShowScanCars(false)}
                style={{
                  padding: '0.75rem 1.5rem',
                  backgroundColor: '#333',
                  border: 'none',
                  color: '#fff',
                  borderRadius: '4px',
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
