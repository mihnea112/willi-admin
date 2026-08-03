import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { CreateSessionDTO } from '@/types/racing';

// GET sessions by race
export async function GET(request: NextRequest) {
  try {
    const raceId = request.nextUrl.searchParams.get('race_id');
    const id = request.nextUrl.searchParams.get('id');

    let query = supabase.from('sessions').select('*');

    if (id) {
      query = query.eq('id', id);
    } else if (raceId) {
      query = query.eq('race_id', raceId);
    }

    const { data, error } = await query.order('created_at');

    if (error) throw error;

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch sessions' },
      { status: 500 }
    );
  }
}

// POST create new session
export async function POST(request: NextRequest) {
  try {
    const body: CreateSessionDTO = await request.json();

    const { data, error } = await supabase
      .from('sessions')
      .insert([body])
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create session' },
      { status: 500 }
    );
  }
}
