import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

// GET processed files for a session
export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('sessionId');

    if (!sessionId) {
      return NextResponse.json(
        { error: 'sessionId is required' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('sessions')
      .select('processed_files')
      .eq('id', sessionId)
      .single();

    if (error) {
      console.error('Supabase error:', error);
      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: 'Session not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      processedFiles: data.processed_files || []
    });
  } catch (error) {
    console.error('GET /api/sessions/processed-files error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch processed files' },
      { status: 500 }
    );
  }
}

// POST/UPDATE processed files for a session
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { sessionId, processedFiles } = body;

    if (!sessionId || !Array.isArray(processedFiles)) {
      return NextResponse.json(
        { error: 'sessionId and processedFiles array are required' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('sessions')
      .update({ processed_files: processedFiles })
      .eq('id', sessionId)
      .select()
      .single();

    if (error) {
      console.error('Supabase error:', error);
      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      processedFiles: data.processed_files
    });
  } catch (error) {
    console.error('POST /api/sessions/processed-files error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update processed files' },
      { status: 500 }
    );
  }
}
