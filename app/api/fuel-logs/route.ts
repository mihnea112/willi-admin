import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const carNumber = request.nextUrl.searchParams.get('car_number');

    if (!sessionId) {
      return NextResponse.json(
        { error: 'session_id is required' },
        { status: 400 }
      );
    }

    let query = supabase
      .from('fuel_logs')
      .select('*')
      .eq('session_id', sessionId)
      .order('lap_number', { ascending: true });

    if (carNumber) {
      query = query.eq('car_number', carNumber);
    }

    const { data, error } = await query;

    if (error) throw error;

    return NextResponse.json(data || []);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch fuel logs' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { session_id, car_number, lap_number, fuel_added_liters, fuel_total_liters, notes } = body;

    if (!session_id || !car_number || lap_number === undefined || fuel_added_liters === undefined) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('fuel_logs')
      .upsert({
        session_id,
        car_number,
        lap_number,
        fuel_added_liters,
        fuel_total_liters,
        notes,
      })
      .select();

    if (error) throw error;

    return NextResponse.json(data[0]);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add fuel log' },
      { status: 500 }
    );
  }
}
