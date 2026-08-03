import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const carNumber = request.nextUrl.searchParams.get('car_number');

    if (!sessionId || !carNumber) {
      return NextResponse.json(
        { error: 'session_id and car_number are required' },
        { status: 400 }
      );
    }

    // Fetch car-specific fuel consumption for this session
    const { data, error } = await supabase
      .from('car_session_fuel_consumption')
      .select('fuel_consumption_per_lap')
      .eq('session_id', sessionId)
      .eq('car_number', carNumber)
      .single();

    // Ignore "not found" errors (table might not exist yet)
    if (error && error.code !== 'PGRST116' && !error.message?.includes('relation') && !error.message?.includes('does not exist')) {
      console.error('Error fetching fuel consumption:', error);
    }

    return NextResponse.json({
      fuel_consumption_per_lap: data?.fuel_consumption_per_lap || null,
    });
  } catch (error) {
    console.error('Error fetching fuel consumption:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch fuel consumption' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { session_id, car_number, fuel_consumption_per_lap } = body;

    if (!session_id || !car_number) {
      return NextResponse.json(
        { error: 'session_id and car_number are required' },
        { status: 400 }
      );
    }

    // Upsert car-specific fuel consumption
    const { data, error } = await supabase
      .from('car_session_fuel_consumption')
      .upsert({
        session_id,
        car_number: String(car_number),
        fuel_consumption_per_lap,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: 'session_id,car_number',
      })
      .select()
      .single();

    if (error) {
      // If table doesn't exist, return a helpful message but don't fail
      if (error.message?.includes('relation') || error.message?.includes('does not exist')) {
        console.warn('car_session_fuel_consumption table does not exist yet. Running migration needed.');
        return NextResponse.json({
          warning: 'car_session_fuel_consumption table not found. Please run migration.',
          success: false,
        }, { status: 200 });
      }
      throw error;
    }

    return NextResponse.json(data, { status: 200 });
  } catch (error) {
    console.error('Error saving fuel consumption:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to save fuel consumption' },
      { status: 500 }
    );
  }
}
