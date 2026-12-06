import assert from 'node:assert/strict';
import test from 'node:test';
import { holidayName } from './holidays.js';
import { defaultSettings, validateCalculationSettings } from './calculation-settings.js';
import { defaultWeekDays, summarizeWeek } from './week-calculation.js';
import { timeToMinutes } from './work-schedule.js';

const holidayWeek = '2026-11-09';
const ordinaryWeek = '2026-11-16';

function work(weekday, start, breakStart, breakEnd, end) {
  const first = timeToMinutes(start);
  const later = (value) => (timeToMinutes(value) - first + 1440) % 1440;
  return { weekday, type: 'work', start, breakStart, breakEnd, end, minutes: later(end) - later(breakEnd) + later(breakStart) };
}

function withWork(weekStart, ...entries) {
  const days = defaultWeekDays(weekStart);
  for (const entry of entries) days[entry.weekday] = entry;
  return days;
}

function totals(weekStart, days, absences = []) {
  const result = summarizeWeek(weekStart, days, absences);
  return [result.workedMinutes, result.creditedMinutes, result.premiumMinutes, result.overtimeMinutes, result.totalOvertimeAndPremium];
}

const november11 = work(2, '07:41', '12:41', '13:41', '16:42');
const longerFriday = work(4, '08:00', '12:00', '12:45', '17:15');

for (const [label, week, days, expected] of [
  ['semaine sans pointage validé', ordinaryWeek, [], [0, 0, 0, 0, 0]],
  ['horaire normal', ordinaryWeek, defaultWeekDays(ordinaryWeek), [2250, 0, 0, 0, 0]],
  ['heure de plus le vendredi ordinaire', ordinaryWeek, withWork(ordinaryWeek, longerFriday), [2310, 0, 0, 60, 60]],
  ['férié chômé sans crédit', holidayWeek, defaultWeekDays(holidayWeek), [1800, 0, 0, 0, 0]],
  ['férié travaillé sans autre dépassement', holidayWeek, withWork(holidayWeek, november11), [2281, 0, 481, 0, 481]],
  ['férié travaillé et heure de plus le vendredi', holidayWeek, withWork(holidayWeek, november11, longerFriday), [2341, 0, 481, 60, 541]],
  ['férié travaillé moins que prévu', holidayWeek, withWork(holidayWeek, work(2, '08:00', '10:00', '10:30', '12:30'), longerFriday), [2100, 0, 240, 0, 240]],
  ['samedi au taux hebdomadaire', ordinaryWeek, withWork(ordinaryWeek, work(5, '08:00', '10:00', '10:15', '11:15')), [2430, 0, 0, 180, 180]],
  ['dimanche majoré et dépassement distinct', ordinaryWeek, withWork(ordinaryWeek, longerFriday, work(6, '08:00', '10:00', '10:15', '11:15')), [2490, 0, 180, 60, 240]],
  ['dimanche férié compté une seule fois', '2026-10-26', withWork('2026-10-26', work(6, '08:00', '10:00', '10:15', '11:15')), [2430, 0, 180, 0, 180]],
  ['nuit vers un férié, pause à cheval sur minuit', holidayWeek, [work(1, '22:00', '23:30', '00:30', '02:00')], [180, 0, 90, 0, 90]],
  ['deux pointages touchent le même jour férié', holidayWeek, withWork(holidayWeek, work(1, '22:00', '23:30', '00:30', '02:00'), november11), [2011, 0, 571, 0, 571]],
  ['le plafond du férié s’applique une fois par date', holidayWeek, withWork(holidayWeek, work(1, '22:00', '23:30', '00:30', '02:00'), november11, work(3, '08:00', '12:00', '12:45', '23:15')), [2431, 0, 571, 60, 631]],
  ['nuit de dimanche vers lundi férié suivant', '2026-03-30', withWork('2026-03-30', work(6, '22:00', '23:30', '00:30', '02:00')), [2430, 0, 180, 0, 180]],
]) {
  test(label, () => assert.deepEqual(totals(week, days), expected));
}

test('CP complets : le crédit remplit le seuil sans ajouter de travail pointé', () => {
  const days = defaultWeekDays(ordinaryWeek).filter((day) => day.weekday < 3);
  const absences = ['2026-11-19', '2026-11-20'].map((date) => ({ date, type: 'paid_leave', durationType: 'full_day' }));
  assert.deepEqual(totals(ordinaryWeek, days, absences), [1350, 900, 0, 0, 0]);
});

for (const [duration, extra, expected] of [
  ['half_day', { halfDay: 'morning' }, 240],
  ['half_day', { halfDay: 'afternoon' }, 210],
  ['hourly', { startTime: '11:30', endTime: '13:00' }, 45],
  ['hourly', { startTime: '12:00', endTime: '12:45' }, 0],
]) {
  test(`CP partiel ${duration} ${Object.values(extra).join('–')}`, () => {
    const absence = { date: ordinaryWeek, type: 'paid_leave', durationType: duration, ...extra };
    assert.equal(summarizeWeek(ordinaryWeek, [], [absence]).creditedMinutes, expected);
  });
}

test('autres absences, CP fériés et CP le week-end : aucun crédit par défaut', () => {
  const absences = ['rtt', 'sick_leave', 'work_accident', 'family_leave', 'training', 'other']
    .map((type, index) => ({ type, date: `2026-11-${String(9 + index).padStart(2, '0')}`, durationType: 'full_day' }));
  absences.push(...['2026-11-11', '2026-11-15'].map((date) => ({ date, type: 'paid_leave', durationType: 'full_day' })));
  assert.equal(summarizeWeek(holidayWeek, [], absences).creditedMinutes, 0);
});

test('calendrier : jours fixes, fêtes mobiles, passage d’année', () => {
  for (const date of ['2026-01-01', '2026-04-06', '2026-05-14', '2026-05-25', '2026-11-11', '2026-12-25', '2027-01-01', '2027-03-29']) {
    assert.ok(holidayName(date), date);
  }
  assert.equal(holidayName('2026-11-12'), null);
});

test('réglages : seuil à 125 %, solde à 150 % et taux férié', () => {
  const settings = { ...defaultSettings, firstTierMinutes: 45, holidayRate: 180 };
  const days = withWork(holidayWeek, november11, longerFriday);
  const result = summarizeWeek(holidayWeek, days, [], settings);
  assert.deepEqual(result.rateBreakdown, [
    { rate: 125, minutes: 45 }, { rate: 150, minutes: 15 }, { rate: 180, minutes: 481 },
  ]);
  assert.equal(result.totalOvertimeAndPremium, 541);
  assert.equal(result.unallocatedMinutes, 0);
});

test('un dimanche férié garde le plus élevé des deux taux personnels', () => {
  const week = '2026-10-26';
  const days = withWork(week, work(6, '08:00', '10:00', '10:15', '11:15'));
  const result = summarizeWeek(week, days, [], { ...defaultSettings, sundayRate: 175, holidayRate: 160 });
  assert.deepEqual(result.rateBreakdown, [{ rate: 175, minutes: 180 }]);
});

test('les bascules créditent uniquement les motifs choisis et le férié chômé', () => {
  const settings = { ...defaultSettings, credits: { ...defaultSettings.credits, paid_leave: false, rtt: true, unworked_holiday: true, other: true } };
  const absences = [
    { date: '2026-11-09', type: 'paid_leave', durationType: 'full_day' },
    { date: '2026-11-10', type: 'rtt', durationType: 'full_day' },
    { date: '2026-11-12', type: 'training', durationType: 'half_day', halfDay: 'afternoon' },
  ];
  assert.equal(summarizeWeek(holidayWeek, defaultWeekDays(holidayWeek), absences, settings).creditedMinutes, 1110);
  assert.equal(summarizeWeek(holidayWeek, withWork(holidayWeek, november11), absences, settings).creditedMinutes, 660);
});

test('validation des réglages et rejet des valeurs manquantes ou invalides', () => {
  assert.deepEqual(validateCalculationSettings(defaultSettings), defaultSettings);
  assert.throws(() => validateCalculationSettings({ ...defaultSettings, firstTierMinutes: -1 }));
  assert.throws(() => validateCalculationSettings({ ...defaultSettings, holidayRate: 99 }));
  assert.throws(() => validateCalculationSettings({ ...defaultSettings, credits: { paid_leave: true } }));
});

test('par défaut, la première minute après huit heures passe à 150 %', () => {
  const days = withWork(ordinaryWeek, work(5, '08:00', '12:00', '12:45', '16:46'));
  const result = summarizeWeek(ordinaryWeek, days, []);
  assert.deepEqual(result.rateBreakdown, [{ rate: 125, minutes: 480 }, { rate: 150, minutes: 1 }]);
});

test('le planning personnel règle le préremplissage et le crédit de CP', () => {
  const schedule = defaultWeekDays();
  schedule[0] = work(0, '09:00', '13:00', '14:00', '17:00');
  schedule[4] = { weekday: 4, type: 'rest' };
  schedule[5] = work(5, '08:00', '10:00', '10:15', '11:15');
  const settings = validateCalculationSettings({ ...defaultSettings, schedule });
  const prefill = defaultWeekDays(ordinaryWeek, settings);
  assert.equal(prefill[0].start, '09:00');
  assert.equal(prefill[4].type, 'rest');
  assert.equal(prefill[5].minutes, 180);
  assert.equal(defaultWeekDays('2026-07-13', settings)[1].type, 'rest');
  const absences = [
    { date: ordinaryWeek, type: 'paid_leave', durationType: 'half_day', halfDay: 'morning' },
    { date: '2026-11-21', type: 'paid_leave', durationType: 'full_day' },
  ];
  assert.equal(summarizeWeek(ordinaryWeek, [], absences, settings).creditedMinutes, 360);
  assert.equal(summarizeWeek(ordinaryWeek, prefill, [], settings).overtimeMinutes, 0);
});

test('une pause incohérente dans les horaires habituels est refusée', () => {
  const schedule = defaultWeekDays();
  schedule[0].breakEnd = schedule[0].breakStart;
  assert.throws(() => validateCalculationSettings({ ...defaultSettings, schedule }), /pause/);
});
