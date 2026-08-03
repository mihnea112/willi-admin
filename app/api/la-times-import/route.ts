import { NextRequest, NextResponse } from 'next/server';
import { importLATimesXML, getLATimesLaps } from '@/lib/la-times-import';

// POST to import LA Times XML
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const sessionId = formData.get('session_id') as string;
    const carNumber = formData.get('car_number') as string || '310';

    if (!file || !sessionId) {
      return NextResponse.json(
        { error: 'File and session_id are required' },
        { status: 400 }
      );
    }

    console.log(`[API] 📥 LA Times import: file=${file.name}, session=${sessionId}, car=${carNumber}`);

    // Read file content
    const xmlString = await file.text();

    // Import and save to database
    const result = await importLATimesXML(xmlString, sessionId, carNumber, file.name);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'Failed to import LA Times data' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: `Successfully imported ${result.lapsProcessed} laps`,
        lapsProcessed: result.lapsProcessed,
        fileName: file.name,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API] ❌ LA Times import error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to process LA Times import' },
      { status: 500 }
    );
  }
}

// GET LA Times laps for a session
export async function GET(request: NextRequest) {
  try {
    const sessionId = request.nextUrl.searchParams.get('session_id');
    const carNumber = request.nextUrl.searchParams.get('car_number') || '310';

    if (!sessionId) {
      return NextResponse.json(
        { error: 'session_id is required' },
        { status: 400 }
      );
    }

    console.log(`[API] 🔍 Fetching LA Times laps: session=${sessionId}, car=${carNumber}`);

    const laps = await getLATimesLaps(sessionId, carNumber);

    return NextResponse.json(
      {
        success: true,
        sessionId,
        carNumber,
        lapCount: laps.length,
        laps,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[API] ❌ Failed to fetch LA Times laps:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch LA Times laps' },
      { status: 500 }
    );
  }
}
