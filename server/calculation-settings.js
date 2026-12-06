import { holidayRate } from './holidays.js';
import { validateWeekDays } from './work-schedule.js';

const standardSchedule = Array.from({ length: 7 }, (_, weekday) => weekday < 5
  ? { weekday, type: 'work', start: '08:00', breakStart: '12:00', breakEnd: '12:45', end: '16:15' }
  : { weekday, type: 'rest' });

export const defaultSettings = {
  firstTierMinutes: 8 * 60,
  sundayRate: holidayRate,
  holidayRate,
  credits: { paid_leave: true, rtt: false, sick_leave: false, unworked_holiday: false, other: false },
  schedule: validateWeekDays(standardSchedule),
};

export function validateCalculationSettings(value) {
  const { firstTierMinutes, sundayRate, holidayRate, credits } = value ?? {};
  if (!Number.isInteger(firstTierMinutes) || firstTierMinutes < 0 || firstTierMinutes > 7 * 1440) {
    throw new Error('Vérifie la durée à 125 %.');
  }
  if ([sundayRate, holidayRate].some((rate) => !Number.isInteger(rate) || rate < 100 || rate > 1000)) {
    throw new Error('Renseigne des taux entiers entre 100 % et 1 000 %.');
  }
  const creditKeys = Object.keys(defaultSettings.credits);
  if (!credits || creditKeys.some((key) => typeof credits[key] !== 'boolean')) {
    throw new Error('Vérifie les options de crédit des absences.');
  }
  const schedule = validateWeekDays(value.schedule);
  return { firstTierMinutes, sundayRate, holidayRate, credits: Object.fromEntries(creditKeys.map((key) => [key, credits[key]])), schedule };
}
