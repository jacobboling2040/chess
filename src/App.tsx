import { useEffect, useRef } from 'react';
import { DialogTrigger } from '@ui-sdk/react/dialog';
import { DrawerTrigger } from '@ui-sdk/react/drawer';
import { BoardColumn } from './Board';
import { Menu } from './Menu';
import { CommandPalette, GameDialog, NewGameDialog } from './Dialogs';
import { menuCtl, newCtl } from './controllers';
import { S, act, autoHide, dom, modeLabel, setDrawMode, useStore } from './store';
import { ArrowDrawIcon, ChevronDown, FlipIcon, MenuIcon } from './icons';

function Corner() {
  return (
    <div className="corner" data-mode={S.mode}>
      <DialogTrigger controller={newCtl} className="modechip" title="New game or change mode (N)">
        <span className="mdot" aria-hidden="true" /><span className="modetxt">{modeLabel()}</span><ChevronDown />
      </DialogTrigger>
      <button className={'iconbtn drawbtn' + (S.drawMode ? ' on' : '')} aria-label="Draw arrows and circles" aria-pressed={S.drawMode}
        title="Draw arrows and circles: tap a square for a circle, drag for an arrow" onClick={() => setDrawMode(!S.drawMode)}><ArrowDrawIcon /></button>
      <button className="iconbtn" aria-label="Flip board" title="Flip board" onClick={act.flip}><FlipIcon /></button>
      <DrawerTrigger controller={menuCtl} className="iconbtn" aria-label="Open menu" title="Menu"><MenuIcon /></DrawerTrigger>
    </div>
  );
}

export function App() {
  useStore();
  const stageRef = useRef<HTMLElement>(null);
  useEffect(() => { dom.stage = stageRef.current; return () => { dom.stage = null; }; }, []);
  return <>
    <h1 className="vh">Chess</h1>
    <main
      className={'stage' + (S.viewPly !== null ? ' reviewing' : '')}
      ref={stageRef}
      // a tap on the empty space around the board closes the menu
      onPointerDownCapture={e => { if (!(e.target as Element).closest('.boardcol')) autoHide(); }}
    >
      <BoardColumn />
    </main>
    <Corner />
    <Menu />
    <NewGameDialog />
    <CommandPalette />
    <GameDialog />
  </>;
}
