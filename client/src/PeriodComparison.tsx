import { FormEvent, Fragment, useEffect, useRef, useState } from 'react';

type RateTotals = {
  rateBreakdown: { rate: number; minutes: number }[];
  unallocatedMinutes: number;
  totalMinutes: number;
};
type ComparisonResult = RateTotals & { missingWeeks: number };
type WeekBreakdown = RateTotals & {
  weekStart: string;
  workedMinutes: number;
  creditedMinutes: number;
  countedMinutes: number;
  retained: RateTotals;
};
type Period = { periodStart: string; periodEnd: string; payslipMonth: string | null; result: ComparisonResult | null };
type Report = ComparisonResult & {
  from: string; to: string; validatedWeeks: number;
  firstMonday: string; weekCount: number; weeklyBreakdown: WeekBreakdown[];
};
export type ComparisonResponse = { history: Period[]; report?: Report | null };

function formatDate(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T00:00:00Z`));
}

function formatMonth(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${value}-01T00:00:00Z`));
}

function duration(minutes: number) {
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

function dateOffset(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function weekLabel(monday: string) {
  const thursday = new Date(`${dateOffset(monday, 3)}T00:00:00Z`);
  const januaryFirst = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return `Semaine ${Math.floor((thursday.getTime() - januaryFirst) / (7 * 86400000)) + 1}`;
}

function Rates({ totals }: { totals: RateTotals }) {
  return <div className="comparison-history-rates">
    {totals.rateBreakdown.filter(({ minutes }) => minutes > 0).map(({ rate, minutes }) => (
      <span key={rate}>{duration(minutes)} à {rate} %</span>
    ))}
    {totals.unallocatedMinutes > 0 && <span>{duration(totals.unallocatedMinutes)} à répartir</span>}
  </div>;
}

function WeeklyCounters({ report }: { report: Report }) {
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const pageSize = 8;
  const firstIndex = page * pageSize;
  const lastIndex = Math.min(firstIndex + pageSize, report.weekCount);
  const weeks = new Map(report.weeklyBreakdown.map((week) => [week.weekStart, week]));
  const carry = report.weeklyBreakdown.find((week) => week.weekStart < report.firstMonday);
  const rates = report.rateBreakdown.map(({ rate }) => rate);
  const hasUnallocated = report.unallocatedMinutes > 0;
  const numericColumns = rates.length + (hasUnallocated ? 1 : 0) + 1;
  const display = (minutes: number) => minutes ? duration(minutes) : '0 h';

  function rateCells(totals: RateTotals) {
    return <>
      {rates.map((rate) => <td key={rate}>{display(totals.rateBreakdown.find((item) => item.rate === rate)?.minutes ?? 0)}</td>)}
      {hasUnallocated && <td>{display(totals.unallocatedMinutes)}</td>}
      <td className="statement-cell-total">{display(totals.totalMinutes)}</td>
    </>;
  }

  return <>
    <div className="statement-table-scroll">
      <table className="statement-table" aria-label="Heures majorées retenues dans le relevé par semaine et par taux">
        <thead><tr><th scope="col">Semaine</th>{rates.map((rate) => <th scope="col" key={rate}>{rate} %</th>)}{hasUnallocated && <th scope="col">À répartir</th>}<th scope="col">Total retenu</th></tr></thead>
        <tbody>
          {carry && page === 0 && <tr>
            <th scope="row">Nuit du {formatDate(dateOffset(carry.weekStart, 6))}<small>Heures retenues après minuit</small></th>
            {rateCells(carry.retained)}
          </tr>}
          {Array.from({ length: lastIndex - firstIndex }, (_, index) => {
            const monday = dateOffset(report.firstMonday, (firstIndex + index) * 7);
            const sunday = dateOffset(monday, 6);
            const week = weeks.get(monday);
            const from = report.from > monday ? report.from : monday;
            const to = report.to < sunday ? report.to : sunday;
            const label = weekLabel(monday);
            const detailId = `statement-week-${monday}`;
            return <Fragment key={monday}>
              <tr>
                <th scope="row">
                  <span>{label}</span>
                  <small>{from === to ? `${formatDate(from)} seul` : `${formatDate(from)} – ${formatDate(to)}`}</small>
                  {week && <button type="button" className="text-button statement-row-detail" aria-label={`Détail de la ${label.toLowerCase()}`} aria-expanded={expanded === monday} aria-controls={detailId} onClick={() => setExpanded(expanded === monday ? null : monday)}>Détail</button>}
                </th>
                {week ? rateCells(week.retained) : <td colSpan={numericColumns} className="statement-excluded">Non validée · exclue</td>}
              </tr>
              {week && <tr id={detailId} className="statement-expanded" hidden={expanded !== monday}><td colSpan={numericColumns + 1}>
                <dl>
                  <div><dt>Semaine entière</dt><dd>{formatDate(monday)} – {formatDate(sunday)}</dd></div>
                  <div><dt>Heures comptabilisées</dt><dd>{duration(week.countedMinutes)}</dd>{week.creditedMinutes > 0 && <dd className="statement-credits">{duration(week.workedMinutes)} travaillées + {duration(week.creditedMinutes)} créditées</dd>}</div>
                  <div><dt>Heures majorées</dt><dd>{duration(week.totalMinutes)}<Rates totals={week} /></dd></div>
                </dl>
              </td></tr>}
            </Fragment>;
          })}
        </tbody>
        <tfoot><tr><th scope="row">Total du relevé</th>{rateCells(report)}</tr></tfoot>
      </table>
    </div>
    {report.weekCount > pageSize && <nav className="statement-week-pages" aria-label="Pages des compteurs hebdomadaires">
      <button type="button" className="text-button" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Précédentes</button>
      <span>Semaines {firstIndex + 1} à {lastIndex} sur {report.weekCount}</span>
      <button type="button" className="text-button" disabled={lastIndex === report.weekCount} onClick={() => setPage((value) => value + 1)}>Suivantes</button>
    </nav>}
  </>;
}

function StatementDialog({ report, onClose }: {
  report: Report;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  return <dialog ref={dialog} onClose={(event) => { if (!event.currentTarget.open) onClose(); }} className="statement-dialog" aria-labelledby="statement-dialog-title">
    <div className="statement-dialog-head">
      <div><h2 id="statement-dialog-title">Détail du relevé</h2><p>{formatDate(report.from)} – {formatDate(report.to)}</p></div>
      <button type="button" className="text-button" onClick={() => dialog.current?.close()}>Fermer</button>
    </div>
    {report.missingWeeks > 0 && <p className="statement-excluded">{report.missingWeeks === 1 ? '1 semaine non validée' : `${report.missingWeeks} semaines non validées`}</p>}
    <WeeklyCounters report={report} />
  </dialog>;
}

export function PeriodComparison({ request }: { request: (path: string, body?: unknown) => Promise<ComparisonResponse> }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [month, setMonth] = useState('');
  const [result, setResult] = useState<{ report: Report; month: string } | null>(null);
  const [history, setHistory] = useState<Period[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const historyVersion = useRef(0);

  useEffect(() => {
    let active = true;
    const version = historyVersion.current;
    setHistoryLoading(true);
    setHistoryError('');
    void request('/api/comparisons').then((response) => {
      if (active && historyVersion.current === version) setHistory(response.history);
    }).catch(() => {
      if (active && historyVersion.current === version) setHistoryError('L’historique n’a pas pu être chargé.');
    }).finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [request, historyAttempt]);

  async function compare(periodStart: string, periodEnd: string, payslipMonth: string) {
    if (loading) return;
    setError('');
    if (!periodStart || !periodEnd || periodStart > periodEnd) {
      setError('Choisis une date de début et une date de fin dans le bon ordre.');
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const { report, history } = await request('/api/comparisons', { from: periodStart, to: periodEnd, payslipMonth });
      if (!report) throw new Error('Le relevé n’a pas pu être chargé.');
      historyVersion.current += 1;
      setHistoryError('');
      setHistory(history);
      setResult({ report, month: payslipMonth });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Le relevé n’a pas pu être chargé.');
    } finally { setLoading(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void compare(String(form.get('from') ?? ''), String(form.get('to') ?? ''), String(form.get('month') ?? ''));
  }

  function reopen(period: Period) {
    const reference = period.payslipMonth ?? '';
    setFrom(period.periodStart);
    setTo(period.periodEnd);
    setMonth(reference);
    void compare(period.periodStart, period.periodEnd, reference);
  }

  return <section className="comparison-page" aria-labelledby="comparison-title">
    <header className="weekly-heading-row"><h1 id="comparison-title">Relevé d’heures</h1></header>
    <form className="settings-panel comparison-form" onSubmit={submit}>
      <div className="comparison-fields">
        <label className="week-time-field"><span>Mois du bulletin (facultatif)</span><input type="month" name="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
        <label className="week-time-field"><span>Début de la période d’acquisition</span><input type="date" name="from" required value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="week-time-field"><span>Fin de la période d’acquisition</span><input type="date" name="to" required min={from || undefined} value={to} onChange={(event) => setTo(event.target.value)} /></label>
      </div>
      <div className="settings-footer"><button type="submit" className="week-save-button" disabled={loading}>{loading ? 'Calcul en cours…' : 'Afficher le relevé'}</button></div>
    </form>
    {loading && <p role="status">Calcul de la période…</p>}
    {error && <p className="week-notice week-notice-error" role="alert">{error}</p>}
    {result && <section className="settings-panel comparison-result" aria-labelledby="comparison-result-title" aria-live="polite">
      <div className="comparison-result-heading">
        <div>
          <h2 id="comparison-result-title">Heures calculées pour la période</h2>
          <p>{formatDate(result.report.from)} – {formatDate(result.report.to)}{result.month && ` · Bulletin de ${formatMonth(result.month)}`}</p>
        </div>
        <button type="button" className="text-button" aria-haspopup="dialog" onClick={() => setDetailOpen(true)}>Détail</button>
      </div>
      {result.report.validatedWeeks === 0 && result.report.totalMinutes === 0 && <p className="comparison-warning">Aucune semaine validée sur cette période.</p>}
      {result.report.missingWeeks > 0 && (result.report.validatedWeeks > 0 || result.report.totalMinutes > 0) && <p className="comparison-warning">
        {result.report.missingWeeks === 1 ? '1 semaine non validée est exclue du relevé.' : `${result.report.missingWeeks} semaines non validées sont exclues du relevé.`}
      </p>}
      <table className="comparison-table">
        <thead><tr><th scope="col">Taux</th><th scope="col">Heures</th></tr></thead>
        <tbody>
          {result.report.rateBreakdown.map(({ rate, minutes }) => <tr key={rate}><th scope="row">{rate} %</th><td>{duration(minutes)}</td></tr>)}
          {result.report.unallocatedMinutes > 0 && <tr><th scope="row">À répartir</th><td>{duration(result.report.unallocatedMinutes)}</td></tr>}
        </tbody>
        <tfoot><tr><th scope="row">Total des heures majorées</th><td>{duration(result.report.totalMinutes)}</td></tr></tfoot>
      </table>
    </section>}
    <section className="settings-panel comparison-history" aria-labelledby="comparison-history-title">
      <h2 id="comparison-history-title">Historique de mes relevés</h2>
      {historyLoading && <p role="status">Chargement de l’historique…</p>}
      {historyError && <p role="alert">{historyError} <button type="button" className="text-button" onClick={() => setHistoryAttempt((attempt) => attempt + 1)}>Réessayer</button></p>}
      {!historyLoading && !historyError && history.length === 0 && <p>Aucun relevé calculé.</p>}
      {history.length > 0 && <ul>
        {history.map((period) => <li key={JSON.stringify([period.periodStart, period.periodEnd, period.payslipMonth])}>
          <div>
            <strong>{formatDate(period.periodStart)} – {formatDate(period.periodEnd)}</strong>
            {period.payslipMonth && <p>Bulletin de {formatMonth(period.payslipMonth)}</p>}
            {period.result ? <>
              <p className="comparison-history-result">Dernier calcul · <strong>{duration(period.result.totalMinutes)} au total</strong></p>
              <Rates totals={period.result} />
              {period.result.missingWeeks > 0 && <p>{period.result.missingWeeks === 1 ? '1 semaine non validée' : `${period.result.missingWeeks} semaines non validées`}</p>}
            </> : <p>Recalcule cette période pour afficher le résultat.</p>}
          </div>
          <button type="button" className="text-button" disabled={loading} onClick={() => reopen(period)} aria-label={`Recalculer du ${formatDate(period.periodStart)} au ${formatDate(period.periodEnd)}${period.payslipMonth ? `, bulletin de ${formatMonth(period.payslipMonth)}` : ''}`}>Recalculer</button>
        </li>)}
      </ul>}
    </section>
    {detailOpen && result && <StatementDialog report={result.report} onClose={() => setDetailOpen(false)} />}
  </section>;
}
