import { useEffect, useState } from 'react';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import type { Color } from 'chess.js';
import { TIME_CHOICES, clockMs, fmtClock, resultOf, speedOf, type LiSpeed } from './lichess';
import { SureButton } from './Online';
import { S, isTimeChoice, liAbort, liCancel, liClaim, liConnect, liDisconnect, liDraw, liLive, liPlay, liPlayAgain, liRatingChange, liRatings, liResign, liSetRated, liSetTime, mmss, resultText } from './store';

const li = S.li;

/** The Lichess block in New game › Online. It stands apart from our own play: no nickname, no Firebase. */
export function LichessNewGame() {
  useEffect(() => { liRatings(); }, []);
  return (
    <div className="online linew">
      <h3>Lichess</h3>
      {li.msg && <p className="omsg">{li.msg}</p>}
      <SegmentedControl value={li.time} onValueChange={v => { if (isTimeChoice(v)) liSetTime(v); }} aria-label="Time control">
        <SegmentedControlIndicator />
        {TIME_CHOICES.map(t => <SegmentedControlItem key={t} value={t}>{t}</SegmentedControlItem>)}
      </SegmentedControl>
      <label className="swrow"><Switch checked={li.rated} onCheckedChange={liSetRated}><SwitchThumb /></Switch>Rated</label>
      {li.me ? <>
        <button className="pri" onClick={liPlay}>Play on Lichess</button>
        <p className="mute ngwho">Playing as <b>{li.me.name}</b> {!(S.mode === 'lichess' && liLive()) && <button className="linkbtn" onClick={liDisconnect}>Disconnect</button>}</p>
        <Ratings />
      </> : <button className="pri" onClick={liConnect}>Connect Lichess to play</button>}
    </div>
  );
}

const SPEEDS: [LiSpeed, string][] = [['rapid', 'Rapid'], ['classical', 'Classical']];
/** The player's Lichess ratings, the one this time control plays for in bold. */
function Ratings() {
  const p = li.perfs, on = speedOf(li.time);
  if (!p) return null;
  return <p className="mute">{SPEEDS.map(([k, label], i) => {
    const r = p[k], txt = label + ' ' + (r ? r.rating + (r.prov ? '?' : '') : '–');
    return <span key={k}>{i > 0 && ' · '}{k === on ? <b>{txt}</b> : txt}</span>;
  })}</p>;
}

/* re-render one component every `ms`, so a timer never redraws the whole app */
function useTick(ms: number, on: boolean) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => set(n => n + 1), ms); return () => clearInterval(t); }, [ms, on]);
}

/** A player's time, on their plate. */
export function Clock({ c }: { c: Color }) {
  useTick(100, liLive());
  const s = li.state;
  return s ? <span className="pclock">{fmtClock(clockMs(s, c, li.stateAt, Date.now()))}</span> : null;
}

function Buttons() {
  const s = li.state!, started = s.moves.split(' ').filter(Boolean).length >= 2;
  const mine = li.my === 'w' ? s.wdraw : s.bdraw, theirs = li.my === 'w' ? s.bdraw : s.wdraw;
  return (
    <div className="row">
      {theirs ? <>
        <button className="pri" onClick={() => liDraw(true)}>Accept draw</button>
        <button onClick={() => liDraw(false)}>Decline</button>
      </> : mine ? <button disabled>Draw offered</button> : started && <button onClick={() => liDraw(true)}>Offer draw</button>}
      {started ? <SureButton label="Resign" sure="Tap again to resign" onConfirm={liResign} /> : <button onClick={liAbort}>Abort</button>}
      {li.claimAt !== null && Date.now() >= li.claimAt && <button className="pri" onClick={liClaim}>Claim win (opponent left)</button>}
    </div>
  );
}

/** The Lichess search or game, in the menu's main view. */
export function LichessGame() {
  useTick(500, !!li.search || li.claimAt !== null);
  const s = li.state, end = s ? resultOf(s, S.game) : null;
  return (
    <div className="online">
      {li.msg && <p className="omsg">{li.msg}</p>}
      {li.search ? (
        <div className="ocard searching">
          <b>Finding a {li.time} {li.rated ? 'rated' : 'casual'} game</b> <span>{mmss(Date.now() - li.search.since)}</span>
          <div className="row"><button onClick={liCancel}>Cancel</button></div>
        </div>
      ) : li.gid ? (
        <div className="ocard">
          <div className="orow"><b>Lichess game</b><a className="linkbtn" href={'https://lichess.org/' + li.gid} target="_blank" rel="noopener noreferrer">View on lichess.org</a></div>
          {s && !end && <Buttons />}
          {end && <>
            <p className="mute">{resultText(end)}{li.ratingDiff !== null && ' · rating ' + liRatingChange(li.ratingDiff)}</p>
            <div className="row"><button className="pri" onClick={liPlayAgain}>Play again</button></div>
          </>}
        </div>
      ) : li.me && <div className="row"><button className="grow" onClick={liPlay}>Search again</button></div>}
    </div>
  );
}
