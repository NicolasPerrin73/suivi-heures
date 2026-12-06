import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizePeriod } from './period-comparison.js';
import { defaultSettings } from './calculation-settings.js';
import { defaultWeekDays, summarizeWeek } from './week-calculation.js';
import { validateWeekDays } from './work-schedule.js';

function work(weekday, start, breakStart, breakEnd, end) {
  return { weekday, type: 'work', start, breakStart, breakEnd, end };
}

function week(weekStart, entries, settings = defaultSettings, absences = []) {
  const days = defaultWeekDays(weekStart, settings);
  for (const entry of entries) days[entry.weekday] = entry;
  return { weekStart, days: validateWeekDays(days), absences, settings };
}

const holidayWeek = week('2026-11-09', [
  work(2, '07:41', '12:41', '13:41', '16:42'),
  work(4, '08:00', '12:00', '12:45', '17:15'),
]);

test('semaine entière : le relevé et le planificateur donnent le même total', () => {
  const summary = summarizeWeek(holidayWeek.weekStart, holidayWeek.days, []);
  const report = summarizePeriod('2026-11-09', '2026-11-15', [holidayWeek]);
  assert.equal(report.totalMinutes, summary.totalOvertimeAndPremium);
  assert.deepEqual(report.rateBreakdown, [
    { rate: 125, minutes: 60 }, { rate: 150, minutes: 0 }, { rate: 200, minutes: 481 },
  ]);
});

test('dates inclusives au milieu de la semaine : le férié et le vendredi restent distincts', () => {
  const partial = summarizePeriod('2026-11-11', '2026-11-12', [holidayWeek]);
  assert.equal(partial.totalMinutes, 481);
  assert.equal(partial.firstMonday, '2026-11-09');
  assert.equal(partial.weekCount, 1);
  assert.equal(partial.weeklyBreakdown[0].countedMinutes, 2341);
  assert.equal(partial.weeklyBreakdown[0].totalMinutes, 541);
  assert.deepEqual(partial.weeklyBreakdown[0].rateBreakdown, [{ rate: 125, minutes: 60 }, { rate: 200, minutes: 481 }]);
  assert.deepEqual(partial.weeklyBreakdown[0].retained, { rateBreakdown: [{ rate: 200, minutes: 481 }], totalMinutes: 481, unallocatedMinutes: 0 });
  const friday = summarizePeriod('2026-11-13', '2026-11-13', [holidayWeek]);
  assert.deepEqual(friday.rateBreakdown, [
    { rate: 125, minutes: 60 }, { rate: 150, minutes: 0 }, { rate: 200, minutes: 0 },
  ]);
});

test('semaines successives : application du réglage en vigueur et repérage de la semaine manquante', () => {
  const saturday = work(5, '08:00', '10:00', '10:15', '11:15');
  const old = week('2026-11-16', [saturday]);
  const changed = week('2026-11-30', [saturday], { ...defaultSettings, firstTierMinutes: 45 });
  const report = summarizePeriod('2026-11-21', '2026-12-05', [old, changed]);
  assert.equal(report.validatedWeeks, 2);
  assert.equal(report.missingWeeks, 1);
  assert.equal(report.weekCount, 3);
  assert.deepEqual(report.weeklyBreakdown.map(({ weekStart }) => weekStart), ['2026-11-16', '2026-11-30']);
  assert.deepEqual(report.rateBreakdown.slice(0, 2), [{ rate: 125, minutes: 225 }, { rate: 150, minutes: 135 }]);
});

test('une semaine en conflit avec une absence complète est exclue', () => {
  const weekWithConflict = { ...holidayWeek, absences: [{ date: '2026-11-13', type: 'rtt', durationType: 'full_day' }] };
  const report = summarizePeriod('2026-11-13', '2026-11-13', [weekWithConflict]);
  assert.equal(report.totalMinutes, 0);
  assert.equal(report.validatedWeeks, 0);
  assert.equal(report.missingWeeks, 1);
});

test('les heures du dimanche soir qui tombent le lundi férié suivent le lundi civil', () => {
  const previousWeek = week('2026-03-30', [work(6, '22:00', '23:30', '00:30', '02:00')]);
  const report = summarizePeriod('2026-04-06', '2026-04-06', [previousWeek]);
  assert.equal(report.totalMinutes, 90);
  assert.equal(report.missingWeeks, 1);
  assert.equal(report.rateBreakdown.find(({ rate }) => rate === 200).minutes, 90);
  assert.equal(report.weeklyBreakdown[0].weekStart, '2026-03-30');
  assert.equal(report.weeklyBreakdown[0].retained.totalMinutes, 90);
});
