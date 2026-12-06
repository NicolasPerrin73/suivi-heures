export function timeToMinutes(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function validateWeekDays(value) {
  if (!Array.isArray(value) || value.length !== 7) throw new Error('La semaine doit contenir les sept journées.');
  const seen = new Set();
  const days = value.map((day) => {
    const weekday = Number(day?.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || seen.has(weekday)) throw new Error('Une journée de la semaine est invalide.');
    seen.add(weekday);
    if (day?.type === 'rest') return { weekday, type: 'rest', start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 };
    if (day?.type !== 'work') throw new Error('Choisis travail ou repos pour chaque journée.');
    const start = timeToMinutes(day.start);
    const breakStartValue = timeToMinutes(day.breakStart);
    const breakEndValue = timeToMinutes(day.breakEnd);
    const endValue = timeToMinutes(day.end);
    if ([start, breakStartValue, breakEndValue, endValue].some((time) => time === null)) throw new Error('Renseigne les quatre horaires avec des heures valides.');
    const end = endValue < start ? endValue + 1440 : endValue;
    const breakStart = breakStartValue < start ? breakStartValue + 1440 : breakStartValue;
    const breakEnd = breakEndValue < breakStart ? breakEndValue + 1440 : breakEndValue;
    if (end <= start || breakStart <= start || breakEnd <= breakStart || breakEnd >= end) {
      throw new Error('Vérifie l’ordre des horaires et de la pause. La pause doit se situer pendant le travail.');
    }
    const minutes = end - start - (breakEnd - breakStart);
    if (minutes <= 0 || minutes > 1440) throw new Error('La durée travaillée de la journée est invalide.');
    return { weekday, type: 'work', start: day.start, breakStart: day.breakStart, breakEnd: day.breakEnd, end: day.end, minutes };
  });
  if (seen.size !== 7) throw new Error('La semaine doit contenir les sept journées.');
  return days.sort((left, right) => left.weekday - right.weekday);
}
