import { holidayRate } from './holidays.js';

export const defaultSettings = {
  firstTierMinutes: null,
  sundayRate: holidayRate,
  holidayRate,
  credits: { paid_leave: true, rtt: false, sick_leave: false, unworked_holiday: false, other: false },
};

export function validateCalculationSettings(value) {
  const { firstTierMinutes, sundayRate, holidayRate, credits } = value ?? {};
  if (firstTierMinutes !== null && (!Number.isInteger(firstTierMinutes) || firstTierMinutes < 0 || firstTierMinutes > 7 * 1440)) {
    throw new Error('Vérifie la durée à 125 %.');
  }
  if ([sundayRate, holidayRate].some((rate) => !Number.isInteger(rate) || rate < 100 || rate > 1000)) {
    throw new Error('Renseigne des taux entiers entre 100 % et 1 000 %.');
  }
  const creditKeys = Object.keys(defaultSettings.credits);
  if (!credits || creditKeys.some((key) => typeof credits[key] !== 'boolean')) {
    throw new Error('Vérifie les options de crédit des absences.');
  }
  return { firstTierMinutes, sundayRate, holidayRate, credits: Object.fromEntries(creditKeys.map((key) => [key, credits[key]])) };
}
