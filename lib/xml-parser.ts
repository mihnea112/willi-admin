import xml2js from 'xml2js';

interface XmlLapData {
  car_number: number;
  lap_number: number;
  lap_time?: number;
  speed?: number;
  fuel_level?: number;
  tire_compound?: string;
}

interface XmlSessionData {
  session_name: string;
  laps: XmlLapData[];
}

export class XMLRacingParser {
  private parser: xml2js.Parser;

  constructor() {
    this.parser = new xml2js.Parser();
  }

  // Parse XML string to JSON
  async parseXML(xmlString: string): Promise<any> {
    try {
      const result = await this.parser.parseStringPromise(xmlString);
      return result;
    } catch (error) {
      throw new Error(`Failed to parse XML: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  // Extract lap data from parsed XML
  extractLapData(parsedXML: any): XmlLapData[] {
    const laps: XmlLapData[] = [];

    try {
      // Adjust these paths based on your actual XML structure
      const lapElements = parsedXML?.session?.laps?.[0]?.lap || [];

      for (const lap of lapElements) {
        const lapData: XmlLapData = {
          car_number: parseInt(lap.car_number?.[0] || '0'),
          lap_number: parseInt(lap.lap_number?.[0] || '0'),
          lap_time: parseFloat(lap.lap_time?.[0] || '0'),
          speed: parseFloat(lap.speed?.[0] || '0'),
          fuel_level: parseFloat(lap.fuel_level?.[0] || '0'),
          tire_compound: lap.tire_compound?.[0] || undefined,
        };

        if (lapData.car_number > 0 && lapData.lap_number > 0) {
          laps.push(lapData);
        }
      }
    } catch (error) {
      console.error('Error extracting lap data:', error);
    }

    return laps;
  }

  // Extract session info
  extractSessionInfo(parsedXML: any): { session_name: string; start_time?: string; end_time?: string } {
    try {
      return {
        session_name: parsedXML?.session?.name?.[0] || 'Session',
        start_time: parsedXML?.session?.start_time?.[0],
        end_time: parsedXML?.session?.end_time?.[0],
      };
    } catch {
      return { session_name: 'Session' };
    }
  }

  // Complete XML to database format conversion
  async processXMLFile(
    xmlString: string,
    raceId: string,
    sessionId: string
  ): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      const parsed = await this.parseXML(xmlString);
      const laps = this.extractLapData(parsed);
      const sessionInfo = this.extractSessionInfo(parsed);

      // Group laps by car
      const lapsByCarAndSession = new Map<string, XmlLapData[]>();

      for (const lap of laps) {
        const key = `${lap.car_number}`;
        if (!lapsByCarAndSession.has(key)) {
          lapsByCarAndSession.set(key, []);
        }
        lapsByCarAndSession.get(key)!.push(lap);
      }

      return {
        success: true,
        data: {
          sessionInfo,
          lapsByCarAndSession: Object.fromEntries(lapsByCarAndSession),
          totalLaps: laps.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}

// Example XML Structure (adjust based on your actual timing data format)
/*
<?xml version="1.0" encoding="UTF-8"?>
<session>
  <name>Practice Session 1</name>
  <start_time>2024-05-29T10:00:00Z</start_time>
  <end_time>2024-05-29T11:00:00Z</end_time>
  <laps>
    <lap>
      <car_number>1</car_number>
      <lap_number>1</lap_number>
      <lap_time>85.234</lap_time>
      <speed>195.5</speed>
      <fuel_level>95.2</fuel_level>
      <tire_compound>soft</tire_compound>
    </lap>
    <lap>
      <car_number>1</car_number>
      <lap_number>2</lap_number>
      <lap_time>84.567</lap_time>
      <speed>196.1</speed>
      <fuel_level>92.8</fuel_level>
      <tire_compound>soft</tire_compound>
    </lap>
  </laps>
</session>
*/
