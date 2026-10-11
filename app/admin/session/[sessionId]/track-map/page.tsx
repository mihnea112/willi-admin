'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import s from './track-map.module.css';
import { findTrackByLocation, TrackDefinition, TRACKS } from '@/lib/tracks';

interface LapTime {
  id: string;
  car_number: string;
  lap_number: number;
  s1_seconds?: number;
  s2_seconds?: number;
  s3_seconds?: number;
  total_lap_seconds?: number;
  driver_name?: string;
  pit_in_seconds?: number | null;
  pit_out_seconds?: number | null;
}

interface CarOnTrack {
  car_number: string;
  driver_name: string;
  className: string;
  totalLaps: number;
  progress: number;
  lastLapTime: number | null;
  bestLapTime: number | null;
  isInPit: boolean;
  currentSector: number;
}

const CLASS_COLORS: Record<string, string> = {
  SP9: '#e8e8ec', SP7: '#f97316', SPX: '#a855f7', SP3: '#22c55e',
  SP4: '#eab308', SP5: '#60a5fa', SP8: '#f87171', SP10: '#2dd4bf',
  CUP2: '#fb923c', CUP5: '#c084fc', GT3: '#e8e8ec', GT4: '#f97316', TCR: '#22c55e',
};

function getClassColor(cn: string): string { return CLASS_COLORS[cn] || '#8a8a96'; }

function estimateProgress(lap: LapTime | null, sectors: number): number {
  if (!lap) return 0;
  const sectorFields = [lap.s1_seconds, lap.s2_seconds, lap.s3_seconds];
  const completed = sectorFields.filter(s => s != null && s > 0).length;
  return completed / sectors;
}

function getPositionOnTrack(progress: number, coords: [number, number][], center: [number, number]): [number, number] {
  if (coords.length < 2) return center;
  const totalSegments = coords.length - 1;
  const exactIndex = progress * totalSegments;
  const segIndex = Math.min(Math.floor(exactIndex), totalSegments - 1);
  const frac = exactIndex - segIndex;
  const [lat1, lng1] = coords[segIndex];
  const [lat2, lng2] = coords[Math.min(segIndex + 1, coords.length - 1)];
  return [lat1 + (lat2 - lat1) * frac, lng1 + (lng2 - lng1) * frac];
}

function formatTime(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
  return secs.toFixed(3);
}

export default function SessionTrackMapPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const mapRef = useRef<any>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<Map<string, any>>(new Map());
  const trackLineRef = useRef<any>(null);
  const sectorLinesRef = useRef<any[]>([]);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [carsOnTrack, setCarsOnTrack] = useState<CarOnTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [sessionName, setSessionName] = useState('');
  const [selectedCar, setSelectedCar] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isPolling, setIsPolling] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Track state — resolved from race location
  const [track, setTrack] = useState<TrackDefinition | null>(null);
  const [raceLocation, setRaceLocation] = useState<string>('');
  const trackRef = useRef<TrackDefinition | null>(null);

  // Track map features
  const [highlightClass, setHighlightClass] = useState('');
  const [highlightClassEnabled, setHighlightClassEnabled] = useState(false);
  const [showSectorLabels, setShowSectorLabels] = useState(false);
  const [colorSectors, setColorSectors] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [focusOnCar, setFocusOnCar] = useState(false);
  const [focusCarNumber, setFocusCarNumber] = useState('');
  const [focusZoom, setFocusZoom] = useState(15);

  const [entryListDrivers, setEntryListDrivers] = useState<Map<string, { driver_1: string | null; driver_2: string | null; class_name: string }>>(new Map());

  const availableClasses = [...new Set(carsOnTrack.map(c => c.className).filter(Boolean))].sort();

  // Keep trackRef in sync
  useEffect(() => { trackRef.current = track; }, [track]);

  // Fetch session → race → location → resolve track
  useEffect(() => {
    (async () => {
      try {
        const sessRes = await fetch(`/api/sessions?id=${sessionId}`);
        const sessions = await sessRes.json();
        const sess = sessions?.[0];
        if (sess?.session_name) setSessionName(sess.session_name);
        if (!sess?.race_id) return;

        const racesRes = await fetch('/api/races');
        const races = await racesRes.json();
        const race = Array.isArray(races) ? races.find((r: any) => r.id === sess.race_id) : null;
        if (race?.location) {
          setRaceLocation(race.location);
          const resolved = findTrackByLocation(race.location);
          if (resolved) setTrack(resolved);
        }

        // Fetch entry list
        try {
          const entryRes = await fetch(`/api/entry-list?race_id=${sess.race_id}`);
          if (entryRes.ok) {
            const entryData = await entryRes.json();
            if (entryData.entries?.length > 0) {
              const map = new Map<string, { driver_1: string | null; driver_2: string | null; class_name: string }>();
              for (const e of entryData.entries) map.set(e.car_number, { driver_1: e.driver_1, driver_2: e.driver_2, class_name: e.class_name || '' });
              setEntryListDrivers(map);
            }
          }
        } catch { /* non-fatal */ }
      } catch { /* ignore */ }
    })();
  }, [sessionId]);

  // Init map once track is resolved
  useEffect(() => {
    if (!mapContainerRef.current || mapReady || !track) return;

    const map = L.map(mapContainerRef.current, { center: track.center, zoom: track.zoom, zoomControl: true, attributionControl: true });
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OSM &copy; CARTO', subdomains: 'abcd', maxZoom: 19,
    }).addTo(map);
    const trackCoords: L.LatLngExpression[] = track.coords.map(([lat, lng]) => [lat, lng] as [number, number]);
    trackLineRef.current = L.polyline(trackCoords, { color: '#00a0f0', weight: 3, opacity: 0.6 }).addTo(map);
    map.fitBounds(trackLineRef.current.getBounds(), { padding: [20, 20] });
    mapRef.current = map;
    setMapReady(true);
    setTimeout(() => map.invalidateSize(), 300);

    return () => { map.remove(); mapRef.current = null; };
  }, [mapReady, track]);

  // Sector visualization
  useEffect(() => {
    const map = mapRef.current;
    const t = trackRef.current;
    if (!map || !t) return;
    sectorLinesRef.current.forEach(m => map.removeLayer(m));
    sectorLinesRef.current = [];
    if (!showSectorLabels && !colorSectors) return;

    const numSectors = t.sectors;
    const sectorColors = ['#22c55e', '#eab308', '#60a5fa', '#a855f7', '#f97316'];
    const boundaries = Array.from({ length: numSectors + 1 }, (_, i) => i / numSectors);

    if (colorSectors) {
      for (let i = 0; i < numSectors; i++) {
        const startIdx = Math.floor(boundaries[i] * (t.coords.length - 1));
        const endIdx = Math.floor(boundaries[i + 1] * (t.coords.length - 1));
        const sectorCoords = t.coords.slice(startIdx, endIdx + 1);
        const line = L.polyline(sectorCoords, { color: sectorColors[i % sectorColors.length], weight: 4, opacity: 0.5 }).addTo(map);
        sectorLinesRef.current.push(line);
      }
    }
    if (showSectorLabels) {
      for (let i = 0; i < numSectors; i++) {
        const midProgress = (boundaries[i] + boundaries[i + 1]) / 2;
        const [lat, lng] = getPositionOnTrack(midProgress, t.coords, t.center);
        const marker = L.marker([lat, lng], {
          icon: L.divIcon({
            className: '',
            html: `<div style="background:${sectorColors[i % sectorColors.length]};color:#000;font-size:10px;font-weight:700;font-family:system-ui;padding:1px 4px;border-radius:3px;white-space:nowrap;transform:translate(-50%,-50%);">S${i + 1}</div>`,
            iconSize: [0, 0],
          }),
          interactive: false,
        }).addTo(map);
        sectorLinesRef.current.push(marker);
      }
    }
  }, [showSectorLabels, colorSectors, mapReady]);

  // Focus on car
  useEffect(() => {
    const t = trackRef.current;
    if (!focusOnCar || !focusCarNumber || !mapRef.current || !t) return;
    const car = carsOnTrack.find(c => c.car_number === focusCarNumber);
    if (!car) return;
    const [lat, lng] = getPositionOnTrack(car.progress, t.coords, t.center);
    mapRef.current.setView([lat, lng], focusZoom, { animate: true });
  }, [focusOnCar, focusCarNumber, focusZoom, carsOnTrack]);

  // Fetch lap data
  const fetchData = useCallback(async () => {
    try {
      const lapRes = await fetch(`/api/lap-times?session_id=${sessionId}&t=${Date.now()}`, { cache: 'no-store' });
      if (!lapRes.ok) throw new Error('Failed to fetch');
      const laps: LapTime[] = await lapRes.json();

      const t = trackRef.current;
      const numSectors = t?.sectors || 3;

      const grouped: Record<string, LapTime[]> = {};
      for (const lap of laps) {
        if (!grouped[lap.car_number]) grouped[lap.car_number] = [];
        grouped[lap.car_number].push(lap);
      }

      const cars: CarOnTrack[] = Object.entries(grouped).map(([carNum, carLaps]) => {
        carLaps.sort((a, b) => a.lap_number - b.lap_number);
        const lastLap = carLaps[carLaps.length - 1];
        const entry = entryListDrivers.get(carNum);
        const completeLaps = carLaps.filter(l => l.s1_seconds && l.s2_seconds && l.s3_seconds);
        const lapTimes = completeLaps.map(l => (l.s1_seconds || 0) + (l.s2_seconds || 0) + (l.s3_seconds || 0)).filter(t => t > 0);
        const bestLapTime = lapTimes.length > 0 ? Math.min(...lapTimes) : null;
        const lastComplete = completeLaps[completeLaps.length - 1];
        const lastLapTime = lastComplete ? (lastComplete.s1_seconds || 0) + (lastComplete.s2_seconds || 0) + (lastComplete.s3_seconds || 0) : null;
        const isInPit = lastLap?.pit_in_seconds != null && !lastLap?.pit_out_seconds;
        const sectors = [lastLap?.s1_seconds, lastLap?.s2_seconds, lastLap?.s3_seconds];
        const currentSector = sectors.filter(s => s != null && s > 0).length;

        return {
          car_number: carNum,
          driver_name: entry?.driver_1 || lastLap?.driver_name || '',
          className: entry?.class_name || '',
          totalLaps: carLaps.length,
          progress: estimateProgress(lastLap, numSectors),
          lastLapTime: lastLapTime && lastLapTime > 0 ? lastLapTime : null,
          bestLapTime,
          isInPit,
          currentSector,
        };
      });

      cars.sort((a, b) => {
        if (b.totalLaps !== a.totalLaps) return b.totalLaps - a.totalLaps;
        if (a.bestLapTime === null) return 1;
        if (b.bestLapTime === null) return -1;
        return a.bestLapTime - b.bestLapTime;
      });

      setCarsOnTrack(cars);
      setLastUpdated(new Date());
    } catch { /* ignore */ }
    finally { setLoading(false); }
  }, [sessionId, entryListDrivers]);

  useEffect(() => { if (track) fetchData(); }, [fetchData, track]);

  useEffect(() => {
    if (!isPolling) { if (pollRef.current) clearInterval(pollRef.current); return; }
    pollRef.current = setInterval(fetchData, 10000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [isPolling, fetchData]);

  // Update markers
  const updateMarkers = useCallback((cars: CarOnTrack[]) => {
    const map = mapRef.current;
    const t = trackRef.current;
    if (!map || !t) return;

    const activeCars = new Set<string>();
    cars.forEach((car, idx) => {
      activeCars.add(car.car_number);
      const [lat, lng] = getPositionOnTrack(car.progress, t.coords, t.center);
      const isSelected = car.car_number === selectedCar;
      const classColor = getClassColor(car.className);
      const isDimmed = highlightClassEnabled && !!highlightClass && car.className !== highlightClass && idx > 0;
      const isHighlighted = highlightClassEnabled && !!highlightClass && car.className === highlightClass;

      const icon = createIcon(L, car, isSelected, isDimmed, classColor, isHighlighted);

      if (markersRef.current.has(car.car_number)) {
        const marker = markersRef.current.get(car.car_number);
        marker.setLatLng([lat, lng]);
        marker.setIcon(icon);
        marker.setZIndexOffset(isSelected ? 1000 : isDimmed ? -100 : 0);
      } else {
        const marker = L.marker([lat, lng], { icon, zIndexOffset: isSelected ? 1000 : isDimmed ? -100 : 0 }).addTo(map);
        marker.bindPopup(`
          <div style="font-family:system-ui;font-size:12px;min-width:140px;">
            <strong style="font-size:14px;">#${car.car_number}</strong>
            <span style="background:${classColor};color:#000;padding:0 4px;border-radius:2px;font-size:10px;font-weight:700;margin-left:4px;">${car.className || ''}</span><br/>
            <span>${car.driver_name || ''}</span><br/>
            <span>P${idx + 1} · ${car.totalLaps} laps</span><br/>
            <span>Best: ${formatTime(car.bestLapTime)}</span><br/>
            <span>Sector: ${car.currentSector}/${t.sectors} ${car.isInPit ? '(PIT)' : ''}</span>
          </div>
        `);
        marker.on('click', () => setSelectedCar(car.car_number));
        markersRef.current.set(car.car_number, marker);
      }
    });

    markersRef.current.forEach((marker, id) => {
      if (!activeCars.has(id)) { map.removeLayer(marker); markersRef.current.delete(id); }
    });
  }, [selectedCar, highlightClass, highlightClassEnabled]);

  function createIcon(L: any, car: CarOnTrack, isSelected: boolean, isDimmed: boolean, classColor: string, isHighlighted: boolean) {
    if (isDimmed) {
      return L.divIcon({
        className: '', html: `<div style="width:6px;height:6px;border-radius:50%;background:${classColor};opacity:0.4;transform:translate(-50%,-50%);"></div>`,
        iconSize: [0, 0], iconAnchor: [0, 0],
      });
    }
    if (car.isInPit) {
      return L.divIcon({
        className: '', html: `<div style="width:12px;height:12px;border-radius:2px;background:#555;border:1px solid #777;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;font-size:7px;color:#aaa;font-weight:700;">P</div>`,
        iconSize: [0, 0], iconAnchor: [0, 0],
      });
    }
    const size = isSelected ? 28 : isHighlighted ? 20 : 16;
    const borderColor = isSelected ? '#00a0f0' : classColor;
    const bgColor = isSelected ? '#00a0f0' : classColor;
    const glow = isSelected ? '0 0 10px rgba(0,160,240,0.6)' : `0 0 4px ${classColor}33`;
    const labelHtml = (showLabels || isSelected) ? `<div style="position:absolute;top:${size / 2 + 2}px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.8);color:#e8e8ec;font-size:9px;font-family:system-ui;font-weight:600;padding:0 3px;border-radius:2px;white-space:nowrap;border:1px solid ${borderColor}44;">#${car.car_number}</div>` : '';

    return L.divIcon({
      className: '',
      html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bgColor};border:${isSelected ? 2 : 1}px solid ${borderColor};display:flex;align-items:center;justify-content:center;font-size:${isSelected ? 10 : 7}px;font-weight:700;color:#000;font-family:system-ui;box-shadow:${glow};transform:translate(-50%,-50%);cursor:pointer;position:relative;">${size >= 20 ? car.car_number : ''}${labelHtml}</div>`,
      iconSize: [0, 0], iconAnchor: [0, 0],
    });
  }

  useEffect(() => {
    if (mapReady && carsOnTrack.length > 0) updateMarkers(carsOnTrack);
  }, [carsOnTrack, mapReady, updateMarkers]);

  const focusCarOnMap = (carNum: string) => {
    setSelectedCar(carNum);
    const marker = markersRef.current.get(carNum);
    if (marker && mapRef.current) { mapRef.current.setView(marker.getLatLng(), 15, { animate: true }); marker.openPopup(); }
  };

  // No track resolved yet
  if (!track && !loading) {
    return (
      <div className={s.shell}>
        <div className="topbar">
          <button onClick={() => router.push('/admin')} className="btn btn-sm">Home</button>
          <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>
            {sessionName || 'Session'} — Track Map
          </span>
          <div className="topbar-right">
            <button onClick={() => router.push(`/admin/session/${sessionId}`)} className="btn btn-sm">Timing</button>
            <button onClick={() => router.push(`/admin/session/${sessionId}/track-gap`)} className="btn btn-sm">Track Gap</button>
            <button onClick={() => router.push(`/admin/session/${sessionId}/analysis`)} className="btn btn-sm">Analysis</button>
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-4)', padding: 'var(--space-8)' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-md)' }}>
            {raceLocation
              ? `No track contour found for "${raceLocation}"`
              : 'No race location set — set it in event settings'}
          </div>
          <div style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-sm)' }}>
            Available tracks: {TRACKS.map(t => t.name).join(', ')}
          </div>
          <div style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-xs)' }}>
            Set the race location to match one of these circuits (e.g. "Spa", "Monza", "Hockenheim")
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={s.shell}>
      <div className="topbar">
        <button onClick={() => router.push('/admin')} className="btn btn-sm">Home</button>
        <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>
          {sessionName || 'Session'} — {track?.name || 'Track Map'}
        </span>
        <div className="topbar-right">
          <button onClick={() => router.push(`/admin/session/${sessionId}`)} className="btn btn-sm">Timing</button>
          <button className="btn btn-sm btn-primary" disabled>Track Map</button>
          <button onClick={() => router.push(`/admin/session/${sessionId}/track-gap`)} className="btn btn-sm">Track Gap</button>
          <button onClick={() => router.push(`/admin/session/${sessionId}/analysis`)} className="btn btn-sm">Analysis</button>
          <button onClick={() => setIsPolling(!isPolling)} className={`btn btn-sm ${isPolling ? 'btn-primary' : ''}`}>
            {isPolling ? 'Live' : 'Poll'}
          </button>
          <button onClick={() => setSidebarOpen(!sidebarOpen)} className="btn btn-sm">
            {sidebarOpen ? 'Hide' : 'List'}
          </button>
        </div>
      </div>

      {/* Ribbon */}
      <div className={s.ribbon}>
        <div className={s.ribbonGroup}>
          <span className={s.ribbonLabel}>Highlight Class</span>
          <label className={s.ribbonToggle}>
            <input type="checkbox" checked={highlightClassEnabled} onChange={e => setHighlightClassEnabled(e.target.checked)} />
            <span className={s.ribbonToggleSlider} />
          </label>
          {highlightClassEnabled && (
            <select className={s.ribbonSelect} value={highlightClass} onChange={e => setHighlightClass(e.target.value)}>
              <option value="">All</option>
              {availableClasses.map(cls => <option key={cls} value={cls}>{cls}</option>)}
            </select>
          )}
        </div>
        <div className={s.ribbonDivider} />
        <div className={s.ribbonGroup}>
          <label className={s.ribbonCheck}><input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} /> Labels</label>
          <label className={s.ribbonCheck}><input type="checkbox" checked={colorSectors} onChange={e => setColorSectors(e.target.checked)} /> Color Sectors</label>
          <label className={s.ribbonCheck}><input type="checkbox" checked={showSectorLabels} onChange={e => setShowSectorLabels(e.target.checked)} /> Sector Labels</label>
        </div>
        <div className={s.ribbonDivider} />
        <div className={s.ribbonGroup}>
          <span className={s.ribbonLabel}>Focus Car</span>
          <label className={s.ribbonToggle}>
            <input type="checkbox" checked={focusOnCar} onChange={e => setFocusOnCar(e.target.checked)} />
            <span className={s.ribbonToggleSlider} />
          </label>
          {focusOnCar && (
            <>
              <select className={s.ribbonSelect} value={focusCarNumber} onChange={e => setFocusCarNumber(e.target.value)}>
                <option value="">—</option>
                {carsOnTrack.map(car => <option key={car.car_number} value={car.car_number}>#{car.car_number}</option>)}
              </select>
              <input type="range" min={12} max={18} value={focusZoom} onChange={e => setFocusZoom(parseInt(e.target.value))} className={s.ribbonSlider} />
            </>
          )}
        </div>
        {lastUpdated && (
          <span style={{ marginLeft: 'auto', fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
            {carsOnTrack.length} cars · {lastUpdated.toLocaleTimeString()}
          </span>
        )}
      </div>

      <div className={s.mapContainer}>
        <div ref={mapContainerRef} style={{ width: '100%', height: '100%', position: 'absolute', inset: 0 }} />

        {sidebarOpen && carsOnTrack.length > 0 && (
          <div className={s.sidebar}>
            <div className={s.sidebarHeader}>
              <span className={s.sidebarTitle}>Cars ({carsOnTrack.length})</span>
              <button onClick={() => setSidebarOpen(false)} className="btn btn-sm btn-icon">✕</button>
            </div>
            <div className={s.carList}>
              {carsOnTrack.map((car, i) => {
                const classColor = getClassColor(car.className);
                const isDimmed = highlightClassEnabled && !!highlightClass && car.className !== highlightClass;
                return (
                  <div key={car.car_number}
                    className={`${s.carItem} ${selectedCar === car.car_number ? s.highlighted : ''}`}
                    onClick={() => focusCarOnMap(car.car_number)}
                    style={isDimmed ? { opacity: 0.35 } : {}}
                  >
                    <span style={{ color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)', width: 20 }}>{i + 1}</span>
                    <span style={{ width: 4, height: 14, borderRadius: 2, background: classColor, flexShrink: 0 }} />
                    <span className={s.carNum}>#{car.car_number}</span>
                    <span className={s.carDriver}>{car.driver_name || '—'}</span>
                    <span style={{ fontSize: 'var(--text-xs)', color: classColor, fontWeight: 600, minWidth: 32 }}>{car.className || ''}</span>
                    <span className={s.carLap}>
                      {car.isInPit ? 'PIT' : `S${car.currentSector}/${track?.sectors || 3}`}
                    </span>
                    <span className={s.carLap}>L{car.totalLaps}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className={s.legend}>
          {track?.name || 'Track'} · {track?.lengthKm || '?'} km · Positions estimated from sector data
          {highlightClassEnabled && highlightClass && <span> · Highlighting: {highlightClass}</span>}
        </div>
      </div>
    </div>
  );
}
