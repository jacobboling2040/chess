import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { emit, GH, REPO, REPORT_LIMITS, reportEnv, S, sendReport, showView, type ReportKind } from './store';
import { BackIcon } from './icons';

type IssueState = 'open' | 'closed' | 'all';
interface Issue {
  number: number; title: string; html_url: string; state: 'open' | 'closed'; comments: number;
  created_at: string; closed_at: string | null; updated_at: string;
  labels: { name: string }[]; pull_request?: unknown;
}

/* the unauthenticated GitHub API allows 60 requests an hour per IP, so results are kept for 5 minutes */
const TTL = 5 * 60e3;
const cache: Partial<Record<IssueState, { at: number; list: Issue[] }>> = {};

function since(t: string) {
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  for (const [n, u] of [[31536000, 'y'], [2592000, 'mo'], [86400, 'd'], [3600, 'h'], [60, 'm']] as const) if (s >= n) return Math.floor(s / n) + u + ' ago';
  return 'just now';
}

async function fetchIssues(state: IssueState): Promise<Issue[]> {
  const r = await fetch('https://api.github.com/repos/' + REPO + '/issues?per_page=30&state=' + state, { headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'GitHub rate limit reached. Try again in a bit.' : 'GitHub returned ' + r.status + '.');
  return ((await r.json()) as Issue[]).filter(i => !i.pull_request);
}

function IssueRow({ i }: { i: Issue }) {
  const open = i.state === 'open';
  return (
    <a className="issrow" href={i.html_url} target="_blank" rel="noopener">
      <span className={'issdot' + (open ? ' open' : '')} aria-label={i.state} />
      <span className="isstxt">
        <b>{i.title}</b>
        <span className="mute">
          #{i.number} · {open ? 'opened ' + since(i.created_at) : 'closed ' + since(i.closed_at ?? i.updated_at)}
          {i.comments ? ' · ' + i.comments + ' comment' + (i.comments > 1 ? 's' : '') : ''}
        </span>
        {i.labels.length > 0 && <span className="isslabels">{i.labels.map(l => <span key={l.name} className="badge">{l.name}</span>)}</span>}
      </span>
    </a>
  );
}

const openForm = (k: ReportKind | null) => { S.reportKind = k; emit(); };

function ReportForm({ kind, close }: { kind: ReportKind; close: ReactNode }) {
  const bug = kind === 'bug';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [withEnv, setWithEnv] = useState(bug);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    sendReport({ kind, title, body, withEnv }).then(
      () => { setSent(true); setBusy(false); },
      (x: unknown) => { setErr(x instanceof Error ? x.message : 'Could not send the report.'); setBusy(false); },
    );
  };

  return (
    <div className="view">
      <div className="sheethead">
        <button className="iconbtn" aria-label="Back to issues" title="Back" onClick={() => openForm(null)}><BackIcon /></button>
        <h2 className="sethead">{bug ? 'Report a bug' : 'Suggest a feature'}</h2>
        {close}
      </div>
      {sent ? (
        <div className="repdone" role="status">
          <p><b>Thanks, it's sent.</b></p>
          <p className="mute">It will show up as an issue on GitHub within about 15 minutes.</p>
          <div className="row">
            <button className="pri grow" onClick={() => openForm(null)}>Back to issues</button>
          </div>
        </div>
      ) : (
        <form className="repform" onSubmit={submit}>
          <label htmlFor="reptitle">Title</label>
          <input id="reptitle" required autoFocus maxLength={REPORT_LIMITS.title} autoComplete="off" value={title} onChange={e => setTitle(e.target.value)}
            placeholder={bug ? 'e.g. Castling is blocked after undo' : 'e.g. Show captured pieces'} />
          <label htmlFor="repbody">{bug ? 'What happened?' : 'What would you like?'}</label>
          <textarea id="repbody" rows={6} maxLength={REPORT_LIMITS.body} value={body} onChange={e => setBody(e.target.value)}
            placeholder={bug ? 'What you did, what you expected, and what happened instead.' : 'What it should do and why it would help.'} />
          <label className="cbx"><input type="checkbox" checked={withEnv} onChange={e => setWithEnv(e.target.checked)} /> Include the current game and browser details</label>
          {withEnv && <details className="repenv"><summary>What gets sent</summary><pre>{reportEnv()}</pre></details>}
          <p className="mute small">Reports are posted publicly as issues on GitHub. No account needed.</p>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="row">
            <button type="submit" className="pri grow" disabled={busy || !title.trim()}>{busy ? 'Sending…' : 'Send'}</button>
            <button type="button" className="grow" onClick={() => openForm(null)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

export function IssuesView({ close }: { close: ReactNode }) {
  return S.reportKind ? <ReportForm key={S.reportKind} kind={S.reportKind} close={close} /> : <IssueList close={close} />;
}

function IssueList({ close }: { close: ReactNode }) {
  const [state, setState] = useState<IssueState>('open');
  const [list, setList] = useState<Issue[] | null>(cache.open?.list ?? null);
  const [err, setErr] = useState('');

  const load = useCallback((st: IssueState, force = false) => {
    const hit = cache[st];
    if (!force && hit && Date.now() - hit.at < TTL) { setList(hit.list); setErr(''); return () => {}; }
    let live = true;
    setList(null); setErr('');
    fetchIssues(st).then(
      l => { cache[st] = { at: Date.now(), list: l }; if (live) setList(l); },
      (e: unknown) => { if (live) setErr((e instanceof Error && !/fetch/i.test(e.message) ? e.message : 'Could not reach GitHub.') + ' You can still open the issues page below.'); },
    );
    return () => { live = false; };
  }, []);
  useEffect(() => load(state), [state, load]);

  let body: ReactNode;
  if (err) body = <p className="mute">{err}</p>;
  else if (!list) body = <p className="mute">Loading issues…</p>;
  else if (!list.length) body = <p className="mute">No {state === 'all' ? '' : state + ' '}issues. Nice.</p>;
  else body = list.map(i => <IssueRow key={i.number} i={i} />);

  return (
    <div className="view">
      <div className="sheethead">
        <button className="iconbtn" aria-label="Back to game" title="Back" onClick={() => showView('main')}><BackIcon /></button>
        <h2 className="sethead">Issues</h2>
        {close}
      </div>
      <p className="mute">Found a bug or want a feature? Tell us here and it becomes an issue on GitHub, no account needed.</p>
      <div className="row">
        <button className="pri grow" onClick={() => openForm('bug')}>Report a bug</button>
        <button className="grow" onClick={() => openForm('idea')}>Suggest a feature</button>
      </div>
      <SegmentedControl className="seg3" aria-label="Issue state" value={state} onValueChange={v => { if (v === 'open' || v === 'closed' || v === 'all') setState(v); }}>
        <SegmentedControlIndicator />
        <SegmentedControlItem value="open">Open</SegmentedControlItem>
        <SegmentedControlItem value="closed">Closed</SegmentedControlItem>
        <SegmentedControlItem value="all">All</SegmentedControlItem>
      </SegmentedControl>
      <div className="isslist" aria-live="polite">{body}</div>
      <div className="row isslinks">
        <a className="linkbtn" href={GH + '/issues'} target="_blank" rel="noopener">View all on GitHub ↗</a>
        <button className="linkbtn" onClick={() => load(state, true)}>Refresh</button>
      </div>
    </div>
  );
}
