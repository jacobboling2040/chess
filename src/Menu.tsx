import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DialogShortcut, DialogTrigger } from '@ui-sdk/react/dialog';
import { Drawer, DrawerClose, DrawerContent, DrawerHandle, DrawerTitle } from '@ui-sdk/react/drawer';
import { Field, FieldDescription, FieldLabel } from '@ui-sdk/react/field';
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/react/slider';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs';
import { Toolbar, ToolbarButton } from '@ui-sdk/react/toolbar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip';
import { THEMES } from './themes';
import { COLS, DEFS, hexOk, type AmtKey, type FlagKey, type Section } from './settings';
import { cmdCtl, menuCtl, newCtl, tipCtl } from './controllers';
import { OnlineGame, OnlinePanel } from './Online';
import { AnimPicker, PiecesPanel } from './Packs';
import {
  S, act, applyPreset, colOf, copyPgn, curPreset, emit, goto, hintOff, isMac, modeLabel, noHelp, resetAll, resetColors, save, setAmt, setColor,
  setFlag, setMenu, showView, statusText, undoOff, pickMood,
} from './store';
import { LichessGame } from './Lichess';
import { PuzzleCard } from './Puzzles';
import { IssuesView } from './Issues';
import { BackIcon, ChevronRight, CloseIcon, FirstIcon, GearIcon, HintIcon, IssueIcon, LastIcon, NextIcon, PlusIcon, PrevIcon, UndoIcon } from './icons';

const CloseMenu = () => <DrawerClose className="iconbtn" aria-label="Close menu"><CloseIcon /></DrawerClose>;

function Moves() {
  const full = S.game.history({ verbose: true }), n = S.viewPly ?? full.length;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const mv = ref.current; if (!mv) return;
    if (S.viewPly === null) mv.scrollTop = mv.scrollHeight; else mv.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  });
  // a puzzle can start with Black to move: leave White's first cell empty and number from the position's own move
  const off = full[0]?.color === 'b' ? 1 : 0, first = full[0] ? Number(full[0].before.split(' ')[5]) || 1 : 1;
  const cell = (j: number) => {
    const i = j - off, m = full[i];
    return m ? <span key={'m' + j} data-ply={i + 1} className={i === n - 1 ? 'cur' : undefined} onClick={() => goto(i + 1)}>{m.san}</span> : <span key={'m' + j} />;
  };
  const rows = [];
  for (let j = 0; j < full.length + off; j += 2) rows.push(<span key={'n' + j} className="n">{first + j / 2}.</span>, cell(j), cell(j + 1));
  return <div className="moves" ref={ref}>{rows.length ? rows : <span className="empty">Moves will appear here.</span>}</div>;
}

function ReviewNote() {
  const v = S.viewPly, full = S.game.history();
  const t = v === null ? '' : v === 0 ? 'Reviewing the starting position. Tap the board or press End to return to the game.'
    : 'Reviewing move ' + Math.ceil(v / 2) + (v % 2 ? '' : '…') + ' ' + full[v - 1] + '. Tap the board or press End to return to the game.';
  return <div className="revnote">{t}</div>;
}

function NavButton({ tip, label, off, onPress, children }: { tip: string; label: string; off: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <ToolbarButton disabled={off} aria-label={label} onClick={() => { if (!off) onPress(); }} render={<TooltipTrigger controller={tipCtl} payload={tip} />}>
      {children}
    </ToolbarButton>
  );
}

function MainView() {
  const full = S.game.history(), n = S.viewPly ?? full.length, online = S.mode === 'online', away = noHelp();
  return (
    <div className="view">
      <div className="sheethead">
        <DrawerTitle>Chess</DrawerTitle>
        <DialogTrigger controller={cmdCtl} className="cmdbtn" title="Command palette">Commands <DialogShortcut className="kbd" shortcut="mod+k" /></DialogTrigger>
        <button className="iconbtn" aria-label="Issues and feedback" title="Issues and feedback" onClick={() => showView('issues')}><IssueIcon /></button>
        <button className="iconbtn" aria-label="Settings" title="Settings" onClick={() => showView('settings')}><GearIcon /></button>
        <CloseMenu />
      </div>

      <DialogTrigger controller={newCtl} className="modecard">
        <span className="mlabel">Playing</span>
        <b>{modeLabel()}</b>
        <span className="mchange">Change <ChevronRight /></span>
      </DialogTrigger>

      <div className="statusbox" aria-live="polite">
        <div className="status"><span className="dot" style={{ background: S.game.turn() === 'w' ? 'var(--pw)' : 'var(--pb)' }} /><span>{statusText()}</span></div>
        <div className="think" id="think">{S.think}</div>
        <div className="hint" id="hinttxt">{S.hintTxt}</div>
        <div className="hint err">{S.err}</div>
      </div>

      <div className="acts">
        <DialogTrigger controller={newCtl}><PlusIcon />New game</DialogTrigger>
        {!away && <button disabled={undoOff()} onClick={act.undo}><UndoIcon />Take back</button>}
        {!away && <button disabled={hintOff()} onClick={act.hint}><HintIcon />Hint</button>}
      </div>
      {online && <OnlineGame />}
      {S.mode === 'lichess' && <LichessGame />}
      {S.mode === 'puzzle' && <PuzzleCard />}

      <Tabs value={S.tab} onValueChange={v => { if (v) { S.tab = v; emit(); } }}>
        <TabsList aria-label="Panel">
          <TabsIndicator />
          <TabsTab value="moves">Moves <span className="count">{full.length ? Math.ceil(full.length / 2) : ''}</span></TabsTab>
          {online && <TabsTab value="online">Online</TabsTab>}
        </TabsList>
        <TabsPanel value="moves" keepMounted>
          <Moves />
          <div className="navrow">
            <Toolbar className="bar" aria-label="Step through moves">
              <NavButton tip="First position (Home)" label="First position" off={n === 0} onPress={act.first}><FirstIcon /></NavButton>
              <NavButton tip="Previous move (←)" label="Previous move" off={n === 0} onPress={act.prev}><PrevIcon /></NavButton>
              <NavButton tip="Next move (→)" label="Next move" off={S.viewPly === null} onPress={act.next}><NextIcon /></NavButton>
              <NavButton tip="Current position (End)" label="Current position" off={S.viewPly === null} onPress={act.last}><LastIcon /></NavButton>
            </Toolbar>
            <button id="pgn" disabled={full.length === 0} onClick={copyPgn}>{S.pgnLabel}</button>
          </div>
          <ReviewNote />
        </TabsPanel>
        {online && <TabsPanel value="online" keepMounted><OnlinePanel /></TabsPanel>}
      </Tabs>
    </div>
  );
}

function SettingRows({ sec }: { sec: Section }) {
  const cfg = S.cfg;
  return (
    <div className="stack" data-sec={sec}>
      {DEFS.filter(x => x.sec === sec).map(x => {
        const k = x.k as FlagKey | undefined, sk = x.s?.k as AmtKey | undefined;
        return (
          <div key={k ?? sk} className={'setrow' + (x.only ? ' only' : '')}>
            {k && <label className="swrow"><Switch checked={cfg[k]} onCheckedChange={v => setFlag(k, v)}><SwitchThumb /></Switch>{x.t}</label>}
            {x.s && sk && (
              <div className="setslider">
                <div className="lvlhead"><span className="slabel">{x.only ? <b>{x.s.t}</b> : x.s.t}</span><b className="sval">{x.s.f ? x.s.f(cfg[sk]) : cfg[sk] + x.s.u}</b></div>
                <Slider min={x.s.min} max={x.s.max} value={cfg[sk]} disabled={!!k && !cfg[k]} onValueChange={v => setAmt(sk, Math.round(Number(v)))} onValueCommit={save}>
                  <SliderControl><SliderTrack><SliderIndicator /><SliderThumb aria-label={(x.t ? x.t + ': ' : '') + x.s.t} /></SliderTrack></SliderControl>
                </Slider>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ResetAll() {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return <button id="resetall" onClick={() => { if (armed) { setArmed(false); resetAll(); } else setArmed(true); }}>{armed ? 'Tap again to reset everything' : 'Reset all settings'}</button>;
}

const PRESET_BUTTONS = [['full', 'Full', 'Every effect on'], ['lite', 'Lite', 'Fewer particles; no flicker, bloom, lean or grain: easy on slower phones'], ['minimal', 'Minimal', 'Flat board, no atmosphere']] as const;

function SettingsView() {
  const preset = curPreset();
  return (
    <div className="view">
      <div className="sheethead">
        <button className="iconbtn" aria-label="Back to game" title="Back" onClick={() => showView('main')}><BackIcon /></button>
        <h2 className="sethead">Settings</h2>
        <CloseMenu />
      </div>
      <div className="presets">
        <span className="plabel">Quick looks</span>
        <div className="row" id="presets">
          {PRESET_BUTTONS.map(([p, label, title]) => <button key={p} className={preset === p ? 'on' : undefined} title={title} onClick={() => applyPreset(p)}>{label}</button>)}
        </div>
      </div>
      <Tabs id="settabs" value={S.setTab} onValueChange={v => { if (v) { S.setTab = v; emit(); } }}>
        <TabsList aria-label="Settings section">
          <TabsIndicator />
          <TabsTab value="look">Colour</TabsTab>
          <TabsTab value="pieces">Pieces</TabsTab>
          <TabsTab value="board">Board</TabsTab>
          <TabsTab value="light">Light</TabsTab>
          <TabsTab value="motion">Motion</TabsTab>
          <TabsTab value="ui">Menus</TabsTab>
        </TabsList>
        <TabsPanel value="look" keepMounted>
          <Field>
            <FieldLabel>Mood</FieldLabel>
            <SegmentedControl className="moods" value={String(S.theme)} onValueChange={v => { if (v != null) pickMood(Number(v)); }}>
              <SegmentedControlIndicator />
              {THEMES.map((t, i) => (
                <SegmentedControlItem key={t.n} value={String(i)} style={{ '--sl': t.lt, '--sd': t.dk, '--sw': t.pw, '--sb': t.pb, '--sg': t.lw, '--sbg': t.bg } as CSSProperties}>
                  <span className="sw" aria-hidden="true"><i>♞</i><i>♞</i></span><span className="mname">{t.n}</span>
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            <FieldDescription>Picking a mood clears your custom colours below.</FieldDescription>
          </Field>
          <div className="cols">
            {COLS.map(([k, l]) => (
              <label key={k} className={'col' + (hexOk(S.cfg.colors[k]) ? ' custom' : '')}>
                <input type="color" value={colOf(k)} onChange={e => { setColor(k, e.target.value); save(); }} />
                <span>{l}</span>
                <button type="button" className="colreset" aria-label={'Reset ' + l + ' to the mood'} title="Reset to the mood" onClick={e => { e.preventDefault(); setColor(k, null); save(); }}>↺</button>
              </label>
            ))}
          </div>
          <button onClick={resetColors}>Reset colours to the mood</button>
        </TabsPanel>
        <TabsPanel value="pieces" keepMounted><PiecesPanel /></TabsPanel>
        <TabsPanel value="board" keepMounted><SettingRows sec="board" /></TabsPanel>
        <TabsPanel value="light" keepMounted><SettingRows sec="light" /></TabsPanel>
        <TabsPanel value="motion" keepMounted><AnimPicker /><SettingRows sec="motion" /></TabsPanel>
        <TabsPanel value="ui" keepMounted>
          <SettingRows sec="ui" />
          <div className="keys">
            <h3>Shortcuts</h3>
            <dl>
              <dt><kbd>{isMac ? '⌘ K' : 'Ctrl K'}</kbd></dt><dd>Command palette</dd>
              <dt><kbd>N</kbd></dt><dd>New game or change mode</dd>
              <dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Step through moves</dd>
              <dt><kbd>Home</kbd> <kbd>End</kbd></dt><dd>Start / current position</dd>
            </dl>
          </div>
          <p className="hint">{S.engNote}</p>
        </TabsPanel>
      </Tabs>
      <ResetAll />
    </div>
  );
}

export function Menu() {
  const sheet = S.narrow ? { snapPoints: [0.46, 0.92], defaultSnapPoint: 0.46, modalAbove: 0.46 } : {};
  return (
    // remount when the layout flips between side panel and bottom sheet
    <Drawer key={S.narrow ? 'sheet' : 'side'} controller={menuCtl} open={S.menuOpen} onOpenChange={setMenu} side={S.narrow ? 'bottom' : 'right'} modal={false} {...sheet}>
      <DrawerContent keepMounted className="sheet">
        {S.narrow && <DrawerHandle className="handle" aria-label="Resize menu" />}
        {S.view === 'main' ? <MainView /> : S.view === 'issues' ? <IssuesView close={<CloseMenu />} /> : <SettingsView />}
        <Tooltip controller={tipCtl}>
          <TooltipContent<string> side="bottom" sideOffset={8}>{st => st.payload ?? ''}</TooltipContent>
        </Tooltip>
      </DrawerContent>
    </Drawer>
  );
}
