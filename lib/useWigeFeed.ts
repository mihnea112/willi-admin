'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export interface WigeCar {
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

export interface WigeFrame {
  EXPORTID?: number;
  SESSION?: string;
  HEAT?: number;
  TRACKNAME?: string;
  RESULT?: WigeCar[];
  PID?: string;
  [key: string]: any;
}

/** Session clock from the PID 4 frame: running => endTime is an epoch-ms end; stopped => endTime is the frozen remaining ms. */
export interface SessionClock { running: boolean; endTime: number; }

export type ConnectionStatus = 'disconnected' | 'connecting' | 'scanning' | 'live' | 'error';

export const WS_URL = 'wss://livetiming.azurewebsites.net/';
// VLN event, as used by https://livetiming.wige.de/vln.html
export const VLN_EVENT_ID = 20;
export const POLL_INTERVAL_MS = 5000;
export const SCAN_MIN = 1;
export const SCAN_MAX = 80;

/** Parse "m:ss.mmm" / "h:mm:ss.mmm" / "ss.mmm" into seconds; NaN if invalid. */
export function parseTimeSeconds(raw: string | undefined | null): number {
  if (!raw) return NaN;
  const parts = String(raw).trim().split(':');
  if (parts.some(p => p === '' || isNaN(Number(p)))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

export function formatTime(raw: string | undefined | null): string {
  if (!raw) return '—';
  const str = String(raw).trim();
  // Feed sends "m:ss.mmm" / "h:mm:ss.mmm" / "ss.mmm" strings (or plain seconds)
  const parts = str.split(':');
  if (parts.some(p => p === '' || isNaN(Number(p)))) return '—';
  const num = parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  if (num <= 0) return '—';
  const hrs = Math.floor(num / 3600);
  const mins = Math.floor((num % 3600) / 60);
  const secs = num % 60;
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${secs.toFixed(3).padStart(6, '0')}`;
  if (mins > 0) return `${mins}:${secs.toFixed(3).padStart(6, '0')}`;
  return secs.toFixed(3);
}

/**
 * Wige live-timing websocket feed (connect, auto-scan event IDs, subscribe).
 * Shared by the Live Timing and Strategy pages.
 */
export function useWigeFeed(trackFilter: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const scanIdRef = useRef(SCAN_MIN);
  const scanningRef = useRef(false);
  const wantLiveRef = useRef(false);
  const targetRef = useRef<number | null>(null);
  const lastMsgAtRef = useRef(0);

  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [eventId, setEventId] = useState<number | null>(null);
  const [trackName, setTrackName] = useState('');
  const [sessionName, setSessionName] = useState('');
  const [results, setResults] = useState<WigeCar[]>([]);
  const [sessionClock, setSessionClock] = useState<SessionClock | null>(null);
  const [lastFrame, setLastFrame] = useState<WigeFrame | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [frameCount, setFrameCount] = useState(0);
  const [scanId, setScanId] = useState(SCAN_MIN);
  const [error, setError] = useState<string | null>(null);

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
    const msg = JSON.stringify({
      eventId: String(eid),
      eventPid: [0, 4],
      clientLocalTime: Date.now(),
    });
    ws.send(msg);
  }, []);

  const connect = useCallback((requestedEventId?: number) => {
    const targetEventId = requestedEventId ?? VLN_EVENT_ID;
    wantLiveRef.current = true;
    targetRef.current = targetEventId;
    lastMsgAtRef.current = Date.now();
    cleanup();
    setStatus('connecting');
    setError(null);

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    const isScanning = !targetEventId;
    scanningRef.current = isScanning;

    const advanceScan = () => {
      if (!scanningRef.current) return;
      const next = scanIdRef.current + 1;
      if (next <= SCAN_MAX) {
        scanIdRef.current = next;
        setScanId(next);
        setStatus('scanning');
        subscribe(ws, next);
      } else {
        scanningRef.current = false;
        setError('No live event found. Try a manual event ID.');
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
        scanIdRef.current = SCAN_MIN;
        setScanId(SCAN_MIN);
        subscribe(ws, SCAN_MIN);
      }
    };

    ws.onmessage = (ev) => {
      lastMsgAtRef.current = Date.now();
      try {
        const frame: WigeFrame = JSON.parse(ev.data);

        if (frame.PID === 'LTS_TIMESYNC' || frame.PID === 'LTS_NOT_FOUND') {
          if (isScanning && scanningRef.current) {
            advanceScan();
          }
          return;
        }

        if (String(frame.PID) === '4') {
          setSessionClock({ running: String(frame.TIMESTATE ?? '0') !== '0', endTime: Number(frame.ENDTIME) || 0 });
          return;
        }

        if (frame.RESULT && Array.isArray(frame.RESULT) && frame.RESULT.length > 0) {
          const tn = frame.TRACKNAME || '';
          if (isScanning && scanningRef.current && trackFilter && !tn.toLowerCase().includes(trackFilter.toLowerCase())) {
            advanceScan();
            return;
          }

          const eid = targetEventId || scanIdRef.current;
          scanningRef.current = false;
          setEventId(eid);
          setTrackName(tn);
          setSessionName(frame.SESSION || '');
          setStatus('live');
          setResults(frame.RESULT);
          setLastFrame(frame);
          setLastUpdate(new Date());
          setFrameCount(prev => prev + 1);
        } else if (isScanning && scanningRef.current) {
          advanceScan();
        }
      } catch {
        // ignore parse errors
      }
    };

    ws.onerror = () => {
      scanningRef.current = false;
      setError('WebSocket connection error');
      setStatus('error');
    };

    ws.onclose = () => {
      scanningRef.current = false;
      setStatus('disconnected');
    };
  }, [cleanup, subscribe, trackFilter]);

  useEffect(() => {
    return () => { wantLiveRef.current = false; cleanup(); };
  }, [cleanup]);

  // Poll every 5s: re-subscribe for a fresh snapshot; reconnect if the socket
  // died or went silent (the feed otherwise gets stuck on the last frame).
  const connectRef = useRef(connect);
  connectRef.current = connect;
  useEffect(() => {
    const id = setInterval(() => {
      if (!wantLiveRef.current || targetRef.current == null) return;
      const ws = wsRef.current;
      const stale = Date.now() - lastMsgAtRef.current > 12000;
      if (!ws || ws.readyState !== WebSocket.OPEN || stale) {
        connectRef.current(targetRef.current);
        return;
      }
      subscribe(ws, targetRef.current);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [subscribe]);

  const disconnect = useCallback(() => {
    wantLiveRef.current = false;
    cleanup();
    setStatus('disconnected');
    setResults([]);
    setLastFrame(null);
    setEventId(null);
    setFrameCount(0);
  }, [cleanup]);

  return {
    status, eventId, trackName, sessionName, results, lastFrame, lastUpdate, sessionClock,
    frameCount, scanId, error, setError, connect, disconnect,
  };
}
