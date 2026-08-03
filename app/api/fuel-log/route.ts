import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { CreateFuelLogDTO, CreateFuelInitialDTO } from '@/types/racing';

// GET initial fuel for car in session
export async function GET(request: NextRequest) {
  try {
    const type = request.nextUrl.searchParams.get('type') || 'initial';
    const carId = request.nextUrl.searchParams.get('car_id');
    const sessionId = request.nextUrl.searchParams.get('session_id');

    if (!carId || !sessionId) {
      return NextResponse.json(
        { error: 'car_id and session_id are required' },
        { status: 400 }
      );
    }

    if (type === 'initial') {
      const { data, error } = await supabase
        .from('car_fuel_initial')
        .select('*')
        .eq('car_id', carId)
        .eq('session_id', sessionId)
        .single();

      if (error && error.code !== 'PGRST116') throw error; // PGRST116 = no rows

      return NextResponse.json(data || null);
    } else {
      // Get all fuel logs
      const { data, error } = await supabase
        .from('fuel_log')
        .select('*')
        .eq('car_id', carId)
        .eq('session_id', sessionId)
        .order('lap_number');

      if (error) throw error;

      return NextResponse.json(data);
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch fuel data' },
      { status: 500 }
    );
  }
}

// POST initial fuel or fuel log entry
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const type = request.nextUrl.searchParams.get('type') || 'initial';

    if (type === 'initial') {
      const initialData: CreateFuelInitialDTO = body;

      const { data, error } = await supabase
        .from('car_fuel_initial')
        .upsert([initialData], { onConflict: 'car_id,session_id' })
        .select()
        .single();

      if (error) throw error;

      return NextResponse.json(data, { status: 201 });
    } else {
      // Create fuel log entry
      const logData: CreateFuelLogDTO = body;

      const { data, error } = await supabase
        .from('fuel_log')
        .insert([logData])
        .select()
        .single();

      if (error) throw error;

      return NextResponse.json(data, { status: 201 });
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to save fuel data' },
      { status: 500 }
    );
  }
}
