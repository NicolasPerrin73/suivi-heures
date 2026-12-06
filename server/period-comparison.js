import { dateOffset, summarizeWeek } from './week-calculation.js';
import { defaultSettings } from './calculation-settings.js';

export function mondayOfDate(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dateOffset(date, -((weekday + 6) % 7));
}

function addRate(rates, rate, minutes) {
  rates.set(rate, (rates.get(rate) ?? 0) + minutes);
}

function sortedRates(rates) {
  return [...rates].sort(([a], [b]) => a - b).map(([rate, minutes]) => ({ rate, minutes }));
}

export function summarizePeriod(from, to, weeks) {
  const firstMonday = mondayOfDate(from);
  const lastMonday = mondayOfDate(to);
  const expectedWeeks = (Date.parse(lastMonday) - Date.parse(firstMonday)) / (7 * 86400000) + 1;
  const rates = new Map([[125, 0], [150, 0], [200, 0]]);
  const weeklyBreakdown = [];
  let validatedWeeks = 0;
  let unallocatedMinutes = 0;
  for (const { weekStart, days, absences, settings = defaultSettings } of weeks) {
    if (weekStart > lastMonday || dateOffset(weekStart, 7) < from || days.length !== 7) continue;
    const fullAbsenceDates = new Set(absences.filter((absence) => absence.durationType === 'full_day').map((absence) => absence.date));
    if (days.some((day) => day.type === 'work' && fullAbsenceDates.has(dateOffset(weekStart, day.weekday)))) continue;
    if (weekStart >= firstMonday) validatedWeeks += 1;
    const summary = summarizeWeek(weekStart, days, absences, settings);
    const retainedRates = new Map();
    let retainedMinutes = 0;
    let retainedUnallocated = 0;
    for (const { date, rate, minutes } of summary.rateBreakdownByDate) {
      if (date < from || date > to) continue;
      retainedMinutes += minutes;
      if (rate === null) {
        unallocatedMinutes += minutes;
        retainedUnallocated += minutes;
      } else {
        addRate(rates, rate, minutes);
        addRate(retainedRates, rate, minutes);
      }
    }
    if (weekStart < firstMonday && retainedMinutes === 0) continue;
    weeklyBreakdown.push({
      weekStart,
      workedMinutes: summary.workedMinutes,
      creditedMinutes: summary.creditedMinutes,
      countedMinutes: summary.totalMinutes,
      totalMinutes: summary.totalOvertimeAndPremium,
      rateBreakdown: summary.rateBreakdown,
      unallocatedMinutes: summary.unallocatedMinutes,
      retained: { totalMinutes: retainedMinutes, rateBreakdown: sortedRates(retainedRates), unallocatedMinutes: retainedUnallocated },
    });
  }
  const rateBreakdown = sortedRates(rates);
  return {
    from, to, validatedWeeks, missingWeeks: expectedWeeks - validatedWeeks,
    rateBreakdown, unallocatedMinutes,
    totalMinutes: rateBreakdown.reduce((sum, entry) => sum + entry.minutes, unallocatedMinutes),
    firstMonday, weekCount: expectedWeeks, weeklyBreakdown,
  };
}
