import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ lapId: string }> }
) {
  try {
    const lapId = (await params).lapId;
    const body = await request.json();

    const { driver_name, tire_set_id, comment, sessionId } = body;

    console.log(`[PATCH /lap-times/${lapId}] Received:`, { driver_name, tire_set_id, comment, lapId });

    const updateData: any = {};
    if (driver_name !== undefined) updateData.driver_name = driver_name;
    if (tire_set_id !== undefined) updateData.tire_set_id = tire_set_id;
    if (comment !== undefined) updateData.comment = comment;

    console.log(`[PATCH /lap-times/${lapId}] updateData:`, updateData);

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    // Get the old tire_set_id BEFORE updating (important!)
    let oldTireSetId = null;
    if (tire_set_id !== undefined) {
      const { data: currentLap } = await supabase
        .from('lap_times')
        .select('tire_set_id')
        .eq('id', lapId)
        .single();
      oldTireSetId = currentLap?.tire_set_id || null;
    }

    // Get the current lap info before updating
    const { data: currentLapInfo } = await supabase
      .from('lap_times')
      .select('car_number, lap_number, session_id')
      .eq('id', lapId)
      .single();

    // Update the target lap
    const { data: lapData, error: lapError } = await supabase
      .from('lap_times')
      .update(updateData)
      .eq('id', lapId)
      .select();

    if (lapError) throw lapError;

    // Cascade tire_set_id to all subsequent laps until next tire change
    if (tire_set_id !== undefined && currentLapInfo) {
      const { data: laterLaps } = await supabase
        .from('lap_times')
        .select('id, lap_number, tire_set_id')
        .eq('session_id', currentLapInfo.session_id)
        .eq('car_number', currentLapInfo.car_number)
        .gt('lap_number', currentLapInfo.lap_number)
        .order('lap_number', { ascending: true });

      if (laterLaps && laterLaps.length > 0) {
        const idsToUpdate: string[] = [];
        for (const lap of laterLaps) {
          if (lap.tire_set_id && lap.tire_set_id !== oldTireSetId && lap.tire_set_id !== tire_set_id) {
            break;
          }
          idsToUpdate.push(lap.id);
        }
        if (idsToUpdate.length > 0) {
          await supabase
            .from('lap_times')
            .update({ tire_set_id: tire_set_id })
            .in('id', idsToUpdate);
        }
      }
    }

    // If tire_set_id was updated (assign or unset), update tire mileage across ALL sessions
    if (tire_set_id !== undefined && sessionId) {
      try {
        // Get race info from session to get track length (all sessions in race use same track)
        const { data: session } = await supabase
          .from('sessions')
          .select('race_id, track_length_km')
          .eq('id', sessionId)
          .single();

        const trackLength = session?.track_length_km || 0;
        const newTireSetId = tire_set_id; // Can be null or a UUID

        // Update mileage for the new tire (if assigned) - COUNT FROM ALL SESSIONS
        if (newTireSetId) {
          const { data: lapsWithTire } = await supabase
            .from('lap_times')
            .select('id', { count: 'exact' })
            .eq('tire_set_id', newTireSetId);

          const totalLaps = lapsWithTire?.length || 0;
          const totalMileage = totalLaps * trackLength;

          console.log(`[TIRE MILEAGE] Assigning tire ${newTireSetId}: ${totalLaps} laps (all sessions) × ${trackLength}km = ${totalMileage}km`);

          await supabase
            .from('tire_sets')
            .update({ total_mileage_km: totalMileage })
            .eq('id', newTireSetId);
        }

        // Update mileage for the old tire (if unset and it's different) - COUNT FROM ALL SESSIONS
        if (oldTireSetId && oldTireSetId !== newTireSetId) {
          const { data: lapsWithTire } = await supabase
            .from('lap_times')
            .select('id', { count: 'exact' })
            .eq('tire_set_id', oldTireSetId);

          const totalLaps = lapsWithTire?.length || 0;
          const totalMileage = totalLaps * trackLength;

          console.log(`[TIRE MILEAGE] Removing from tire ${oldTireSetId}: ${totalLaps} laps (all sessions) × ${trackLength}km = ${totalMileage}km`);

          await supabase
            .from('tire_sets')
            .update({ total_mileage_km: totalMileage })
            .eq('id', oldTireSetId);
        }
      } catch (err) {
        console.error('[TIRE MILEAGE] Error updating mileage:', err);
      }
    }

    return NextResponse.json(lapData);
  } catch (error) {
    console.error('Error updating lap time:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update lap time' },
      { status: 500 }
    );
  }
}
