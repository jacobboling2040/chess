import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Color } from 'chess.js';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import {
  ABORT_AFTER, ELO0, IDLE_CLAIM, S, STALE_Q, accountSignIn, accountSignOut, cancelLobby, createLobby, goOnline, joinGame, joinQueue, leaveGame, liLive, lists, mmss, moveCount,
  myRating, needNames, needsNick, nm, num, openGame, openMenu, other, playAgain, ratingDelta, rename, resultText, saveName, setDraw, setOsec,
  setResult, stopQueue, winFor, type OnlineSection,
} from './store';

const net = S.net;
const onEnter = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter') fn(); };

function Msg() { return net.msg ? <p className="omsg">{net.msg}</p> : null; }

function NickForm() {
  const ref = useRef<HTMLInputElement>(null);
  const submit = () => { ref.current?.blur(); void saveName(ref.current?.value ?? ''); };
  return (
    <div className="ocard">
      <b>{net.myName ? 'Change your nickname' : 'Choose a nickname'}</b>
      <p className="mute">Other players see this name in games, lobbies and the leaderboard.</p>
      <div className="row">
        <input ref={ref} id="nick" maxLength={24} placeholder="Nickname" autoComplete="nickname" aria-label="Nickname" defaultValue={net.myName ?? ''} autoFocus={net.renaming} onKeyDown={onEnter(submit)} />
        <button className="pri" onClick={submit}>Save</button>
        {net.myName && <button onClick={() => rename(false)}>Cancel</button>}
      </div>
    </div>
  );
}

/* a button that asks once more before it acts */
export function SureButton({ label, sure, onConfirm }: { label: string; sure: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return <button onClick={() => { if (armed) onConfirm(); else setArmed(true); }}>{armed ? sure : label}</button>;
}

function Queueing() {
  const q = net.queue!, now = Date.now();
  const others = net.qList.filter(x => x.uid !== net.uid && !x.game && now - num(x.joined, 0) < STALE_Q).length;
  return (
    <div className="ocard searching">
      <b>Finding a {q.kind === 'ranked' ? 'ranked' : 'quick play'} opponent</b> <span>{mmss(now - q.since)}</span>
      <p className="mute">{others} other player(s) searching</p>
      <div className="row"><button onClick={() => stopQueue(false)}>Cancel</button></div>
    </div>
  );
}

function CurCard() {
  if (net.queue) return <Queueing />;
  if (!net.gid) return null;
  const d = net.game, now = Date.now(), my = net.my;
  const label = !d ? 'Loading…' : d.kind === 'ranked' ? 'Ranked game' : d.kind === 'quick' ? 'Quick play' : 'Lobby: ' + (d.name || 'Casual game');
  if (!d) return <div className="ocard"><div className="orow"><b>{label}</b><span className="badge">Code {net.gid}</span></div></div>;
  const rt = (id: string, r: number) => <>{nm(id)}{d.ranked && id && <> <span className="mute">({num(r, ELO0)})</span></>}</>;
  const opp: Color = my ? other(my) : 'w', moves = moveCount(d), idle = now - num(d.updated, now), myTurn = S.game.turn() === my;
  const dl = d.result ? ratingDelta(d) : null;
  return (
    <div className="ocard">
      <div className="orow"><b>{label}</b><span className="badge">Code {net.gid}</span></div>
      <div className="players">
        <span><i className="dot" style={{ background: 'var(--pw)' }} />{rt(d.w, d.wr)}</span>
        <span><i className="dot" style={{ background: 'var(--pb)' }} />{rt(d.b, d.br)}</span>
      </div>
      {(!d.w || !d.b) && <p className="mute">Share code <b>{net.gid}</b>, or wait for someone to join from the lobby list.</p>}
      {!my && <p className="mute">You are watching this game.</p>}
      <div className="row">
        {my && !d.result && (!d.w || !d.b) && <button onClick={cancelLobby}>Cancel lobby</button>}
        {my && !d.result && d.w && d.b && <>
          {d.draw === opp ? <>
            <button className="pri" onClick={() => void setResult('1/2-1/2', 'agreement')}>Accept draw</button>
            <button onClick={() => void setDraw('')}>Decline</button>
          </> : d.draw === my ? <button disabled>Draw offered</button> : <button onClick={() => void setDraw(my)}>Offer draw</button>}
          <SureButton label="Resign" sure="Tap again to resign" onConfirm={() => void setResult(winFor(other(my)), 'resignation')} />
          {!myTurn && moves < 2 && idle > ABORT_AFTER ? <button onClick={() => void setResult('aborted', '')}>Abort game</button>
            : !myTurn && idle > IDLE_CLAIM ? <button onClick={() => void setResult(winFor(my), 'abandonment')}>Claim win (opponent away)</button> : null}
        </>}
        {d.result && (d.kind === 'quick' || d.kind === 'ranked') && my && <button className="pri" onClick={() => playAgain(d.kind === 'ranked' ? 'ranked' : 'quick')}>Play again</button>}
        <button onClick={leaveGame}>{d.result || !my ? 'Leave' : 'Leave for now'}</button>
      </div>
      {d.result && <p className="mute">{resultText(d)}{dl !== null && ' · rating ' + (dl >= 0 ? '+' : '') + dl}</p>}
    </div>
  );
}

function IdRow() {
  const r = net.rating;
  return (
    <div className="orow">
      <span>Playing as <b>{net.myName}</b> · <b>{myRating()}</b> <span className="mute">{r ? num(r.wins, 0) + 'W ' + num(r.losses, 0) + 'L ' + num(r.draws, 0) + 'D' : 'unrated'}</span></span>
      <button onClick={() => rename(true)}>Rename</button>
    </div>
  );
}

function CodeRow({ id, label, onJoin }: { id: string; label: string; onJoin: (code: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <div className="row">
      <input id={id} maxLength={8} placeholder="Game code" autoComplete="off" autoCapitalize="characters" aria-label="Game code" value={code} onChange={e => setCode(e.target.value)} onKeyDown={onEnter(() => onJoin(code))} />
      <button onClick={() => onJoin(code)}>{label}</button>
    </div>
  );
}

function CreateLobby() {
  const [name, setName] = useState(''), [color, setColor] = useState('r'), [priv, setPriv] = useState(false);
  return (
    <details className="ocard" hidden={!net.canWrite}>
      <summary>Create a lobby</summary>
      <div className="form">
        <input maxLength={40} placeholder="Lobby name" autoComplete="off" aria-label="Lobby name" value={name} onChange={e => setName(e.target.value)} />
        <select aria-label="Your colour" value={color} onChange={e => setColor(e.target.value)}>
          <option value="r">Random colour</option><option value="w">I play White</option><option value="b">I play Black</option>
        </select>
        <label className="cbx"><input type="checkbox" checked={priv} onChange={e => setPriv(e.target.checked)} /> Private (join by code only)</label>
        <button className="pri" onClick={() => void createLobby({ name, color, priv })}>Create lobby</button>
      </div>
    </details>
  );
}

function Section({ sec }: { sec: OnlineSection }) {
  const { mine, lobbies, live } = lists();
  useEffect(() => { void needNames([...mine, ...lobbies, ...live].flatMap(g => [g.w, g.b, g.host]).concat(net.board.map(x => x.uid))); });
  if (sec === 'games') return <>
    <h3>Your games</h3>
    {mine.length ? mine.map(g => {
      const opp = g.w === net.uid ? g.b : g.w, myC: Color = g.w === net.uid ? 'w' : 'b';
      const turn: Color = moveCount(g) % 2 === 0 ? 'w' : 'b', st = !opp ? 'waiting' : turn === myC ? 'your move' : 'their move';
      return <div className="orow" key={g.id}><span>vs {opp ? nm(opp) : 'nobody yet'} <span className="mute">· {st}</span></span><button onClick={() => openGame(g.id)}>Resume</button></div>;
    }) : <p className="mute">No other games in progress. Start one from New game.</p>}
    <h3>Live games</h3>
    {live.length ? live.map(g => (
      <div className="orow" key={g.id}><span>{nm(g.w)} vs {nm(g.b)} <span className="mute">· {g.ranked ? 'ranked · ' : ''}move {Math.ceil((moveCount(g) + 1) / 2)}</span></span><button onClick={() => openGame(g.id)}>Watch</button></div>
    )) : <p className="mute">Nobody else is playing right now.</p>}
  </>;
  if (sec === 'lobbies') return <>
    {lobbies.length ? lobbies.map(g => (
      <div className="orow" key={g.id}><span>{g.name || 'Casual game'} <span className="mute">· {nm(g.host)} · {g.w ? 'you play Black' : 'you play White'}</span></span><button disabled={!net.canWrite} onClick={() => void joinGame(g.id)}>Join</button></div>
    )) : <p className="mute">No open lobbies right now. Create one below.</p>}
    <CreateLobby />
    <CodeRow id="jcode" label="Join or watch" onJoin={c => { net.msg = ''; void joinGame(c); }} />
  </>;
  return net.board.length ? (
    <table className="lb">
      <thead><tr><th>#</th><th>Player</th><th>Rating</th><th>W/L/D</th></tr></thead>
      <tbody>{net.board.map((x, i) => (
        <tr key={x.uid} className={x.uid === net.uid ? 'meRow' : undefined}><td>{i + 1}</td><td>{nm(x.uid)}</td><td>{num(x.rating, ELO0)}</td><td>{num(x.wins, 0)}/{num(x.losses, 0)}/{num(x.draws, 0)}</td></tr>
      ))}</tbody>
    </table>
  ) : <p className="mute">No ranked games yet. Play one to get on the board.</p>;
}

const isSection = (v: unknown): v is OnlineSection => v === 'games' || v === 'lobbies' || v === 'board';

/** The open game, in the menu's main view. */
export function OnlineGame() {
  const ready = net.ok && net.nameLoaded;
  const nickHere = ready && needsNick() && !(S.newOpen && S.ng.mode === 'online');
  return (
    <div id="ogame" className="online">
      <Msg />
      {!net.ok && !net.msg && <p className="mute">Connecting…</p>}
      {nickHere ? <NickForm /> : ready ? <CurCard /> : null}
    </div>
  );
}

/** Who you are and the Games / Lobbies / Leaderboard lists, in the Online tab. */
export function OnlinePanel() {
  const ready = net.ok && net.nameLoaded && !needsNick();
  return <>
    {ready && net.myName && <div id="oid" className="online"><IdRow /></div>}
    {ready && (
      <SegmentedControl value={net.osec} onValueChange={v => { if (isSection(v)) setOsec(v); }} className="seg3" aria-label="Online section">
        <SegmentedControlIndicator />
        <SegmentedControlItem value="games">Games</SegmentedControlItem>
        <SegmentedControlItem value="lobbies">Lobbies</SegmentedControlItem>
        <SegmentedControlItem value="board">Leaderboard</SegmentedControlItem>
      </SegmentedControl>
    )}
    <div id="online" className="online">{ready && <Section sec={net.osec} />}</div>
  </>;
}

/** Optional sign-in, so the rating and Lichess connection follow the player. Not offered mid-game: it reloads the page. */
function AccountRow() {
  const busy = !!net.queue || !!S.li.search || liLive() || !!(net.game && !net.game.result && net.my);
  if (net.google) return <p className="mute ngwho">Signed in with Google {!busy && <button className="linkbtn" onClick={accountSignOut}>Sign out</button>}</p>;
  if (busy) return null;
  return <div className="acct"><button onClick={accountSignIn}>Sign in with Google</button><p className="mute">Keeps your rating, Lichess connection and style on all your devices.</p></div>;
}

/** The Online pane of the New game dialog. */
export function NewGameOnline() {
  let body;
  if (!net.ok || !net.nameLoaded) body = net.msg ? null : <p className="mute">Connecting…</p>;
  else if (needsNick()) body = <NickForm />;
  else if (net.queue) body = <CurCard />;
  else body = <>
    <p className="mute ngwho">Playing as <b>{net.myName}</b> · rating <b>{myRating()}</b> <button className="linkbtn" onClick={() => rename(true)}>Rename</button></p>
    <div className="row qbtns">
      <button className="pri" disabled={!net.canWrite} onClick={() => goOnline('quick', () => { void joinQueue('quick'); openMenu('moves'); })}><b>Quick play</b><small>Anyone, unrated</small></button>
      <button className="pri alt" disabled={!net.canWrite} onClick={() => goOnline('ranked', () => { void joinQueue('ranked'); openMenu('moves'); })}><b>Ranked</b><small>Near your rating</small></button>
    </div>
    <div className="row"><button className="grow" onClick={() => goOnline('browse', () => { setOsec('lobbies'); openMenu('online'); })}>Browse lobbies &amp; live games</button></div>
    <CodeRow id="ngcode" label="Join" onJoin={c => { net.msg = ''; goOnline('code', () => void joinGame(c)); }} />
    {net.gid && net.game && !net.game.result && net.my && <p className="mute">Starting another game leaves your current one; resume it any time from Online › Games.</p>}
  </>;
  return <div id="ngonline" className="ngopts online">{net.ok && net.nameLoaded && <AccountRow />}<Msg />{body}</div>;
}
