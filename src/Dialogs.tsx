import {
  Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandItemText, CommandList, CommandSeparator,
  type CommandData,
} from '@ui-sdk/react/command';
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@ui-sdk/react/dialog';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import { levelLabel } from './levels';
import { fmtDelay } from './settings';
import { cmdCtl, newCtl } from './controllers';
import { NewGameOnline } from './Online';
import { LichessNewGame } from './Lichess';
import { PuzzleNewGame } from './Puzzles';
import { Piece } from './Board';
import { S, cmdCrumb, commandData, emit, ngSetMode, onDlgChange, onNewChange, runCmd, setCmdOpen, startNew } from './store';
import type { Mode, SideChoice } from './types';

const asMode = (v: string | null | undefined): Mode | null => v === 'ai' || v === 'local' || v === 'online' || v === 'puzzle' ? v : null;
const asSide = (v: string | null | undefined): SideChoice | null => v === 'w' || v === 'b' || v === 'r' ? v : null;
const PROMO_NAMES = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' } as const;

/* new game: the one place to pick who you play; nothing changes until Start */
export function NewGameDialog() {
  const ng = S.ng;
  return (
    <Dialog controller={newCtl} open={S.newOpen} onOpenChange={onNewChange}>
      <DialogBackdrop />
      <DialogContent className="card ngcard">
        <DialogTitle>New game</DialogTitle>
        <SegmentedControl value={ng.mode} onValueChange={v => { const m = asMode(v); if (m) ngSetMode(m); }} className="ngmodes" aria-label="Opponent">
          <SegmentedControlIndicator />
          <SegmentedControlItem value="ai"><span className="ngi" aria-hidden="true">♚︎</span><b>Stockfish</b><small>Play the computer</small></SegmentedControlItem>
          <SegmentedControlItem value="local"><span className="ngi" aria-hidden="true">♞︎</span><b>Pass &amp; play</b><small>Two players, one screen</small></SegmentedControlItem>
          <SegmentedControlItem value="online"><span className="ngi" aria-hidden="true">♜︎</span><b>Online</b><small>Quick, ranked, lobbies</small></SegmentedControlItem>
          <SegmentedControlItem value="puzzle"><span className="ngi" aria-hidden="true">♝︎</span><b>Puzzles</b><small>From Lichess</small></SegmentedControlItem>
        </SegmentedControl>

        {ng.mode === 'ai' && (
          <div className="stack ngopts">
            <Field>
              <FieldLabel>You play</FieldLabel>
              <SegmentedControl value={ng.side} onValueChange={v => { const c = asSide(v); if (c) { ng.side = c; emit(); } }} className="seg3">
                <SegmentedControlIndicator />
                <SegmentedControlItem value="w">White</SegmentedControlItem>
                <SegmentedControlItem value="b">Black</SegmentedControlItem>
                <SegmentedControlItem value="r">Random</SegmentedControlItem>
              </SegmentedControl>
            </Field>
            <Field>
              <div className="lvlhead"><FieldLabel>Strength</FieldLabel><b id="lvlname" aria-hidden="true">{levelLabel(ng.lvl)}</b></div>
              <Slider min={1} max={10} value={ng.lvl} format={v => levelLabel(v)} onValueChange={v => { ng.lvl = Math.max(1, Math.min(10, Math.round(Number(v)) || 4)); emit(); }}>
                <SliderControl><SliderTrack><SliderIndicator /><SliderThumb /></SliderTrack></SliderControl>
              </Slider>
              <div className="ticks" aria-hidden="true"><span>Beginner</span><span>Full strength</span></div>
            </Field>
            <Field>
              <div className="lvlhead"><FieldLabel>Move delay</FieldLabel><b className="lvlval" aria-hidden="true">{fmtDelay(ng.delay)}</b></div>
              <Slider min={0} max={100} value={ng.delay} format={fmtDelay} onValueChange={v => { ng.delay = Math.max(0, Math.min(100, Math.round(Number(v)) || 0)); emit(); }}>
                <SliderControl><SliderTrack><SliderIndicator /><SliderThumb /></SliderTrack></SliderControl>
              </Slider>
              <div className="ticks" aria-hidden="true"><span>Instant</span><span>10 s</span></div>
            </Field>
          </div>
        )}
        {ng.mode === 'local' && (
          <div className="stack ngopts">
            <label className="swrow"><Switch checked={ng.flip} onCheckedChange={v => { ng.flip = v; emit(); }}><SwitchThumb /></Switch>Turn the board for each player</label>
          </div>
        )}
        {ng.mode === 'online' && <><NewGameOnline /><LichessNewGame /></>}
        {ng.mode === 'puzzle' && <PuzzleNewGame />}

        {ng.warn && <p className="warn">{ng.warn}</p>}
        <div className="row ngfoot">
          <DialogClose>Cancel</DialogClose>
          {ng.mode !== 'online' && ng.mode !== 'puzzle' && <button className="pri" onClick={startNew}>{ng.sure === 'start' ? 'Abandon and start' : 'Start game'}</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Commands({ items }: { items: CommandData }) {
  return items.map((entry, i) => {
    if (typeof entry === 'string') return <CommandItem key={entry} value={entry} label={entry}><CommandItemText /></CommandItem>;
    if ('type' in entry) {
      if (entry.type === 'separator') return <CommandSeparator key={'sep' + i} />;
      return [
        i > 0 && <CommandSeparator key={'sep-' + entry.label} />,
        <CommandGroup key={entry.label}>
          <CommandGroupLabel>{entry.label}</CommandGroupLabel>
          <Commands items={entry.items} />
        </CommandGroup>,
      ];
    }
    return <CommandItem key={entry.value} value={entry.value} label={entry.label} keywords={entry.keywords} disabled={entry.disabled}><CommandItemText /></CommandItem>;
  });
}

export function CommandPalette() {
  return (
    <Dialog controller={cmdCtl} open={S.cmdOpen} onOpenChange={setCmdOpen}>
      <DialogBackdrop />
      <DialogContent className="palette">
        <DialogTitle className="vh">Command palette</DialogTitle>
        <Command
          loop
          items={commandData()}
          pages={S.cmdPages}
          onPagesChange={p => { S.cmdPages = p; emit(); }}
          query={S.cmdQuery}
          onQueryChange={q => { S.cmdQuery = q; emit(); }}
          // mode:* and New game open the New game dialog, which closes the palette itself
          onAction={v => { if (runCmd(v)) setCmdOpen(false); }}
        >
          <div className="cmdhead">
            <span className="cmdcrumb" aria-hidden="true">{cmdCrumb()}</span>
            <CommandInput aria-label="Search commands" placeholder="Type a command…" autoComplete="off" spellCheck={false} />
          </div>
          <CommandEmpty>No matching command.</CommandEmpty>
          <CommandList>{st => <Commands items={st.items} />}</CommandList>
        </Command>
        <p className="cmdfoot" aria-hidden="true"><span>↑↓ choose</span><span>↵ run</span><span>⌫ back</span><span>esc close</span></p>
      </DialogContent>
    </Dialog>
  );
}

/* promotion and game over share one dialog; its close parts carry the choice */
export function GameDialog() {
  const d = S.dlg;
  return (
    <Dialog open={S.dlgOpen} onOpenChange={(open, details) => onDlgChange(open, details.returnValue)}>
      <DialogBackdrop />
      <DialogContent className="card">
        <DialogTitle>{d?.title}</DialogTitle>
        <DialogDescription>{d?.desc}</DialogDescription>
        {d?.kind === 'promo' && (
          <div className="promo">
            {(['q', 'r', 'b', 'n'] as const).map(t => (
              <DialogClose key={t} value={t} aria-label={'Promote to ' + PROMO_NAMES[t]}>
                <Piece c={d.color} t={t} /><span className="pl">{PROMO_NAMES[t]}</span>
              </DialogClose>
            ))}
          </div>
        )}
        {d?.kind === 'over' && (
          <div className="row dlgrow">
            {d.actions.map(a => <DialogClose key={a.v} value={a.v} className={a.pri ? 'pri' : undefined}>{a.label}</DialogClose>)}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
