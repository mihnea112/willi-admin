import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { CreateCarDTO } from '@/types/racing';

// GET all cars (global, not per-race)
export async function GET(request: NextRequest) {
  try {
    const { data, error } = await supabase
      .from('cars')
      .select('*')
      .order('car_number');

    if (error) throw error;

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch cars' },
      { status: 500 }
    );
  }
}

// POST create new car
export async function POST(request: NextRequest) {
  try {
    const body: CreateCarDTO = await request.json();

    const { data, error } = await supabase
      .from('cars')
      .insert([body])
      .select()
      .single();

    if (error) {
      console.error('Supabase error creating car:', error);
      throw error;
    }

    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Failed to create car';
    console.error('POST /api/cars error:', errorMessage);
    return NextResponse.json(
      { error: errorMessage },
      { status: 500 }
    );
  }
}

// DELETE car by id
export async function DELETE(request: NextRequest) {
  try {
    const carId = request.nextUrl.searchParams.get('id');

    if (!carId) {
      return NextResponse.json({ error: 'Car ID is required' }, { status: 400 });
    }

    const { error } = await supabase
      .from('cars')
      .delete()
      .eq('id', carId);

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete car' },
      { status: 500 }
    );
  }
}
