import { FormEvent, useEffect, useState } from 'react';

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
  totalMinutes: number;
  overtimeMinutes: number;
  days: Day[];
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
  const [days, setDays] = useState<Day[]>(defaultDays);
  const [validated, setValidated] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selectedDay, setSelectedDay] = useState<Day | null>(null);
  const [dayDraft, setDayDraft] = useState<Day | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setMessage('');
    void request<Week>(`/api/weeks?weekStart=${weekStart}`)
      .then((week) => {
        if (!active) return;
        setDays(week.days);
        setValidated(week.validated);
        setDirty(false);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'La semaine n’a pas pu être chargée.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [weekStart]);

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

  function openEditor(day: Day) {
    setError('');
    setMessage('');
    setSelectedDay(day);
    setDayDraft({ ...day });
  }

  function closeEditor() {
    setSelectedDay(null);
    setDayDraft(null);
  }

  function updateDraft(key: keyof Day, value: string) {
    setDayDraft((current) => current ? { ...current, [key]: value } : current);
  }

  function applyDay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dayDraft) return;
    const nextDay = dayDraft.type === 'rest'
      ? { ...dayDraft, start: null, breakStart: null, breakEnd: null, end: null, minutes: 0 }
      : { ...dayDraft, minutes: dayDuration(dayDraft) };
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
      setValidated(saved.validated);
      setDirty(false);
      setMessage('Semaine validée et enregistrée. Elle est maintenant comptabilisée.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La semaine n’a pas pu être enregistrée. Réessaie.');
    } finally { setSaving(false); }
  }

  const totalsCounted = validated && !dirty;
  const totalMinutes = totalsCounted ? days.reduce((sum, day) => sum + day.minutes, 0) : 0;
  const overtimeMinutes = Math.max(0, totalMinutes - (37 * 60 + 30));
  const label = weekNumber(weekStart);
  const formattedDays = days.map((day) => ({ day, date: formatDayDate(weekStart, day.weekday) }));

  return (
    <main className="weekly-page">
      <header className="weekly-topbar">
        <div className="weekly-brand"><span className="weekly-brand-mark" aria-hidden="true">◷</span><span>Suivi heures</span></div>
        <nav className="weekly-nav" aria-label="Navigation principale"><span className="weekly-nav-current" aria-current="page">Semaine</span></nav>
        <div className="weekly-user"><span>{user.firstName} {user.lastName}</span><button className="text-button" type="button" onClick={onSignOut}>Se déconnecter</button></div>
      </header>

      <div className="weekly-main">
        <div className="weekly-heading-row">
          <div>
            <p className="weekly-kicker">Planning personnel</p>
            <h1>Ma semaine</h1>
            <p className="weekly-subtitle">Tes horaires restent privés et modifiables jusqu’à leur validation.</p>
          </div>
          <div className="week-navigation" aria-label="Changer de semaine">
            <button type="button" aria-label="Semaine précédente" onClick={() => navigate(-1)}>‹</button>
            <span>Semaine {label.number} · {label.year}<small>{formatWeekRange(weekStart)}</small></span>
            <button type="button" aria-label="Semaine suivante" onClick={() => navigate(1)}>›</button>
          </div>
        </div>

        <section className={`week-summary ${totalsCounted ? 'is-validated' : ''}`} aria-label="Compteurs de la semaine" aria-live="polite">
          <div className="week-summary-item"><span className="week-summary-label">Heures comptabilisées</span><strong>{totalsCounted ? formatDuration(totalMinutes) : '—'}</strong></div>
          <div className="week-summary-divider" aria-hidden="true" />
          <div className="week-summary-item"><span className="week-summary-label">Au-dessus de 37 h 30</span><strong>{totalsCounted ? formatDuration(overtimeMinutes) : 'À valider'}</strong></div>
          <p className="week-summary-note">{totalsCounted ? 'Semaine validée · heures ajoutées aux compteurs' : 'Préremplissage et modifications non comptabilisés avant validation'}</p>
        </section>

        <div className="week-section-head">
          <div><h2>Pointages de la semaine</h2><p>Clique sur une journée pour modifier ses horaires.</p></div>
          <span className="week-contract">Contrat : 37 h 30</span>
        </div>

        {loading ? <div className="week-state" role="status">Chargement de la semaine…</div> : (
          <section className="week-grid" aria-label="Journées de la semaine">
            {formattedDays.map(({ day, date }) => {
              const isPrefill = !validated && !dirty && day.type === 'work' && day.start === '08:00' && day.end === '16:15';
              const lines = day.type === 'work' && day.start && day.breakStart && day.breakEnd && day.end;
              return (
                <button key={day.weekday} type="button" className={`week-day ${day.type === 'rest' ? 'is-rest' : ''}`} onClick={() => openEditor(day)} aria-label={`Modifier ${weekdayNames[day.weekday]} ${date}`}>
                  <span className="week-day-heading"><span>{weekdayNames[day.weekday].slice(0, 3)}.</span><time>{date}</time></span>
                  <span className="week-day-status">{day.type === 'rest' ? 'Repos habituel' : isPrefill ? 'Prérempli' : validated && !dirty ? 'Validée' : 'À valider'}</span>
                  {lines ? <><span className="week-day-time">{day.start} – {day.breakStart}</span><span className="week-day-time">{day.breakEnd} – {day.end}</span><span className="week-day-total">{formatDuration(day.minutes)}</span></>
                    : <><span className="week-day-time">Aucune plage travaillée</span><span className="week-day-time week-day-secondary">Le repos ne compte pas comme temps travaillé</span><span className="week-day-total">Ajouter des heures</span></>}
                </button>
              );
            })}
          </section>
        )}

        <div className="week-legend"><span><i className="legend-work" />Temps travaillé</span><span><i className="legend-break" />Pause non comptée</span></div>

        <footer className="week-footer">
          <p>{dirty ? 'Modifications en attente : valide la semaine pour les enregistrer et les comptabiliser.' : totalsCounted ? 'Cette semaine est enregistrée; une nouvelle validation remplacera les horaires enregistrés.' : 'Le préremplissage reste hors compteur tant que la semaine n’est pas validée.'}</p>
          <button type="button" className="week-save-button" disabled={loading || saving || !days.length} onClick={saveWeek}>{saving ? 'Enregistrement…' : totalsCounted ? 'Enregistrer les modifications' : 'Valider et enregistrer la semaine'}</button>
        </footer>
        {error && <p className="week-notice week-notice-error" role="alert">{error}</p>}
        {message && <p className="week-notice" role="status">{message}</p>}
      </div>

      <footer className="weekly-page-foot">Version 0.2.0 · Saisie hebdomadaire</footer>

      {selectedDay && dayDraft && (
        <div className="week-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeEditor(); }}>
          <section className="week-dialog" role="dialog" aria-modal="true" aria-labelledby="week-dialog-title">
            <div className="week-dialog-heading"><div><p className="weekly-kicker">Pointage du jour</p><h2 id="week-dialog-title">{weekdayNames[selectedDay.weekday]} {formatDayDate(weekStart, selectedDay.weekday)}</h2></div><button type="button" className="week-close-button" onClick={closeEditor} aria-label="Fermer">×</button></div>
            <p className="week-dialog-subtitle">Renseigne ta plage de travail et ton unique pause.</p>
            <form onSubmit={applyDay}>
              <label className="week-toggle-label" htmlFor="day-type">Type de journée</label>
              <select id="day-type" className="week-select" value={dayDraft.type} onChange={(event) => updateDraft('type', event.target.value as Day['type'])}>
                <option value="work">Travail</option><option value="rest">Repos</option>
              </select>
              {dayDraft.type === 'work' && <div className="week-time-fields">
                <label className="week-time-field"><span>Début</span><input type="time" required value={dayDraft.start || ''} onChange={(event) => updateDraft('start', event.target.value)} /></label>
                <label className="week-time-field"><span>Début de pause</span><input type="time" required value={dayDraft.breakStart || ''} onChange={(event) => updateDraft('breakStart', event.target.value)} /></label>
                <label className="week-time-field"><span>Fin de pause</span><input type="time" required value={dayDraft.breakEnd || ''} onChange={(event) => updateDraft('breakEnd', event.target.value)} /></label>
                <label className="week-time-field"><span>Fin</span><input type="time" required value={dayDraft.end || ''} onChange={(event) => updateDraft('end', event.target.value)} /></label>
              </div>}
              <div className="week-day-preview"><span>Durée travaillée</span><strong>{formatDuration(dayDraft.type === 'work' ? dayDuration(dayDraft) : 0)}</strong></div>
              <div className="week-dialog-actions"><button type="button" className="week-cancel-button" onClick={closeEditor}>Annuler</button><button type="submit" className="week-save-button">Appliquer à la journée</button></div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
