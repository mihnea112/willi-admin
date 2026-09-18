'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import s from './settings.module.css';

interface Race {
  id: string;
  name: string;
  event_date: string;
  location: string;
  estimated_lap_time_seconds: number | null;
  estimated_fuel_consumption_per_lap: number | null;
}

interface Session {
  id: string;
  session_name: string;
  session_type: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  delay_minutes: number;
}

interface ParsedSession {
  name: string;
  date: string;
  start_time: string;
  end_time: string;
  session_type: string;
}

export default function EventSettingsPage() {
  const params = useParams();
  const router = useRouter();
  const raceId = params.raceId as string;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [race, setRace] = useState<Race | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parsedSessions, setParsedSessions] = useState<ParsedSession[]>([]);
  const [rawPdfText, setRawPdfText] = useState('');
  const [showRawText, setShowRawText] = useState(false);

  // Lap time input as m:ss.sss
  const [lapMin, setLapMin] = useState('');
  const [lapSec, setLapSec] = useState('');
  const [fuelPerLap, setFuelPerLap] = useState('');

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [raceRes, sessionsRes] = await Promise.all([
        fetch(`/api/races`),
        fetch(`/api/sessions?race_id=${raceId}`),
      ]);
      const races = await raceRes.json();
      const foundRace = Array.isArray(races) ? races.find((r: Race) => r.id === raceId) : null;
      setRace(foundRace || null);

      if (foundRace?.estimated_lap_time_seconds) {
        const total = foundRace.estimated_lap_time_seconds;
        const m = Math.floor(total / 60);
        const sec = (total % 60).toFixed(3);
        setLapMin(String(m));
        setLapSec(sec);
      }
      if (foundRace?.estimated_fuel_consumption_per_lap) {
        setFuelPerLap(String(foundRace.estimated_fuel_consumption_per_lap));
      }

      const sessData = await sessionsRes.json();
      setSessions(Array.isArray(sessData) ? sessData : []);
    } catch {
      setError('Failed to load event data');
    } finally {
      setLoading(false);
    }
  }, [raceId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Clear success message after 3 seconds
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(null), 3000);
      return () => clearTimeout(t);
    }
  }, [success]);

  const saveLapTime = async () => {
    const m = parseInt(lapMin) || 0;
    const sec = parseFloat(lapSec) || 0;
    const totalSeconds = m * 60 + sec;
    if (totalSeconds <= 0) { setError('Enter a valid lap time'); return; }

    setSaving(true);
    try {
      const res = await fetch('/api/races', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: raceId, estimated_lap_time_seconds: totalSeconds }),
      });
      if (!res.ok) throw new Error('Failed to save');
      setSuccess('Estimated lap time saved');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save lap time');
    } finally {
      setSaving(false);
    }
  };

  const saveFuelConsumption = async () => {
    const value = parseFloat(fuelPerLap);
    if (!value || value <= 0) { setError('Enter a valid fuel consumption'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/races', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: raceId, estimated_fuel_consumption_per_lap: value }),
      });
      if (!res.ok) throw new Error('Failed to save');
      setSuccess('Fuel consumption saved');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save fuel consumption');
    } finally {
      setSaving(false);
    }
  };

  const uploadPdf = async (file: File) => {
    setParsing(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/schedule-upload', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to parse PDF');
      }
      const data = await res.json();
      setParsedSessions(data.sessions || []);
      setRawPdfText(data.raw_text || '');
      if (data.sessions?.length === 0) {
        setError('No sessions found in the PDF. You can check the raw text below.');
        setShowRawText(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload PDF');
    } finally {
      setParsing(false);
    }
  };

  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) uploadPdf(file);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) uploadPdf(file);
  };

  const applyParsedToSessions = async () => {
    // Match parsed sessions to existing sessions by fuzzy name match
    setSaving(true);
    setError(null);
    let matched = 0;

    for (const parsed of parsedSessions) {
      // Find best matching session
      const match = sessions.find(sess => {
        const sName = sess.session_name.toLowerCase().replace(/[^a-z0-9]/g, '');
        const pName = parsed.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        return sName === pName || sName.includes(pName) || pName.includes(sName);
      });

      if (match && parsed.date && parsed.start_time && parsed.end_time) {
        try {
          const startISO = `${parsed.date}T${parsed.start_time}:00`;
          const endISO = `${parsed.date}T${parsed.end_time}:00`;

          await fetch('/api/sessions', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: match.id,
              scheduled_start: startISO,
              scheduled_end: endISO,
            }),
          });
          matched++;
        } catch { /* skip failed match */ }
      }
    }

    setSuccess(`Applied times to ${matched} session${matched !== 1 ? 's' : ''}`);
    await fetchData();
    setSaving(false);
  };

  const updateSessionField = async (sessionId: string, field: string, value: string | number) => {
    try {
      const res = await fetch('/api/sessions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: sessionId, [field]: value }),
      });
      if (!res.ok) throw new Error('Failed to update');
      setSessions(prev => prev.map(sess =>
        sess.id === sessionId ? { ...sess, [field]: value } : sess
      ));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update session');
    }
  };

  const formatScheduledTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      const stripped = iso.replace(/([+-]\d{2}(:\d{2})?|Z)$/, '');
      const d = new Date(stripped);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch { return ''; }
  };

  const formatScheduledDate = (iso: string | null) => {
    if (!iso) return '';
    try { return iso.split(/[T ]/)[0]; } catch { return ''; }
  };

  const sessionTypeTag = (type: string) => {
    const map: Record<string, string> = {
      practice: 'tag-practice', qualifying: 'tag-qualifying',
      race: 'tag-race', warmup: 'tag-warmup',
    };
    return map[type] || 'tag-practice';
  };

  if (loading) {
    return (
      <div className={s.shell}>
        <div className="topbar">
          <button onClick={() => router.back()} className="btn btn-sm">← Back</button>
          <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div className={s.shell}>
      {/* Top bar */}
      <div className="topbar">
        <button onClick={() => router.back()} className="btn btn-sm">← Back</button>
        <span className="topbar-brand" style={{ fontSize: 'var(--text-md)' }}>
          {race?.name || 'Event'} — Settings
        </span>
        <div className="topbar-right">
          <span className="topbar-user" style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)' }}>
            {race?.event_date} · {race?.location}
          </span>
        </div>
      </div>

      {error && (
        <div style={{ padding: 'var(--space-3) var(--space-6)' }}>
          <div className="alert alert-error">{error}
            <button onClick={() => setError(null)} className="btn btn-sm btn-icon" style={{ marginLeft: 'auto' }}>✕</button>
          </div>
        </div>
      )}
      {success && (
        <div style={{ padding: 'var(--space-3) var(--space-6)' }}>
          <div className="alert alert-success">{success}</div>
        </div>
      )}

      <div className={s.content}>
        {/* Estimated lap time */}
        <div className={s.panel}>
          <div className={s.panelHeader}>
            <div>
              <h2 className={s.panelTitle}>Estimated Lap Time</h2>
              <p className={s.panelSubtitle}>Used to calculate remaining laps in live sessions</p>
            </div>
          </div>
          <div className={s.panelBody}>
            <div className={s.lapTimeRow}>
              <div className={s.lapTimeInput}>
                <input
                  type="number" min="0" max="59" placeholder="m"
                  value={lapMin} onChange={e => setLapMin(e.target.value)}
                />
                <span>:</span>
                <input
                  type="text" placeholder="ss.sss" className={s.seconds}
                  style={{ width: 96 }}
                  value={lapSec} onChange={e => setLapSec(e.target.value)}
                />
              </div>
              <button onClick={saveLapTime} disabled={saving} className="btn btn-primary btn-sm">
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>

        {/* Fuel consumption per lap */}
        <div className={s.panel}>
          <div className={s.panelHeader}>
            <div>
              <h2 className={s.panelTitle}>Fuel Consumption</h2>
              <p className={s.panelSubtitle}>Estimated fuel burn per lap (L/lap) — used for fuel calculations across all sessions</p>
            </div>
          </div>
          <div className={s.panelBody}>
            <div className={s.lapTimeRow}>
              <div className={s.lapTimeInput}>
                <input
                  type="number" min="0" step="0.01" placeholder="0.00"
                  value={fuelPerLap} onChange={e => setFuelPerLap(e.target.value)}
                  style={{ width: 120 }}
                />
                <span style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-sm)' }}>L/lap</span>
              </div>
              <button onClick={saveFuelConsumption} disabled={saving} className="btn btn-primary btn-sm">
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>

        {/* PDF Schedule Upload */}
        <div className={s.panel}>
          <div className={s.panelHeader}>
            <div>
              <h2 className={s.panelTitle}>Schedule Upload</h2>
              <p className={s.panelSubtitle}>Upload an SRO schedule PDF to extract session times</p>
            </div>
          </div>
          <div className={s.panelBody}>
            <div
              className={`${s.uploadZone} ${dragOver ? s.dragOver : ''}`}
              onDragOver={e => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleFileDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf"
                onChange={handleFileSelect}
                style={{ display: 'none' }}
              />
              <div className={s.uploadIcon}>{parsing ? '⏳' : '📄'}</div>
              <div className={s.uploadLabel}>
                {parsing ? 'Parsing schedule...' : 'Drop SRO schedule PDF here'}
              </div>
              <div className={s.uploadHint}>or click to browse</div>
            </div>

            {/* Parsed sessions preview */}
            {parsedSessions.length > 0 && (
              <div className={s.parsedPreview}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-3)' }}>
                  <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Found {parsedSessions.length} session{parsedSessions.length !== 1 ? 's' : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <button onClick={() => setShowRawText(!showRawText)} className="btn btn-sm">
                      {showRawText ? 'Hide Raw' : 'Show Raw'}
                    </button>
                    <button onClick={applyParsedToSessions} disabled={saving} className="btn btn-primary btn-sm">
                      {saving ? 'Applying...' : 'Apply to Sessions'}
                    </button>
                  </div>
                </div>

                {parsedSessions.map((p, i) => (
                  <div key={i} className={s.parsedItem}>
                    <span className={`tag ${sessionTypeTag(p.session_type)}`} style={{ fontSize: 'var(--text-xs)' }}>
                      {p.session_type}
                    </span>
                    <span className={s.parsedTime}>{p.start_time} – {p.end_time}</span>
                    <span className={s.parsedName}>{p.name}</span>
                    <span className={s.parsedDate}>{p.date}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Raw PDF text for debugging */}
            {showRawText && rawPdfText && (
              <div style={{
                marginTop: 'var(--space-4)',
                padding: 'var(--space-3)',
                background: 'var(--bg-root)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                maxHeight: 300,
                overflow: 'auto',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-xs)',
                color: 'var(--text-tertiary)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}>
                {rawPdfText}
              </div>
            )}
          </div>
        </div>

        {/* Session schedule table */}
        <div className={s.panel}>
          <div className={s.panelHeader}>
            <div>
              <h2 className={s.panelTitle}>Session Schedule</h2>
              <p className={s.panelSubtitle}>Edit session times and delays</p>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className={s.scheduleTable}>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Delay (min)</th>
                  <th>Effective</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map(sess => {
                  const delay = sess.delay_minutes || 0;
                  let effectiveStart = '';
                  let effectiveEnd = '';
                  const stripTz = (s: string) => s.replace(/([+-]\d{2}(:\d{2})?|Z)$/, '');
                  if (sess.scheduled_start) {
                    const d = new Date(new Date(stripTz(sess.scheduled_start)).getTime() + delay * 60000);
                    effectiveStart = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
                  }
                  if (sess.scheduled_end) {
                    const d = new Date(new Date(stripTz(sess.scheduled_end)).getTime() + delay * 60000);
                    effectiveEnd = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
                  }

                  return (
                    <tr key={sess.id}>
                      <td style={{ fontWeight: 600 }}>{sess.session_name}</td>
                      <td>
                        <span className={`tag ${sessionTypeTag(sess.session_type)}`} style={{ fontSize: 'var(--text-xs)' }}>
                          {sess.session_type}
                        </span>
                      </td>
                      <td>
                        <input
                          type="date"
                          value={formatScheduledDate(sess.scheduled_start)}
                          onChange={e => {
                            const time = formatScheduledTime(sess.scheduled_start) || '00:00';
                            updateSessionField(sess.id, 'scheduled_start', `${e.target.value}T${time}:00`);
                            // Also update end date
                            const endTime = formatScheduledTime(sess.scheduled_end) || '00:00';
                            updateSessionField(sess.id, 'scheduled_end', `${e.target.value}T${endTime}:00`);
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          value={formatScheduledTime(sess.scheduled_start)}
                          onChange={e => {
                            const date = formatScheduledDate(sess.scheduled_start) || race?.event_date || '';
                            updateSessionField(sess.id, 'scheduled_start', `${date}T${e.target.value}:00`);
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          value={formatScheduledTime(sess.scheduled_end)}
                          onChange={e => {
                            const date = formatScheduledDate(sess.scheduled_end) || formatScheduledDate(sess.scheduled_start) || race?.event_date || '';
                            updateSessionField(sess.id, 'scheduled_end', `${date}T${e.target.value}:00`);
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={delay}
                          onChange={e => updateSessionField(sess.id, 'delay_minutes', parseInt(e.target.value) || 0)}
                          style={{ width: 72 }}
                        />
                      </td>
                      <td>
                        {effectiveStart && effectiveEnd ? (
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' }}>
                            {effectiveStart} – {effectiveEnd}
                            {delay > 0 && (
                              <span className={`${s.delayBadge} ${s.hasDelay}`} style={{ marginLeft: 'var(--space-2)' }}>
                                +{delay}m
                              </span>
                            )}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-disabled)', fontSize: 'var(--text-xs)' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {sessions.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-disabled)', padding: 'var(--space-6)' }}>
                      No sessions yet — create sessions from the Events tab first
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
