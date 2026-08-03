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
  CreateRaceDTO,
  CreateSessionDTO,
  CreateCarDTO,
  CreateTireSetDTO,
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

  const [showRaceForm, setShowRaceForm] = useState(false);
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [showCarForm, setShowCarForm] = useState(false);
  const [showTireForm, setShowTireForm] = useState(false);

  // Form data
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

  // Fetch races on mount
  useEffect(() => {
    fetchRaces();
  }, []);

  // Fetch sessions when race changes
  useEffect(() => {
    if (selectedRace) {
      fetchSessions(selectedRace);
    } else {
      setSessions([]);
    }
  }, [selectedRace]);

  // Fetch all cars on mount
  useEffect(() => {
    fetchCars('');
  }, []);

  // Fetch laps when session and car change
  useEffect(() => {
    if (selectedSession && selectedCar) {
      fetchLaps(selectedSession, selectedCar);
    } else {
      setLaps([]);
    }
  }, [selectedSession, selectedCar]);

  // Fetch all tire sets on mount
  useEffect(() => {
    fetchTireSets('');
  }, []);

  const fetchRaces = async () => {
    try {
      const response = await fetch('/api/races');
      const data = await response.json();
      setRaces(data);
    } catch (err) {
      setError('Failed to fetch races');
    }
  };

  const fetchSessions = async (raceId: string) => {
    try {
      const response = await fetch(`/api/sessions?race_id=${raceId}`);
      const data = await response.json();
      setSessions(data);
    } catch (err) {
      setError('Failed to fetch sessions');
    }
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
    } finally {
      setSyncing(false);
    }
  };

  const fetchCars = async (raceId?: string) => {
    try {
      const url = raceId ? `/api/cars?race_id=${raceId}` : '/api/cars';
      const response = await fetch(url);
      const data = await response.json();
      setCars(data);
    } catch (err) {
      setError('Failed to fetch cars');
    }
  };

  const fetchTireSets = async (carId?: string) => {
    try {
      const url = carId ? `/api/tire-sets?car_id=${carId}` : '/api/tire-sets';
      const response = await fetch(url);
      const data = await response.json();
      setTireSets(data);
    } catch (err) {
      setError('Failed to fetch tire sets');
    }
  };

  const fetchLaps = async (sessionId: string, carId: string) => {
    try {
      const response = await fetch(`/api/laps?session_id=${sessionId}&car_id=${carId}`);
      const data = await response.json();
      setLaps(data);
    } catch (err) {
      setError('Failed to fetch laps');
    }
  };

  const createRace = async () => {
    if (!raceForm.name || !raceForm.event_date) {
      setError('Please fill in all required fields');
      return;
    }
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
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error('Failed to create race');
      await fetchRaces();
      setRaceForm({ name: '', event_date: '', location: '', director: '', track_length_km: '', estimated_fuel_consumption_per_lap: '' });
      setShowRaceForm(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create race');
    } finally {
      setLoading(false);
    }
  };

  const createSession = async () => {
    if (!selectedRace || !sessionForm.session_name || !sessionForm.track_length_km) {
      setError('Please fill in all required fields');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          race_id: selectedRace,
          ...sessionForm,
        }),
      });
      if (!response.ok) throw new Error('Failed to create session');
      await fetchSessions(selectedRace);
      setSessionForm({
        session_name: '',
        session_type: 'practice',
        track_length_km: 0,
        estimated_fuel_consumption_per_lap: 0,
      });
      setShowSessionForm(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create session');
    } finally {
      setLoading(false);
    }
  };

  const createCar = async () => {
    if (!carForm.car_number || !carForm.driver_1_name) {
      setError('Please fill in car number and driver 1 name');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/cars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(carForm),
      });
      if (!response.ok) throw new Error('Failed to create car');
      await fetchCars();
      setCarForm({ car_number: 0, driver_1_name: '', driver_2_name: '' });
      setShowCarForm(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create car');
    } finally {
      setLoading(false);
    }
  };

  const createTireSet = async () => {
    if (!selectedCar || !tireForm.set_number) {
      setError('Please select a car and fill in set number');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/tire-sets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          car_id: selectedCar,
          set_number: tireForm.set_number,
          compound: tireForm.compound,
          total_mileage_km: tireForm.total_mileage_km,
        }),
      });
      if (!response.ok) throw new Error('Failed to create tire set');
      await fetchTireSets();
      setTireForm({ set_number: 0, compound: 'slick', total_mileage_km: 0 });
      setShowTireForm(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tire set');
    } finally {
      setLoading(false);
    }
  };

  const deleteCar = async (carId: string) => {
    if (!confirm('Are you sure you want to delete this car?')) return;
    try {
      const response = await fetch(`/api/cars?id=${carId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Failed to delete car');
      if (selectedCar === carId) setSelectedCar(null);
      await fetchCars();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete car');
    }
  };

  const deleteTireSet = async (tireSetId: string) => {
    if (!confirm('Are you sure you want to delete this tire set?')) return;
    try {
      const response = await fetch(`/api/tire-sets?id=${tireSetId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Failed to delete tire set');
      await fetchTireSets();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete tire set');
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      router.push('/login');
    } catch (err) {
      console.error('Logout failed:', err);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1>Racing Admin Dashboard</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span style={{ color: '#999', fontSize: '0.9rem' }}>
            Logged in as: <span style={{ color: '#ccc', fontWeight: '500' }}>{user?.email}</span>
          </span>
          <button
            onClick={handleLogout}
            className={`${styles.button} ${styles.primaryButton}`}
            style={{ padding: '0.5rem 1rem', fontSize: '0.9rem' }}
          >
            🚪 Logout
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '0 2rem' }}>
          <div className={styles.error}>{error}</div>
        </div>
      )}

      <div className={styles.main}>
        {/* Sidebar Navigation */}
        <div className={styles.sidebar}>
          {(['races', 'cars', 'tires'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`${styles.navButton} ${activeTab === tab ? styles.active : ''}`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {/* Races Tab */}
        {activeTab === 'races' && (
          <div className={styles.content}>
            <div className={styles.contentHeader}>
              <h2>Races</h2>
              <button
                onClick={() => setShowRaceForm(!showRaceForm)}
                className={`${styles.button} ${styles.primaryButton}`}
              >
                {showRaceForm ? 'Cancel' : 'New Race'}
              </button>
            </div>

            {showRaceForm && (
              <div className={styles.formSection}>
                <h3>Create New Race</h3>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Race Name</label>
                  <input
                    type="text"
                    placeholder="Enter race name"
                    value={raceForm.name}
                    onChange={e => setRaceForm({ ...raceForm, name: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Date</label>
                  <input
                    type="date"
                    value={raceForm.event_date}
                    onChange={e => setRaceForm({ ...raceForm, event_date: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Location</label>
                  <input
                    type="text"
                    placeholder="Enter location"
                    value={raceForm.location}
                    onChange={e => setRaceForm({ ...raceForm, location: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>SFTP Director Path</label>
                  <input
                    type="text"
                    placeholder="/SRO/GT WorldChEU pwrd by AWS Endurance Cup Round 3/GT4 European Series/"
                    value={raceForm.director}
                    onChange={e => setRaceForm({ ...raceForm, director: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Track Length (km)</label>
                  <input
                    type="number"
                    placeholder="0.000"
                    step="0.001"
                    value={raceForm.track_length_km}
                    onChange={e => setRaceForm({ ...raceForm, track_length_km: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Fuel Consumption Per Lap (L)</label>
                  <input
                    type="number"
                    placeholder="0.0"
                    step="0.01"
                    value={raceForm.estimated_fuel_consumption_per_lap}
                    onChange={e => setRaceForm({ ...raceForm, estimated_fuel_consumption_per_lap: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formActions}>
                  <button
                    onClick={createRace}
                    disabled={loading}
                    className={`${styles.button} ${styles.primaryButton}`}
                  >
                    {loading ? 'Creating...' : 'Create Race'}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '2rem' }}>
              {/* Races List */}
              <div className={styles.list}>
                {Array.isArray(races) && races.map(race => (
                  <div
                    key={race.id}
                    onClick={() => setSelectedRace(race.id)}
                    className={`${styles.listItem} ${selectedRace === race.id ? styles.selected : ''}`}
                  >
                    <div className={styles.listItemTitle}>{race.name}</div>
                    <div className={styles.listItemSubtitle}>
                      {race.event_date} • {race.location}
                      {race.track_length_km && ` • ${race.track_length_km}km`}
                    </div>
                    {race.director && (
                      <div className={styles.listItemSubtitle} style={{ fontSize: '0.8rem', marginTop: '0.25rem', color: '#666' }}>
                        📁 {race.director}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Sessions for Selected Race */}
              {selectedRace && (
                <div>
                  <div className={styles.contentHeader} style={{ marginBottom: '1.5rem' }}>
                    <h3>Sessions</h3>
                    <button
                      onClick={() => syncSessionsFromSFTP(selectedRace)}
                      disabled={syncing}
                      className={`${styles.button} ${styles.primaryButton}`}
                      style={{ fontSize: '0.9rem' }}
                    >
                      {syncing ? 'Syncing...' : '🔄 Sync from SFTP'}
                    </button>
                  </div>

                  {showSessionForm && selectedRace && (
                    <div className={styles.formSection}>
                      <h4>Create New Session</h4>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Session Name</label>
                        <input
                          type="text"
                          placeholder="e.g., Practice 1"
                          value={sessionForm.session_name}
                          onChange={e => setSessionForm({ ...sessionForm, session_name: e.target.value })}
                          className={styles.input}
                        />
                      </div>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Session Type</label>
                        <select
                          value={sessionForm.session_type}
                          onChange={e => setSessionForm({ ...sessionForm, session_type: e.target.value as any })}
                          className={styles.select}
                        >
                          <option value="practice">Practice</option>
                          <option value="qualifying">Qualifying</option>
                          <option value="race">Race</option>
                          <option value="warmup">Warmup</option>
                        </select>
                      </div>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Track Length (km)</label>
                        <input
                          type="number"
                          placeholder="0.000"
                          step="0.001"
                          value={sessionForm.track_length_km}
                          onChange={e => setSessionForm({ ...sessionForm, track_length_km: parseFloat(e.target.value) })}
                          className={styles.input}
                        />
                      </div>
                      <div className={styles.formGroup}>
                        <label className={styles.label}>Fuel Consumption Per Lap (L)</label>
                        <input
                          type="number"
                          placeholder="0.0000"
                          step="0.0001"
                          value={sessionForm.estimated_fuel_consumption_per_lap}
                          onChange={e => setSessionForm({ ...sessionForm, estimated_fuel_consumption_per_lap: parseFloat(e.target.value) })}
                          className={styles.input}
                        />
                      </div>
                      <div className={styles.formActions}>
                        <button
                          onClick={createSession}
                          disabled={loading}
                          className={`${styles.button} ${styles.primaryButton}`}
                        >
                          {loading ? 'Creating...' : 'Create Session'}
                        </button>
                        <button
                          onClick={() => setShowSessionForm(false)}
                          className={styles.button}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className={styles.list}>
                    {Array.isArray(sessions) && sessions.map(session => (
                      <div
                        key={session.id}
                        onClick={() => {
                          setSelectedSession(session.id);
                          router.push(`/admin/session/${session.id}`);
                        }}
                        className={`${styles.listItem} ${selectedSession === session.id ? styles.selected : ''}`}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className={styles.listItemTitle}>{session.session_name}</div>
                        <div className={styles.listItemSubtitle}>
                          {session.session_type} • {session.track_length_km}km • {session.estimated_fuel_consumption_per_lap}L/lap
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#666', marginTop: '0.25rem' }}>
                          Click to view lap times →
                        </div>
                      </div>
                    ))}
                  </div>

                  {!showSessionForm && (
                    <button
                      onClick={() => setShowSessionForm(true)}
                      className={`${styles.button} ${styles.primaryButton}`}
                      style={{ marginTop: '1rem', width: '100%' }}
                    >
                      + New Session
                    </button>
                  )}

                  {/* Laps for Selected Session */}
                  {selectedSession && (
                    <div style={{ marginTop: '2rem' }}>
                      <h4 style={{ marginBottom: '1rem' }}>Laps</h4>
                      {laps.length > 0 ? (
                        <table className={styles.table}>
                          <thead>
                            <tr>
                              <th>Lap #</th>
                              <th>Tire</th>
                              <th>Time (s)</th>
                              <th>Speed (km/h)</th>
                              <th>Fuel (L)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Array.isArray(laps) && laps.map(lap => {
                              const tireSet = lap.tire_set_id ? tireSets.find(ts => ts.id === lap.tire_set_id) : null;
                              return (
                              <tr key={lap.id}>
                                <td>{lap.lap_number}</td>
                                <td>
                                  {tireSet ? `${tireSet.compound} (Set ${tireSet.set_number})` : '-'}
                                </td>
                                <td>{lap.lap_time_seconds?.toFixed(3) || '-'}</td>
                                <td>{lap.speed_kmh?.toFixed(1) || '-'}</td>
                                <td>{lap.fuel_level_liters?.toFixed(2) || '-'}</td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      ) : (
                        <p style={{ color: '#666' }}>No laps recorded yet</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Cars Tab */}
        {activeTab === 'cars' && (
          <div className={styles.content}>
            <div className={styles.contentHeader}>
              <h2>Cars</h2>
              <button
                onClick={() => setShowCarForm(!showCarForm)}
                className={`${styles.button} ${styles.primaryButton}`}
              >
                {showCarForm ? 'Cancel' : 'New Car'}
              </button>
            </div>

            {showCarForm && (
              <div className={styles.formSection}>
                <h3>Add New Car</h3>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Car Number *</label>
                  <input
                    type="number"
                    placeholder="0"
                    value={carForm.car_number}
                    onChange={e => setCarForm({ ...carForm, car_number: parseInt(e.target.value) })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Driver 1 Name *</label>
                  <input
                    type="text"
                    placeholder="Enter driver 1 name"
                    value={carForm.driver_1_name}
                    onChange={e => setCarForm({ ...carForm, driver_1_name: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Driver 2 Name</label>
                  <input
                    type="text"
                    placeholder="Enter driver 2 name (optional)"
                    value={carForm.driver_2_name}
                    onChange={e => setCarForm({ ...carForm, driver_2_name: e.target.value })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formActions}>
                  <button
                    onClick={createCar}
                    disabled={loading}
                    className={`${styles.button} ${styles.primaryButton}`}
                  >
                    {loading ? 'Creating...' : 'Create Car'}
                  </button>
                </div>
              </div>
            )}

            <div className={styles.list}>
              {Array.isArray(cars) && cars.map(car => (
                <div
                  key={car.id}
                  onClick={() => setSelectedCar(car.id)}
                  className={`${styles.listItem} ${selectedCar === car.id ? styles.selected : ''}`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div className={styles.listItemTitle}>Car #{car.car_number}</div>
                      <div className={styles.listItemSubtitle}>
                        {car.driver_1_name}{car.driver_2_name ? ` / ${car.driver_2_name}` : ''}
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCar(car.id);
                      }}
                      className={styles.button}
                      style={{ backgroundColor: '#ff4444', color: 'white', padding: '0.25rem 0.75rem', fontSize: '0.85rem' }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tire Sets Tab */}
        {activeTab === 'tires' && (
          <div className={styles.content}>
            <div className={styles.contentHeader}>
              <div>
                <h2>Tire Sets</h2>
                <label style={{ marginTop: '0.5rem', display: 'block' }}>
                  <small>Assign to Car:</small>
                  <select
                    value={selectedCar || ''}
                    onChange={e => setSelectedCar(e.target.value || null)}
                    className={styles.select}
                    style={{ marginTop: '0.25rem', maxWidth: '300px' }}
                  >
                    <option value="">Choose a car...</option>
                    {Array.isArray(cars) && cars.map(car => (
                      <option key={car.id} value={car.id}>
                        Car #{car.car_number} - {car.driver_1_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                onClick={() => setShowTireForm(!showTireForm)}
                className={`${styles.button} ${styles.primaryButton}`}
              >
                {showTireForm ? 'Cancel' : 'New Tire Set'}
              </button>
            </div>

            {showTireForm && (
              <div className={styles.formSection}>
                <h3>Create Tire Set</h3>
                {!selectedCar && (
                  <p style={{ color: '#ff6644', marginBottom: '1rem' }}>⚠️ Please select a car above first</p>
                )}
                <div className={styles.formGroup}>
                  <label className={styles.label}>Set Number</label>
                  <input
                    type="number"
                    placeholder="0"
                    value={tireForm.set_number}
                    onChange={e => setTireForm({ ...tireForm, set_number: parseInt(e.target.value) })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Compound</label>
                  <select
                    value={tireForm.compound}
                    onChange={e => setTireForm({ ...tireForm, compound: e.target.value as any })}
                    className={styles.select}
                  >
                    <option value="slick">Slick</option>
                    <option value="wet">Wet</option>
                  </select>
                </div>
                <div className={styles.formGroup}>
                  <label className={styles.label}>Mileage (km)</label>
                  <input
                    type="number"
                    placeholder="0"
                    step="0.01"
                    value={tireForm.total_mileage_km}
                    onChange={e => setTireForm({ ...tireForm, total_mileage_km: parseFloat(e.target.value) || 0 })}
                    className={styles.input}
                  />
                </div>
                <div className={styles.formActions}>
                  <button
                    onClick={createTireSet}
                    disabled={loading || !selectedCar}
                    className={`${styles.button} ${styles.primaryButton}`}
                  >
                    {loading ? 'Creating...' : 'Create Tire Set'}
                  </button>
                </div>
              </div>
            )}

            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Set #</th>
                  <th>Car</th>
                  <th>Compound</th>
                  <th>Condition</th>
                  <th>Laps</th>
                  <th>Mileage (km)</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {Array.isArray(tireSets) && tireSets.map(tire => (
                  <tr key={tire.id}>
                    <td>{tire.set_number}</td>
                    <td>
                      {cars.find(c => c.id === tire.car_id)?.car_number
                        ? `Car #${cars.find(c => c.id === tire.car_id)?.car_number}`
                        : 'Unassigned'}
                    </td>
                    <td>{tire.compound}</td>
                    <td>{tire.condition}</td>
                    <td>{tire.total_laps_used || 0}</td>
                    <td>{(tire.total_mileage_km || 0).toFixed(2)}</td>
                    <td>
                      <button
                        onClick={() => deleteTireSet(tire.id)}
                        className={styles.button}
                        style={{ backgroundColor: '#ff4444', color: 'white', padding: '0.25rem 0.75rem', fontSize: '0.85rem' }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      </div>
    </div>
  );
}

