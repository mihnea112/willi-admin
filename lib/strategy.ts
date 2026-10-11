// NLS pit-wall strategy engine (BMW M4 GT4, SP10). Pure functions, no I/O.

export const FUEL_BUFFER_L = 7.0;
export const MIN_BURN_PER_LAP_L = 8.5;
export const CODE60_CREDIT_L_PER_S = 0.05;
export const RACE_SECONDS = 14400;
export const LAP_KM = 24.3;

/** Mindeststandzeit, SP10 — Anlage 6.1 (060326_18.00), https://www.24h-rennen.de/standzeiten/
 *  laps completed -> [A: 1st stop after start, B: 2nd stop onwards] seconds. */
export const MIN_STANDZEIT: Record<number, [number, number]> = {
  1: [63, 55], 2: [82, 74], 3: [101, 93], 4: [120, 112], 5: [139, 130], 6: [158, 149],
  7: [177, 168], 8: [196, 188], 9: [218, 210], 10: [237, 229], 11: [256, 248],
};

/** "Last stop" time (C) by remaining race time in whole minutes (1..74 min). */
export function lastStopStandzeit(remainingMinutes: number): number | null {
  if (remainingMinutes < 1) return null;
  const m = Math.min(Math.floor(remainingMinutes), 74);
  if (m >= 74) return 206;
  // table: 1 min=27 s, then ~2.4 s/min; stored explicitly below
  return LAST_STOP[m - 1];
}
const LAST_STOP = [27,29,32,34,37,39,42,44,47,49,52,54,56,59,61,64,66,69,71,74,76,79,81,83,86,88,91,93,96,98,101,103,106,108,111,113,115,118,120,123,125,128,130,133,135,138,140,142,145,147,150,152,155,157,160,162,165,167,169,172,174,177,179,182,184,187,189,192,194,197,199,201,204,206];

export function standzeitForLap(stintLaps: number, firstStop = false): number {
  const l = Math.min(Math.max(Math.round(stintLaps), 1), 11);
  return MIN_STANDZEIT[l][firstStop ? 0 : 1];
}

export interface StrategyInput {
  fuelStart: number;          // L in tank at start of stint
  fuelBurned: number;         // L burned this stint (dash)
  burnPerLapManual?: number | null; // L/lap entered by hand; overrides fuelBurned/stintLaps
  stintLaps: number;          // laps completed this stint
  lapsCompleted: number;      // laps completed overall (our car)
  elapsed: number;            // race clock, seconds
  code60Seconds: number;      // seconds spent under Code 60 this stint
  code60Active: boolean;
  ourPace: number | null;     // s/lap
  leaderPace: number | null;  // s/lap (overall P1)
  plannedStintLaps: number | null; // manual target stint length; null = use the auto plan
  pitLossGreen?: number;      // s lost to a green-flag stop on top of Standzeit (default 42)
  maxStintLaps: number;       // hard cap from tyres
  mandatoryStops: number;     // total mandatory stops (NLS SP10: 3)
  pitsDone: number;           // pit stops already made (0 = next is the first stop)
}

export type Call = 'BOX' | 'STAY' | 'HOLD_BACK';

export interface StrategyOutput {
  usableFuel: number;
  burnPerLap: number | null;
  projectedBurn: number | null;
  fuelLapsLeft: number | null;
  leaderFinish: number | null;      // elapsed seconds when leader takes the flag
  ourFinishLaps: number | null;     // laps we still need to do to take the flag
  fuelToFinish: number | null;      // litres needed to reach flag
  canFinishOnFuel: boolean | null;
  extraLapRisk: boolean;
  stopsLeft: number;
  plan: StintPlan | null;
  plannedStint: number;
  standzeit: number;
  lastStopStandzeit: number | null;
  call: Call;
  headline: string;
  radio: string;
  reasons: string[];
}

export function leaderFinishTime(elapsed: number, leaderPace: number): number {
  const lapsLeft = Math.ceil((RACE_SECONDS - elapsed) / leaderPace);
  return elapsed + Math.max(lapsLeft, 0) * leaderPace;
}

export interface PlanStint {
  index: number;          // 1 = current stint
  laps: number;           // laps in this stint (current stint: laps still to run incl. those done)
  pitAtLap: number | null; // absolute race lap at which we box (null = final stint, to the flag)
  pitAtClock: number | null; // estimated race clock at the box
  standzeit: number | null;  // minimum stationary time for the stop that ends this stint
}
export interface StintPlan {
  stints: PlanStint[];
  totalLapsToFlag: number;
  capacity: number;        // max laps we can physically run with the remaining stops
  feasible: boolean;
  note: string | null;
}

/** Split the laps remaining to the flag across the remaining mandatory stops. */
export function planStints(i: StrategyInput, burn: number | null, fuelLapsLeft: number | null): StintPlan | null {
  if (!i.ourPace || !i.leaderPace || i.elapsed <= 0) return null;
  const stopsLeft = Math.max(0, i.mandatoryStops - i.pitsDone);
  const loss = i.pitLossGreen ?? 42;
  const lf = leaderFinishTime(i.elapsed, i.leaderPace);

  // Each stop eats Standzeit + pit loss; estimate with a mid-length stint first, then refine once.
  const stopCost = (n: number, laps: number) => stopTime(n, laps, false) + loss;
  let total = Math.ceil((lf - i.elapsed) / i.ourPace);
  for (let pass = 0; pass < 2; pass++) {
    const avg = Math.max(1, Math.round(total / (stopsLeft + 1)));
    let cost = 0;
    for (let k = 0; k < stopsLeft; k++) cost += stopCost(i.pitsDone + k, avg);
    total = Math.max(1, Math.ceil((lf - i.elapsed - cost) / i.ourPace));
  }

  const fullTankLaps = burn ? Math.floor((i.fuelStart - FUEL_BUFFER_L) / burn) : i.maxStintLaps;
  const maxStint = Math.max(1, Math.min(i.maxStintLaps, fullTankLaps));
  const curRoom = Math.max(0, Math.min(i.maxStintLaps - i.stintLaps, fuelLapsLeft ?? i.maxStintLaps));
  const capacity = curRoom + stopsLeft * maxStint;

  // Current stint takes an even share but never more than its remaining room; the rest is even over later stints.
  const stintsAhead = stopsLeft + 1;
  const evenShare = Math.ceil(total / stintsAhead);
  const curLaps = Math.min(curRoom, evenShare);
  let rest = total - curLaps;
  const later: number[] = [];
  for (let k = 0; k < stopsLeft; k++) {
    const n = Math.ceil(rest / (stopsLeft - k));
    later.push(n); rest -= n;
  }

  const stints: PlanStint[] = [];
  let lapAbs = i.lapsCompleted;
  let clock = i.elapsed;
  const cur = Math.max(curLaps, 0);
  const all = [cur, ...later];
  all.forEach((laps, idx) => {
    lapAbs += laps; clock += laps * i.ourPace!;
    const last = idx === all.length - 1;
    const stopN = i.pitsDone + idx;
    // stint length for Standzeit = laps since last stop (current stint includes laps already run)
    const stintLen = idx === 0 ? i.stintLaps + laps : laps;
    let sz: number | null = null;
    if (!last) {
      const remMin = Math.floor((RACE_SECONDS - clock) / 60);
      const isFinalStop = idx === stopsLeft - 1;
      sz = stopTime(stopN, stintLen, isFinalStop, remMin);
      clock += sz + loss;
    }
    stints.push({ index: idx + 1, laps: idx === 0 ? i.stintLaps + laps : laps, pitAtLap: last ? null : lapAbs, pitAtClock: last ? null : clock - (sz ?? 0) - loss, standzeit: sz });
  });

  const feasible = total <= capacity;
  return {
    stints, totalLapsToFlag: total, capacity, feasible,
    note: feasible ? null : `Need ${total} laps but fuel/tyre limits only allow ${capacity} with ${stopsLeft} stop(s) — plan is not achievable; consider an extra stop.`,
  };
}

function stopTime(stopIndex: number, stintLaps: number, finalStop: boolean, remainingMin?: number): number {
  const base = standzeitForLap(stintLaps, stopIndex === 0);
  if (finalStop && remainingMin != null) {
    const c = lastStopStandzeit(remainingMin);
    if (c != null) return Math.max(base, c);
  }
  return base;
}

export function computeStrategy(i: StrategyInput): StrategyOutput {
  const reasons: string[] = [];
  const usableFuel = i.fuelStart - i.fuelBurned - FUEL_BUFFER_L;

  const burnPerLap = i.burnPerLapManual && i.burnPerLapManual > 0
    ? i.burnPerLapManual
    : i.stintLaps > 0 ? i.fuelBurned / i.stintLaps : null;
  const projectedBurn = burnPerLap == null
    ? null
    : Math.max(MIN_BURN_PER_LAP_L, burnPerLap - i.code60Seconds * CODE60_CREDIT_L_PER_S);
  const fuelLapsLeft = projectedBurn ? Math.max(0, Math.floor(usableFuel / projectedBurn)) : null;

  // Finish gatekeeper
  let leaderFinish: number | null = null;
  let ourFinishLaps: number | null = null;
  let fuelToFinish: number | null = null;
  let canFinishOnFuel: boolean | null = null;
  let extraLapRisk = false;

  if (i.leaderPace && i.leaderPace > 0 && i.elapsed > 0) {
    leaderFinish = leaderFinishTime(i.elapsed, i.leaderPace);
    if (i.ourPace && i.ourPace > 0) {
      // First line crossing of ours at/after the leader's flag.
      ourFinishLaps = Math.max(1, Math.ceil((leaderFinish - i.elapsed) / i.ourPace));
      const ourCrossing = i.elapsed + ourFinishLaps * i.ourPace;
      // If a crossing of ours lands before the leader's, the "natural" last lap is one short -> forced extra lap.
      const prevCrossing = ourCrossing - i.ourPace;
      extraLapRisk = prevCrossing >= RACE_SECONDS && prevCrossing < leaderFinish;
      if (extraLapRisk) reasons.push(
        `We would cross the line at ${fmtClock(prevCrossing)} — ${Math.round(leaderFinish - prevCrossing)} s before the leader — forcing an extra ${LAP_KM} km lap.`,
      );
      if (projectedBurn) {
        fuelToFinish = ourFinishLaps * projectedBurn;
        canFinishOnFuel = usableFuel >= fuelToFinish;
      }
    }
  }

  const stopsLeft = Math.max(0, i.mandatoryStops - i.pitsDone);
  const remainingMin = Math.floor((RACE_SECONDS - i.elapsed) / 60);
  const lastStop = i.elapsed > 0 ? lastStopStandzeit(remainingMin) : null;
  const tableTime = standzeitForLap(i.stintLaps + 1, i.pitsDone === 0);
  // Final mandatory stop: also subject to the "last stop" time (C). Assumption: the longer applies — verify in regs.
  const standzeit = stopsLeft === 1 && lastStop != null ? Math.max(tableTime, lastStop) : tableTime;

  // Decision
  let call: Call = 'STAY';
  let headline = 'STAY OUT';

  const fuelCritical = fuelLapsLeft != null && fuelLapsLeft <= 1;
  const plan = stopsLeft > 0 ? planStints(i, burnPerLap, fuelLapsLeft) : null;
  const plannedStint = i.plannedStintLaps ?? (plan ? plan.stints[0].laps : 7);
  if (plan?.note) reasons.push(plan.note);
  const stintDue = stopsLeft > 0 && i.stintLaps + 1 >= plannedStint;
  const stintMax = i.stintLaps + 1 >= i.maxStintLaps;

  if (stopsLeft > 0 && canFinishOnFuel === true) {
    reasons.push(`${stopsLeft} mandatory stop(s) still to make — fuel to the flag does not remove them.`);
  }
  if (canFinishOnFuel === true && stopsLeft === 0 && !stintMax) {
    reasons.push(`Fuel reaches the flag (${fuelToFinish!.toFixed(1)} L needed, ${usableFuel.toFixed(1)} L usable). No more stops.`);
  } else if (fuelCritical) {
    call = 'BOX'; headline = 'BOX THIS LAP';
    reasons.push(`Only ${fuelLapsLeft} lap(s) of usable fuel left above the ${FUEL_BUFFER_L.toFixed(1)} L buffer.`);
  } else if (stintMax) {
    call = 'BOX'; headline = 'BOX THIS LAP';
    reasons.push(`Stint cap of ${i.maxStintLaps} laps reached.`);
  } else if (stintDue) {
    call = 'BOX'; headline = 'BOX THIS LAP';
    reasons.push(`Planned stint length (${plannedStint} laps) reached. Standzeit ${standzeit}s.`);
  } else if (i.code60Active && i.stintLaps + 1 >= Math.max(3, plannedStint - 2)) {
    call = 'BOX'; headline = 'BOX — CODE 60 WINDOW';
    reasons.push('Code 60 active: net pit loss drops toward 10–15 s vs ~42 s green. Tactical stop window.');
  } else {
    reasons.push(`${fuelLapsLeft ?? '—'} laps of fuel in hand; pit planned lap ${plannedStint}.`);
  }

  if (stopsLeft === 0 && canFinishOnFuel === false && call === 'STAY' && fuelLapsLeft != null && ourFinishLaps != null) {
    reasons.push(`Fuel does not reach the flag (${ourFinishLaps} laps needed, ${fuelLapsLeft} available) — a stop is still required.`);
  }

  // With stops still to come, the last stint is refuelled: judge the extra lap against the plan's spare capacity.
  const extraLapUnaffordable = stopsLeft > 0 ? (plan ? plan.capacity < plan.totalLapsToFlag + 1 : false) : canFinishOnFuel === false;
  if (extraLapRisk && extraLapUnaffordable) {
    call = 'HOLD_BACK'; headline = 'HOLD BACK — LET LEADER PASS';
    reasons.push('Tank cannot support an extra lap. Lift at Hohenrain and let the leader through.');
  } else if (extraLapRisk) {
    reasons.push('Fuel covers the extra lap, but holding back at Hohenrain saves ~8.5 min of risk.');
  }

  const radio = buildRadio(call, i, fuelLapsLeft, usableFuel, standzeit);
  return {
    usableFuel, burnPerLap, projectedBurn, fuelLapsLeft, leaderFinish, ourFinishLaps,
    fuelToFinish, canFinishOnFuel, extraLapRisk, stopsLeft, plan, plannedStint, standzeit, lastStopStandzeit: lastStop, call, headline, radio, reasons,
  };
}

function buildRadio(call: Call, i: StrategyInput, fuelLaps: number | null, usable: number, standzeit: number): string {
  const fuel = `${Math.max(usable, 0).toFixed(0)} litres usable, ${fuelLaps ?? '?'} laps`;
  if (call === 'BOX') {
    return `Box, box, box. Box this lap. Stationary time ${standzeit} seconds. ${fuel}.${i.code60Active ? ' Code 60 is active — stop is cheap.' : ''}`;
  }
  if (call === 'HOLD_BACK') {
    return `Hold back at Hohenrain, let the leader through. Do not cross the line ahead of him. ${fuel}.`;
  }
  return `Stay out, stay out. ${fuel}. Push to your window.`;
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function parseClock(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const parts = t.split(':').map(Number);
  if (parts.some(isNaN)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

/** Rolling median of recent distinct lap times, used as a pace estimate. */
export function paceFromHistory(times: number[]): number | null {
  const v = times.filter(t => t > 60 && t < 900).slice(-6).sort((a, b) => a - b);
  if (v.length === 0) return null;
  return v[Math.floor(v.length / 2)];
}
