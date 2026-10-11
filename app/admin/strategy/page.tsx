'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import s from './strategy.module.css';
import { useWigeFeed, formatTime, parseTimeSeconds, SCAN_MAX, WigeCar } from '@/lib/useWigeFeed';
import { RACE_SECONDS, computeStrategy, fmtClock, parseClock, paceFromHistory, FUEL_BUFFER_L } from '@/lib/strategy';

const STORE_KEY = 'nls-strategy-v2';

interface Manual {
  carNo: string;
  fuelStart: string;
  fuelBurned: string;
  burnPerLap: string;
  code60Seconds: string;
  code60Active: boolean;
  plannedStintLaps: string;
  maxStintLaps: string;
  mandatoryStops: string;
  elapsedKey: string;
  // overrides (blank = use feed)
  lapsOverride: string;
  stintLapsOverride: string;
  ourPaceOverride: string;
  leaderPaceOverride: string;
  elapsedOverride: string;
}

const DEFAULTS: Manual = {
  carNo: '', fuelStart: '112', fuelBurned: '0', burnPerLap: '', code60Seconds: '0', code60Active: false,
  plannedStintLaps: '', maxStintLaps: '8', mandatoryStops: '3', elapsedKey: '',
  lapsOverride: '', stintLapsOverride: '', ourPaceOverride: '', leaderPaceOverride: '', elapsedOverride: '',
};

const num = (v: string): number | null => {
  const n = parseFloat(v.replace(',', '.'));
  return isNaN(n) ? null : n;
};

export default function StrategyPage() {
  const router = useRouter();
  const feed = useWigeFeed('Nürburgring');
  const { status, results, lastFrame, lastUpdate, sessionClock, scanId, error, setError, connect, disconnect, eventId, sessionName } = feed;

  const [m, setM] = useState<Manual>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [manualEventId, setManualEventId] = useState('');
  const [showFrame, setShowFrame] = useState(false);

  // Local race clock: base elapsed (s) + wall-clock since it was set.
  const clockRef = useRef<{ base: number; at: number } | null>(null);
  const [now, setNow] = useState(Date.now());

  // Per-car history for pace + pit tracking
  const ourLaps = useRef<{ lap: number; t: number }[]>([]);
  const leaderLaps = useRef<{ lap: number; t: number }[]>([]);
  const lastPitLap = useRef<{ pits: number; lap: number } | null>(null);
  const [stintStartLap, setStintStartLap] = useState(0);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) setM({ ...DEFAULTS, ...JSON.parse(raw) });
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(m)); } catch {}
  }, [m, loaded]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const set = <K extends keyof Manual>(k: K, v: Manual[K]) => setM(prev => ({ ...prev, [k]: v }));

  const ourCar: WigeCar | undefined = useMemo(
    () => results.find(c => String(c.STNR) === m.carNo.trim()),
    [results, m.carNo],
  );
  const leader: WigeCar | undefined = results[0];

  // Feed-derived: lap-time history, pit detection, elapsed-clock key
  useEffect(() => {
    const push = (arr: { lap: number; t: number }[], car?: WigeCar) => {
      if (!car) return;
      const lap = car.LAPS || car.LAP || 0;
      const t = parseTimeSeconds(car.LASTLAPTIME);
      if (!lap || isNaN(t) || t <= 0) return;
      if (arr.length && arr[arr.length - 1].lap === lap) return;
      arr.push({ lap, t });
      if (arr.length > 12) arr.shift();
    };
    push(leaderLaps.current, leader);
    push(ourLaps.current, ourCar);

    if (ourCar) {
      const pits = ourCar.PITSTOPCOUNT || 0;
      const lap = ourCar.LAPS || ourCar.LAP || 0;
      const prev = lastPitLap.current;
      if (!prev) lastPitLap.current = { pits, lap: pits === 0 ? 0 : lap };
      else if (pits > prev.pits) {
        lastPitLap.current = { pits, lap };
        // fuel counter restarts after a stop
        setM(p => ({ ...p, fuelBurned: '0', code60Seconds: '0' }));
      }
      setStintStartLap(lastPitLap.current?.lap ?? 0);
    }

    if (m.elapsedKey && lastFrame) {
      const raw = lastFrame[m.elapsedKey];
      const sec = typeof raw === 'number' ? raw : parseClock(String(raw ?? ''));
      if (sec != null && sec > 0) clockRef.current = { base: sec, at: Date.now() };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, lastFrame]);

  // Reset history if the selected car changes
  useEffect(() => { ourLaps.current = []; lastPitLap.current = null; setStintStartLap(0); }, [m.carNo]);

  const syncClock = (v: string) => {
    const sec = parseClock(v);
    if (sec != null) clockRef.current = { base: sec, at: Date.now() };
  };

  // Feed clock (same logic as the live timing site): running => end - now, stopped => frozen remaining
  const feedRemaining = sessionClock && sessionClock.endTime > 0
    ? (sessionClock.running ? Math.max(sessionClock.endTime - now, 0) : sessionClock.endTime) / 1000
    : null;
  const feedElapsed = feedRemaining != null && feedRemaining <= RACE_SECONDS ? RACE_SECONDS - feedRemaining : null;

  const elapsedAuto = feedElapsed ?? (clockRef.current ? clockRef.current.base + (now - clockRef.current.at) / 1000 : null);
  const elapsed = parseClock(m.elapsedOverride) ?? elapsedAuto ?? 0;

  const lapsFeed = ourCar ? ourCar.LAPS || ourCar.LAP || 0 : 0;
  const lapsCompleted = num(m.lapsOverride) ?? lapsFeed;
  const stintLaps = num(m.stintLapsOverride) ?? Math.max(0, lapsFeed - stintStartLap);
  const ourPace = num(m.ourPaceOverride) ?? paceFromHistory(ourLaps.current.map(x => x.t));
  const leaderPace = num(m.leaderPaceOverride) ?? paceFromHistory(leaderLaps.current.map(x => x.t));

  const out = computeStrategy({
    fuelStart: num(m.fuelStart) ?? 112,
    fuelBurned: num(m.fuelBurned) ?? 0,
    burnPerLapManual: num(m.burnPerLap),
    stintLaps, lapsCompleted, elapsed,
    code60Seconds: num(m.code60Seconds) ?? 0,
    code60Active: m.code60Active,
    ourPace, leaderPace,
    plannedStintLaps: num(m.plannedStintLaps),
    maxStintLaps: num(m.maxStintLaps) ?? 8,
    mandatoryStops: num(m.mandatoryStops) ?? 3,
    pitsDone: ourCar?.PITSTOPCOUNT || 0,
  });

  const dot = status === 'live' ? 'live' : status === 'error' ? 'error' : status === 'disconnected' ? '' : 'wait';
  const bannerCls = out.call === 'BOX' ? s.box : out.call === 'HOLD_BACK' ? s.hold : s.stay;
  const sectors = ['S1TIME', 'S2TIME', 'S3TIME', 'S4TIME', 'S5TIME'] as const;

  const auto = (isAuto: boolean) => (isAuto ? <span className={s.auto}>AUTO</span> : <span style={{ color: 'var(--text-tertiary)' }}>manual</span>);

  return (
    <div className={s.shell}>
      <div className="topbar">
        <a className="topbar-brand" href="/admin">WILLI<span>.</span></a>
        <div className="topbar-nav">
          <button onClick={() => router.push('/admin')}>Dashboard</button>
          <button onClick={() => router.push('/admin/wige-timing')}>Live Timing</button>
          <button onClick={() => router.push('/admin/wige-map')}>Track Map</button>
          <button className="active">Strategy</button>
        </div>
      </div>

      <div className={s.toolbar}>
        <div className={`${s.dot} ${dot ? s[dot] : ''}`} />
        <span className={s.mono}>
          {status === 'disconnected' && 'Disconnected'}
          {status === 'connecting' && 'Connecting...'}
          {status === 'scanning' && `Scanning event ${scanId}/${SCAN_MAX}...`}
          {status === 'live' && `Live — Event #${eventId} ${sessionName}`}
          {status === 'error' && 'Error'}
        </span>
        <input
          type="number" placeholder="Event ID (blank = auto-scan)" value={manualEventId}
          onChange={e => setManualEventId(e.target.value)} className="input input-mono" style={{ width: 200 }}
        />
        {status === 'disconnected' || status === 'error' ? (
          <button className="btn btn-primary btn-sm" onClick={() => (manualEventId ? connect(parseInt(manualEventId)) : connect())}>Connect Wige</button>
        ) : (
          <button className="btn btn-danger btn-sm" onClick={disconnect}>Disconnect</button>
        )}
        <span className={s.mono} style={{ marginLeft: 'auto' }}>
          {lastUpdate ? `feed ${lastUpdate.toLocaleTimeString()} · ` : ''}race clock {fmtClock(elapsed)}
        </span>
      </div>

      {error && (
        <div style={{ padding: 'var(--space-3) var(--space-6)' }}>
          <div className="alert alert-error">{error}
            <button onClick={() => setError(null)} className="btn btn-sm btn-icon" style={{ marginLeft: 'auto' }}>✕</button>
          </div>
        </div>
      )}

      <div className={s.grid}>
        <div className={s.col}>
          <div className={`${s.banner} ${bannerCls}`}>{out.headline}</div>
          <div className={s.radio}>
            <div className={s.radioLabel}>Radio transmission</div>
            “{out.radio}”
          </div>

          <div className={s.card}>
            <h3>Why</h3>
            <ul className={s.reasons}>{out.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          </div>

          <div className={s.card}>
            <h3>Fuel &amp; finish</h3>
            <div className={s.metrics}>
              <div className={s.metric}><span>Usable fuel (−{FUEL_BUFFER_L.toFixed(1)} L)</span>
                <span className={out.usableFuel < 12 ? s.bad : ''}>{out.usableFuel.toFixed(1)} L</span></div>
              <div className={s.metric}><span>Fuel laps left</span><span>{out.fuelLapsLeft ?? '—'}</span></div>
              <div className={s.metric}><span>Burn / lap (projected)</span>
                <span>{out.burnPerLap ? `${out.burnPerLap.toFixed(1)} → ${out.projectedBurn!.toFixed(1)} L` : '—'}</span></div>
              <div className={s.metric}><span>Mandatory stops left</span><span className={out.stopsLeft > 0 ? s.bad : s.good}>{out.stopsLeft}</span></div>
              <div className={s.metric}><span>Standzeit if box now</span><span>{out.standzeit} s</span></div>
              <div className={s.metric}><span>Last-stop Standzeit (C)</span><span>{out.lastStopStandzeit ?? '—'}{out.lastStopStandzeit ? ' s' : ''}</span></div>
              <div className={s.metric}><span>Leader finishes at</span><span>{out.leaderFinish ? fmtClock(out.leaderFinish) : '—'}</span></div>
              <div className={s.metric}><span>Our laps to flag</span><span>{out.ourFinishLaps ?? '—'}</span></div>
              <div className={s.metric}><span>Fuel to flag</span>
                <span className={out.canFinishOnFuel === false ? s.bad : out.canFinishOnFuel ? s.good : ''}>
                  {out.fuelToFinish != null ? `${out.fuelToFinish.toFixed(1)} L` : '—'}
                </span></div>
              <div className={s.metric}><span>Extra-lap risk</span>
                <span className={out.extraLapRisk ? s.bad : s.good}>{out.extraLapRisk ? 'YES' : 'no'}</span></div>
            </div>
          </div>

          {out.plan && (
            <div className={s.card}>
              <h3>Stint plan — {out.stopsLeft} stop(s) left, {out.plan.totalLapsToFlag} laps to flag</h3>
              <table className={s.sectorTable}>
                <thead><tr><th>Stint</th><th>Laps</th><th>Box at lap</th><th>~Clock</th><th>Standzeit</th></tr></thead>
                <tbody>
                  {out.plan.stints.map(st => (
                    <tr key={st.index} style={st.index === 1 ? { color: 'var(--accent)' } : undefined}>
                      <td>{st.index === 1 ? 'Now' : st.index}</td>
                      <td>{st.laps}</td>
                      <td>{st.pitAtLap ?? 'flag'}</td>
                      <td>{st.pitAtClock != null ? fmtClock(st.pitAtClock) : '—'}</td>
                      <td>{st.standzeit != null ? `${st.standzeit} s` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className={s.mono} style={{ marginTop: 8 }}>Capacity {out.plan.capacity} laps · max stint {m.maxStintLaps}</div>
            </div>
          )}

          {ourCar && leader && (
            <div className={s.card}>
              <h3>Sectors — #{ourCar.STNR} vs P1 #{leader.STNR}</h3>
              <table className={s.sectorTable}>
                <thead><tr><th></th><th>Last</th>{sectors.map((k, i) => <th key={k}>S{i + 1}</th>)}</tr></thead>
                <tbody>
                  <tr><td>Us</td><td>{formatTime(ourCar.LASTLAPTIME)}</td>{sectors.map(k => <td key={k}>{formatTime(ourCar[k])}</td>)}</tr>
                  <tr><td>P1</td><td>{formatTime(leader.LASTLAPTIME)}</td>{sectors.map(k => <td key={k}>{formatTime(leader[k])}</td>)}</tr>
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={s.col}>
          <div className={s.card}>
            <h3>Driver / radio inputs</h3>
            <div className={s.fields}>
              <div className={s.field}><label>Fuel at stint start (L)</label>
                <input className="input input-mono" value={m.fuelStart} onChange={e => set('fuelStart', e.target.value)} /></div>
              <div className={s.field}><label>Fuel burned — dash (L)</label>
                <input className="input input-mono" value={m.fuelBurned} onChange={e => set('fuelBurned', e.target.value)} /></div>
              <div className={s.field}><label>Consumption (L/lap) {auto(!m.burnPerLap)}</label>
                <input className="input input-mono" placeholder="auto from fuel burned" value={m.burnPerLap} onChange={e => set('burnPerLap', e.target.value)} /></div>
              <div className={s.field}><label>Code 60 seconds lost</label>
                <input className="input input-mono" value={m.code60Seconds} onChange={e => set('code60Seconds', e.target.value)} /></div>
              <div className={s.field}><label>Code 60 active now</label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                  <input type="checkbox" checked={m.code60Active} onChange={e => set('code60Active', e.target.checked)} /> Field is slowed
                </label></div>
              <div className={s.field}><label>Planned stint (laps) {auto(!m.plannedStintLaps)}</label>
                <input className="input input-mono" placeholder={`auto (${out.plannedStint})`} value={m.plannedStintLaps} onChange={e => set('plannedStintLaps', e.target.value)} /></div>
              <div className={s.field}><label>Mandatory stops (total)</label>
                <input className="input input-mono" value={m.mandatoryStops} onChange={e => set('mandatoryStops', e.target.value)} /></div>
              <div className={s.field}><label>Max stint (laps)</label>
                <input className="input input-mono" value={m.maxStintLaps} onChange={e => set('maxStintLaps', e.target.value)} /></div>
            </div>
          </div>

          <div className={s.card}>
            <h3>Timing (feed auto-fills; type to override)</h3>
            <div className={s.fields}>
              <div className={s.field}><label>Our car #</label>
                <input className="input input-mono" placeholder="e.g. 123" value={m.carNo} onChange={e => set('carNo', e.target.value)} />
                {m.carNo && status === 'live' && !ourCar && <span className={s.bad} style={{ fontSize: 12 }}>not in feed</span>}
              </div>
              <div className={s.field}><label>Laps completed {auto(!m.lapsOverride && !!ourCar)}</label>
                <input className="input input-mono" placeholder={String(lapsFeed)} value={m.lapsOverride} onChange={e => set('lapsOverride', e.target.value)} /></div>
              <div className={s.field}><label>Laps this stint {auto(!m.stintLapsOverride && !!ourCar)}</label>
                <input className="input input-mono" placeholder={String(stintLaps)} value={m.stintLapsOverride} onChange={e => set('stintLapsOverride', e.target.value)} /></div>
              <div className={s.field}><label>Our pace s/lap {auto(!m.ourPaceOverride && ourPace != null)}</label>
                <input className="input input-mono" placeholder={ourPace ? ourPace.toFixed(1) : '—'} value={m.ourPaceOverride} onChange={e => set('ourPaceOverride', e.target.value)} /></div>
              <div className={s.field}><label>P1 pace s/lap {auto(!m.leaderPaceOverride && leaderPace != null)}</label>
                <input className="input input-mono" placeholder={leaderPace ? leaderPace.toFixed(1) : '—'} value={m.leaderPaceOverride} onChange={e => set('leaderPaceOverride', e.target.value)} /></div>
              <div className={s.field}><label>Race clock h:mm:ss {auto(!m.elapsedOverride && elapsedAuto != null)}</label>
                <input className="input input-mono" placeholder={fmtClock(elapsed)} value={m.elapsedOverride}
                  onChange={e => set('elapsedOverride', e.target.value)} /></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button className="btn btn-sm" onClick={() => { syncClock(m.elapsedOverride); set('elapsedOverride', ''); }}>
                Sync clock to typed value
              </button>
              <button className="btn btn-sm" onClick={() => setM(p => ({ ...p, lapsOverride: '', stintLapsOverride: '', ourPaceOverride: '', leaderPaceOverride: '', elapsedOverride: '' }))}>
                Clear overrides
              </button>
            </div>
            <div className={s.field} style={{ marginTop: 12 }}>
              <label>Elapsed-time key in Wige frame (optional)</label>
              <input className="input input-mono" placeholder="field name from frame, e.g. RACETIME" value={m.elapsedKey} onChange={e => set('elapsedKey', e.target.value)} />
            </div>
          </div>

          <div className={s.card}>
            <h3>Feed inspector</h3>
            <button className="btn btn-sm" onClick={() => setShowFrame(v => !v)}>{showFrame ? 'Hide' : 'Show'} frame keys</button>
            {showFrame && lastFrame && (
              <pre className={s.mono} style={{ whiteSpace: 'pre-wrap', marginTop: 8, maxHeight: 260, overflow: 'auto' }}>
                {JSON.stringify(Object.fromEntries(Object.entries(lastFrame).filter(([k]) => k !== 'RESULT')), null, 1)}
                {'\n\nP1 keys: ' + (leader ? Object.keys(leader).join(', ') : '—')}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
