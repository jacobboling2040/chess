import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { GH, REPO, reportIssue, showView } from './store';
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

export function IssuesView({ close }: { close: ReactNode }) {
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
      <p className="mute">Found a bug or want a feature? Report it on GitHub. The current position and your browser are filled in for you.</p>
      <div className="row">
        <button className="pri grow" onClick={() => reportIssue('bug')}>Report a bug</button>
        <button className="grow" onClick={() => reportIssue('idea')}>Suggest a feature</button>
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
