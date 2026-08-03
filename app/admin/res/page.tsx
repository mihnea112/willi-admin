'use client';

import { useEffect, useState, useRef } from 'react';
import styles from './res-admin.module.css';

const SESSION_TYPES = [
  { value: 'sprint', label: 'Sprint Sâmbătă' },
  { value: 'race1', label: 'Cursă 1 Duminică' },
  { value: 'race2', label: 'Cursă 2 Duminică' },
];

const KNOWN_CLASSES = [
  'Logan Cup 1', 'Logan Cup 2', 'Logan Cup 3', 'Logan Cup',
  'RES 1', 'RES 2', 'RES 3', 'RES 4', 'RES 5', 'RES 6',
  '318 TI Cup', '325 Cup', 'Proto GT',
];

interface Event {
  id: string;
  name: string;
  round_number: number;
  event_date: string;
  location: string;
  res_sessions?: Session[];
}

interface Session {
  id: string;
  session_type: string;
  session_label: string;
  pdf_filename: string;
  uploaded_at: string;
}

interface Entry {
  id: string;
  car_number: string;
  driver_name: string;
  class_name: string;
}

export default function ResAdminPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', event_date: '', location: '', round_number: '' });
  const [uploadState, setUploadState] = useState<Record<string, { type: string; file: File | null; loading: boolean; error: string; results: any[] }>>({});
  const [previewSession, setPreviewSession] = useState<string | null>(null);
  const [previewResults, setPreviewResults] = useState<any[]>([]);
  const [entries, setEntries] = useState<Record<string, Entry[]>>({});
  const [showEntries, setShowEntries] = useState<Record<string, boolean>>({});
  const [entryForm, setEntryForm] = useState<Record<string, { car: string; name: string; cls: string }>>({});

  const load = () => {
    setLoading(true);
    fetch('/api/res/events')
      .then(r => r.json())
      .then(d => setEvents(Array.isArray(d) ? d : []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const loadEntries = async (eventId: string) => {
    const res = await fetch(`/api/res/entries?event_id=${eventId}`);
    const data = await res.json();
    setEntries(prev => ({ ...prev, [eventId]: Array.isArray(data) ? data : [] }));
  };

  const toggleEntries = async (eventId: string) => {
    const nowShowing = !showEntries[eventId];
    setShowEntries(prev => ({ ...prev, [eventId]: nowShowing }));
    if (nowShowing && !entries[eventId]) await loadEntries(eventId);
  };

  const addEntry = async (eventId: string) => {
    const f = entryForm[eventId];
    if (!f?.car || !f?.name || !f?.cls) return;
    await fetch('/api/res/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_id: eventId, car_number: f.car, driver_name: f.name, class_name: f.cls }),
    });
    setEntryForm(prev => ({ ...prev, [eventId]: { car: '', name: '', cls: KNOWN_CLASSES[0] } }));
    await loadEntries(eventId);
  };

  const removeEntry = async (eventId: string, entryId: string) => {
    await fetch('/api/res/entries', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: entryId }),
    });
    await loadEntries(eventId);
  };

  const createEvent = async () => {
    if (!form.name || !form.event_date || !form.location || !form.round_number) return;
    await fetch('/api/res/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, round_number: parseInt(form.round_number) }),
    });
    setForm({ name: '', event_date: '', location: '', round_number: '' });
    setShowForm(false);
    load();
  };

  const deleteEvent = async (id: string) => {
    if (!confirm('Ștergi această etapă și toate rezultatele ei?')) return;
    await fetch('/api/res/events', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    load();
  };

  const deleteSession = async (session_id: string) => {
    if (!confirm('Ștergi această sesiune?')) return;
    await fetch('/api/res/upload', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id }) });
    load();
  };

  const initUpload = (eventId: string) => {
    setUploadState(prev => ({ ...prev, [eventId]: { type: 'sprint', file: null, loading: false, error: '', results: [] } }));
  };

  const uploadPDF = async (eventId: string) => {
    const state = uploadState[eventId];
    if (!state?.file) return;
    setUploadState(prev => ({ ...prev, [eventId]: { ...prev[eventId], loading: true, error: '' } }));
    const fd = new FormData();
    fd.append('file', state.file);
    fd.append('event_id', eventId);
    fd.append('session_type', state.type);
    const res = await fetch('/api/res/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (data.error) {
      setUploadState(prev => ({ ...prev, [eventId]: { ...prev[eventId], loading: false, error: data.error } }));
    } else {
      setUploadState(prev => ({ ...prev, [eventId]: { ...prev[eventId], loading: false, results: data.results } }));
      load();
    }
  };

  const viewSession = async (sessionId: string) => {
    if (previewSession === sessionId) { setPreviewSession(null); return; }
    const res = await fetch(`/api/res/sessions?id=${sessionId}`);
    const data = await res.json();
    setPreviewResults(Array.isArray(data) ? data : []);
    setPreviewSession(sessionId);
  };

  const sessionTypeLabel = (type: string) => SESSION_TYPES.find(t => t.value === type)?.label ?? type;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>RES — Admin Rezultate</h1>
          <p className={styles.sub}>Romanian Endurance Series · Gestionare etape și rezultate</p>
        </div>
        <div className={styles.headerActions}>
          <a href="/res" target="_blank" className={styles.btnSecondary}>Clasament public ↗</a>
          <button className={styles.btnPrimary} onClick={() => setShowForm(true)}>+ Etapă nouă</button>
        </div>
      </div>

      {showForm && (
        <div className={styles.modal}>
          <div className={styles.modalBox}>
            <h2>Etapă nouă</h2>
            <div className={styles.formGrid}>
              <label>
                <span>Număr etapă</span>
                <input type="number" value={form.round_number} onChange={e => setForm(p => ({ ...p, round_number: e.target.value }))} placeholder="1" />
              </label>
              <label>
                <span>Denumire eveniment</span>
                <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} placeholder="RES Etapa 1" />
              </label>
              <label>
                <span>Dată</span>
                <input type="date" value={form.event_date} onChange={e => setForm(p => ({ ...p, event_date: e.target.value }))} />
              </label>
              <label>
                <span>Circuit</span>
                <input value={form.location} onChange={e => setForm(p => ({ ...p, location: e.target.value }))} placeholder="Transilvania Motor Ring" />
              </label>
            </div>
            <div className={styles.formActions}>
              <button className={styles.btnSecondary} onClick={() => setShowForm(false)}>Anulează</button>
              <button className={styles.btnPrimary} onClick={createEvent}>Creează</button>
            </div>
          </div>
        </div>
      )}

      <div className={styles.migrationNote}>
        <strong>⚠ Prima utilizare:</strong> rulează <code>res-migration.sql</code> în Supabase SQL Editor înainte de a folosi această pagină.
      </div>

      {loading ? (
        <div className={styles.loading}>Se încarcă...</div>
      ) : events.length === 0 ? (
        <div className={styles.empty}>Nu există etape. Creează prima etapă.</div>
      ) : (
        <div className={styles.events}>
          {events.map(event => {
            const up = uploadState[event.id];
            const sessions = event.res_sessions ?? [];
            const eventEntries = entries[event.id] ?? [];
            const ef = entryForm[event.id] ?? { car: '', name: '', cls: KNOWN_CLASSES[0] };

            return (
              <div key={event.id} className={styles.eventCard}>
                <div className={styles.eventHeader}>
                  <div>
                    <div className={styles.eventBadge}>Etapa {event.round_number}</div>
                    <h2 className={styles.eventName}>{event.name}</h2>
                    <div className={styles.eventMeta}>
                      {event.location} · {new Date(event.event_date).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' })}
                    </div>
                  </div>
                  <div className={styles.eventActions}>
                    <button className={styles.btnEntry} onClick={() => toggleEntries(event.id)}>
                      {showEntries[event.id] ? 'Ascunde inscrieri' : `Inscrieri (${eventEntries.length || '?'})`}
                    </button>
                    <button className={styles.btnUpload} onClick={() => initUpload(event.id)}>+ Încarcă PDF</button>
                    <button className={styles.btnDelete} onClick={() => deleteEvent(event.id)}>Șterge etapă</button>
                  </div>
                </div>

                {/* Entry list */}
                {showEntries[event.id] && (
                  <div className={styles.entrySection}>
                    <div className={styles.entrySectionHeader}>
                      <span className={styles.entrySectionTitle}>Inscrieri weekend ({eventEntries.length} mașini)</span>
                    </div>
                    {eventEntries.length > 0 && (
                      <div className={styles.entryList}>
                        {eventEntries.map(e => (
                          <div key={e.id} className={styles.entryRow}>
                            <span className={styles.entryRowCar}>#{e.car_number}</span>
                            <span className={styles.entryRowName}>{e.driver_name}</span>
                            <span className={styles.entryRowClass}>{e.class_name}</span>
                            <button className={styles.btnDelSmall} onClick={() => removeEntry(event.id, e.id)}>✕</button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className={styles.entryAddRow}>
                      <input
                        placeholder="Nr. mașină"
                        value={ef.car}
                        style={{ width: 90 }}
                        onChange={e => setEntryForm(prev => ({ ...prev, [event.id]: { ...ef, car: e.target.value } }))}
                      />
                      <input
                        placeholder="Pilot / Echipă"
                        value={ef.name}
                        style={{ flex: 1, minWidth: 160 }}
                        onChange={e => setEntryForm(prev => ({ ...prev, [event.id]: { ...ef, name: e.target.value } }))}
                      />
                      <select
                        value={ef.cls}
                        onChange={e => setEntryForm(prev => ({ ...prev, [event.id]: { ...ef, cls: e.target.value } }))}
                      >
                        {KNOWN_CLASSES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <button className={styles.btnEntry} onClick={() => addEntry(event.id)}>+ Adaugă</button>
                    </div>
                  </div>
                )}

                {/* Uploaded sessions */}
                {sessions.length > 0 && (
                  <div className={styles.sessions}>
                    {sessions.map(s => (
                      <div key={s.id} className={styles.sessionRow}>
                        <div className={styles.sessionInfo}>
                          <span className={styles.sessionType}>{sessionTypeLabel(s.session_type)}</span>
                          <span className={styles.sessionLabel}>{s.session_label}</span>
                          <span className={styles.sessionFile}>{s.pdf_filename}</span>
                        </div>
                        <div className={styles.sessionActions}>
                          <button className={styles.btnView} onClick={() => viewSession(s.id)}>
                            {previewSession === s.id ? 'Ascunde' : 'Rezultate'}
                          </button>
                          <button className={styles.btnDelSmall} onClick={() => deleteSession(s.id)}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Preview */}
                {previewSession && sessions.some(s => s.id === previewSession) && (
                  <div className={styles.preview}>
                    <table className={styles.previewTable}>
                      <thead>
                        <tr><th>#</th><th>Pilot</th><th>Clasă</th><th>Categorie</th><th>Pct</th></tr>
                      </thead>
                      <tbody>
                        {previewResults.map((r, i) => (
                          <tr key={i}>
                            <td>{r.car_number}</td>
                            <td>{r.driver_name}</td>
                            <td>{r.class_name}</td>
                            <td>{r.category}</td>
                            <td><strong>{r.points}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Upload form */}
                {up && (
                  <div className={styles.uploadForm}>
                    <h3>Încarcă rezultate PDF</h3>
                    <div className={styles.uploadRow}>
                      <select
                        value={up.type}
                        onChange={e => setUploadState(prev => ({ ...prev, [event.id]: { ...prev[event.id], type: e.target.value } }))}
                      >
                        {SESSION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                      <label className={styles.fileLabel}>
                        {up.file ? up.file.name : 'Alege fișier PDF...'}
                        <input
                          type="file" accept=".pdf" style={{ display: 'none' }}
                          onChange={e => {
                            const f = e.target.files?.[0] ?? null;
                            setUploadState(prev => ({ ...prev, [event.id]: { ...prev[event.id], file: f } }));
                          }}
                        />
                      </label>
                      <button className={styles.btnPrimary} onClick={() => uploadPDF(event.id)} disabled={!up.file || up.loading}>
                        {up.loading ? 'Procesează...' : 'Importă'}
                      </button>
                      <button className={styles.btnSecondary} onClick={() => {
                        setUploadState(prev => { const n = { ...prev }; delete n[event.id]; return n; });
                      }}>Anulează</button>
                    </div>
                    {up.error && <div className={styles.error}>{up.error}</div>}
                    {up.results.length > 0 && <div className={styles.successMsg}>✓ {up.results.length} rezultate importate cu succes!</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
