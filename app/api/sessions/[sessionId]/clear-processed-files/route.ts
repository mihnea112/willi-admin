import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  try {
    const { sessionId } = await params;

    // Delete all processed files for this session
    const { error } = await supabase
      .from('session_processed_files')
      .delete()
      .eq('session_id', sessionId);

    if (error) throw error;

    console.log(`[clear-processed] Cleared all processed files for session ${sessionId}`);

    return NextResponse.json({
      success: true,
      message: `Cleared processed files for session ${sessionId}`,
    });
  } catch (error) {
    console.error('[clear-processed] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to clear processed files' },
      { status: 500 }
    );
  }
}
