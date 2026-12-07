import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './organizer.css';
import './styles.css';

const API = (import.meta.env.VITE_API_BASE_URL || 'https://campus-bm1q.onrender.com').replace(/\/$/, '');
const dateLabel = value => {
  if (!value) return 'Date to be announced';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};
const pretty = value => String(value ?? '').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const eventId = event => event?.id ?? event?.event_id;
const getError = async response => {
  try { const body = await response.json(); return body.error || body.message || `Request failed (${response.status})`; }
  catch { return `Request failed (${response.status})`; }
};

function App() {
  const [role, setRole] = useState('student');
  const [userId, setUserId] = useState(() => localStorage.getItem('quadlink-user-id') || '');
  const [tab, setTab] = useState('browse');
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [roster, setRoster] = useState([]);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('ALL');
  const [notice, setNotice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [organizerToken, setOrganizerToken] = useState(() => sessionStorage.getItem('quadlink-organizer-token') || '');
  const [organizerId, setOrganizerId] = useState(() => sessionStorage.getItem('quadlink-organizer-id') || '');
  const [organizerEmail, setOrganizerEmail] = useState(() => sessionStorage.getItem('quadlink-organizer-email') || '');

  const request = useCallback(async (path, options = {}) => {
    const token = sessionStorage.getItem('quadlink-organizer-token') || sessionStorage.getItem('quadlink-admin-token');
    const headers = { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers };
    const response = await fetch(`${API}${path}`, { ...options, headers });
    if (!response.ok) throw new Error(await getError(response));
    return response.status === 204 ? null : response.json();
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [eventData, regData] = await Promise.all([
        request('/api/events'),
        userId ? request(`/api/me/registrations?user_id=${encodeURIComponent(userId)}`) : Promise.resolve([]),
      ]);
      setEvents(Array.isArray(eventData) ? eventData : eventData?.events || []);
      setRegistrations(Array.isArray(regData) ? regData : regData?.registrations || []);
    } catch (err) { setError(err.message || 'Could not load campus events.'); }
    finally { setLoading(false); }
  }, [request, userId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (userId) localStorage.setItem('quadlink-user-id', userId); else localStorage.removeItem('quadlink-user-id'); }, [userId]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4200);
    return () => clearTimeout(timer);
  }, [notice]);

  const myEventIds = useMemo(() => new Set(registrations.map(r => String(r.event_id ?? r.event?.id))), [registrations]);
  const filtered = useMemo(() => events.filter(event => {
    const ownerId = organizerId || userId;
    if (role === 'organizer' && tab === 'studio' && String(event.organizer_id) !== String(ownerId)) return false;
    const text = `${event.title || ''} ${event.category || ''} ${event.location || ''}`.toLowerCase();
    const state = String(event.status || 'OPEN').toUpperCase();
    return text.includes(query.toLowerCase()) && (status === 'ALL' || state === status);
  }), [events, query, status, role, tab, userId, organizerId]);
  const owned = useMemo(() => events.filter(e => String(e.organizer_id) === String(organizerId || userId)), [events, userId, organizerId]);

  async function openDetails(event) {
    const id = eventId(event);
    setSelected({ ...event, _loading: true }); setRoster([]);
    try {
      const detail = await request(`/api/events/${encodeURIComponent(id)}`);
      setSelected(detail);
    } catch (err) { setSelected(event); setNotice({ kind: 'error', text: err.message }); }
  }

  async function register(event) {
    if (!userId.trim()) { setNotice({ kind: 'error', text: 'Add your User ID above before registering.' }); return; }
    setBusy(true);
    try {
      await request('/api/registrations', { method: 'POST', body: JSON.stringify({ user_id: userId.trim(), event_id: eventId(event) }) });
      setNotice({ kind: 'success', text: `You’re registered for ${event.title}.` });
      await load();
      if (selected) await openDetails(event);
    } catch (err) { setNotice({ kind: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  async function loadRoster(event) {
    try {
      const data = await request(`/api/events/${encodeURIComponent(eventId(event))}/registrations`);
      setRoster(Array.isArray(data) ? data : data?.registrations || []);
    } catch (err) { setNotice({ kind: 'error', text: err.message }); }
  }

  async function createEvent(event) {
    event.preventDefault();
    if (!organizerToken) {
      setNotice({ kind: 'error', text: 'Sign in with an authorized organizer account before publishing an event.' });
      return;
    }

    const form = new FormData(event.currentTarget);
    const localStart = new Date(`${form.get('date')}T${form.get('time')}`);
    if (Number.isNaN(localStart.valueOf())) {
      setNotice({ kind: 'error', text: 'Enter a valid event date and time.' });
      return;
    }

    const payload = {
      title: String(form.get('title') || '').trim(),
      start_time: localStart.toISOString(),
      location: String(form.get('location') || '').trim(),
      capacity: Number(form.get('capacity')),
      category: String(form.get('category') || '').trim(),
      description: String(form.get('description') || '').trim(),
    };

    setBusy(true);
    try {
      const created = await request('/api/events', { method: 'POST', body: JSON.stringify(payload) });
      setEvents(current => [created, ...current.filter(item => String(eventId(item)) !== String(eventId(created)))]);
      setQuery('');
      setStatus('ALL');
      setTab('studio');
      setShowCreate(false);
      setNotice({ kind: 'success', text: `${created.title} has been published.` });
      await load();
    } catch (err) {
      setNotice({ kind: 'error', text: err.message || 'Could not publish this event.' });
    } finally {
      setBusy(false);
    }
  }

  const setUser = value => setUserId(value);
  return <div className="app-shell">
    <header className="topbar"><div className="topbar-inner">
      <a className="brand" href="#top" aria-label="QuadLink home"><span className="brand-mark">✳</span><span><b>QuadLink</b><small>Campus events</small></span></a>
      <div className="top-controls"><label className="control-label">Workspace<select value={role} onChange={e => { setRole(e.target.value); setTab(e.target.value === 'organizer' ? 'studio' : 'browse'); }}><option value="student">Student</option><option value="organizer">Organizer</option><option value="admin">Admin reports</option></select></label>
        {role === 'student' && <label className="control-label user-control">User ID<input value={userId} onChange={e => setUser(e.target.value)} placeholder="Enter your database user ID" aria-label="Database user ID" /></label>}
        {role === 'organizer' && <span className="organizer-session">{organizerToken ? `Organizer · ${organizerEmail || organizerId}` : 'Organizer sign-in required to publish'}</span>}
        {role !== 'admin' && <>
          <button className="icon-button" title="Refresh events" onClick={load}>↻</button></>}
      </div>
    </div></header>
    <main id="top" className="page">
      {role === 'admin' ? <AdminReports /> : <>
      <section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="live-dot"/> YOUR CAMPUS, IN MOTION</div><h1>{role === 'student' ? <>Find your <em>next thing.</em></> : <>Make campus <em>happen.</em></>}</h1><p>{role === 'student' ? 'Discover workshops, meetups, and moments worth showing up for.' : 'Keep your events moving and see who’s joining in.'}</p><div className="hero-links"><span>GET /api/events</span>{role === 'student' && <span>POST /api/registrations</span>}<span>GET /api/me/registrations</span></div></div><div className="hero-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-spark">✳</div><div className="art-note"><span>THIS WEEK</span><b>{events.length ? `${events.length} events to explore` : 'Something is happening'}</b></div><div className="art-sticker">SHOW<br/>UP ↗</div></div></section>

      <section className="stats" aria-label="Campus event statistics"><div className="stat"><span className="stat-icon orange">✳</span><div><small>Events on campus</small><b>{loading ? '—' : events.length}</b></div></div><div className="stat"><span className="stat-icon green">✓</span><div><small>My registrations</small><b>{loading ? '—' : registrations.length}</b></div></div><div className="stat"><span className="stat-icon blue">↗</span><div><small>Your workspace</small><b>{role === 'student' ? 'Student' : 'Organizer'}</b></div></div></section>

      <section className="content-section">
        <div className="section-heading"><div><div className="eyebrow muted">THE CAMPUS CALENDAR</div><h2>{role === 'organizer' && tab === 'studio' ? 'Your event studio' : tab === 'registrations' ? 'Your registrations' : 'Explore events'}</h2></div>
          {role === 'organizer' && <button className="button button-primary" onClick={() => setShowCreate(v => !v)}>{showCreate ? 'Close form' : '+ New event'}</button>}
        </div>
        <div className="toolbar"><nav className="tabs" aria-label="Event views">{(role === 'organizer' ? [['studio','My events'],['browse','Browse'],['registrations','My registrations']] : [['browse','Explore events'],['registrations','My registrations']]).map(([id,label]) => <button key={id} className={tab === id ? 'tab active' : 'tab'} onClick={() => setTab(id)}>{label}{id === 'registrations' && <span className="tab-count">{registrations.length}</span>}</button>)}</nav>
          {(tab === 'browse' || tab === 'studio') && <div className="filters"><label className="search"><span>⌕</span><input placeholder="Search events or places" value={query} onChange={e => setQuery(e.target.value)} /></label><select aria-label="Filter by status" value={status} onChange={e => setStatus(e.target.value)}><option value="ALL">All events</option><option value="OPEN">Open</option><option value="FULL">Full</option></select></div>}
        </div>

        {error && <div className="error-panel"><b>We couldn’t reach the event service.</b><span>{error}</span><button className="button" onClick={load}>Try again</button></div>}
        {loading ? <div className="empty"><span className="spinner"/><p>Loading campus events…</p></div> : <>
          {role === 'organizer' && tab === 'studio' && <div className="studio-intro"><div><span className="eyebrow muted">ORGANIZER VIEW</span><p>Sign in with your organizer account to publish events and view attendee lists for events you own.</p></div><span className="endpoint">GET /api/events/{'{id}'}/registrations</span></div>}
          {role === 'organizer' && tab === 'studio' && showCreate && <>
            <OrganizerAccess
              token={organizerToken}
              onSignedIn={({ token, user }) => {
                sessionStorage.setItem('quadlink-organizer-token', token);
                sessionStorage.setItem('quadlink-organizer-id', user.id);
                sessionStorage.setItem('quadlink-organizer-email', user.email || '');
                setOrganizerToken(token);
                setOrganizerId(user.id);
                setOrganizerEmail(user.email || '');
              }}
              onSignedOut={() => {
                sessionStorage.removeItem('quadlink-organizer-token');
                sessionStorage.removeItem('quadlink-organizer-id');
                sessionStorage.removeItem('quadlink-organizer-email');
                setOrganizerToken('');
                setOrganizerId('');
                setOrganizerEmail('');
              }}
            />
            <form className="create-event-form" onSubmit={createEvent}>
              <div className="create-event-heading"><div><span className="eyebrow muted">EVENT DETAILS</span><h3>Publish a campus event</h3></div><span className="endpoint">POST /api/events</span></div>
              <div className="event-form-grid">
                <label>Event name<input name="title" type="text" maxLength="160" placeholder="e.g. Campus makers meetup" required /></label>
                <label>Place<input name="location" type="text" maxLength="240" placeholder="Building, room, or address" required /></label>
                <label>Date<input name="date" type="date" required /></label>
                <label>Start time<input name="time" type="time" required /></label>
                <label>Capacity<input name="capacity" type="number" min="1" step="1" placeholder="Maximum attendees" required /></label>
                <label>Category <span className="optional-label">Optional</span><input name="category" type="text" maxLength="80" placeholder="Workshop, social, career…" /></label>
                <label className="event-description-field">Description <span className="optional-label">Optional</span><textarea name="description" rows="3" maxLength="2000" placeholder="What should attendees know?" /></label>
              </div>
              {!organizerToken && <p className="event-auth-note">Sign in above with an organizer account to publish. The backend verifies your account before saving.</p>}
              <div className="event-form-actions"><button className="button button-primary" disabled={busy || !organizerToken}>{busy ? 'Publishing…' : 'Publish event ↗'}</button></div>
            </form>
          </>}
          {tab === 'registrations' ? <RegistrationList registrations={registrations} events={events} onOpen={openDetails}/> : <>
            {role === 'organizer' && tab === 'studio' && owned.length === 0 && <div className="empty owned-empty"><span className="empty-icon">◌</span><h3>No events linked to this account</h3><p>Sign in with the organizer account associated with your events, or publish your first event.</p></div>}
            <div className="event-grid">{filtered.map((event, index) => <EventCard key={eventId(event) ?? index} event={event} registered={myEventIds.has(String(eventId(event)))} role={role} onOpen={openDetails} onRegister={register} busy={busy} />)}</div>
            {filtered.length === 0 && !(role === 'organizer' && tab === 'studio' && !owned.length) && <div className="empty"><span className="empty-icon">⌕</span><h3>No events found</h3><p>Try a different search or status filter.</p></div>}
          </>}
        </>}
      </section>
      </>}
      <footer className="footer"><span>✳ QuadLink</span><span>Made for finding your people.</span><span>Connected to campus-bm1q.onrender.com</span></footer>
    </main>
    {selected && <div className="overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setSelected(null); }}><aside className="detail-panel" role="dialog" aria-modal="true" aria-labelledby="detail-title"><button className="close-button" onClick={() => setSelected(null)} aria-label="Close event details">×</button><div className="detail-kicker">EVENT DETAILS <span>GET /api/events/{'{id}'}</span></div><div className="detail-art"><span>✳</span><small>{pretty(selected.category || 'Campus event')}</small></div><div className="detail-body"><span className={`status-pill ${String(selected.status).toUpperCase() === 'FULL' ? 'full' : ''}`}>{pretty(selected.status || 'Open')}</span><h2 id="detail-title">{selected.title}</h2><p className="detail-description">{selected.description || 'Come along, meet new people, and make the most of campus life.'}</p><div className="detail-facts"><div><small>WHEN</small><b>{dateLabel(selected.start_time || selected.starts_at || selected.date || selected.event_date)}</b></div><div><small>WHERE</small><b>{selected.location || 'Campus location to be announced'}</b></div><div><small>CAPACITY</small><b>{selected.capacity ?? '—'} seats</b></div><div><small>ORGANIZER</small><b>{selected.organizer_id ?? 'Campus club'}</b></div></div>{role === 'organizer' && <div className="roster-box"><div className="roster-heading"><b>Attendee roster</b><button className="text-button" onClick={() => loadRoster(selected)}>Load attendees</button></div><span className="endpoint">GET /api/events/{'{id}'}/registrations</span>{roster.length > 0 ? roster.map((r,i)=><div className="roster-row" key={r.id || i}><span>{r.user_id || r.user?.id || 'Attendee'}</span><small>{r.created_at ? dateLabel(r.created_at) : ''}</small></div>) : <p className="roster-note">Roster loads when you request it.</p>}</div>}</div><div className="detail-footer"><span className="endpoint">POST /api/registrations</span><button className="button button-primary" disabled={busy || myEventIds.has(String(eventId(selected))) || String(selected.status).toUpperCase() === 'FULL'} onClick={() => register(selected)}>{myEventIds.has(String(eventId(selected))) ? 'You’re registered' : String(selected.status).toUpperCase() === 'FULL' ? 'Event full' : busy ? 'Registering…' : 'Reserve my spot ↗'}</button></div></aside></div>}
    {notice && <div className={`toast ${notice.kind}`} role="status"><span>{notice.kind === 'success' ? '✓' : '!'}</span>{notice.text}<button onClick={() => setNotice(null)} aria-label="Dismiss">×</button></div>}
  </div>;
}

function EventCard({ event, registered, role, onOpen, onRegister, busy }) {
  const state = String(event.status || 'OPEN').toUpperCase();
  const count = event.registration_count ?? event.registrations_count ?? event.attendee_count;
  return <article className="event-card"><div className={`card-art art-${(String(event.category || event.title || 'event').length % 4)}`}><span className="card-art-mark">✳</span><span className="category-tag">{pretty(event.category || 'Campus')}</span><span className={`status-pill ${state === 'FULL' ? 'full' : ''}`}>{pretty(state)}</span></div><div className="card-content"><div className="card-date">{dateLabel(event.start_time || event.starts_at || event.date || event.event_date)}</div><h3>{event.title || 'Untitled campus event'}</h3><p className="card-place">⌖ &nbsp;{event.location || 'Campus location to be announced'}</p><div className="card-meta"><span>{event.organizer_name || event.organizer_id || 'Campus community'}</span>{count != null && <span>{count}{event.capacity ? ` / ${event.capacity}` : ''} joined</span>}</div><div className="card-actions"><button className="button button-outline" onClick={() => onOpen(event)}>Details <span>↗</span></button>{role === 'organizer' ? <button className="button button-soft" onClick={() => onOpen(event)}>Attendees</button> : registered ? <button className="button button-registered" disabled>✓ Registered</button> : <button className="button button-primary" disabled={busy || state === 'FULL'} onClick={() => onRegister(event)}>{state === 'FULL' ? 'Full' : 'Join event ↗'}</button>}</div></div></article>;
}

function RegistrationList({ registrations, events, onOpen }) {
  if (!registrations.length) return <div className="empty"><span className="empty-icon">◌</span><h3>Your plans start here</h3><p>Events you register for will appear in this list.</p></div>;
  return <div className="registration-list">{registrations.map((registration, i) => { const event = events.find(e => String(eventId(e)) === String(registration.event_id)); return <article className="registration-row" key={registration.id || i}><span className="reg-check">✓</span><div className="reg-main"><small>CONFIRMED · {dateLabel(registration.created_at || registration.registered_at)}</small><h3>{event?.title || registration.event?.title || `Event ${registration.event_id || ''}`}</h3><span>{event?.location || registration.event?.location || 'Campus'}</span></div><button className="button button-outline" onClick={() => event && onOpen(event)}>View event ↗</button></article>; })}</div>;
}

function OrganizerAccess({ token, onSignedIn, onSignedOut }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const configured = Boolean(supabaseUrl && publishableKey);

  async function signIn(event) {
    event.preventDefault();
    if (!configured) {
      setError('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in frontend/.env.local first.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: publishableKey },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.access_token || !body.user) {
        throw new Error(body.msg || body.message || body.error_description || 'Sign-in failed. Check your account and password.');
      }
      if (!['organizer', 'admin'].includes(body.user.app_metadata?.role)) {
        throw new Error('This account is not authorized as an organizer. Ask an administrator to set its server-managed role.');
      }
      onSignedIn({ token: body.access_token, user: body.user });
      setPassword('');
    } catch (signInError) {
      setError(signInError.message || 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (configured && token) {
      try {
        await fetch(`${supabaseUrl}/auth/v1/logout`, {
          method: 'POST',
          headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
        });
      } catch {
        setError('Could not revoke the remote session, but this browser will be signed out.');
      }
    }
    onSignedOut();
  }

  if (token) return <div className="organizer-access signed-in"><span>Signed in as an authorized organizer.</span><button className="text-button" type="button" onClick={signOut}>Sign out</button></div>;

  return <form className="organizer-access" onSubmit={signIn}>
    <div className="organizer-access-copy"><b>Organizer sign-in</b><span>Use the Supabase account that is authorized to publish events.</span></div>
    <label>Email<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
    <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
    <button className="button" disabled={busy || !configured}>{busy ? 'Signing in…' : 'Sign in'}</button>
    {!configured && <span className="organizer-access-error">Set the Supabase URL and publishable key in frontend/.env.local to sign in.</span>}
    {error && <span className="organizer-access-error" role="alert">{error}</span>}
  </form>;
}

function AdminReports() {
  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem('quadlink-admin-token') || '');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(Boolean(accessToken));
  const [error, setError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const configured = Boolean(supabaseUrl && publishableKey);

  useEffect(() => {
    if (!accessToken) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true); setError('');
    fetch(`${API}/api/admin/reports`, { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } })
      .then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Report request failed (${response.status})`);
        return body;
      })
      .then(data => { if (!cancelled) setReport(data); })
      .catch(err => { if (!cancelled) { setReport(null); setError(err.message); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accessToken, refreshKey]);

  async function signIn(event) {
    event.preventDefault();
    if (!configured) { setError('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in frontend/.env.local to enable admin sign-in.'); return; }
    setSigningIn(true); setError('');
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: publishableKey },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.access_token) throw new Error(body.msg || body.message || body.error_description || 'Sign-in failed. Check your account and password.');
      sessionStorage.setItem('quadlink-admin-token', body.access_token);
      setAccessToken(body.access_token);
      setPassword('');
    } catch (err) { setError(err.message || 'Could not sign in.'); }
    finally { setSigningIn(false); }
  }

  async function signOut() {
    if (accessToken && supabaseUrl && publishableKey) {
      try {
        await fetch(`${supabaseUrl}/auth/v1/logout`, {
          method: 'POST',
          headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}` },
        });
      } catch { /* Clearing the local session still signs this browser out. */ }
    }
    sessionStorage.removeItem('quadlink-admin-token');
    setAccessToken(''); setReport(null); setError('');
  }

  if (!accessToken) return <section className="admin-login-wrap">
    <div className="admin-hero"><div className="admin-hero-copy"><span className="eyebrow">QUADLINK · ADMIN REPORTS</span><h1>Campus-wide <em>event reports.</em></h1><p>Monitor event fill rates, organizer activity, and live registration volume across the university database.</p><div className="hero-links"><span>USERS + EVENTS + REGISTRATIONS</span><span>GET /api/admin/reports</span></div></div><div className="admin-hero-art"><span>✳</span><b>LIVE<br/>CAMPUS<br/>PULSE</b></div></div>
    <form className="admin-login" onSubmit={signIn}><div className="eyebrow muted">ADMIN SIGN IN</div><h2>Sign in to view reports</h2><p>Use your Supabase account. The backend checks its server-managed admin role before returning any report data.</p>
      <label>Email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <div className="admin-alert" role="alert">{error}</div>}
      {!configured && <div className="admin-hint">Sign-in needs the Supabase URL and publishable key in frontend environment variables. These are public project settings; never put a service-role key here.</div>}
      <button className="button button-primary" disabled={signingIn || !configured}>{signingIn ? 'Signing in…' : 'Sign in securely ↗'}</button>
    </form>
  </section>;

  const summary = report?.summary || {};
  const events = report?.events || [];
  const users = report?.users || [];
  const registrations = report?.recent_registrations || [];
  return <section className="admin-report">
    <div className="admin-report-heading"><div><div className="admin-identity"><span className="admin-mode">{report ? 'ADMIN MODE' : loading ? 'CHECKING ACCESS' : 'ACCESS NOT VERIFIED'}</span>{report?.admin && <span className="mono">{report.admin.email || report.admin.id}</span>}</div><h1>Campus-wide <em>event telemetry &amp; capacity reports.</em></h1><p>Monitor event fill rates, organizer activity, and live registration volume across the university database.</p><div className="hero-links"><span>USERS + EVENTS + REGISTRATIONS</span><span>GET /api/admin/reports</span></div></div><button className="button" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}>Refresh reports ↻</button></div>
    {error && <div className="admin-alert" role="alert"><span>{error}</span>{error.toLowerCase().includes('admin access') && <span>Ask an administrator to grant this Supabase account the server-managed <code>app_metadata.role = admin</code> value.</span>}</div>}
    {loading ? <div className="empty admin-state"><span className="spinner"/><p>Loading protected reports…</p></div> : error ? <div className="empty admin-state"><span className="empty-icon">!</span><h3>Reports aren’t available</h3><p>Check your sign-in and backend configuration, then try again.</p><div className="admin-state-actions"><button className="button" onClick={() => { setError(''); setRefreshKey(value => value + 1); }}>Try again</button><button className="text-button" onClick={signOut}>Sign out</button></div></div> : !report ? <div className="empty admin-state"><h3>No report data was returned</h3><p>The backend returned an empty response.</p></div> : <>
      <div className="admin-design-grid"><div className="stats admin-kpis"><div className="stat"><span className="stat-icon orange">♙</span><div><small>Total users in database</small><b>{summary.total_users ?? users.length}</b></div></div><div className="stat"><span className="stat-icon green">✓</span><div><small>Total seats claimed</small><b>{summary.total_registrations ?? 0}</b></div></div><div className="stat"><span className="stat-icon blue">↗</span><div><small>Campus utilization</small><b>{summary.utilization_percent ?? 0}%</b></div></div></div>
      <div className="admin-card"><div className="admin-card-head"><div><h2>Event capacity utilization</h2><p>Live event list, organizers, and registration fill rates.</p></div><span className="endpoint">GET /api/admin/reports</span></div><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Event ID</th><th>Title</th><th>Organizer</th><th>Status</th><th>Fill rate</th></tr></thead><tbody>{events.length ? events.map(event => <tr key={event.id}><td className="mono">{event.id}</td><td>{event.title || 'Untitled event'}</td><td>{event.organizer?.email || event.organizer_id || '—'}</td><td><span className={`admin-status ${String(event.status).toLowerCase()}`}>{event.status || '—'}</span></td><td className="mono">{event.registration_count ?? 0} / {event.capacity ?? '—'}{event.fill_rate_percent == null ? '' : ` (${event.fill_rate_percent}%)`}</td></tr>) : <tr><td className="admin-empty-cell" colSpan="5">No events found.</td></tr>}</tbody></table></div></div></div>
      <div className="admin-lower-grid"><div className="admin-card"><div className="admin-card-head"><div><h2>Database users</h2><p>{users.length} user records</p></div><span className="endpoint">users</span></div>{users.length ? <ul className="admin-user-list">{users.map(user => <li key={user.id}><span><b>{user.email || 'Email unavailable'}</b><small className="mono">{user.id}</small></span><span className="admin-role">{user.role || 'Unassigned'}</span></li>)}</ul> : <div className="admin-empty-block">No user records found.</div>}</div>
        <div className="admin-card"><div className="admin-card-head"><div><h2>Recent registrations audit</h2><p>Latest registrations across campus.</p></div><span className="endpoint">registrations · latest 50</span></div><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Reg ID</th><th>User</th><th>Event</th><th>Created</th></tr></thead><tbody>{registrations.length ? registrations.map(reg => <tr key={reg.id}><td className="mono">{reg.id}</td><td>{reg.user?.email || reg.user_id || '—'}</td><td>{reg.event?.title || reg.event_id || '—'}</td><td>{reg.created_at ? dateLabel(reg.created_at) : '—'}</td></tr>) : <tr><td className="admin-empty-cell" colSpan="4">No registrations found.</td></tr>}</tbody></table></div></div></div>
      <div className="admin-report-bottom"><span>Protected report data is loaded from the backend after administrator verification.</span><button className="text-button" onClick={signOut}>Sign out</button></div>
    </>}
  </section>;
}

createRoot(document.getElementById('root')).render(<App />);
