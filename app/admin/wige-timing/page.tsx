'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import s from './wige.module.css';
import { useWigeFeed, formatTime, parseTimeSeconds, SCAN_MAX } from '@/lib/useWigeFeed';

const OUR_CAR = '166';
const formatGap = (raw: string | undefined): string => {
  const g = (raw || '').trim();
  if (!g || g.startsWith('-')) return '—';
  const t = formatTime(g);
  return t === '—' ? g : `+${t}`;
};
const rowStyle = (stnr: string): React.CSSProperties | undefined => {
  const n = Number(stnr);
  if (String(stnr) === OUR_CAR) return { textDecoration: 'underline', background: 'rgba(37, 99, 235, 0.35)', color: '#93c5fd', fontWeight: 700 };
  if (n >= 161 && n <= 193) return { background: 'rgba(148, 163, 184, 0.12)', color: '#94a3b8' };
  return undefined;
};
const LAPS_KEY = 'wige-laps-166';
interface SavedLap { lap: number; time: string; s1: string; s2: string; s3: string; s4: string; s5: string; at: string; }

export default function WigeTimingPage() {
  const router = useRouter();
  const [trackFilter, setTrackFilter] = useState('Nürburgring');
  const {
    status, eventId, trackName, sessionName, results, lastUpdate, frameCount,
    scanId, error, setError, connect, disconnect,
  } = useWigeFeed(trackFilter);

  const [configMode, setConfigMode] = useState(true);
  const [manualEventId, setManualEventId] = useState('');
  const [highlightedCars, setHighlightedCars] = useState<Set<string>>(new Set());
  const [showHighlightPopup, setShowHighlightPopup] = useState(false);
  const [highlightInput, setHighlightInput] = useState('');

  const [classFilter, setClassFilter] = useState<string>('ALL');
  const classGroups = useMemo(() => {
    const map = new Map<string, { car: (typeof results)[number]; overall: number }[]>();
    results.forEach((car, i) => {
      const cls = car.CLASSNAME || 'Unclassified';
      if (!map.has(cls)) map.set(cls, []);
      map.get(cls)!.push({ car, overall: i + 1 });
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [results]);
  const visibleGroups = classFilter === 'ALL' ? classGroups : classGroups.filter(([c]) => c === classFilter);

  const [ourLaps, setOurLaps] = useState<SavedLap[]>([]);
  useEffect(() => {
    try { setOurLaps(JSON.parse(localStorage.getItem(LAPS_KEY) || '[]')); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const car = results.find(c => String(c.STNR) === OUR_CAR);
    if (!car) return;
    const lap = Number(car.LAPS || car.LAP || 0);
    const time = formatTime(car.LASTLAPTIME);
    if (!lap || time === '—') return;
    setOurLaps(prev => {
      if (prev.some(l => l.lap === lap)) return prev;
      const next = [...prev, {
        lap, time, s1: formatTime(car.S1TIME), s2: formatTime(car.S2TIME), s3: formatTime(car.S3TIME),
        s4: formatTime(car.S4TIME), s5: formatTime(car.S5TIME), at: new Date().toISOString(),
      }];
      try { localStorage.setItem(LAPS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [results]);

  const ourCar = results.find(c => String(c.STNR) === OUR_CAR);
  const ourPos = ourCar ? results.indexOf(ourCar) + 1 : null;
  const bestLap = ourLaps.reduce<SavedLap | null>((b, l) => (!b || parseTimeSeconds(l.time) < parseTimeSeconds(b.time) ? l : b), null);

  const clearLaps = () => {
    if (!window.confirm(`Delete all ${ourLaps.length} saved laps for #${OUR_CAR}?`)) return;
    setOurLaps([]);
    try { localStorage.removeItem(LAPS_KEY); } catch { /* ignore */ }
  };

  const downloadLaps = () => {
    const csv = ['lap,time,s1,s2,s3,s4,s5,recorded_at', ...ourLaps.map(l => [l.lap, l.time, l.s1, l.s2, l.s3, l.s4, l.s5, l.at].join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `car-${OUR_CAR}-laps.csv`;
    a.click();
  };

  useEffect(() => {
    if (status === 'live' && results.length > 0) setConfigMode(false);
  }, [status, results.length]);

  const handleConnect = () => {
    if (manualEventId) {
      connect(parseInt(manualEventId));
    } else {
      connect();
    }
  };

  const handleDisconnect = () => {
    disconnect();
  };

  const addHighlightedCar = () => {
    const num = highlightInput.trim();
    if (num) {
      setHighlightedCars(prev => new Set(prev).add(num));
      setHighlightInput('');
    }
  };

  const removeHighlightedCar = (num: string) => {
    setHighlightedCars(prev => {
      const next = new Set(prev);
      next.delete(num);
      return next;
    });
  };

  const statusClass = status === 'live' ? 'live' : status === 'connecting' || status === 'scanning' ? 'connecting' : status === 'error' ? 'error' : '';

  return (
    <div className={s.shell}>
      <div className="topbar">
        <a className="topbar-brand" href="/admin">
          WILLI<span>.</span>
        </a>
        <div className="topbar-nav">
          <button onClick={() => router.push('/admin')}>Dashboard</button>
          <button className="active">Live Timing</button>
          <button onClick={() => router.push('/admin/wige-map')}>Track Map</button>
          <button onClick={() => router.push('/admin/strategy')}>Strategy</button>
        </div>
        <div className="topbar-right">
          <button
            onClick={() => setShowHighlightPopup(!showHighlightPopup)}
            className="btn btn-sm"
            style={highlightedCars.size > 0 ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : {}}
          >
            Highlight{highlightedCars.size > 0 ? ` (${highlightedCars.size})` : ''}
          </button>
          <button
            onClick={() => setConfigMode(!configMode)}
            className="btn btn-sm"
          >
            {configMode ? 'Hide Config' : 'Config'}
          </button>
        </div>
      </div>

      {/* Highlight popup */}
      {showHighlightPopup && (
        <div className={s.popupOverlay} onClick={() => setShowHighlightPopup(false)}>
          <div className={s.popup} onClick={e => e.stopPropagation()}>
            <h3>Highlight Cars</h3>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <input
                type="text"
                placeholder="Car number"
                value={highlightInput}
                onChange={e => setHighlightInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addHighlightedCar()}
                className="input input-mono"
                style={{ flex: 1 }}
                autoFocus
              />
              <button onClick={addHighlightedCar} className="btn btn-primary btn-sm">Add</button>
            </div>
            {highlightedCars.size > 0 && (
              <div className={s.chipList}>
                {Array.from(highlightedCars).map(num => (
                  <span key={num} className={s.chip}>
                    #{num}
                    <button onClick={() => removeHighlightedCar(num)} className={s.chipRemove}>✕</button>
                  </span>
                ))}
              </div>
            )}
            {highlightedCars.size > 0 && (
              <button
                onClick={() => { setHighlightedCars(new Set()); }}
                className="btn btn-sm"
                style={{ marginTop: 'var(--space-2)' }}
              >
                Clear All
              </button>
            )}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className={s.toolbar}>
        <div className={s.toolbarGroup}>
          <div className={`${s.statusDot} ${statusClass ? s[statusClass] : ''}`} />
          <span className={s.statusText}>
            {status === 'disconnected' && 'Disconnected'}
            {status === 'connecting' && 'Connecting...'}
            {status === 'scanning' && `Scanning event ${scanId}/${SCAN_MAX}...`}
            {status === 'live' && `Live — Event #${eventId}`}
            {status === 'error' && 'Error'}
          </span>
        </div>
        {trackName && (
          <div className={s.toolbarGroup}>
            <span className={s.eventName}>{sessionName}</span>
            <span className={s.trackName}>{trackName}</span>
          </div>
        )}
        {lastUpdate && (
          <span className={s.statusText} style={{ marginLeft: 'auto' }}>
            {results.length} cars · frame #{frameCount}
          </span>
        )}
      </div>

      {error && (
        <div style={{ padding: 'var(--space-3) var(--space-6)' }}>
          <div className="alert alert-error">
            {error}
            <button onClick={() => setError(null)} className="btn btn-sm btn-icon" style={{ marginLeft: 'auto' }}>✕</button>
          </div>
        </div>
      )}

      {/* Config panel */}
      {configMode && (
        <div className={s.content}>
          <div className={s.configPanel}>
            <h3>Wige Live Timing</h3>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginBottom: 'var(--space-4)' }}>
              Connect to the Wige timing feed for NLS / N24 races. Leave event ID blank to auto-scan.
            </p>
            <div className="form-group">
              <label className="label">Event ID (optional)</label>
              <input
                type="number"
                placeholder="Auto-scan 1–80"
                value={manualEventId}
                onChange={e => setManualEventId(e.target.value)}
                className="input input-mono"
              />
            </div>
            <div className="form-group">
              <label className="label">Track Filter</label>
              <input
                type="text"
                placeholder="e.g. Nürburgring"
                value={trackFilter}
                onChange={e => setTrackFilter(e.target.value)}
                className="input"
              />
            </div>
            <div className="form-actions" style={{ marginTop: 'var(--space-4)' }}>
              {status === 'disconnected' || status === 'error' ? (
                <button onClick={handleConnect} className="btn btn-primary">
                  Connect
                </button>
              ) : (
                <button onClick={handleDisconnect} className="btn btn-danger">
                  Disconnect
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stats bar */}
      {results.length > 0 && (
        <div className={s.statsBar}>
          <div className={s.statItem}>
            <span className={s.statLabel}>Cars</span>
            <span className={s.statValue}>{results.length}</span>
          </div>
          <div className={s.statItem}>
            <span className={s.statLabel}>Leader Laps</span>
            <span className={s.statValue}>{results[0]?.LAPS || 0}</span>
          </div>
          <div className={s.statItem}>
            <span className={s.statLabel}>#{OUR_CAR} laps saved</span>
            <span className={s.statValue}>{ourLaps.length}</span>
            {ourLaps.length > 0 && <button className="btn btn-sm" onClick={downloadLaps}>CSV</button>}
          </div>
          <div className={s.statItem}>
            <span className={s.statLabel}>Updated</span>
            <span className={s.statValue}>
              {lastUpdate?.toLocaleTimeString() || '—'}
            </span>
          </div>
        </div>
      )}

      {/* Our car */}
      {results.length > 0 && (
        <div className={s.content}>
          <div className={s.tableWrap} style={{ marginBottom: 20, borderLeft: '4px solid #2563eb' }}>
            <div style={{ padding: '10px 12px', display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
              <strong>Car #{OUR_CAR}</strong>
              {ourCar ? (
                <>
                  <span>Pos <b>{ourPos}</b></span>
                  <span>Laps <b>{ourCar.LAPS || ourCar.LAP || 0}</b></span>
                  <span>Last <b>{formatTime(ourCar.LASTLAPTIME)}</b></span>
                  <span>Best <b>{bestLap ? bestLap.time : formatTime(ourCar.FASTESTLAP)}</b></span>
                  <span>S1 <b>{formatTime(ourCar.S1TIME)}</b></span>
                  <span>S2 <b>{formatTime(ourCar.S2TIME)}</b></span>
                  <span>S3 <b>{formatTime(ourCar.S3TIME)}</b></span>
                  <span>S4 <b>{formatTime(ourCar.S4TIME)}</b></span>
                  <span>S5 <b>{formatTime(ourCar.S5TIME)}</b></span>
                  <span>Pits <b>{ourCar.PITSTOPCOUNT || 0}</b></span>
                </>
              ) : <span>Not in the current results</span>}
              {ourLaps.length > 0 && <button className="btn btn-sm" onClick={downloadLaps}>CSV</button>}
              {ourLaps.length > 0 && <button className="btn btn-sm" onClick={clearLaps}>Delete saved laps</button>}
            </div>
            {(ourLaps.length > 0 || ourCar) && (
              <table className="timing-table">
                <thead>
                  <tr>
                    <th style={{ width: 60 }}>Lap</th>
                    <th style={{ textAlign: 'right' }}>Time</th>
                    {['S1', 'S2', 'S3', 'S4', 'S5'].map(x => <th key={x} style={{ textAlign: 'right' }}>{x}</th>)}
                    <th style={{ textAlign: 'right' }}>Recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {ourCar && (
                    <tr style={{ background: 'rgba(37, 99, 235, 0.18)' }}>
                      <td className={s.posCol}>{Number(ourCar.LAPS || ourCar.LAP || 0) + 1}</td>
                      <td className={s.lapTimeCell} style={{ textAlign: 'right' }}><span className={s.classTag}>ONGOING</span></td>
                      {[ourCar.S1TIME, ourCar.S2TIME, ourCar.S3TIME, ourCar.S4TIME, ourCar.S5TIME].map((t, i) => (
                        <td key={i} className={s.sectorCell} style={{ textAlign: 'right' }}>
                          {String(t).toUpperCase() === 'PIT' ? 'PIT' : formatTime(t)}
                        </td>
                      ))}
                      <td className={s.sectorCell} style={{ textAlign: 'right' }}>live</td>
                    </tr>
                  )}
                  {[...ourLaps].reverse().slice(0, 5).map(l => (
                    <tr key={l.lap} style={l === bestLap ? { color: '#4ade80', fontWeight: 700 } : undefined}>
                      <td className={s.posCol}>{l.lap}</td>
                      <td className={s.lapTimeCell} style={{ textAlign: 'right' }}>{l.time}</td>
                      {[l.s1, l.s2, l.s3, l.s4, l.s5].map((t, i) => <td key={i} className={s.sectorCell} style={{ textAlign: 'right' }}>{t}</td>)}
                      <td className={s.sectorCell} style={{ textAlign: 'right' }}>{new Date(l.at).toLocaleTimeString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Leaderboard */}
      {results.length > 0 ? (
        <div className={s.content}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {['ALL', ...classGroups.map(([c]) => c)].map(c => (
              <button key={c} className={`btn btn-sm ${classFilter === c ? 'btn-primary' : ''}`} onClick={() => setClassFilter(c)}>
                {c === 'ALL' ? 'All classes' : c}
              </button>
            ))}
          </div>
          {visibleGroups.map(([cls, cars]) => (
            <div key={cls} className={s.tableWrap} style={{ marginBottom: 20 }}>
              <div style={{ padding: '8px 12px' }}><span className={s.classTag}>{cls}</span> <span className={s.statLabel}>{cars.length} cars</span></div>
            <table className="timing-table">
              <thead>
                <tr>
                  <th style={{ width: 48, textAlign: 'center' }}>Cl</th>
                  <th style={{ width: 60 }}>#</th>
                  <th>Overall</th>
                  <th>Driver</th>
                  <th>Car</th>
                  <th style={{ textAlign: 'right' }}>Lap</th>
                  <th style={{ textAlign: 'right' }}>Last Lap</th>
                  <th style={{ textAlign: 'right' }}>Fastest Lap</th>
                  <th style={{ textAlign: 'right' }}>Gap</th>
                  <th style={{ textAlign: 'right' }}>S1</th>
                  <th style={{ textAlign: 'right' }}>S2</th>
                  <th style={{ textAlign: 'right' }}>S3</th>
                  <th style={{ textAlign: 'right' }}>S4</th>
                  <th style={{ textAlign: 'right' }}>S5</th>
                  <th style={{ textAlign: 'right' }}>Pits</th>
                </tr>
              </thead>
              <tbody>
                {cars.map(({ car, overall }, i) => (
                  <tr key={car.STNR || i} style={rowStyle(car.STNR)} className={highlightedCars.has(String(car.STNR)) ? s.highlightedRow : ''}>
                    <td className={s.posCol}>{i + 1}</td>
                    <td className={s.carCol}>{car.STNR}</td>
                    <td className={s.posCol}>{overall}</td>
                    <td className={s.driverCell}>{car.NAME || '—'}</td>
                    <td className={s.vehicleCell}>{car.CAR || '—'}</td>
                    <td className={s.lapTimeCell} style={{ textAlign: 'right' }}>{car.LAPS || car.LAP || 0}</td>
                    <td className={s.lapTimeCell} style={{ textAlign: 'right' }}>
                      {formatTime(car.LASTLAPTIME)}
                    </td>
                    <td className={s.lapTimeCell} style={{ textAlign: 'right' }}>{formatTime(car.FASTESTLAP)}</td>
                    <td className={s.lapTimeCell} style={{ textAlign: 'right' }}>{formatGap(car.GAP)}</td>
                    <td className={s.sectorCell} style={{ textAlign: 'right' }}>{formatTime(car.S1TIME)}</td>
                    <td className={s.sectorCell} style={{ textAlign: 'right' }}>{formatTime(car.S2TIME)}</td>
                    <td className={s.sectorCell} style={{ textAlign: 'right' }}>{formatTime(car.S3TIME)}</td>
                    <td className={s.sectorCell} style={{ textAlign: 'right' }}>{formatTime(car.S4TIME)}</td>
                    <td className={s.sectorCell} style={{ textAlign: 'right' }}>{formatTime(car.S5TIME)}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' }}>
                      {car.PITSTOPCOUNT || 0}
                      {car.PITSTOPCOUNT > 0 && <span className={s.pitBadge}>PIT</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ))}
        </div>
      ) : status === 'live' ? (
        <div className={s.emptyState}>Waiting for timing data...</div>
      ) : status === 'disconnected' && !configMode ? (
        <div className={s.emptyState}>
          Open config to connect to the Wige timing feed
        </div>
      ) : null}
    </div>
  );
}
