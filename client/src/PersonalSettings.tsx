import { FormEvent, useEffect, useState } from 'react';

const timeFields = [
  ['start', 'Début'], ['breakStart', 'Début de pause'], ['breakEnd', 'Fin de pause'], ['end', 'Fin'],
] as const;
type TimeKey = typeof timeFields[number][0];
type ScheduleDay = Record<TimeKey, string | null> & { weekday: number; type: 'work' | 'rest' };
const weekdays = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

type Settings = {
  firstTierMinutes: number;
  holidayRate: number;
  sundayRate: number;
  credits: Record<'paid_leave' | 'rtt' | 'sick_leave' | 'unworked_holiday' | 'other', boolean>;
  schedule: ScheduleDay[];
};

export type SettingsResponse = { effectiveFrom: string; earliestDate: string; settings: Settings };

const creditOptions: { key: keyof Settings['credits']; label: string; hint: string }[] = [
  { key: 'paid_leave', label: 'Congés payés (CP)', hint: 'Crédit des heures prévues par défaut' },
  { key: 'rtt', label: 'RTT', hint: 'Non crédité par défaut' },
  { key: 'sick_leave', label: 'Arrêt maladie', hint: 'Non crédité par défaut' },
  { key: 'unworked_holiday', label: 'Jour férié non travaillé', hint: 'Non crédité par défaut' },
  { key: 'other', label: 'Autres absences', hint: 'Accident, congé familial, formation et autres motifs' },
];

export function PersonalSettings({ request, onSave }: {
  request: (path: string, body?: unknown) => Promise<SettingsResponse>;
  onSave: () => void;
}) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [firstTier, setFirstTier] = useState('');
  const [holidayRate, setHolidayRate] = useState('');
  const [sundayRate, setSundayRate] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(0);

  function show(result: SettingsResponse) {
    setData(result);
    setFirstTier(String(Math.round(result.settings.firstTierMinutes / 60 * 100) / 100));
    setHolidayRate(String(result.settings.holidayRate));
    setSundayRate(String(result.settings.sundayRate));
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void request('/api/settings').then((result) => {
      if (active) show(result);
    }).catch((reason) => {
      if (active) setError(reason.message);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request, retry]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await request('/api/settings', {
        effectiveFrom: data.effectiveFrom,
        settings: {
          firstTierMinutes: Math.round(Number(firstTier) * 60),
          holidayRate: Number(holidayRate),
          sundayRate: Number(sundayRate),
          credits: data.settings.credits,
          schedule: data.settings.schedule,
        },
      });
      show(saved);
      setMessage('Réglages enregistrés à la date d’effet choisie.');
      onSave();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Les réglages n’ont pas pu être enregistrés.');
    } finally { setSaving(false); }
  }

  function updateSchedule(weekday: number, patch: Partial<ScheduleDay>) {
    setData((current) => {
      if (!current) return current;
      const schedule = current.settings.schedule.map((day) => day.weekday === weekday ? { ...day, ...patch } : day);
      return { ...current, settings: { ...current.settings, schedule } };
    });
  }

  return <section className="settings-page" aria-labelledby="settings-title">
    <header className="weekly-heading-row"><div><h1 id="settings-title">Mes réglages</h1><p className="weekly-subtitle">Ces paramètres s’appliquent à ton profil personnel.</p></div></header>
    {loading && <p role="status">Chargement des réglages…</p>}
    {error && <p className="week-notice week-notice-error" role="alert">{error}</p>}
    {!data && !loading && <button type="button" className="week-save-button" onClick={() => setRetry(retry + 1)}>Réessayer</button>}
    {data && <form className="settings-form" onSubmit={save}>
      <section className="settings-panel" aria-labelledby="settings-schedule">
        <h2 id="settings-schedule">Mon organisation habituelle</h2>
        <p>Ces horaires servent au préremplissage et au crédit des absences. Le seuil de comparaison reste à 37 h 30.</p>
        <div className="settings-schedule">
          {data.settings.schedule.map((day) => <fieldset className="settings-schedule-day" key={day.weekday}>
            <legend>{weekdays[day.weekday]}</legend>
            <label className="settings-schedule-switch">
              <span>Travail prévu</span>
              <span className="settings-toggle">
                <input type="checkbox" role="switch" checked={day.type === 'work'} aria-label={`Travail prévu le ${weekdays[day.weekday].toLowerCase()}`} onChange={(event) => {
                  updateSchedule(day.weekday, event.target.checked
                    ? { type: 'work', start: day.start ?? '08:00', breakStart: day.breakStart ?? '12:00', breakEnd: day.breakEnd ?? '12:45', end: day.end ?? '16:15' }
                    : { type: 'rest' });
                }} />
                <span aria-hidden="true">{day.type === 'work' ? 'Oui' : 'Non'}</span>
              </span>
            </label>
            {day.type === 'work' && <div className="settings-time-grid">
              {timeFields.map(([key, label]) => <label key={key} className="week-time-field">
                <span>{label}</span>
                <input type="time" required value={day[key] ?? ''} onChange={(event) => updateSchedule(day.weekday, { [key]: event.target.value })} />
              </label>)}
            </div>}
          </fieldset>)}
        </div>
      </section>
      <section className="settings-panel" aria-labelledby="settings-rates">
        <h2 id="settings-rates">Mes règles de calcul</h2>
        <p>Les heures supplémentaires au-delà de 37 h 30 sont réparties entre 125 % et 150 %.</p>
        <label className="settings-row"><span><strong>Heures à 125 %</strong><small>Les 8 premières par défaut. Les suivantes passent à 150 %.</small></span><span className="settings-field"><input type="number" required min="0" max="168" step="any" value={firstTier} onChange={(event) => setFirstTier(event.target.value)} /> h</span></label>
        <label className="settings-row"><strong>Taux d’un jour férié travaillé</strong><span className="settings-field"><input type="number" required min="100" max="1000" step="1" value={holidayRate} onChange={(event) => setHolidayRate(event.target.value)} /> %</span></label>
        <label className="settings-row"><strong>Taux du dimanche travaillé</strong><span className="settings-field"><input type="number" required min="100" max="1000" step="1" value={sundayRate} onChange={(event) => setSundayRate(event.target.value)} /> %</span></label>
      </section>
      <section className="settings-panel" aria-labelledby="settings-credits">
        <h2 id="settings-credits">Absences et seuil hebdomadaire</h2>
        <p>Choisis les absences dont les heures prévues comptent dans le seuil de la semaine.</p>
        {creditOptions.map(({ key, label, hint }) => <label className="settings-row" key={key}>
          <span><strong>{label}</strong><small>{hint}</small></span>
          <span className="settings-toggle">
            <input type="checkbox" role="switch" aria-label={label} checked={data.settings.credits[key]} onChange={(event) => {
              const checked = event.target.checked;
              setData((current) => current && ({ ...current, settings: { ...current.settings, credits: { ...current.settings.credits, [key]: checked } } }));
            }} />
            <span aria-hidden="true">{data.settings.credits[key] ? 'Oui' : 'Non'}</span>
          </span>
        </label>)}
      </section>
      <section className="settings-panel">
        <label className="settings-row"><span><strong>Appliquer les modifications à partir du</strong><small>Choisis un lundi. Les semaines précédentes gardent leurs réglages.</small></span>
          <input required type="date" min={data.earliestDate} step="7" value={data.effectiveFrom} onChange={(event) => setData({ ...data, effectiveFrom: event.target.value })} />
        </label>
      </section>
      <footer className="settings-footer"><button type="submit" className="week-save-button" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer mes réglages'}</button></footer>
      {message && <p className="week-notice" role="status">{message}</p>}
    </form>}
  </section>;
}
