'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/useAuth';
import styles from './admin.module.css';
import {
  Race,
  Session,
  Car,
  TireSet,
  Lap,
} from '@/types/racing';

type Tab = 'races' | 'cars' | 'tires';

export default function AdminPage() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>('races');
  const [races, setRaces] = useState<Race[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [cars, setCars] = useState<Car[]>([]);
  const [tireSets, setTireSets] = useState<TireSet[]>([]);
  const [laps, setLaps] = useState<Lap[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedRace, setSelectedRace] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [selectedCar, setSelectedCar] = useState<string | null>(null);
  const [selectedTireRace, setSelectedTireRace] = useState<string | null>(null);

  const [showRaceForm, setShowRaceForm] = useState(false);
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [showCarForm, setShowCarForm] = useState(false);
  const [showTireForm, setShowTireForm] = useState(false);

  const [raceForm, setRaceForm] = useState({ name: '', event_date: '', location: '', director: '', track_length_km: '', estimated_fuel_consumption_per_lap: '' });
  const [sessionForm, setSessionForm] = useState({
    session_name: '',
    session_type: 'practice' as const,
    track_length_km: 0,
    estimated_fuel_consumption_per_lap: 0,
  });
  const [carForm, setCarForm] = useState({
    car_number: 0,
    driver_1_name: '',
    driver_2_name: '',
  });
  const [tireForm, setTireForm] = useState({
    set_number: 0,
    compound: 'slick' as const,
    total_mileage_km: 0,
  });

  useEffect(() => { fetchRaces(); }, []);
  useEffect(() => {
    if (selectedRace) fetchSessions(selectedRace);
    else setSessions([]);
  }, [selectedRace]);
  useEffect(() => { fetchCars(''); }, []);
  useEffect(() => {
    if (selectedSession && selectedCar) fetchLaps(selectedSession, selectedCar);
    else setLaps([]);
  }, [selectedSession, selectedCar]);
  useEffect(() => { fetchTireSets(selectedTireRace); }, [selectedTireRace]);

  const fetchRaces = async () => {
    try {
      const response = await fetch('/api/races');
      const data = await response.json();
      setRaces(data);
    } catch { setError('Failed to fetch races'); }
  };

  const fetchSessions = async (raceId: string) => {
    try {
      const response = await fetch(`/api/sessions?race_id=${raceId}`);
      const data = await response.json();
      setSessions(data);
    } catch { setError('Failed to fetch sessions'); }
  };

  const syncSessionsFromSFTP = async (raceId: string) => {
    setSyncing(true);
    setError(null);
    try {
      const response = await fetch('/api/sessions/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ race_id: raceId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to sync sessions');
      setSessions(data.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync sessions from SFTP');
    } finally { setSyncing(false); }
  };

  const fetchCars = async (raceId?: string) => {
    try {
      const url = raceId ? `/api/cars?race_id=${raceId}` : '/api/cars';
      const response = await fetch(url);
      const data = await response.json();
      setCars(data);
    } catch { setError('Failed to fetch cars'); }
  };

  const fetchTireSets = async (raceId?: string | null) => {
    try {
      const url = raceId ? `/api/tire-sets?race_id=${raceId}` : '/api/tire-sets';
      const response = await fetch(url);
      const data = await response.json();
      setTireSets(data);
    } catch { setError('Failed to fetch tire sets'); }
  };

  const fetchLaps = async (sessionId: string, carId: string) => {
    try {
      const response = await fetch(`/api/laps?session_id=${sessionId}&car_id=${carId}`);
      const data = await response.json();
      setLaps(data);
    } catch { setError('Failed to fetch laps'); }
  };

  const createRace = async () => {
    if (!raceForm.name || !raceForm.event_date) { setError('Name and date required'); return; }
    setLoading(true);
    try {
      const payload = {
        name: raceForm.name,
        event_date: raceForm.event_date,
        location: raceForm.location,
        director: raceForm.director || undefined,
        track_length_km: raceForm.track_length_km ? parseFloat(raceForm.track_length_km as string) : undefined,
        estimated_fuel_consumption_per_lap: raceForm.estimated_fuel_consumption_per_lap ? parseFloat(raceForm.estimated_fuel_consumption_per_lap as string) : undefined,
      };
      const response = await fetch('/api/races', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error('Failed to create race');
      await fetchRaces();
      setRaceForm({ name: '', event_date: '', location: '', director: '', track_length_km: '', estimated_fuel_consumption_per_lap: '' });
      setShowRaceForm(false);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create race'); }
    finally { setLoading(false); }
  };

  const createSession = async () => {
    if (!selectedRace || !sessionForm.session_name || !sessionForm.track_length_km) {
      setError('Fill in all required fields'); return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/sessions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ race_id: selectedRace, ...sessionForm }),
      });
      if (!response.ok) throw new Error('Failed to create session');
      await fetchSessions(selectedRace);
      setSessionForm({ session_name: '', session_type: 'practice', track_length_km: 0, estimated_fuel_consumption_per_lap: 0 });
      setShowSessionForm(false);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create session'); }
    finally { setLoading(false); }
  };

  const createCar = async () => {
    if (!carForm.car_number || !carForm.driver_1_name) { setError('Car number and driver 1 required'); return; }
    setLoading(true);
    try {
      const response = await fetch('/api/cars', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(carForm),
      });
      if (!response.ok) throw new Error('Failed to create car');
      await fetchCars();
      setCarForm({ car_number: 0, driver_1_name: '', driver_2_name: '' });
      setShowCarForm(false);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create car'); }
    finally { setLoading(false); }
  };

  const createTireSet = async () => {
    if (!selectedCar || !tireForm.set_number) { setError('Select a car and set number'); return; }
    if (!selectedTireRace) { setError('Select an event first'); return; }
    setLoading(true);
    try {
      const response = await fetch('/api/tire-sets', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ car_id: selectedCar, race_id: selectedTireRace, ...tireForm }),
      });
      if (!response.ok) throw new Error('Failed to create tire set');
      await fetchTireSets(selectedTireRace);
      setTireForm({ set_number: 0, compound: 'slick', total_mileage_km: 0 });
      setShowTireForm(false);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to create tire set'); }
    finally { setLoading(false); }
  };

  const deleteCar = async (carId: string) => {
    if (!confirm('Delete this car?')) return;
    try {
      const response = await fetch(`/api/cars?id=${carId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Failed to delete car');
      if (selectedCar === carId) setSelectedCar(null);
      await fetchCars();
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete car'); }
  };

  const updateTireRace = async (tireSetId: string, newRaceId: string | null) => {
    try {
      const response = await fetch('/api/tire-sets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: tireSetId, race_id: newRaceId }),
      });
      if (!response.ok) throw new Error('Failed to update tire set');
      await fetchTireSets(selectedTireRace);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to update tire set event'); }
  };

  const deleteTireSet = async (tireSetId: string) => {
    if (!confirm('Delete this tire set?')) return;
    try {
      const response = await fetch(`/api/tire-sets?id=${tireSetId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Failed to delete tire set');
      await fetchTireSets(selectedTireRace);
      setError(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete tire set'); }
  };

  const handleLogout = async () => {
    try { await logout(); router.push('/login'); }
    catch (err) { console.error('Logout failed:', err); }
  };

  const sessionTypeTag = (type: string) => {
    const map: Record<string, string> = {
      practice: 'tag-practice', qualifying: 'tag-qualifying',
      race: 'tag-race', warmup: 'tag-warmup',
    };
    return map[type] || 'tag-practice';
  };

  return (
    <div className={styles.shell}>
      {/* Top bar */}
      <div className="topbar">
        <a className="topbar-brand" href="/admin">
          WILLI<span>.</span>
        </a>
        <div className="topbar-nav">
          {(['races', 'cars', 'tires'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={activeTab === tab ? 'active' : ''}
            >
              {tab === 'races' ? 'Events' : tab === 'cars' ? 'Garage' : 'Tyres'}
            </button>
          ))}
          <button onClick={() => router.push('/admin/wige-timing')}>
            Live Timing
          </button>
          <button onClick={() => router.push('/admin/wige-map')}>
            Track Map
          </button>
          <button onClick={() => router.push('/admin/strategy')}>
            Strategy
          </button>
        </div>
        <div className="topbar-right">
          <span className="topbar-user">{user?.email}</span>
          <button onClick={handleLogout} className="btn btn-sm">Sign Out</button>
        </div>
      </div>

      {error && (
        <div style={{ padding: 'var(--space-3) var(--space-6)' }}>
          <div className="alert alert-error">{error}
            <button onClick={() => setError(null)} className="btn btn-sm btn-icon" style={{ marginLeft: 'auto' }}>✕</button>
          </div>
        </div>
      )}

      {/* Races Tab */}
      {activeTab === 'races' && (
        <div className={styles.dashboard}>
          {/* Left: race list */}
          <div>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Events</h2>
              <button onClick={() => setShowRaceForm(!showRaceForm)} className="btn btn-primary btn-sm">
                {showRaceForm ? 'Cancel' : '+ Event'}
              </button>
            </div>

            {showRaceForm && (
              <div className={styles.formPanel}>
                <h3>New Event</h3>
                <div className="form-group">
                  <label className="label">Event Name</label>
                  <input type="text" placeholder="e.g. Spa 24h" value={raceForm.name}
                    onChange={e => setRaceForm({ ...raceForm, name: e.target.value })} className="input" />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="label">Date</label>
                    <input type="date" value={raceForm.event_date}
                      onChange={e => setRaceForm({ ...raceForm, event_date: e.target.value })} className="input" />
                  </div>
                  <div className="form-group">
                    <label className="label">Location</label>
                    <input type="text" placeholder="Circuit" value={raceForm.location}
                      onChange={e => setRaceForm({ ...raceForm, location: e.target.value })} className="input" />
                  </div>
                </div>
                <div className="form-group">
                  <label className="label">SFTP Path</label>
                  <input type="text" placeholder="/SRO/GT WorldChEU..." value={raceForm.director}
                    onChange={e => setRaceForm({ ...raceForm, director: e.target.value })} className="input input-mono" />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label className="label">Track Length (km)</label>
                    <input type="number" placeholder="0.000" step="0.001" value={raceForm.track_length_km}
                      onChange={e => setRaceForm({ ...raceForm, track_length_km: e.target.value })} className="input input-mono" />
                  </div>
                  <div className="form-group">
                    <label className="label">Fuel / Lap (L)</label>
                    <input type="number" placeholder="0.00" step="0.01" value={raceForm.estimated_fuel_consumption_per_lap}
                      onChange={e => setRaceForm({ ...raceForm, estimated_fuel_consumption_per_lap: e.target.value })} className="input input-mono" />
                  </div>
                </div>
                <div className="form-actions">
                  <button onClick={() => setShowRaceForm(false)} className="btn btn-sm">Cancel</button>
                  <button onClick={createRace} disabled={loading} className="btn btn-primary btn-sm">
                    {loading ? 'Creating...' : 'Create'}
                  </button>
                </div>
              </div>
            )}

            <div className={styles.raceList}>
              {Array.isArray(races) && races.map(race => (
                <div
                  key={race.id}
                  onClick={() => setSelectedRace(race.id)}
                  className={`${styles.raceItem} ${selectedRace === race.id ? styles.selected : ''}`}
                >
                  <div className={styles.raceName}>{race.name}</div>
                  <div className={styles.raceMeta}>
                    <span>{race.event_date}</span>
                    <span>{race.location}</span>
                    {race.track_length_km && <span>{race.track_length_km} km</span>}
                  </div>
                  {race.director && (
                    <div className={styles.racePath}>{race.director}</div>
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); router.push(`/admin/event/${race.id}/settings`); }}
                    className="btn btn-sm"
                    style={{ marginTop: 'var(--space-2)', alignSelf: 'flex-start' }}
                  >
                    ⚙ Settings
                  </button>
                </div>
              ))}
              {(!races || races.length === 0) && (
                <div className="empty-state" style={{ padding: 'var(--space-8)' }}>
                  No events yet
                </div>
              )}
            </div>
          </div>

          {/* Right: sessions for selected race */}
          <div className={styles.detail}>
            {selectedRace ? (
              <>
                <div className={styles.sectionHeader}>
                  <h2 className={styles.sectionTitle}>Sessions</h2>
                  <div className={styles.sectionActions}>
                    <button onClick={() => syncSessionsFromSFTP(selectedRace)} disabled={syncing} className="btn btn-sm">
                      {syncing ? 'Syncing...' : 'Sync SFTP'}
                    </button>
                    <button onClick={() => setShowSessionForm(!showSessionForm)} className="btn btn-primary btn-sm">
                      {showSessionForm ? 'Cancel' : '+ Session'}
                    </button>
                  </div>
                </div>

                {showSessionForm && (
                  <div className={styles.formPanel}>
                    <h3>New Session</h3>
                    <div className="form-row">
                      <div className="form-group">
                        <label className="label">Name</label>
                        <input type="text" placeholder="Practice 1" value={sessionForm.session_name}
                          onChange={e => setSessionForm({ ...sessionForm, session_name: e.target.value })} className="input" />
                      </div>
                      <div className="form-group">
                        <label className="label">Type</label>
                        <select value={sessionForm.session_type}
                          onChange={e => setSessionForm({ ...sessionForm, session_type: e.target.value as any })} className="select">
                          <option value="practice">Practice</option>
                          <option value="qualifying">Qualifying</option>
                          <option value="race">Race</option>
                          <option value="warmup">Warmup</option>
                        </select>
                      </div>
                    </div>
                    <div className="form-row">
                      <div className="form-group">
                        <label className="label">Track Length (km)</label>
                        <input type="number" placeholder="0.000" step="0.001" value={sessionForm.track_length_km}
                          onChange={e => setSessionForm({ ...sessionForm, track_length_km: parseFloat(e.target.value) })} className="input input-mono" />
                      </div>
                      <div className="form-group">
                        <label className="label">Fuel / Lap (L)</label>
                        <input type="number" placeholder="0.0000" step="0.0001" value={sessionForm.estimated_fuel_consumption_per_lap}
                          onChange={e => setSessionForm({ ...sessionForm, estimated_fuel_consumption_per_lap: parseFloat(e.target.value) })} className="input input-mono" />
                      </div>
                    </div>
                    <div className="form-actions">
                      <button onClick={() => setShowSessionForm(false)} className="btn btn-sm">Cancel</button>
                      <button onClick={createSession} disabled={loading} className="btn btn-primary btn-sm">
                        {loading ? 'Creating...' : 'Create'}
                      </button>
                    </div>
                  </div>
                )}

                <div className={styles.sessionList}>
                  {Array.isArray(sessions) && sessions.map(session => (
                    <div
                      key={session.id}
                      onClick={() => {
                        setSelectedSession(session.id);
                        router.push(`/admin/session/${session.id}`);
                      }}
                      className={styles.sessionItem}
                    >
                      <span className={`tag ${sessionTypeTag(session.session_type)}`}>
                        {session.session_type}
                      </span>
                      <span className={styles.sessionName}>{session.session_name}</span>
                      <span className={styles.sessionMeta}>
                        <span>{session.track_length_km} km</span>
                        <span>{session.estimated_fuel_consumption_per_lap} L/lap</span>
                      </span>
                      <span className={styles.sessionArrow}>→</span>
                    </div>
                  ))}
                  {sessions.length === 0 && (
                    <div className="empty-state">
                      No sessions — sync from SFTP or create one
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="empty-state">
                Select an event to view sessions
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cars Tab */}
      {activeTab === 'cars' && (
        <div className="page-content">
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>Garage</h2>
            <button onClick={() => setShowCarForm(!showCarForm)} className="btn btn-primary btn-sm">
              {showCarForm ? 'Cancel' : '+ Car'}
            </button>
          </div>

          {showCarForm && (
            <div className={styles.formPanel}>
              <h3>Add Car</h3>
              <div className="form-row">
                <div className="form-group">
                  <label className="label">Car Number</label>
                  <input type="number" placeholder="0" value={carForm.car_number}
                    onChange={e => setCarForm({ ...carForm, car_number: parseInt(e.target.value) })} className="input input-mono" />
                </div>
                <div className="form-group">
                  <label className="label">Driver 1</label>
                  <input type="text" placeholder="Name" value={carForm.driver_1_name}
                    onChange={e => setCarForm({ ...carForm, driver_1_name: e.target.value })} className="input" />
                </div>
              </div>
              <div className="form-group">
                <label className="label">Driver 2 (optional)</label>
                <input type="text" placeholder="Name" value={carForm.driver_2_name}
                  onChange={e => setCarForm({ ...carForm, driver_2_name: e.target.value })} className="input" />
              </div>
              <div className="form-actions">
                <button onClick={() => setShowCarForm(false)} className="btn btn-sm">Cancel</button>
                <button onClick={createCar} disabled={loading} className="btn btn-primary btn-sm">
                  {loading ? 'Creating...' : 'Create'}
                </button>
              </div>
            </div>
          )}

          <div className={styles.carsGrid}>
            {Array.isArray(cars) && cars.map(car => (
              <div key={car.id} className={`${styles.carCard} ${selectedCar === car.id ? styles.selected : ''}`}
                onClick={() => setSelectedCar(car.id)}>
                <div className={styles.carNum}>#{car.car_number}</div>
                <div className={styles.carDrivers}>
                  <div className={styles.carDriver}>{car.driver_1_name}</div>
                  {car.driver_2_name && <div className={styles.carDriver2}>{car.driver_2_name}</div>}
                </div>
                <button onClick={(e) => { e.stopPropagation(); deleteCar(car.id); }}
                  className="btn btn-sm btn-danger">Delete</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tires Tab */}
      {activeTab === 'tires' && (
        <div className="page-content">
          <div className={styles.sectionHeader}>
            <div>
              <h2 className={styles.sectionTitle}>Tyre Sets</h2>
              <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-2)' }}>
                <select value={selectedTireRace || ''} onChange={e => setSelectedTireRace(e.target.value || null)}
                  className="select" style={{ maxWidth: 280 }}>
                  <option value="">All events</option>
                  {Array.isArray(races) && races.map(race => (
                    <option key={race.id} value={race.id}>{race.name} — {race.location}</option>
                  ))}
                </select>
                <select value={selectedCar || ''} onChange={e => setSelectedCar(e.target.value || null)}
                  className="select" style={{ maxWidth: 280 }}>
                  <option value="">All cars</option>
                  {Array.isArray(cars) && cars.map(car => (
                    <option key={car.id} value={car.id}>#{car.car_number} — {car.driver_1_name}</option>
                  ))}
                </select>
              </div>
            </div>
            <button onClick={() => setShowTireForm(!showTireForm)} className="btn btn-primary btn-sm">
              {showTireForm ? 'Cancel' : '+ Tyre Set'}
            </button>
          </div>

          {showTireForm && (
            <div className={styles.formPanel}>
              <h3>New Tyre Set</h3>
              {!selectedTireRace && (
                <div className="alert alert-warning" style={{ marginBottom: 'var(--space-4)' }}>
                  Select an event first
                </div>
              )}
              {!selectedCar && (
                <div className="alert alert-warning" style={{ marginBottom: 'var(--space-4)' }}>
                  Select a car first
                </div>
              )}
              <div className="form-row">
                <div className="form-group">
                  <label className="label">Set Number</label>
                  <input type="number" placeholder="0" value={tireForm.set_number}
                    onChange={e => setTireForm({ ...tireForm, set_number: parseInt(e.target.value) })} className="input input-mono" />
                </div>
                <div className="form-group">
                  <label className="label">Compound</label>
                  <select value={tireForm.compound}
                    onChange={e => setTireForm({ ...tireForm, compound: e.target.value as any })} className="select">
                    <option value="slick">Slick</option>
                    <option value="wet">Wet</option>
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label className="label">Mileage (km)</label>
                <input type="number" placeholder="0" step="0.01" value={tireForm.total_mileage_km}
                  onChange={e => setTireForm({ ...tireForm, total_mileage_km: parseFloat(e.target.value) || 0 })} className="input input-mono" />
              </div>
              <div className="form-actions">
                <button onClick={() => setShowTireForm(false)} className="btn btn-sm">Cancel</button>
                <button onClick={createTireSet} disabled={loading || !selectedCar || !selectedTireRace} className="btn btn-primary btn-sm">
                  {loading ? 'Creating...' : 'Create'}
                </button>
              </div>
            </div>
          )}

          <div className={styles.lapsWrap}>
            <table className="timing-table">
              <thead>
                <tr>
                  <th>Set</th>
                  <th>Car</th>
                  <th>Event</th>
                  <th>Compound</th>
                  <th>Condition</th>
                  <th className="right">Mileage</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {Array.isArray(tireSets) && tireSets.map(tire => (
                  <tr key={tire.id}>
                    <td style={{ fontWeight: 600 }}>{tire.set_number}</td>
                    <td>
                      {cars.find(c => c.id === tire.car_id)?.car_number
                        ? `#${cars.find(c => c.id === tire.car_id)?.car_number}`
                        : '—'}
                    </td>
                    <td>
                      <select
                        value={(tire as any).race_id || ''}
                        onChange={e => updateTireRace(tire.id, e.target.value || null)}
                        className="input"
                        style={{ fontSize: 'var(--text-xs)', padding: '2px 4px', minWidth: 120 }}
                      >
                        <option value="">No event</option>
                        {races.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <span className={`tag ${tire.compound === 'slick' ? 'tag-slick' : 'tag-wet'}`}>
                        {tire.compound}
                      </span>
                    </td>
                    {(() => {
                      const km = tire.total_mileage_km || 0;
                      const condition = km === 0 ? 'new' : km < 20 ? 'good' : km < 50 ? 'used' : km < 150 ? 'worn' : 'end-of-life';
                      const conditionColor = km === 0 ? 'var(--flag-green)' : km < 20 ? 'var(--flag-green)' : km < 50 ? 'var(--status-warning)' : km < 150 ? 'var(--timing-slower)' : 'var(--status-danger)';
                      return <td style={{ color: conditionColor }}>{condition}</td>;
                    })()}
                    <td className="right" style={{ fontFamily: 'var(--font-mono)' }}>
                      {(tire.total_mileage_km || 0).toFixed(1)} km
                    </td>
                    <td>
                      <button onClick={() => deleteTireSet(tire.id)} className="btn btn-sm btn-danger">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
