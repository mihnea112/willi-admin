import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase-client';
import { listSFTPDirectory } from '@/lib/sftp';

export async function POST(request: NextRequest) {
  try {
    const { race_id } = await request.json();

    // Get race details
    const { data: race, error: raceError } = await supabase
      .from('races')
      .select('*')
      .eq('id', race_id)
      .single();

    if (raceError || !race) {
      return NextResponse.json({ error: 'Race not found' }, { status: 404 });
    }

    if (!race.director) {
      return NextResponse.json({ error: 'Race has no SFTP directory configured' }, { status: 400 });
    }

    // List SFTP directory to find session folders
    const sftpFiles = await listSFTPDirectory(race.director);

    // Extract session names from directories
    // Typically session names are derived from folder names or file patterns
    const sessionDirs = sftpFiles.filter(f => f.type === 'directory' && f.name !== '.' && f.name !== '..');

    // Get existing sessions for this race
    const { data: existingSessions } = await supabase
      .from('sessions')
      .select('session_name')
      .eq('race_id', race_id);

    const existingSessionNames = new Set(existingSessions?.map(s => s.session_name) || []);

    // Update existing sessions whose names don't match any SFTP folder
    const { data: allExisting } = await supabase
      .from('sessions')
      .select('id, session_name')
      .eq('race_id', race_id)
      .order('created_at');

    const sftpFolderNames = new Set(sessionDirs.map(d => d.name));
    const unmatchedSessions = (allExisting || []).filter(s => !sftpFolderNames.has(s.session_name));
    const unmatchedFolders = sessionDirs.filter(d => !existingSessionNames.has(d.name));

    // Match unmatched sessions to unmatched folders by order
    for (let i = 0; i < Math.min(unmatchedSessions.length, unmatchedFolders.length); i++) {
      await supabase
        .from('sessions')
        .update({ session_name: unmatchedFolders[i].name })
        .eq('id', unmatchedSessions[i].id);
    }

    // Create sessions for any remaining unmatched folders
    const sessionsToCreate = unmatchedFolders.slice(unmatchedSessions.length)
      .map(dir => ({
        race_id,
        session_name: dir.name,
        session_type: 'practice' as const,
        track_length_km: race.track_length_km || 0,
        estimated_fuel_consumption_per_lap: 0,
      }));

    if (sessionsToCreate.length > 0) {
      const { error: insertError } = await supabase
        .from('sessions')
        .insert(sessionsToCreate);

      if (insertError) throw insertError;
    }

    // Return all sessions (existing + newly created)
    const { data: allSessions } = await supabase
      .from('sessions')
      .select('*')
      .eq('race_id', race_id)
      .order('created_at');

    return NextResponse.json({
      success: true,
      synced: sessionsToCreate.length,
      total: allSessions?.length || 0,
      sessions: allSessions,
    });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Failed to sync sessions';
    console.error('Sync sessions error:', errorMsg);
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
