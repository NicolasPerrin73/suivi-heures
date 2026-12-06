import { FormEvent, useEffect, useState } from 'react';
import { WeeklyPlanner } from './WeeklyPlanner';

type View = 'login' | 'register' | 'recovery' | 'reset' | 'signed-in' | 'check-email' | 'verify' | 'verification-help';
type User = { id: number; firstName: string; lastName: string; email: string };
type Fields = Record<string, string>;

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Une erreur est survenue. Réessaie.');
  return data as T;
}

export function AccountAccess() {
  const [view, setView] = useState<View>('login');
  const [fields, setFields] = useState<Fields>({});
  const [user, setUser] = useState<User | null>(null);
  const [verificationToken, setVerificationToken] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.slice(1));
    const verifyToken = hash.get('verify');
    if (verifyToken && verifyToken !== 'invalid') {
      setVerificationToken(verifyToken);
      setView('verify');
      history.replaceState(null, '', `${location.pathname}${location.search}`);
    } else if (verifyToken === 'invalid') {
      setView('verification-help');
      setError('Le lien ne contient pas de jeton de confirmation valide. Tu peux demander un nouvel e-mail.');
      history.replaceState(null, '', `${location.pathname}${location.search}`);
    } else if (params.get('authError') === 'verification-invalid') {
      setView('verification-help');
      setError('Ce lien a déjà été utilisé ou a expiré. Demande un nouvel e-mail pour continuer.');
      history.replaceState(null, '', location.pathname);
    }
    if (params.has('resetToken')) {
      setFields((current) => ({ ...current, token: params.get('resetToken') || '' }));
      setView('reset');
      history.replaceState(null, '', location.pathname);
    }
    if (!hash.has('verify') && params.get('authError') !== 'verification-invalid') {
      void request<{ user: User }>('/api/auth/me')
        .then(({ user: current }) => {
          setUser(current);
          setView('signed-in');
        })
        .catch(() => undefined);
    }
  }, []);

  function changeView(next: View) {
    setView(next);
    setMessage('');
    setError('');
  }

  function update(key: string, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (view === 'login') {
        const result = await request<{ user: User }>('/api/auth/login', {
          email: fields.email,
          password: fields.password,
        });
        setUser(result.user);
        setView('signed-in');
      } else if (view === 'register') {
        await request<{ message: string }>('/api/auth/register', {
          firstName: fields.firstName,
          lastName: fields.lastName,
          email: fields.email,
          password: fields.password,
        });
        setView('check-email');
        setMessage('Compte créé. Consulte ta boîte mail et confirme ton adresse pour ouvrir ton espace. Pense aussi à vérifier les courriers indésirables.');
      } else if (view === 'check-email' || view === 'verification-help') {
        const result = await request<{ message: string }>('/api/auth/verification/resend', { email: fields.email });
        setMessage(result.message);
      } else if (view === 'verify') {
        const result = await request<{ user: User }>('/api/auth/verify', { token: verificationToken });
        setUser(result.user);
        setVerificationToken('');
        setView('signed-in');
      } else if (view === 'recovery') {
        const result = await request<{ message: string }>('/api/auth/password/forgot', { email: fields.email });
        setMessage(result.message);
      } else if (view === 'reset') {
        const result = await request<{ message: string }>('/api/auth/password/reset', {
          token: fields.token,
          password: fields.password,
        });
        setMessage(result.message);
        setFields((current) => ({ ...current, password: '' }));
      }
    } catch (reason) {
      if (view === 'verify') {
        setView('verification-help');
        setVerificationToken('');
      }
      setError(reason instanceof Error ? reason.message : 'Une erreur est survenue. Réessaie.');
    } finally {
      setBusy(false);
    }
  }

  function showLogin() {
    setView('login');
    setVerificationToken('');
    setMessage('');
    setError('');
  }

  async function signOut() {
    setBusy(true);
    try {
      await request('/api/auth/logout', {});
      setUser(null);
      setFields({});
      setView('login');
      setMessage('Tu es déconnecté.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La déconnexion a échoué.');
    } finally {
      setBusy(false);
    }
  }

  if (view === 'signed-in' && user) return <WeeklyPlanner user={user} onSignOut={signOut} />;

  const input = (label: string, key: string, type = 'text', autoComplete?: string, minLength?: number) => (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={fields[key] || ''}
        onChange={(event) => update(key, event.target.value)}
        autoComplete={autoComplete}
        minLength={minLength}
        required
        disabled={busy}
      />
    </label>
  );

  const notice = message || error;

  return (
    <main className="page-shell">
      <div className="auth-shell">
        <aside className="intro" aria-label="Présentation de l’application">
          <div className="brand"><span className="brand-mark" aria-hidden="true">◷</span><span>Suivi heures</span></div>
          <div className="intro-copy">
            <h1>Vos horaires, clairement suivis.</h1>
            <p>Un espace personnel pour saisir vos semaines, suivre vos absences et comparer vos heures supplémentaires à votre bulletin.</p>
            <ul className="points">
              <li><span aria-hidden="true">✓</span>Vos pointages restent dans votre profil.</li>
              <li><span aria-hidden="true">✓</span>Retrouvez vos semaines et vos périodes en un coup d’œil.</li>
            </ul>
          </div>
          <p className="intro-foot">Accès personnel · planning.minidev.fr</p>
        </aside>

        <section className="form-side" aria-label="Accès à votre compte">
          <div className="form-wrap">
            <p className="kicker">Espace personnel</p>

            {view === 'signed-in' ? (
              <div className="signed-in">
                <h2>Bienvenue{user ? `, ${user.firstName}` : ''}</h2>
                <p>Ton adresse e-mail est confirmée et ton espace personnel est prêt.</p>
                <div className="profile-summary"><span>Profil</span><strong>{user?.firstName} {user?.lastName}</strong><span>{user?.email}</span></div>
                <p className="phase-note">La saisie du planning sera disponible dans une prochaine étape.</p>
                <button className="secondary" type="button" onClick={signOut} disabled={busy}>Se déconnecter</button>
              </div>
            ) : view === 'login' ? (
              <>
                <h2>Connexion</h2>
                <p className="subheading">Connecte-toi pour retrouver ton planning.</p>
                <div className="tabs" role="tablist" aria-label="Accès au compte">
                  <button type="button" role="tab" aria-selected="true">Connexion</button>
                  <button type="button" role="tab" aria-selected="false" onClick={() => changeView('register')}>Créer un compte</button>
                </div>
                <form onSubmit={submit} className="form-grid">
                  {input('Adresse e-mail', 'email', 'email', 'email')}
                  {input('Mot de passe', 'password', 'password', 'current-password')}
                  <div className="help-row"><span>Accès à ton profil personnel</span><button className="text-button" type="button" onClick={() => changeView('recovery')}>Mot de passe oublié ?</button></div>
                  <button className="primary" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
                </form>
              </>
            ) : view === 'register' ? (
              <>
                <h2>Créer ton compte</h2>
                <p className="subheading">Inscris-toi avec ton adresse e-mail personnelle.</p>
                <div className="tabs" role="tablist" aria-label="Accès au compte">
                  <button type="button" role="tab" aria-selected="false" onClick={() => changeView('login')}>Connexion</button>
                  <button type="button" role="tab" aria-selected="true">Créer un compte</button>
                </div>
                <form onSubmit={submit} className="form-grid">
                  <div className="name-row">{input('Prénom', 'firstName', 'text', 'given-name')}{input('Nom', 'lastName', 'text', 'family-name')}</div>
                  {input('Adresse e-mail', 'email', 'email', 'email')}
                  {input('Mot de passe (12 caractères minimum)', 'password', 'password', 'new-password', 12)}
                  <button className="primary" disabled={busy}>{busy ? 'Création…' : 'Créer mon compte'}</button>
                </form>
                <p className="note">Un e-mail de vérification sera envoyé avant l’accès au compte.</p>
                <p className="switch-row">Tu as déjà un compte ? <button className="text-button" type="button" onClick={() => changeView('login')}>Se connecter</button></p>
              </>
            ) : view === 'check-email' ? (
              <div className="flow-screen">
                <h2>Vérifie ta boîte mail</h2>
                <p className="subheading">Nous avons envoyé un lien de confirmation à cette adresse :</p>
                <div className="profile-summary"><span>Adresse e-mail</span><strong>{fields.email}</strong></div>
                <p className="phase-note">Ouvre le message puis clique sur « Confirmer mon adresse ». Le lien est valable 24 heures. Vérifie aussi tes courriers indésirables.</p>
                <form onSubmit={submit} className="form-grid">
                  <button className="primary" disabled={busy}>{busy ? 'Envoi…' : 'Renvoyer l’e-mail de confirmation'}</button>
                </form>
                <p className="switch-row"><button className="text-button" type="button" onClick={showLogin}>← Retour à la connexion</button></p>
              </div>
            ) : view === 'verify' ? (
              <div className="flow-screen">
                <h2>Confirmer ton adresse</h2>
                <p className="subheading">Clique ci-dessous pour confirmer ton adresse e-mail et ouvrir directement ta session.</p>
                <form onSubmit={submit} className="form-grid">
                  <button className="primary" disabled={busy}>{busy ? 'Confirmation…' : 'Confirmer mon adresse'}</button>
                </form>
                <p className="switch-row"><button className="text-button" type="button" onClick={showLogin}>← Retour à la connexion</button></p>
              </div>
            ) : view === 'verification-help' ? (
              <div className="flow-screen">
                <h2>Obtenir un nouveau lien</h2>
                <p className="subheading">Le lien ne fonctionne plus ? Saisis l’adresse utilisée lors de l’inscription.</p>
                <form onSubmit={submit} className="form-grid">
                  {input('Adresse e-mail', 'email', 'email', 'email')}
                  <button className="primary" disabled={busy}>{busy ? 'Envoi…' : 'Renvoyer l’e-mail de confirmation'}</button>
                </form>
                <p className="switch-row"><button className="text-button" type="button" onClick={showLogin}>← Retour à la connexion</button></p>
              </div>
            ) : view === 'recovery' ? (
              <>
                <h2>Réinitialiser le mot de passe</h2>
                <p className="subheading">Saisis l’adresse e-mail de ton compte. Tu recevras un lien de réinitialisation.</p>
                <form onSubmit={submit} className="form-grid">
                  {input('Adresse e-mail', 'email', 'email', 'email')}
                  <button className="primary" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer le lien'}</button>
                </form>
                <p className="switch-row"><button className="text-button" type="button" onClick={() => changeView('login')}>← Retour à la connexion</button></p>
              </>
            ) : (
              <>
                <h2>Choisir un nouveau mot de passe</h2>
                <p className="subheading">Le lien est personnel et à durée limitée.</p>
                <form onSubmit={submit} className="form-grid">
                  {input('Nouveau mot de passe (12 caractères minimum)', 'password', 'password', 'new-password', 12)}
                  <button className="primary" disabled={busy}>{busy ? 'Mise à jour…' : 'Réinitialiser le mot de passe'}</button>
                </form>
                <p className="switch-row"><button className="text-button" type="button" onClick={() => changeView('login')}>← Retour à la connexion</button></p>
              </>
            )}

            {notice && <p className={`message ${error ? 'message-error' : ''}`} role={error ? 'alert' : 'status'}>{notice}</p>}
          </div>
        </section>
      </div>
      <footer className="page-foot">Version 0.3.0 · Pointages et absences</footer>
    </main>
  );
}
