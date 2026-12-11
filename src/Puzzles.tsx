import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import { DIFFICULTIES, THEMES, themeName, type Difficulty } from './puzzles';
import { S, liConnect, pzDaily, pzHint, pzNext, pzRetry, pzSetAngle, pzSetDifficulty, pzSetRated, pzSolution } from './store';

const pz = S.pz;
const isDifficulty = (v: string): v is Difficulty => (DIFFICULTIES as readonly string[]).includes(v);
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Whether results go to Lichess, and how to make them. */
function Account() {
  const me = S.li.me;
  if (!me) return <p className="mute ngwho">Not saved to Lichess. <button className="linkbtn" onClick={liConnect}>Connect Lichess to save results</button></p>;
  if (pz.perm === 'checking') return <p className="mute ngwho">Checking your Lichess connection…</p>;
  if (pz.perm === 'unknown') return <p className="mute ngwho">Lichess couldn't be reached, so results aren't saved. <button className="linkbtn" onClick={liConnect}>Connect again</button></p>;
  if (pz.perm === 'old') return <p className="mute ngwho">Lichess is connected for games only. <button className="linkbtn" onClick={liConnect}>Reconnect Lichess to save puzzle results</button></p>;
  if (pz.perm !== 'ok') return null;
  return <p className="mute ngwho">Solving as <b>{me.name}</b>. Results go to your Lichess puzzle history.</p>;
}

/** New game › Puzzles. */
export function PuzzleNewGame() {
  return (
    <div className="stack ngopts online">
      <Field>
        <FieldLabel>Theme</FieldLabel>
        <select value={pz.angle} onChange={e => pzSetAngle(e.target.value)} aria-label="Theme">
          {THEMES.map(t => <option key={t.key} value={t.key}>{t.name}</option>)}
        </select>
      </Field>
      <Field>
        <FieldLabel>Difficulty</FieldLabel>
        <select value={pz.difficulty} onChange={e => { if (isDifficulty(e.target.value)) pzSetDifficulty(e.target.value); }} aria-label="Difficulty">
          {DIFFICULTIES.map(d => <option key={d} value={d}>{cap(d)}</option>)}
        </select>
      </Field>
      {pz.perm === 'ok' && <label className="swrow"><Switch checked={pz.rated} onCheckedChange={pzSetRated}><SwitchThumb /></Switch>Rated (changes your Lichess puzzle rating)</label>}
      <Account />
      <div className="row">
        <button onClick={pzDaily}>Daily puzzle</button>
        <button className="pri grow" onClick={pzNext}>Start puzzles</button>
      </div>
    </div>
  );
}

/** The puzzle in progress, in the menu's main view. */
export function PuzzleCard() {
  const p = pz.p?.puzzle, solving = pz.state === 'solving';
  return (
    <div className="online">
      {pz.msg && <p className={'omsg' + (pz.state === 'error' ? ' bad' : '')}>{pz.msg}</p>}
      {pz.state === 'error' && <div className="row"><button className="pri" onClick={pzRetry}>Try again</button></div>}
      {p && (
        <div className="ocard">
          <div className="orow">
            <b>{pz.daily ? 'Daily puzzle' : 'Puzzle'} · {p.rating}</b>
            <a className="linkbtn" href={'https://lichess.org/training/' + encodeURIComponent(p.id)} target="_blank" rel="noopener noreferrer">View on lichess.org</a>
          </div>
          <p className="mute">{p.themes.map(themeName).join(' · ')}</p>
          {solving && (
            <div className="row">
              <button disabled={pz.busy} onClick={pzHint}>Hint</button>
              <button disabled={pz.busy} onClick={pzSolution}>View solution</button>
            </div>
          )}
          {pz.state === 'done' && <p><b>{pz.failed ? '✗ Failed' : '✓ Solved'}</b>{pz.diff !== null && <span className="mute"> · rating {pz.diff >= 0 ? '+' : ''}{pz.diff}</span>}</p>}
          <div className="row"><button className={'grow' + (pz.state === 'done' ? ' pri' : '')} onClick={pzNext}>Next puzzle</button></div>
        </div>
      )}
      {pz.perm !== 'ok' && pz.state !== 'loading' && <Account />}
    </div>
  );
}
