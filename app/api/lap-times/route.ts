import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const carNumber = request.nextUrl.searchParams.get('car_number');

    let query = supabase.from('lap_times').select('*');

    if (sessionId) {
      query = query.eq('session_id', sessionId);
    } else if (carNumber) {
      query = query.eq('car_number', carNumber);
    } else {
      return NextResponse.json(
        { error: 'Either session_id or car_number is required' },
        { status: 400 }
      );
    }

    const { data, error } = await query
      .order('car_number')
      .order('lap_number');

    if (error) throw error;

    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      }
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch lap times' },
      { status: 500 }
    );
  }
}
