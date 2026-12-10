import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import { TIME_CHOICES } from './lichess';
import { S, isTimeChoice, liConnect, liDisconnect, liSetRated, liSetTime } from './store';

const li = S.li;

/** The Lichess block in New game › Online. It stands apart from our own play: no nickname, no Firebase. */
export function LichessNewGame() {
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
        <button className="pri">Play on Lichess</button>
        <p className="mute ngwho">Playing as <b>{li.me.name}</b> <button className="linkbtn" onClick={liDisconnect}>Disconnect</button></p>
      </> : <button className="pri" onClick={liConnect}>Connect Lichess to play</button>}
    </div>
  );
}
