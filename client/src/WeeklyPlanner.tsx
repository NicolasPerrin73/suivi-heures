import { FormEvent, lazy, Suspense, useEffect, useState } from 'react';
import { PersonalSettings, type SettingsResponse } from './PersonalSettings';
import type { ComparisonResponse } from './PeriodComparison';

const PeriodComparison = lazy(() => import('./PeriodComparison').then(({ PeriodComparison }) => ({ default: PeriodComparison })));

type User = { id: number; firstName: string; lastName: string; email: string };
type Day = {
  weekday: number;
  type: 'work' | 'rest';
  start: string | null;
  breakStart: string | null;
  breakEnd: string | null;
  end: string | null;
  minutes: number;
};
type Week = {
  weekStart: string;
  validated: boolean;
  validatedAt?: string | null;
  workedMinutes: number;
  creditedMinutes: number;
  totalMinutes: number;
  overtimeMinutes: number;
  totalOvertimeAndPremium: number;
  holidays: { date: string; name: string }[];
  holidayRate: number;
  sundayRate: number;
  unallocatedMinutes: number;
  rateBreakdown: { rate: number; minutes: number }[];
  days: Day[];
  absences: Absence[];
};

type AbsenceType = 'paid_leave' | 'rtt' | 'sick_leave' | 'work_accident' | 'family_leave' | 'training' | 'other';
type EditorMode = 'work' | 'rest' | 'absence';
type Absence = {
  date: string;
  type: AbsenceType;
  durationType: 'full_day' | 'half_day' | 'hourly';
  halfDay: 'morning' | 'afternoon' | null;
  startTime: string | null;
  endTime: string | null;
  comment: string;
};
type AbsenceDraft = Omit<Absence, 'date'> & { startDate: string; endDate: string };
type MonthEntry = { day: Day; validated: boolean };

const absenceLabels: Record<AbsenceType, string> = {
  paid_leave: 'Congé payé (CP)', rtt: 'RTT', sick_leave: 'Arrêt maladie', work_accident: 'Accident du travail',
  family_leave: 'Congé familial', training: 'Formation', other: 'Autre absence',
};
const absenceShortLabels: Record<AbsenceType, string> = {
  paid_leave: 'CP', rtt: 'RTT', sick_leave: 'Maladie', work_accident: 'Accident', family_leave: 'Congé familial', training: 'Formation', other: 'Autre',
};

const weekdayNames = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'PUT',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Une erreur est survenue. Réessaie.');
  return data as T;
}
const requestSettings = (path: string, body?: unknown) => request<SettingsResponse>(path, body);
async function requestComparison(path: string, body?: unknown): Promise<ComparisonResponse> {
  if (body === undefined) return request<ComparisonResponse>(path);
  return mutate<ComparisonResponse>(path, 'POST', body);
}

async function mutate<T>(path: string, method: 'POST' | 'DELETE', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Une erreur est survenue. Réessaie.');
  return data as T;
}

function localDateValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateFromValue(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function mondayOf(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = monday.getDay();
  monday.setDate(monday.getDate() - (weekday === 0 ? 6 : weekday - 1));
  return monday;
}

function previousWeekStart() {
  const date = mondayOf(new Date());
  date.setDate(date.getDate() - 7);
  return localDateValue(date);
}

function weekNumber(value: string) {
  const date = dateFromValue(value);
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return { number: Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7), year: utc.getUTCFullYear() };
}

function shiftWeek(value: string, amount: number) {
  const date = dateFromValue(value);
  date.setDate(date.getDate() + amount * 7);
  return localDateValue(date);
}

function shiftDate(value: string, amount: number) {
  const date = dateFromValue(value);
  date.setDate(date.getDate() + amount);
  return localDateValue(date);
}

function monthCalendarDates(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = mondayOf(first);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const end = mondayOf(last);
  end.setDate(end.getDate() + 6);
  const dates: string[] = [];
  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) dates.push(localDateValue(cursor));
  return dates;
}

function monthName(value: Date) {
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(value);
}

function dayName(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(dateFromValue(value));
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(dateFromValue(value)).replace('.', '');
}

function defaultAbsenceDraft(date: string): AbsenceDraft {
  return { startDate: date, endDate: date, type: 'paid_leave', durationType: 'full_day', halfDay: null, startTime: '08:00', endTime: '12:00', comment: '' };
}

function formatDayDate(value: string, weekday: number) {
  const date = dateFromValue(value);
  date.setDate(date.getDate() + weekday);
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date).replace('.', '');
}

function formatWeekRange(value: string) {
  const start = dateFromValue(value);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const startLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(start).replace('.', '');
  const endLabel = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(end).replace('.', '');
  return `${startLabel} – ${endLabel}`;
}

function formatDuration(minutes: number) {
  const safeMinutes = Math.max(0, Math.round(minutes));
  return `${Math.floor(safeMinutes / 60)} h ${String(safeMinutes % 60).padStart(2, '0')}`;
}

function dayDuration(day: Pick<Day, 'type' | 'start' | 'breakStart' | 'breakEnd' | 'end'>) {
  if (day.type !== 'work' || !day.start || !day.breakStart || !day.breakEnd || !day.end) return 0;
  const minutes = (value: string) => {
    const [hours, mins] = value.split(':').map(Number);
    return hours * 60 + mins;
  };
  const start = minutes(day.start);
  let end = minutes(day.end);
  if (end < start) end += 1440;
  let breakStart = minutes(day.breakStart);
  if (breakStart < start) breakStart += 1440;
  let breakEnd = minutes(day.breakEnd);
  if (breakEnd < breakStart) breakEnd += 1440;
  return Math.max(0, end - start - (breakEnd - breakStart));
}

function defaultDays(): Day[] {
  return Array.from({ length: 7 }, (_, weekday) => weekday < 5
    ? { weekday, type: 'work', start: '08:00', breakStart: '12:00', breakEnd: '12:45', end: '16:15', minutes: 450 }
    : { weekday, type: 'rest', start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 });
}

export function WeeklyPlanner({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [weekStart, setWeekStart] = useState(previousWeekStart);
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [page, setPage] = useState<'planning' | 'settings' | 'comparison'>('planning');
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [monthCursor, setMonthCursor] = useState(() => {
    const date = dateFromValue(previousWeekStart());
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const [days, setDays] = useState<Day[]>(defaultDays);
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [monthHolidays, setMonthHolidays] = useState<(Week['holidays'][number] & { rate: number })[]>([]);
  const [monthAbsences, setMonthAbsences] = useState<Absence[]>([]);
  const [calendarRevision, setCalendarRevision] = useState(0);
  const [weekTotals, setWeekTotals] = useState<Week | null>(null);
  const [monthEntries, setMonthEntries] = useState<Record<string, MonthEntry>>({});
  const [monthLoading, setMonthLoading] = useState(false);
  const [validated, setValidated] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selectedDay, setSelectedDay] = useState<Day | null>(null);
  const [dayDraft, setDayDraft] = useState<Day | null>(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [editorMode, setEditorMode] = useState<EditorMode>('work');
  const [absenceDraft, setAbsenceDraft] = useState<AbsenceDraft | null>(null);
  const [absenceSaving, setAbsenceSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setMessage('');
    void request<Week>(`/api/weeks?weekStart=${weekStart}`)
      .then((week) => {
        if (!active) return;
        setDays(week.days);
        setAbsences(week.absences);
        setWeekTotals(week);
        setValidated(week.validated);
        setDirty(false);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'La semaine n’a pas pu être chargée.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [weekStart, settingsRevision]);

  useEffect(() => {
    if (viewMode !== 'month') return undefined;
    let active = true;
    setMonthLoading(true);
    const dates = monthCalendarDates(monthCursor);
    if (!dates.length) return undefined;
    const mondays = [...new Set(dates.map((date) => localDateValue(mondayOf(dateFromValue(date)))))];
    void Promise.all(mondays.map((start) => request<Week>(`/api/weeks?weekStart=${start}`)))
      .then((weeks) => {
        if (!active) return;
        const entries: Record<string, MonthEntry> = {};
        weeks.forEach((week) => week.days.forEach((day) => {
          const date = shiftDate(week.weekStart, day.weekday);
          entries[date] = { day, validated: week.validated };
        }));
        setMonthEntries(entries);
        setMonthAbsences(weeks.flatMap((week) => week.absences));
        setMonthHolidays(weeks.flatMap((week) => week.holidays.map((holiday) => ({
          ...holiday,
          rate: dateFromValue(holiday.date).getDay() === 0 ? Math.max(week.holidayRate, week.sundayRate) : week.holidayRate,
        }))));
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Le calendrier n’a pas pu être chargé.');
      })
      .finally(() => { if (active) setMonthLoading(false); });
    return () => { active = false; };
  }, [viewMode, monthCursor, calendarRevision]);

  useEffect(() => {
    if (!selectedDay) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') closeEditor(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedDay]);

  function navigate(amount: number) {
    if (dirty && !window.confirm('Tes modifications ne sont pas enregistrées. Changer de semaine les abandonnera. Continuer ?')) return;
    setSelectedDay(null);
    setWeekStart((current) => shiftWeek(current, amount));
  }

  function openEditor(day: Day, date = shiftDate(weekStart, day.weekday), absenceOverride?: Absence) {
    setError('');
    setMessage('');
    setSelectedDay(day);
    setDayDraft({ ...day });
    setSelectedDate(date);
    const existingAbsence = absenceOverride || absences.find((item) => item.date === date);
    setEditorMode(existingAbsence ? 'absence' : day.type);
    setAbsenceDraft(existingAbsence ? {
      startDate: date, endDate: date, type: existingAbsence.type, durationType: existingAbsence.durationType,
      halfDay: existingAbsence.halfDay, startTime: existingAbsence.startTime || '08:00', endTime: existingAbsence.endTime || '12:00', comment: existingAbsence.comment,
    } : defaultAbsenceDraft(date));
  }

  function closeEditor() {
    setSelectedDay(null);
    setDayDraft(null);
    setSelectedDate('');
    setAbsenceDraft(null);
  }

  function updateDraft(key: keyof Day, value: string) {
    setDayDraft((current) => current ? { ...current, [key]: value } : current);
  }

  async function applyDay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dayDraft || !absenceDraft || absenceSaving) return;
    if (editorMode === 'absence') {
      setAbsenceSaving(true);
      setError('');
      try {
        const result = await mutate<{ absences: Absence[] }>('/api/absences', 'POST', absenceDraft);
        const savedByDate = new Map(result.absences.map((absence) => [absence.date, absence]));
        const affected = result.absences.filter((absence) => absence.date >= weekStart && absence.date <= shiftDate(weekStart, 6));
        setAbsences((current) => [...current.filter((item) => !savedByDate.has(item.date)), ...affected]);
        setCalendarRevision((revision) => revision + 1);
        setDays((current) => current.map((day) => {
          const date = shiftDate(weekStart, day.weekday);
          const saved = savedByDate.get(date);
          if (!saved) return day;
          if (saved.durationType === 'full_day' || (date === selectedDate && dayDraft.type === 'rest')) {
            return { ...day, type: 'rest', start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 };
          }
          return date === selectedDate ? { ...dayDraft, minutes: dayDuration(dayDraft) } : day;
        }));
        if (affected.length > 0) {
          setValidated(false);
          setDirty(true);
        }
        setMessage('Absence enregistrée.');
        closeEditor();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'L’absence n’a pas pu être enregistrée. Réessaie.');
      } finally { setAbsenceSaving(false); }
      return;
    }
    const existingAbsence = absences.find((item) => item.date === selectedDate);
    if (existingAbsence) {
      try {
        await mutate<{ deleted: boolean }>(`/api/absences/${selectedDate}`, 'DELETE');
        setAbsences((current) => current.filter((item) => item.date !== selectedDate));
        setCalendarRevision((revision) => revision + 1);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'L’absence n’a pas pu être retirée. Réessaie.');
        return;
      }
    }
    const nextDay = editorMode === 'rest'
      ? { ...dayDraft, start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 }
      : { ...dayDraft, type: 'work' as const, minutes: dayDuration(dayDraft) };
    setDays((current) => current.map((day) => day.weekday === nextDay.weekday ? nextDay : day));
    setValidated(false);
    setDirty(true);
    closeEditor();
  }

  async function saveWeek() {
    if (loading || saving || !days.length) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await request<Week>(`/api/weeks/${weekStart}`, { days });
      setDays(saved.days);
      setAbsences(saved.absences);
      setWeekTotals(saved);
      setCalendarRevision((revision) => revision + 1);
      setValidated(saved.validated);
      setDirty(false);
      setMessage('Semaine validée et enregistrée. Elle est maintenant comptabilisée.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La semaine n’a pas pu être enregistrée. Réessaie.');
    } finally { setSaving(false); }
  }

  const totalsCounted = validated && !dirty && !loading;
  const { workedMinutes, creditedMinutes, totalMinutes, unallocatedMinutes, rateBreakdown, totalOvertimeAndPremium } = weekTotals ?? {
    workedMinutes: 0, creditedMinutes: 0, totalMinutes: 0, unallocatedMinutes: 0, rateBreakdown: [], totalOvertimeAndPremium: 0,
  };
  const label = weekNumber(weekStart);
  const formattedDays = days.map((day) => ({ day, date: formatDayDate(weekStart, day.weekday) }));
  const calendarDates = monthCalendarDates(monthCursor);
  const monthLabel = monthName(monthCursor);
  const absenceByDate = new Map(absences.map((absence) => [absence.date, absence]));

  const weekHolidayByDate = new Map(weekTotals?.holidays.map(({ date, name }) => [date, name]));
  const monthHolidayByDate = new Map(monthHolidays.map((holiday) => [holiday.date, holiday]));
  const monthAbsenceByDate = new Map(monthAbsences.map((absence) => [absence.date, absence]));
  const calendarHoliday = viewMode === 'month' ? monthHolidayByDate.get(selectedDate) : undefined;
  const selectedHoliday = calendarHoliday?.name ?? weekHolidayByDate.get(selectedDate);
  const selectedHolidayRate = calendarHoliday?.rate ?? Math.max(weekTotals?.holidayRate ?? 200,
    selectedDate && dateFromValue(selectedDate).getDay() === 0 ? weekTotals?.sundayRate ?? 200 : 100);

  async function openCalendarDate(date: string) {
    const start = localDateValue(mondayOf(dateFromValue(date)));
    if (loading || saving) return;
    if (start !== weekStart && dirty && !window.confirm('Les modifications de pointage non enregistrées seront perdues. Changer de semaine ?')) return;
    try {
      const week = start === weekStart ? { days, validated, absences } : await request<Week>(`/api/weeks?weekStart=${start}`);
      const dayIndex = (dateFromValue(date).getDay() + 6) % 7;
      const day = week.days.find((item) => item.weekday === dayIndex);
      if (!day) throw new Error('Cette journée n’a pas pu être chargée.');
      if (start !== weekStart) {
        setWeekStart(start);
        setDays(week.days);
        setValidated(week.validated);
        setDirty(false);
      }
      setAbsences(week.absences);
      openEditor(day, date, week.absences?.find((absence) => absence.date === date));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Cette journée n’a pas pu être ouverte.');
    }
  }

  return (
    <main className="weekly-page">
      <header className="weekly-topbar">
        <div className="weekly-brand"><span className="weekly-brand-mark" aria-hidden="true">◷</span><span>Suivi heures</span></div>
        <nav className="weekly-nav" aria-label="Navigation principale">
          <button type="button" className={page === 'planning' ? 'weekly-nav-current' : ''} aria-current={page === 'planning' ? 'page' : undefined} onClick={() => setPage('planning')}>Planning</button>
          <button type="button" className={page === 'comparison' ? 'weekly-nav-current' : ''} aria-current={page === 'comparison' ? 'page' : undefined} onClick={() => setPage('comparison')}>Relevé d’heures</button>
          <button type="button" className={page === 'settings' ? 'weekly-nav-current' : ''} aria-current={page === 'settings' ? 'page' : undefined} onClick={() => setPage('settings')}>Réglages</button>
        </nav>
        <div className="weekly-user"><span>{user.firstName} {user.lastName}</span><button className="text-button" type="button" onClick={onSignOut}>Se déconnecter</button></div>
      </header>

      {page === 'comparison' && <div className="weekly-main">
        <Suspense fallback={<p role="status">Chargement du relevé…</p>}>
          <PeriodComparison request={requestComparison} />
        </Suspense>
      </div>}
      {page === 'settings' && <div className="weekly-main"><PersonalSettings request={requestSettings} onSave={() => {
        if (!dirty) setSettingsRevision((revision) => revision + 1);
        setCalendarRevision((revision) => revision + 1);
      }} /></div>}
      <div className="weekly-main" hidden={page !== 'planning'}>
        <div className="weekly-heading-row">
          <div>
            <p className="weekly-kicker">Planning personnel</p>
            <h1>{viewMode === 'week' ? 'Ma semaine' : 'Mon planning'}</h1>
            <p className="weekly-subtitle">{viewMode === 'week' ? 'Tes horaires restent privés et modifiables jusqu’à leur validation.' : 'Vue du mois · clique sur une journée pour consulter ou modifier sa saisie.'}</p>
          </div>
          <div className="planning-toolbar">
            <div className="planning-view-toggle" role="group" aria-label="Vue du planning">
              <button type="button" aria-pressed={viewMode === 'week'} onClick={() => setViewMode('week')}>Semaine</button>
              <button type="button" aria-pressed={viewMode === 'month'} onClick={() => setViewMode('month')}>Mois</button>
            </div>
            {viewMode === 'week' ? <div className="week-navigation" aria-label="Changer de semaine">
              <button type="button" aria-label="Semaine précédente" onClick={() => navigate(-1)}>‹</button>
              <span>Semaine {label.number} · {label.year}<small>{formatWeekRange(weekStart)}</small></span>
              <button type="button" aria-label="Semaine suivante" onClick={() => navigate(1)}>›</button>
            </div> : <div className="week-navigation month-navigation" aria-label="Choisir le mois">
              <button type="button" aria-label="Mois précédent" onClick={() => setMonthCursor((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))}>‹</button>
              <span>{monthLabel}</span>
              <button type="button" aria-label="Mois suivant" onClick={() => setMonthCursor((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))}>›</button>
            </div>}
          </div>
        </div>

        {viewMode === 'week' && <section className={`week-summary ${totalsCounted ? 'is-validated' : ''}`} aria-label="Compteurs de la semaine" aria-live="polite">
          <div className="week-summary-item"><span className="week-summary-label">Heures comptabilisées</span><strong>{totalsCounted ? formatDuration(totalMinutes) : '—'}</strong>{totalsCounted && creditedMinutes > 0 && <small className="week-summary-breakdown">{formatDuration(workedMinutes)} travaillées + {formatDuration(creditedMinutes)} créditées</small>}</div>
          <div className="week-summary-divider" aria-hidden="true" />
          <div className="week-summary-item">
            <span className="week-summary-label">Total des heures supplémentaires et majorées</span>
            <strong>{totalsCounted ? formatDuration(totalOvertimeAndPremium) : 'À valider'}</strong>
            {totalsCounted && rateBreakdown.map(({ rate, minutes }) => <small className="week-summary-breakdown" key={rate}>{formatDuration(minutes)} à {rate} %</small>)}
            {totalsCounted && unallocatedMinutes > 0 && <small className="week-summary-breakdown">{formatDuration(unallocatedMinutes)} à répartir entre 125 % et 150 %</small>}
          </div>
          <p className="week-summary-note">{totalsCounted ? 'Semaine validée · heures ajoutées aux compteurs' : 'Préremplissage et modifications non comptabilisés avant validation'}</p>
        </section>}

        {viewMode === 'week' && <div className="week-section-head">
          <div><h2>Pointages de la semaine</h2><p>Clique sur une journée pour modifier ses horaires.</p></div>
          <span className="week-contract">Contrat : 37 h 30</span>
        </div>}

        {viewMode === 'week' && (loading ? <div className="week-state" role="status">Chargement de la semaine…</div> : (
          <section className="week-grid" aria-label="Journées de la semaine">
            {formattedDays.map(({ day, date }) => {
              const isPrefill = !validated && !dirty && day.type === 'work' && day.start === '08:00' && day.end === '16:15';
              const lines = day.type === 'work' && day.start && day.breakStart && day.breakEnd && day.end;
              const absence = absenceByDate.get(shiftDate(weekStart, day.weekday));
              const holiday = weekHolidayByDate.get(shiftDate(weekStart, day.weekday));
              const fullDayAbsence = absence?.durationType === 'full_day';
              return (
                <button key={day.weekday} type="button" className={`week-day ${day.type === 'rest' ? 'is-rest' : ''}`} onClick={() => openEditor(day)} aria-label={`Modifier ${weekdayNames[day.weekday]} ${date}`}>
                  <span className="week-day-heading"><span>{weekdayNames[day.weekday].slice(0, 3)}.</span><time>{date}</time></span>
                  <span className="week-day-status">{fullDayAbsence ? 'Absence complète' : day.type === 'rest' ? (holiday ? 'Férié non travaillé' : 'Repos habituel') : isPrefill ? 'Prérempli' : validated && !dirty ? 'Validée' : 'À valider'}</span>
                  {holiday && <span className="week-day-absence">{holiday}</span>}
                  {absence && <span className="week-day-absence" data-absence={absence.type}>{absenceLabels[absence.type]} · {absence.durationType === 'full_day' ? 'journée' : absence.durationType === 'half_day' ? (absence.halfDay === 'morning' ? 'matin' : 'après-midi') : `${absence.startTime}–${absence.endTime}`}</span>}
                  {lines ? <><span className="week-day-time">{day.start} – {day.breakStart}</span><span className="week-day-time">{day.breakEnd} – {day.end}</span><span className="week-day-total">{formatDuration(day.minutes)}</span></>
                    : <><span className="week-day-time">Aucune plage travaillée</span>{!fullDayAbsence && !holiday && <span className="week-day-time week-day-secondary">Le repos ne compte pas comme temps travaillé</span>}<span className="week-day-total">{fullDayAbsence ? 'Modifier l’absence' : 'Ajouter des heures'}</span></>}
                </button>
              );
            })}
          </section>
        ))}

        {viewMode === 'month' && (monthLoading ? <div className="week-state" role="status">Chargement du calendrier…</div> : <>
          <section className="month-calendar" aria-label={`Calendrier mensuel ${monthLabel}`}>
            <div className="month-calendar-head" aria-hidden="true"><span>Semaine</span><span>Lun.</span><span>Mar.</span><span>Mer.</span><span>Jeu.</span><span>Ven.</span><span>Sam.</span><span>Dim.</span></div>
            {Array.from({ length: Math.ceil(calendarDates.length / 7) }, (_, row) => {
              const weekDates = calendarDates.slice(row * 7, row * 7 + 7);
              const weekLabel = weekNumber(weekDates[0]);
              return <div className="month-calendar-week" key={weekDates[0]}>
                <span className="month-week-number">Sem. {weekLabel.number}</span>
                {weekDates.map((date) => {
                  const isSelectedWeek = date >= weekStart && date <= shiftDate(weekStart, 6);
                  const draftDay = isSelectedWeek && dirty ? days.find((day) => shiftDate(weekStart, day.weekday) === date) : undefined;
                  const entry = draftDay ? { day: draftDay, validated: false } : monthEntries[date];
                  const absence = isSelectedWeek ? absenceByDate.get(date) : monthAbsenceByDate.get(date);
                  const holiday = monthHolidayByDate.get(date)?.name;
                  const isOutside = dateFromValue(date).getMonth() !== monthCursor.getMonth();
                  const isWeekend = [0, 6].includes(dateFromValue(date).getDay());
                  const showHours = entry?.validated && entry.day.type === 'work';
                  return <button key={date} type="button" data-absence={absence?.type} className={`month-calendar-day ${isOutside ? 'is-outside' : ''} ${isWeekend ? 'is-weekend' : ''} ${absence || holiday ? 'has-absence' : ''} ${!entry?.validated && entry?.day.type === 'work' ? 'is-draft' : ''}`} onClick={() => void openCalendarDate(date)} aria-label={`${dayName(date)} ${dateLabel(date)}${holiday ? `, ${holiday}` : ''}${absence ? `, ${absenceLabels[absence.type]}` : ''}${showHours ? `, ${formatDuration(entry.day.minutes)}` : ''}`}>
                    <span className="month-day-number">{dateFromValue(date).getDate()}</span>
                    {showHours && <span className="month-day-hours">{formatDuration(entry.day.minutes)}</span>}
                    {!entry?.validated && entry?.day.type === 'work' && <span className={draftDay ? "month-day-draft-hours" : "month-day-status"}>{draftDay ? `${formatDuration(draftDay.minutes)} · brouillon` : "Prérempli"}</span>}
                    {holiday && <span className="month-day-absence" title={holiday}>{holiday}</span>}
                    {!showHours && !absence && !holiday && entry?.day.type === 'rest' && <span className="month-day-status">Repos</span>}
                    {absence && <span className="month-day-absence" data-absence={absence.type} title={absenceLabels[absence.type]}>{absenceShortLabels[absence.type]}{absence.durationType === 'half_day' ? ' · ½' : absence.durationType === 'hourly' ? ' · h' : ''}</span>}
                  </button>;
                })}
              </div>;
            })}
          </section>
          <div className="month-legend"><span><i className="legend-work" />Pointage validé</span><span><i className="legend-draft" />Prérempli ou brouillon</span><span><i className="legend-absence" />Jour férié</span></div>
          <div className="month-legend month-absence-legend" aria-label="Motifs d’absence">{Object.entries(absenceLabels).map(([type, label]) => <span key={type} data-absence={type}><i />{label}</span>)}</div>
        </>)}

        {viewMode === 'week' && <div className="week-legend"><span><i className="legend-work" />Temps travaillé</span><span><i className="legend-break" />Pause non comptée</span></div>}

        {(viewMode === 'week' || dirty) && <footer className="week-footer">
          <p>{dirty ? 'Modifications en attente : valide la semaine pour les enregistrer et les comptabiliser.' : totalsCounted ? 'Cette semaine est enregistrée; une nouvelle validation remplacera les horaires enregistrés.' : 'Le préremplissage reste hors compteur tant que la semaine n’est pas validée.'}</p>
          <button type="button" className="week-save-button" disabled={loading || saving || !days.length} onClick={saveWeek}>{saving ? 'Enregistrement…' : totalsCounted ? 'Enregistrer les modifications' : 'Valider et enregistrer la semaine'}</button>
        </footer>}
        {error && <p className="week-notice week-notice-error" role="alert">{error}</p>}
        {message && <p className="week-notice" role="status">{message}</p>}
      </div>

      <footer className="weekly-page-foot">Version 0.5.0 · Relevé d’heures</footer>

      {selectedDay && dayDraft && (
        <div className="week-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditor(); }}>
          <section className="week-dialog" role="dialog" aria-modal="true" aria-labelledby="week-dialog-title">
            <div className="week-dialog-heading"><div><p className="weekly-kicker">Pointage du jour</p><h2 id="week-dialog-title">{dayName(selectedDate)} {dateLabel(selectedDate)}</h2></div><button type="button" className="week-close-button" onClick={closeEditor} aria-label="Fermer" disabled={absenceSaving}>×</button></div>
            <p className="week-dialog-subtitle">{editorMode === 'absence' ? 'Renseigne le motif et la durée de ton absence.' : 'Renseigne ta plage de travail et ton unique pause.'}</p>
            {selectedHoliday && <p className="absence-work-note">{selectedHoliday} · taux du jour {selectedHolidayRate} %.</p>}
            <form onSubmit={applyDay}>
              <label className="week-toggle-label" htmlFor="day-type">Type de journée</label>
              <select id="day-type" className="week-select" value={editorMode} onChange={(event) => {
                const nextMode = event.target.value as EditorMode;
                setEditorMode(nextMode);
                if (nextMode === 'work' || nextMode === 'rest') updateDraft('type', nextMode);
              }}>
                <option value="work">Travail</option><option value="absence">Absence</option><option value="rest">Repos</option>
              </select>
              {editorMode === 'absence' && absenceDraft && <div className="absence-editor-fields">
                <div className="absence-date-fields">
                  <label className="week-time-field"><span>Du</span><input type="date" required value={absenceDraft.startDate} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, startDate: event.target.value } : current)} /></label>
                  <label className="week-time-field"><span>Au</span><input type="date" required value={absenceDraft.endDate} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, endDate: event.target.value } : current)} /></label>
                </div>
                <label className="week-time-field"><span>Motif de l’absence</span><select className="week-select" value={absenceDraft.type} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, type: event.target.value as AbsenceType } : current)}>
                  {Object.entries(absenceLabels).map(([value, labelText]) => <option key={value} value={value}>{labelText}</option>)}
                </select></label>
                <label className="week-time-field"><span>Durée de l’absence</span><select className="week-select" value={absenceDraft.durationType} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, durationType: event.target.value as AbsenceDraft['durationType'], halfDay: event.target.value === 'half_day' ? current.halfDay || 'morning' : current.halfDay } : current)}>
                  <option value="full_day">Journée complète</option><option value="half_day">Demi-journée</option><option value="hourly">Plage horaire</option>
                </select></label>
                {absenceDraft.durationType === 'half_day' && <label className="week-time-field"><span>Demi-journée</span><select className="week-select" value={absenceDraft.halfDay || 'morning'} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, halfDay: event.target.value as 'morning' | 'afternoon' } : current)}><option value="morning">Matin</option><option value="afternoon">Après-midi</option></select></label>}
                {absenceDraft.durationType === 'hourly' && <div className="absence-date-fields">
                  <label className="week-time-field"><span>Début de l’absence</span><input type="time" required value={absenceDraft.startTime || ''} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, startTime: event.target.value } : current)} /></label>
                  <label className="week-time-field"><span>Fin de l’absence</span><input type="time" required value={absenceDraft.endTime || ''} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, endTime: event.target.value } : current)} /></label>
                </div>}
                {absenceDraft.durationType !== 'full_day' && <>
                  <p className="absence-work-note">Si tu as travaillé une partie de cette journée, renseigne aussi les horaires réellement effectués.</p>
                  <label className="absence-work-toggle"><input type="checkbox" checked={dayDraft.type === 'work'} onChange={(event) => updateDraft('type', event.target.checked ? 'work' : 'rest')} />J’ai également travaillé ce jour</label>
                  {dayDraft.type === 'work' && <div className="week-time-fields absence-work-times">
                    <label className="week-time-field"><span>Début</span><input type="time" required value={dayDraft.start || ''} onChange={(event) => updateDraft('start', event.target.value)} /></label>
                    <label className="week-time-field"><span>Début de pause</span><input type="time" required value={dayDraft.breakStart || ''} onChange={(event) => updateDraft('breakStart', event.target.value)} /></label>
                    <label className="week-time-field"><span>Fin de pause</span><input type="time" required value={dayDraft.breakEnd || ''} onChange={(event) => updateDraft('breakEnd', event.target.value)} /></label>
                    <label className="week-time-field"><span>Fin</span><input type="time" required value={dayDraft.end || ''} onChange={(event) => updateDraft('end', event.target.value)} /></label>
                  </div>}
                </>}
                <label className="week-time-field"><span>Commentaire (facultatif)</span><textarea className="absence-comment" maxLength={500} value={absenceDraft.comment} onChange={(event) => setAbsenceDraft((current) => current ? { ...current, comment: event.target.value } : current)} placeholder="Ajouter une précision" /></label>
              </div>}
              {editorMode === 'work' && dayDraft.type === 'work' && <div className="week-time-fields">
                <label className="week-time-field"><span>Début</span><input type="time" required value={dayDraft.start || ''} onChange={(event) => updateDraft('start', event.target.value)} /></label>
                <label className="week-time-field"><span>Début de pause</span><input type="time" required value={dayDraft.breakStart || ''} onChange={(event) => updateDraft('breakStart', event.target.value)} /></label>
                <label className="week-time-field"><span>Fin de pause</span><input type="time" required value={dayDraft.breakEnd || ''} onChange={(event) => updateDraft('breakEnd', event.target.value)} /></label>
                <label className="week-time-field"><span>Fin</span><input type="time" required value={dayDraft.end || ''} onChange={(event) => updateDraft('end', event.target.value)} /></label>
              </div>}
              {editorMode === 'rest' && <p className="absence-work-note">Cette journée est enregistrée comme repos sans heures travaillées.</p>}
              {editorMode !== 'absence' && <div className="week-day-preview"><span>Durée travaillée</span><strong>{formatDuration(editorMode === 'work' && dayDraft.type === 'work' ? dayDuration(dayDraft) : 0)}</strong></div>}
              {error && <p className="week-notice week-notice-error" role="alert">{error}</p>}
              <div className="week-dialog-actions"><button type="button" className="week-cancel-button" onClick={closeEditor} disabled={absenceSaving}>Annuler</button><button type="submit" className="week-save-button" disabled={absenceSaving}>{absenceSaving ? 'Enregistrement…' : editorMode === 'absence' ? 'Enregistrer l’absence' : 'Appliquer à la journée'}</button></div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
