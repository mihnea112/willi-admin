import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

// Simple in-memory cache with TTL
const cache = new Map<string, { data: any; timestamp: number }>();
const CACHE_TTL = 3000; // 3 seconds

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const sessionId = (await params).sessionId;
    const now = Date.now();

    // Check cache
    const cached = cache.get(sessionId);
    if (cached && (now - cached.timestamp) < CACHE_TTL) {
      return NextResponse.json(cached.data, {
        headers: { 'Cache-Control': 'public, max-age=3' }
      });
    }

    // Get processed files count for this session
    const { count: processedCount } = await supabase
      .from('session_processed_files')
      .select('*', { count: 'exact', head: true })
      .eq('session_id', sessionId);

    // Get total laps saved for this session
    const { count: totalLaps } = await supabase
      .from('lap_times')
      .select('*', { count: 'exact', head: true })
      .eq('session_id', sessionId);

    const data = {
      filesProcessed: processedCount || 0,
      totalLaps: totalLaps || 0,
      carsWithLaps: 0,
    };

    // Cache the result
    cache.set(sessionId, { data, timestamp: now });

    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, max-age=3' }
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch sync progress' },
      { status: 500 }
    );
  }
}
