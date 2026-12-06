import { holidayName } from './holidays.js';
import { defaultSettings } from './calculation-settings.js';
import { timeToMinutes } from './work-schedule.js';

const weeklyThreshold = 37 * 60 + 30;

export function dateOffset(value, amount) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return date.toISOString().slice(0, 10);
}
function creditedAbsenceMinutes(absences, { credits, schedule }) {
  return absences.reduce((total, absence) => {
    const key = Object.hasOwn(credits, absence.type) ? absence.type : 'other';
    if (!credits[key] || holidayName(absence.date)) return total;
    const weekday = (new Date(`${absence.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const planned = schedule[weekday];
    if (planned.type === 'rest') return total;
    if (absence.durationType === 'full_day') return total + planned.minutes;
    let start;
    let end;
    if (absence.durationType === 'half_day') {
      start = absence.halfDay === 'morning' ? 0 : 12 * 60;
      end = absence.halfDay === 'morning' ? 12 * 60 : 2880;
    } else {
      start = timeToMinutes(absence.startTime);
      end = timeToMinutes(absence.endTime);
    }
    const overlap = ([from, to]) => Math.max(0, Math.min(end, to) - Math.max(start, from));
    return total + workIntervals(planned).reduce((minutes, interval) => minutes + overlap(interval), 0);
  }, 0);
}
export function defaultWeekDays(weekStart, { schedule } = defaultSettings) {
  return schedule.map((day) => weekStart && holidayName(dateOffset(weekStart, day.weekday))
    ? { weekday: day.weekday, type: 'rest', start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 }
    : { ...day });
}
export function weekHolidays(weekStart) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = dateOffset(weekStart, index);
    return { date, name: holidayName(date) };
  }).filter((holiday) => holiday.name);
}

function workIntervals(day) {
  const start = timeToMinutes(day.start);
  const afterStart = (clockTime) => {
    const minute = timeToMinutes(clockTime);
    return minute < start ? minute + 1440 : minute;
  };
  return [[start, afterStart(day.breakStart)], [afterStart(day.breakEnd), afterStart(day.end)]];
}

function workedMinutesByDate(weekStart, days) {
  const result = new Map();
  for (const day of days) {
    if (day.type !== 'work') continue;
    const date = dateOffset(weekStart, day.weekday);
    const nextDate = dateOffset(date, 1);
    for (const [from, to] of workIntervals(day)) {
      const beforeMidnight = Math.max(0, Math.min(to, 1440) - from);
      const afterMidnight = Math.max(0, to - Math.max(from, 1440));
      result.set(date, (result.get(date) ?? 0) + beforeMidnight);
      if (afterMidnight > 0) result.set(nextDate, (result.get(nextDate) ?? 0) + afterMidnight);
    }
  }
  return result;
}

export function summarizeWeek(weekStart, days, absences, settings = defaultSettings) {
  const workedByDate = workedMinutesByDate(weekStart, days);
  const workedMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const { schedule } = settings;
  const plannedByDate = workedMinutesByDate(weekStart, schedule);
  const holidayCredits = settings.credits.unworked_holiday && days.length
    ? weekHolidays(weekStart).reduce((sum, { date }) => {
      return sum + ((workedByDate.get(date) ?? 0) === 0 ? plannedByDate.get(date) ?? 0 : 0);
    }, 0)
    : 0;
  const creditedMinutes = creditedAbsenceMinutes(absences, settings) + holidayCredits;
  const totalMinutes = workedMinutes + creditedMinutes;
  const weekEnd = dateOffset(weekStart, 6);
  let premiumMinutes = 0;
  let premiumMinutesWithinSchedule = 0;
  const minutesByRate = new Map();
  const rateBreakdownByDate = [];
  const ordinaryDays = [];
  const addRate = (date, rate, minutes) => {
    if (minutes <= 0) return;
    rateBreakdownByDate.push({ date, rate, minutes });
    if (rate !== null) minutesByRate.set(rate, (minutesByRate.get(rate) ?? 0) + minutes);
  };

  for (const [date, minutes] of [...workedByDate].sort(([a], [b]) => a.localeCompare(b))) {
    const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const rate = Math.max(weekday === 6 ? settings.sundayRate : 100, holidayName(date) ? settings.holidayRate : 100);
    if (rate === 100) {
      ordinaryDays.push({ date, minutes });
      continue;
    }
    premiumMinutes += minutes;
    addRate(date, rate, minutes);
    // Les heures majorées remplissent au plus l'horaire prévu à cette date.
    // Le surplus garde son taux et ne masque pas un dépassement sur un autre jour.
    if (date <= weekEnd) premiumMinutesWithinSchedule += Math.min(minutes, plannedByDate.get(date) ?? 0);
  }

  const minutesForThreshold = totalMinutes - premiumMinutes + premiumMinutesWithinSchedule;
  const ordinaryMinutes = workedMinutes - premiumMinutes;
  const overtimeMinutes = Math.min(ordinaryMinutes, Math.max(0, minutesForThreshold - weeklyThreshold));
  const unallocatedMinutes = settings.firstTierMinutes === null ? overtimeMinutes : 0;
  // Le dépassement ordinaire est affecté aux dernières minutes ordinaires travaillées.
  let ordinaryBeforeOvertime = ordinaryMinutes - overtimeMinutes;
  let firstTierRemaining = settings.firstTierMinutes;
  for (const { date, minutes } of ordinaryDays) {
    const regular = Math.min(ordinaryBeforeOvertime, minutes);
    ordinaryBeforeOvertime -= regular;
    const overtime = minutes - regular;
    if (firstTierRemaining === null) {
      addRate(date, null, overtime);
    } else {
      const firstTier = Math.min(overtime, firstTierRemaining);
      firstTierRemaining -= firstTier;
      addRate(date, 125, firstTier);
      addRate(date, 150, overtime - firstTier);
    }
  }
  return {
    workedMinutes,
    creditedMinutes,
    totalMinutes,
    overtimeMinutes,
    premiumMinutes,
    holidayRate: settings.holidayRate,
    sundayRate: settings.sundayRate,
    unallocatedMinutes,
    rateBreakdown: [...minutesByRate].map(([rate, minutes]) => ({ rate, minutes })).sort((a, b) => a.rate - b.rate),
    rateBreakdownByDate,
    totalOvertimeAndPremium: overtimeMinutes + premiumMinutes,
  };
}

