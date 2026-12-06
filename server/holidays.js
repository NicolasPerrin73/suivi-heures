const fixedHolidays = {
  '01-01': 'Jour de l’an',
  '05-01': 'Fête du Travail',
  '05-08': 'Victoire de 1945',
  '07-14': 'Fête nationale',
  '08-15': 'Assomption',
  '11-01': 'Toussaint',
  '11-11': 'Armistice de 1918',
  '12-25': 'Noël',
};

// Date du dimanche de Pâques dans le calendrier grégorien (Meeus/Jones/Butcher).
function easterSunday(year) {
  const floor = Math.floor;
  const cycle = year % 19;
  const century = floor(year / 100);
  const yearInCentury = year % 100;
  const correction = floor((century + 8) / 25);
  const moon = (19 * cycle + century - floor(century / 4) - floor((century - correction + 1) / 3) + 15) % 30;
  const weekday = (32 + 2 * (century % 4) + 2 * floor(yearInCentury / 4) - moon - yearInCentury % 4) % 7;
  const exception = floor((cycle + 11 * moon + 22 * weekday) / 451);
  const date = moon + weekday - 7 * exception + 114;
  return new Date(Date.UTC(year, floor(date / 31) - 1, date % 31 + 1));
}

export function holidayName(date) {
  const fixed = fixedHolidays[date.slice(5)];
  if (fixed) return fixed;
  const easter = easterSunday(Number(date.slice(0, 4)));
  const offset = (Date.parse(`${date}T00:00:00Z`) - easter.getTime()) / 86400000;
  return { 1: 'Lundi de Pâques', 39: 'Ascension', 50: 'Lundi de Pentecôte' }[offset] ?? null;
}

export const holidayRate = 200;
