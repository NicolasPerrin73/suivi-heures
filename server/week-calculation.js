import { holidayName, holidayRate } from './holidays.js';

export function dateOffset(value, amount) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return date.toISOString().slice(0, 10);
}
function creditedPaidLeaveMinutes(absences) {
  const schedule = defaultWeekDays();
  return absences.reduce((total, absence) => {
    if (absence.type !== 'paid_leave' || holidayName(absence.date)) return total;
    const weekday = (new Date(`${absence.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    const planned = schedule[weekday];
    if (planned.type === 'rest') return total;
    if (absence.durationType === 'full_day') return total + planned.minutes;
    const morning = [timeToMinutes(planned.start), timeToMinutes(planned.breakStart)];
    const afternoon = [timeToMinutes(planned.breakEnd), timeToMinutes(planned.end)];
    if (absence.durationType === 'half_day') {
      const [start, end] = absence.halfDay === 'morning' ? morning : afternoon;
      return total + end - start;
    }
    const start = timeToMinutes(absence.startTime);
    const end = timeToMinutes(absence.endTime);
    const overlap = ([from, to]) => Math.max(0, Math.min(end, to) - Math.max(start, from));
    return total + overlap(morning) + overlap(afternoon);
  }, 0);
}
export function timeToMinutes(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}
export function defaultWeekDays(weekStart) {
  return Array.from({ length: 7 }, (_, weekday) => weekday < 5 && (!weekStart || !holidayName(dateOffset(weekStart, weekday)))
    ? { weekday, type: 'work', start: '08:00', breakStart: '12:00', breakEnd: '12:45', end: '16:15', minutes: 450 }
    : { weekday, type: 'rest', start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 });
}
export function weekHolidays(weekStart) {
  return Array.from({ length: 7 }, (_, index) => {
    const date = dateOffset(weekStart, index);
    return { date, name: holidayName(date) };
  }).filter((holiday) => holiday.name);
}

function workedMinutesByDate(weekStart, days) {
  const result = new Map();
  for (const day of days) {
    if (day.type !== 'work') continue;
    const date = dateOffset(weekStart, day.weekday);
    const nextDate = dateOffset(date, 1);
    const start = timeToMinutes(day.start);
    const afterStart = (clockTime) => {
      const minute = timeToMinutes(clockTime);
      return minute < start ? minute + 1440 : minute;
    };
    const intervals = [[start, afterStart(day.breakStart)], [afterStart(day.breakEnd), afterStart(day.end)]];
    for (const [from, to] of intervals) {
      const beforeMidnight = Math.max(0, Math.min(to, 1440) - from);
      const afterMidnight = Math.max(0, to - Math.max(from, 1440));
      result.set(date, (result.get(date) ?? 0) + beforeMidnight);
      if (afterMidnight > 0) result.set(nextDate, (result.get(nextDate) ?? 0) + afterMidnight);
    }
  }
  return result;
}

export function summarizeWeek(weekStart, days, absences) {
  const workedMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
  const creditedMinutes = creditedPaidLeaveMinutes(absences);
  const totalMinutes = workedMinutes + creditedMinutes;
  const schedule = defaultWeekDays();
  const weeklyThreshold = schedule.reduce((sum, day) => sum + day.minutes, 0);
  const weekEnd = dateOffset(weekStart, 6);
  let premiumMinutes = 0;
  let premiumMinutesWithinSchedule = 0;

  for (const [date, minutes] of workedMinutesByDate(weekStart, days)) {
    const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    if (weekday !== 6 && !holidayName(date)) continue;
    premiumMinutes += minutes;
    // Les heures majorées remplissent au plus l'horaire prévu à cette date.
    // Le surplus garde son taux et ne masque pas un dépassement sur un autre jour.
    if (date <= weekEnd) premiumMinutesWithinSchedule += Math.min(minutes, schedule[weekday].minutes);
  }

  const minutesForThreshold = totalMinutes - premiumMinutes + premiumMinutesWithinSchedule;
  const overtimeMinutes = Math.max(0, minutesForThreshold - weeklyThreshold);
  return {
    workedMinutes,
    creditedMinutes,
    totalMinutes,
    overtimeMinutes,
    premiumMinutes,
    premiumRate: holidayRate,
    totalOvertimeAndPremium: overtimeMinutes + premiumMinutes,
  };
}

