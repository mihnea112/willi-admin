import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');

    if (!sessionId) {
      return NextResponse.json(
        { error: 'session_id is required' },
        { status: 400 }
      );
    }

    console.log('[car-fuel-initial] Querying for session:', sessionId);

    const { data, error } = await supabase
      .from('car_fuel_initial')
      .select('*')
      .eq('session_id', sessionId)
      .order('car_number', { ascending: true });

    if (error) {
      console.error('[car-fuel-initial] Supabase error:', JSON.stringify(error));
      throw new Error(error.message || 'Database query failed');
    }

    console.log('[car-fuel-initial] Data:', data);

    return NextResponse.json(data || []);
  } catch (error) {
    console.error('[car-fuel-initial] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch initial fuel' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { session_id, car_number, initial_fuel_liters } = body;

    console.log('[car-fuel-initial POST] Received:', { session_id, car_number, initial_fuel_liters });

    if (!session_id || !car_number || initial_fuel_liters === undefined) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('car_fuel_initial')
      .upsert(
        {
          session_id,
          car_number,
          initial_fuel_liters,
        },
        {
          onConflict: 'session_id,car_number',
        }
      )
      .select();

    if (error) {
      console.error('[car-fuel-initial POST] Supabase error:', JSON.stringify(error));
      throw new Error(error.message || 'Database query failed');
    }

    console.log('[car-fuel-initial POST] Success:', data);
    return NextResponse.json(data[0]);
  } catch (error) {
    console.error('[car-fuel-initial POST] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to save initial fuel' },
      { status: 500 }
    );
  }
}
