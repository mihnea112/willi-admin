import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function GET(request: NextRequest) {
  try {
    const raceId = request.nextUrl.searchParams.get('race_id');

    let query = supabase
      .from('tire_sets')
      .select('*')
      .order('car_id')
      .order('set_number');

    if (raceId) {
      query = query.eq('race_id', raceId);
    }

    const { data, error } = await query;
    if (error) throw error;

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch tire sets' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { car_id, set_number, compound, total_mileage_km, race_id } = body;

    if (!car_id || !set_number || !compound) {
      return NextResponse.json(
        { error: 'car_id, set_number, and compound are required' },
        { status: 400 }
      );
    }

    if (!['slick', 'wet'].includes(compound)) {
      return NextResponse.json(
        { error: 'compound must be "slick" or "wet"' },
        { status: 400 }
      );
    }

    const insertData: any = {
      car_id,
      set_number: parseInt(set_number),
      compound,
      total_mileage_km: typeof total_mileage_km === 'number' ? total_mileage_km : 0,
    };

    if (race_id) {
      insertData.race_id = race_id;
    }

    const { data, error } = await supabase
      .from('tire_sets')
      .insert(insertData)
      .select();

    if (error) throw error;

    return NextResponse.json(data[0], { status: 201 });
  } catch (error) {
    console.error('[tire-sets] Error creating tire set:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create tire set' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, race_id } = body;

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    const updateData: any = {};
    if (race_id !== undefined) updateData.race_id = race_id || null;

    const { data, error } = await supabase
      .from('tire_sets')
      .update(updateData)
      .eq('id', id)
      .select();

    if (error) throw error;

    return NextResponse.json(data?.[0] || {});
  } catch (error) {
    console.error('[tire-sets] Error updating tire set:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update tire set' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'id query parameter is required' },
        { status: 400 }
      );
    }

    // First, clear tire_set_id from any laps using this tire
    await supabase
      .from('lap_times')
      .update({ tire_set_id: null })
      .eq('tire_set_id', id);

    // Then delete the tire set
    const { error } = await supabase
      .from('tire_sets')
      .delete()
      .eq('id', id);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[tire-sets] Error deleting tire set:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete tire set' },
      { status: 500 }
    );
  }
}
