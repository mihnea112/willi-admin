import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { CreateLapDTO, BulkLapImportDTO } from '@/types/racing';
import { bulkImportLaps } from '@/lib/racing-utils';

// GET laps for session and car
export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const carId = request.nextUrl.searchParams.get('car_id');

    let query = supabase
      .from('laps')
      .select(`
        *,
        tire_sets:tire_set_id(*)
      `);

    if (sessionId) {
      query = query.eq('session_id', sessionId);
    }

    if (carId) {
      query = query.eq('car_id', carId);
    }

    const { data, error } = await query.order('lap_number');

    if (error) throw error;

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch laps' },
      { status: 500 }
    );
  }
}

// POST create single lap or bulk import
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const isBulk = request.nextUrl.searchParams.get('bulk') === 'true';

    if (isBulk) {
      // Bulk import
      const importData: BulkLapImportDTO = body;
      const result = await bulkImportLaps(importData);

      return NextResponse.json(result, { status: 201 });
    } else {
      // Single lap
      const lapData: CreateLapDTO = body;

      const { data, error } = await supabase
        .from('laps')
        .insert([lapData])
        .select(`
          *,
          tire_sets:tire_set_id(*)
        `)
        .single();

      if (error) throw error;

      return NextResponse.json(data, { status: 201 });
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create lap(s)' },
      { status: 500 }
    );
  }
}

// PUT update lap (for changing tire selection)
export async function PUT(request: NextRequest) {
  try {
    const { id, tire_set_id, fuel_level_liters, lap_time_seconds } = await request.json();

    const { data, error } = await supabase
      .from('laps')
      .update({
        tire_set_id,
        fuel_level_liters,
        lap_time_seconds,
      })
      .eq('id', id)
      .select(`
        *,
        tire_sets:tire_set_id(*)
      `)
      .single();

    if (error) throw error;

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update lap' },
      { status: 500 }
    );
  }
}

// DELETE lap
export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'Lap ID is required' },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from('laps')
      .delete()
      .eq('id', id);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete lap' },
      { status: 500 }
    );
  }
}
