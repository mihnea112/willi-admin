import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { parsePDF } from '@/lib/res-pdf-parser';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const file = formData.get('file') as File | null;
  const event_id = formData.get('event_id') as string;
  const session_type = formData.get('session_type') as string;

  if (!file || !event_id || !session_type) {
    return NextResponse.json({ error: 'Missing file, event_id or session_type' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  let parsed;
  try {
    parsed = await parsePDF(buffer);
  } catch (e: any) {
    return NextResponse.json({ error: 'PDF parse failed: ' + e.message }, { status: 500 });
  }

  // Delete any existing session of this type for this event
  const { data: existing } = await supabase
    .from('res_sessions')
    .select('id')
    .eq('event_id', event_id)
    .eq('session_type', session_type)
    .eq('session_label', parsed.sessionName || session_type);

  if (existing?.length) {
    await supabase.from('res_sessions').delete().eq('id', existing[0].id);
  }

  // Insert session
  const { data: session, error: sessionErr } = await supabase
    .from('res_sessions')
    .insert({
      event_id,
      session_type,
      session_label: parsed.sessionName || session_type,
      pdf_filename: file.name,
    })
    .select()
    .single();

  if (sessionErr) return NextResponse.json({ error: sessionErr.message }, { status: 500 });

  // Insert results
  if (parsed.results.length > 0) {
    const rows = parsed.results.map(r => ({
      session_id: session.id,
      position: r.position,
      car_number: r.carNumber,
      driver_name: r.driverName,
      class_name: r.className,
      category: r.category,
      total_laps: r.totalLaps,
      total_time: r.totalTime,
      best_lap: r.bestLap,
      status: r.status,
      points: r.points,
    }));

    const { error: resultsErr } = await supabase.from('res_results').insert(rows);
    if (resultsErr) return NextResponse.json({ error: resultsErr.message }, { status: 500 });
  }

  return NextResponse.json({ session, results: parsed.results });
}

export async function DELETE(req: NextRequest) {
  const { session_id } = await req.json();
  const { error } = await supabase.from('res_sessions').delete().eq('id', session_id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
