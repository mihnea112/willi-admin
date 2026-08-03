import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { car_numbers } = body;

    if (!Array.isArray(car_numbers) || car_numbers.length === 0) {
      return NextResponse.json(
        { error: 'car_numbers array is required' },
        { status: 400 }
      );
    }

    // Get existing cars
    const { data: existingCars } = await supabase
      .from('cars')
      .select('car_number');

    const existingNumbers = new Set((existingCars || []).map(c => String(c.car_number)));

    // Filter to only new cars
    const newCarNumbers = car_numbers.filter((num: string) => !existingNumbers.has(String(num)));

    if (newCarNumbers.length === 0) {
      return NextResponse.json({
        created: [],
        message: 'All cars already exist',
      });
    }

    // Create new cars with default driver names
    const carsToCreate = newCarNumbers.map((carNum: string) => ({
      car_number: parseInt(carNum),
      driver_1_name: `Driver 1 - Car ${carNum}`,
      driver_2_name: `Driver 2 - Car ${carNum}`,
    }));

    const { data, error } = await supabase
      .from('cars')
      .insert(carsToCreate)
      .select();

    if (error) throw error;

    return NextResponse.json({
      created: data,
      message: `Created ${data?.length || 0} new cars`,
    });
  } catch (error) {
    console.error('[create-cars] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create cars' },
      { status: 500 }
    );
  }
}
