'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import s from './map.module.css';
import { parseTimeSeconds } from '@/lib/useWigeFeed';
import { findTrackByLocation, TrackDefinition, TRACKS } from '@/lib/tracks';

interface WigeCar {
  STNR: string;
  NAME: string;
  CAR: string;
  CLASSNAME: string;
  LAPS: number;
  LAP: number;
  LASTLAPTIME: string;
  S1TIME: string;
  S2TIME: string;
  S3TIME: string;
  S4TIME: string;
  S5TIME: string;
  PITSTOPCOUNT: number;
  [key: string]: any;
}

interface WigeFrame {
  EXPORTID?: number;
  SESSION?: string;
  HEAT?: number;
  TRACKNAME?: string;
  RESULT?: WigeCar[];
  PID?: string;
}

const WS_URL = 'wss://livetiming.azurewebsites.net/';

const CLASS_COLORS: Record<string, string> = {
  SP9: '#e8e8ec', SP7: '#f97316', SPX: '#a855f7', SP3: '#22c55e',
  SP4: '#eab308', SP5: '#60a5fa', SP8: '#f87171', SP10: '#2dd4bf',
  CUP2: '#fb923c', CUP5: '#c084fc', GT3: '#e8e8ec', GT4: '#f97316', TCR: '#22c55e',
};

function getClassColor(className: string): string {
  return CLASS_COLORS[className] || '#8a8a96';
}

function estimateProgress(car: WigeCar, sectors: number): number {
  const sectorFields = [car.S1TIME, car.S2TIME, car.S3TIME, car.S4TIME, car.S5TIME]
    .slice(0, sectors)
    .map(t => parseTimeSeconds(t) || 0)
    .filter(t => t > 0 && t < 900);
  if (sectorFields.length === 0) return 0;
  return Math.min(sectorFields.length / sectors, 1);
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

function formatLapTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
  return secs.toFixed(3);
}

function resolveTrackFromName(trackName: string): TrackDefinition | null {
  if (!trackName) return null;
  return findTrackByLocation(trackName);
}

export default function WigeMapPage() {
  const router = useRouter();
  const mapRef = useRef<any>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef<Map<string, any>>(new Map());
  const trackLineRef = useRef<any>(null);
  const sectorLinesRef = useRef<any[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const scanIdRef = useRef(1);
  const scanningRef = useRef(false);

  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'scanning' | 'live' | 'error'>('disconnected');
  const [eventId, setEventId] = useState<number | null>(null);
  const [trackName, setTrackName] = useState('');
  const [results, setResults] = useState<WigeCar[]>([]);
  const [selectedCar, setSelectedCar] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mapReady, setMapReady] = useState(false);

  const [track, setTrack] = useState<TrackDefinition | null>(null);
  const trackRef = useRef<TrackDefinition | null>(null);

  const [highlightClass, setHighlightClass] = useState<string>('');
  const [highlightClassEnabled, setHighlightClassEnabled] = useState(false);
  const [showSectorLabels, setShowSectorLabels] = useState(false);
  const [focusOnCar, setFocusOnCar] = useState(false);
  const [focusCarNumber, setFocusCarNumber] = useState<string>('');
  const [focusZoom, setFocusZoom] = useState(15);
  const [tempHighlightCar, setTempHighlightCar] = useState<string>('');
  const [showLabels, setShowLabels] = useState(true);
  const [colorSectors, setColorSectors] = useState(false);

  const availableClasses = [...new Set(results.map(c => c.CLASSNAME).filter(Boolean))].sort();

  useEffect(() => { trackRef.current = track; }, [track]);

  // Default to Nordschleife, update when track name arrives from websocket
  useEffect(() => {
    const resolved = findTrackByLocation('nurburgring');
    if (resolved) setTrack(resolved);
  }, []);

  useEffect(() => {
    if (!trackName) return;
    const resolved = resolveTrackFromName(trackName);
    if (resolved) setTrack(resolved);
  }, [trackName]);

  // Init map once track is resolved
  useEffect(() => {
    if (!mapContainerRef.current || mapReady || !track) return;

    const map = L.map(mapContainerRef.current, {
      center: track.center,
      zoom: track.zoom,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OSM &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    const trackCoords: L.LatLngExpression[] = track.coords.map(([lat, lng]) => [lat, lng] as [number, number]);
    trackLineRef.current = L.polyline(trackCoords, {
      color: '#00a0f0',
      weight: 3,
      opacity: 0.6,
    }).addTo(map);

    map.fitBounds(trackLineRef.current.getBounds(), { padding: [20, 20] });
    mapRef.current = map;
    setMapReady(true);
    setTimeout(() => map.invalidateSize(), 300);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [mapReady, track]);

  // Draw sector markers on track
  useEffect(() => {
    const map = mapRef.current;
    const t = trackRef.current;
    if (!map || !t) return;

    sectorLinesRef.current.forEach(m => map.removeLayer(m));
    sectorLinesRef.current = [];

    if (!showSectorLabels && !colorSectors) return;

    const numSectors = t.sectors;
    const sectorColors = ['#22c55e', '#eab308', '#f97316', '#a855f7', '#60a5fa'];
    const boundaries = Array.from({ length: numSectors + 1 }, (_, i) => i / numSectors);

    if (colorSectors) {
      for (let i = 0; i < numSectors; i++) {
        const startIdx = Math.floor(boundaries[i] * (t.coords.length - 1));
        const endIdx = Math.floor(boundaries[i + 1] * (t.coords.length - 1));
        const sectorCoords = t.coords.slice(startIdx, endIdx + 1);
        const line = L.polyline(sectorCoords, {
          color: sectorColors[i % sectorColors.length],
          weight: 4,
          opacity: 0.5,
        }).addTo(map);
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
    const car = results.find(c => String(c.STNR) === focusCarNumber);
    if (!car) return;
    const progress = estimateProgress(car, t.sectors);
    const [lat, lng] = getPositionOnTrack(progress, t.coords, t.center);
    mapRef.current.setView([lat, lng], focusZoom, { animate: true });
  }, [focusOnCar, focusCarNumber, focusZoom, results]);

  const updateMarkers = useCallback((cars: WigeCar[]) => {
    const map = mapRef.current;
    const t = trackRef.current;
    if (!map || !t) return;

    const activeCars = new Set<string>();

    cars.forEach((car, overallIdx) => {
      const id = String(car.STNR);
      activeCars.add(id);

      const progress = estimateProgress(car, t.sectors);
      const [lat, lng] = getPositionOnTrack(progress, t.coords, t.center);

      const isSelected = id === selectedCar;
      const isTempHighlighted = !!tempHighlightCar && id === tempHighlightCar;
      const isHighlightedClass = highlightClassEnabled && !!highlightClass && car.CLASSNAME === highlightClass;
      const isDimmed = highlightClassEnabled && !!highlightClass && car.CLASSNAME !== highlightClass && overallIdx > 0 && !isTempHighlighted;
      const classColor = getClassColor(car.CLASSNAME);

      const icon = createCarIcon(car, isSelected, isDimmed, classColor, isHighlightedClass, isTempHighlighted, overallIdx);

      if (markersRef.current.has(id)) {
        const marker = markersRef.current.get(id);
        marker.setLatLng([lat, lng]);
        marker.setIcon(icon);
        marker.setZIndexOffset(isSelected ? 1000 : isTempHighlighted ? 900 : isDimmed ? -100 : 0);
      } else {
        const marker = L.marker([lat, lng], {
          icon,
          zIndexOffset: isSelected ? 1000 : isDimmed ? -100 : 0,
        }).addTo(map);

        marker.bindPopup(`
          <div style="font-family:system-ui;font-size:12px;min-width:140px;">
            <strong style="font-size:14px;">#${car.STNR}</strong>
            <span style="background:${classColor};color:#000;padding:0 4px;border-radius:2px;font-size:10px;font-weight:700;margin-left:4px;">${car.CLASSNAME || ''}</span><br/>
            <span>${car.NAME || ''}</span><br/>
            <span style="color:#888">${car.CAR || ''}</span><br/>
            <span>P${overallIdx + 1} · Lap ${car.LAPS || car.LAP || 0}</span><br/>
            <span>Last: ${car.LASTLAPTIME && parseTimeSeconds(car.LASTLAPTIME) > 0 && parseTimeSeconds(car.LASTLAPTIME) < 900 ? formatLapTime(parseTimeSeconds(car.LASTLAPTIME)) : '—'}</span>
          </div>
        `);

        marker.on('click', () => setSelectedCar(id));
        markersRef.current.set(id, marker);
      }
    });

    markersRef.current.forEach((marker, id) => {
      if (!activeCars.has(id)) {
        map.removeLayer(marker);
        markersRef.current.delete(id);
      }
    });
  }, [selectedCar, highlightClass, highlightClassEnabled, tempHighlightCar]);

  function createCarIcon(car: WigeCar, isSelected: boolean, isDimmed: boolean, classColor: string, isHighlightedClass: boolean, isTempHighlighted: boolean, position: number) {
    if (isDimmed) {
      return L.divIcon({
        className: '',
        html: `<div style="width:6px;height:6px;border-radius:50%;background:${classColor};opacity:0.4;transform:translate(-50%,-50%);"></div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
    }

    const size = isSelected ? 28 : isTempHighlighted ? 24 : isHighlightedClass ? 20 : 16;
    const showLabel = showLabels || isSelected || isTempHighlighted;
    const borderWidth = isSelected ? 2 : isTempHighlighted ? 2 : 1;
    const borderColor = isSelected ? '#00a0f0' : isTempHighlighted ? '#eab308' : classColor;
    const bgColor = isSelected ? '#00a0f0' : classColor;
    const textColor = '#000';
    const glow = isSelected ? '0 0 10px rgba(0,160,240,0.6)' : isTempHighlighted ? '0 0 8px rgba(234,179,8,0.5)' : `0 0 4px ${classColor}33`;

    const labelHtml = showLabel ? `<div style="position:absolute;top:${size / 2 + 2}px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.8);color:#e8e8ec;font-size:9px;font-family:system-ui;font-weight:600;padding:0 3px;border-radius:2px;white-space:nowrap;border:1px solid ${borderColor}44;">#${car.STNR}</div>` : '';

    return L.divIcon({
      className: '',
      html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bgColor};border:${borderWidth}px solid ${borderColor};display:flex;align-items:center;justify-content:center;font-size:${isSelected ? 10 : 7}px;font-weight:700;color:${textColor};font-family:system-ui;box-shadow:${glow};transform:translate(-50%,-50%);cursor:pointer;position:relative;">${isSelected || size >= 20 ? car.STNR : ''}${labelHtml}</div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }

  useEffect(() => {
    if (mapReady && results.length > 0) {
      updateMarkers(results);
    }
  }, [results, mapReady, updateMarkers]);

  const cleanup = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const subscribe = useCallback((ws: WebSocket, eid: number) => {
    ws.send(JSON.stringify({
      eventId: String(eid),
      eventPid: [0, 4],
      clientLocalTime: Date.now(),
    }));
  }, []);

  const connect = useCallback((requestedEventId?: number) => {
    const targetEventId = requestedEventId ?? 20; // VLN event (livetiming.wige.de/vln.html)
    cleanup();
    setStatus('connecting');

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;
    const isScanning = !targetEventId;
    scanningRef.current = isScanning;

    const advanceScan = () => {
      if (!scanningRef.current) return;
      const next = scanIdRef.current + 1;
      if (next <= 80) {
        scanIdRef.current = next;
        setStatus('scanning');
        subscribe(ws, next);
      } else {
        scanningRef.current = false;
        setStatus('error');
      }
    };

    ws.onopen = () => {
      if (targetEventId) {
        setStatus('live');
        setEventId(targetEventId);
        subscribe(ws, targetEventId);
      } else {
        setStatus('scanning');
        scanIdRef.current = 1;
        subscribe(ws, 1);
      }
    };

    ws.onmessage = (ev) => {
      try {
        const frame: WigeFrame = JSON.parse(ev.data);
        if (frame.PID === 'LTS_TIMESYNC' || frame.PID === 'LTS_NOT_FOUND') {
          if (isScanning && scanningRef.current) advanceScan();
          return;
        }
        if (frame.RESULT && Array.isArray(frame.RESULT) && frame.RESULT.length > 0) {
          const eid = targetEventId || scanIdRef.current;
          scanningRef.current = false;
          setEventId(eid);
          setTrackName(frame.TRACKNAME || '');
          setStatus('live');
          setResults(frame.RESULT);
        } else if (isScanning && scanningRef.current) {
          advanceScan();
        }
      } catch (_e) { /* ignore */ }
    };

    ws.onerror = () => { scanningRef.current = false; setStatus('error'); };
    ws.onclose = () => { scanningRef.current = false; setStatus('disconnected'); };
  }, [cleanup, subscribe]);

  useEffect(() => { return cleanup; }, [cleanup]);
  useEffect(() => { if (mapReady) connect(); }, [mapReady, connect]);
  useEffect(() => {
    if (status !== 'live' || eventId == null) return;
    const id = setInterval(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) subscribe(ws, eventId);
    }, 5000);
    return () => clearInterval(id);
  }, [status, eventId, subscribe]);

  const focusCar = (stnr: string) => {
    setSelectedCar(stnr);
    const marker = markersRef.current.get(stnr);
    if (marker && mapRef.current) {
      mapRef.current.setView(marker.getLatLng(), 15, { animate: true });
      marker.openPopup();
    }
  };

  if (!track) {
    return (
      <div className={s.shell}>
        <div className="topbar">
          <a className="topbar-brand" href="/admin">WILLI<span>.</span></a>
          <div className="topbar-nav">
            <button onClick={() => router.push('/admin')}>Dashboard</button>
            <button onClick={() => router.push('/admin/wige-timing')}>Live Timing</button>
            <button className="active">Track Map</button>
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
          Loading track...
        </div>
      </div>
    );
  }

  return (
    <div className={s.shell}>
      <div className="topbar">
        <a className="topbar-brand" href="/admin">WILLI<span>.</span></a>
        <div className="topbar-nav">
          <button onClick={() => router.push('/admin')}>Dashboard</button>
          <button onClick={() => router.push('/admin/wige-timing')}>Live Timing</button>
          <button className="active">Track Map</button>
        </div>
        <div className="topbar-right">
          <button onClick={() => setSidebarOpen(!sidebarOpen)} className="btn btn-sm">
            {sidebarOpen ? 'Hide List' : 'Show List'}
          </button>
        </div>
      </div>

      <div className={s.statusBar}>
        <div className={`${s.statusDot} ${status === 'live' ? s.live : ''}`} />
        <span>
          {status === 'disconnected' && 'Disconnected'}
          {status === 'connecting' && 'Connecting...'}
          {status === 'scanning' && `Scanning event ${scanIdRef.current}/80...`}
          {status === 'live' && `Live — ${trackName || `Event #${eventId}`} — ${results.length} cars`}
          {status === 'error' && 'No live event found'}
        </span>
      </div>

      {/* Map controls ribbon */}
      <div className={s.ribbon}>
        <div className={s.ribbonGroup}>
          <span className={s.ribbonLabel}>Highlight Class</span>
          <label className={s.ribbonToggle}>
            <input type="checkbox" checked={highlightClassEnabled} onChange={e => setHighlightClassEnabled(e.target.checked)} />
            <span className={s.ribbonToggleSlider} />
          </label>
          {highlightClassEnabled && (
            <select
              className={s.ribbonSelect}
              value={highlightClass}
              onChange={e => setHighlightClass(e.target.value)}
            >
              <option value="">All</option>
              {availableClasses.map(cls => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
          )}
        </div>

        <div className={s.ribbonDivider} />

        <div className={s.ribbonGroup}>
          <span className={s.ribbonLabel}>Temp Car</span>
          <input
            type="text"
            placeholder="+"
            className={s.ribbonInput}
            value={tempHighlightCar}
            onChange={e => setTempHighlightCar(e.target.value.trim())}
            style={{ width: 48 }}
          />
        </div>

        <div className={s.ribbonDivider} />

        <div className={s.ribbonGroup}>
          <label className={s.ribbonCheck}>
            <input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} />
            Labels
          </label>
          <label className={s.ribbonCheck}>
            <input type="checkbox" checked={colorSectors} onChange={e => setColorSectors(e.target.checked)} />
            Color Sectors
          </label>
          <label className={s.ribbonCheck}>
            <input type="checkbox" checked={showSectorLabels} onChange={e => setShowSectorLabels(e.target.checked)} />
            Sector Labels
          </label>
        </div>

        <div className={s.ribbonDivider} />

        <div className={s.ribbonGroup}>
          <span className={s.ribbonLabel}>Focus On Car</span>
          <label className={s.ribbonToggle}>
            <input type="checkbox" checked={focusOnCar} onChange={e => setFocusOnCar(e.target.checked)} />
            <span className={s.ribbonToggleSlider} />
          </label>
          {focusOnCar && (
            <>
              <select
                className={s.ribbonSelect}
                value={focusCarNumber}
                onChange={e => setFocusCarNumber(e.target.value)}
              >
                <option value="">—</option>
                {results.map(car => (
                  <option key={car.STNR} value={String(car.STNR)}>#{car.STNR}</option>
                ))}
              </select>
              <input
                type="range"
                min={12}
                max={18}
                value={focusZoom}
                onChange={e => setFocusZoom(parseInt(e.target.value))}
                className={s.ribbonSlider}
                title={`Zoom: ${focusZoom}`}
              />
            </>
          )}
        </div>
      </div>

      <div className={s.mapContainer}>
        <div ref={mapContainerRef} style={{ width: '100%', height: '100%', position: 'absolute', inset: 0 }} />

        {sidebarOpen && results.length > 0 && (
          <div className={s.sidebar}>
            <div className={s.sidebarHeader}>
              <span className={s.sidebarTitle}>Cars ({results.length})</span>
              <button onClick={() => setSidebarOpen(false)} className="btn btn-sm btn-icon">✕</button>
            </div>
            <div className={s.carList}>
              {results.map((car, i) => {
                const classColor = getClassColor(car.CLASSNAME);
                const isDimmed = highlightClassEnabled && highlightClass && car.CLASSNAME !== highlightClass;
                return (
                  <div
                    key={car.STNR}
                    className={`${s.carItem} ${selectedCar === String(car.STNR) ? s.highlighted : ''}`}
                    onClick={() => focusCar(String(car.STNR))}
                    style={isDimmed ? { opacity: 0.35 } : {}}
                  >
                    <span style={{ color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)', width: 20 }}>{i + 1}</span>
                    <span style={{ width: 4, height: 14, borderRadius: 2, background: classColor, flexShrink: 0 }} />
                    <span className={s.carNum}>#{car.STNR}</span>
                    <span className={s.carDriver}>{car.NAME || '—'}</span>
                    <span style={{ fontSize: 'var(--text-xs)', color: classColor, fontWeight: 600, minWidth: 32 }}>{car.CLASSNAME || ''}</span>
                    <span className={s.carLap}>L{car.LAPS || car.LAP || 0}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className={s.legend}>
          {track.name} · {track.lengthKm} km · Positions estimated from sector data
          {highlightClassEnabled && highlightClass && <span> · Highlighting: {highlightClass}</span>}
        </div>
      </div>
    </div>
  );
}
