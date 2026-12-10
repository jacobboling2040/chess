/* Settings: the Pieces tab (pick a piece set, add your own) and the animation style picker and editor in the Motion tab. */
import { useEffect, useState, type CSSProperties } from 'react';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import type { Color } from 'chess.js';
import { ANIMS, SETS, addAnimation, addPieceSet, animJson, cssUrl, glyph, importFiles, setJson, type AnimStyle, type PieceSet } from './packs';
import { tinted } from './tint';
import { S, colOf, curAnim, curSet, removePack, pickAdded, pickAnim, pickPieces, setPieceTint } from './store';

/** Two knights in a set's own style, drawn without the board's classes so any set previews correctly. */
function Preview({ s }: { s: PieceSet }) {
  const art = s.kind === 'image' && S.cfg.pieceTint ? s.art : undefined, pw = colOf('pw'), pb = colOf('pb');
  const [mine, setMine] = useState<Partial<Record<'wn' | 'bn', string>>>({});
  useEffect(() => {
    if (s.kind !== 'image' || !art) { setMine({}); return; }
    let live = true;
    Promise.all([tinted(s.img.wn, 'w', art, pw), tinted(s.img.bn, 'b', art, pb)]).then(([wn, bn]) => { if (live) setMine({ wn, bn }); }, e => console.error(e));
    return () => { live = false; };
  }, [s, art, pw, pb]);
  const one = (c: Color) => {
    const col = 'var(--p' + c + ')';
    if (s.kind === 'image') {
      const u = cssUrl(mine[(c + 'n') as 'wn'] ?? s.img[(c + 'n') as 'wn']);
      return <i className={'pv' + (s.tint ? ' tint' : '')} style={s.tint ? { '--m': u, '--c': col } as CSSProperties : { '--im': u } as CSSProperties} />;
    }
    return <i className="pv txt" style={{ fontFamily: s.kind === 'text' ? s.font : 'var(--sym)', color: col }}>{s.kind === 'text' ? s.chars.n : glyph('n')}</i>;
  };
  return <span className="chprev" aria-hidden="true">{one('w')}{one('b')}</span>;
}

/** Remove needs a second tap. */
function RemoveButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return <button type="button" className={armed ? 'sure' : undefined} aria-label={'Remove ' + name} title="Remove" onClick={() => { if (armed) onRemove(); else setArmed(true); }}>{armed ? 'Remove?' : '×'}</button>;
}

function download(s: PieceSet) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(setJson(s), null, 1)], { type: 'application/json' }));
  a.download = (s.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'pieces') + '.json';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Msg({ m }: { m: { t: string; bad?: boolean } | null }) {
  return m ? <p className={'omsg' + (m.bad ? ' bad' : '')} role="status">{m.t}</p> : null;
}
const errText = (e: unknown) => e instanceof Error ? e.message : String(e);
const names = (ids: string[], list: { id: string; name: string }[]) => ids.map(id => '“' + (list.find(o => o.id === id)?.name ?? id) + '”').join(', ');

export function PiecesPanel() {
  const cur = curSet().id;
  const [name, setName] = useState(''), [tint, setTint] = useState(false), [url, setUrl] = useState('');
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const done = (added: { kind: 'pieces' | 'anim'; id: string }[]) => {
    pickAdded(added); setName(''); setUrl('');
    setMsg({ t: 'Added ' + names(added.map(x => x.id), [...SETS, ...ANIMS]) + '.' });
  };
  return <>
    <label className="cbx"><input type="checkbox" checked={S.cfg.pieceTint} onChange={e => setPieceTint(e.target.checked)} /> Tint to mood (Cburnett to Pixel; your own sets keep their colours)</label>
    <Field>
      <FieldLabel>Piece set</FieldLabel>
      <div className="choices" role="group" aria-label="Piece set">
        {SETS.map(s => (
          <div key={s.id} className="choice">
            <button type="button" className="chbtn" aria-pressed={s.id === cur} onClick={() => pickPieces(s.id)}><Preview s={s} /><span className="mname">{s.name}</span></button>
            {s.custom && <span className="chtools">
              <button type="button" aria-label={'Download ' + s.name + ' as a pack'} title="Download as a .json pack" onClick={() => download(s)}>↓</button>
              {s.saved && <RemoveButton name={s.name} onRemove={() => removePack('pieces', s.id)} />}
            </span>}
          </div>
        ))}
      </div>
    </Field>
    <details className="ocard addpack">
      <summary>Add your own piece set</summary>
      <div className="form">
        <p className="mute">Choose 12 images named like <code>wK.svg</code>, <code>bN.png</code> or <code>white-knight.png</code>. Six images named <code>king</code>, <code>queen</code>… make one set coloured by the mood. A <code>.json</code> pack works too.</p>
        <input className="tin" value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="Name (optional)" aria-label="Name of the new set" />
        <label className="cbx"><input type="checkbox" checked={tint} onChange={e => setTint(e.target.checked)} /> Colour the pieces with the mood (for one-colour silhouettes)</label>
        <label className="filebtn">
          <input type="file" multiple accept="image/*,.svg,.json,application/json" onChange={e => {
            const files = [...(e.target.files ?? [])]; e.target.value = '';
            if (files.length) importFiles(files, { name, tint }).then(done, x => setMsg({ t: errText(x), bad: true }));
          }} />
          <span>Choose files…</span>
        </label>
        <div className="row">
          <input className="tin" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…/{c}{P}.svg" aria-label="Image URL pattern" spellCheck={false} />
          <button type="button" disabled={!url.trim()} onClick={() => {
            try { done([{ kind: 'pieces', id: addPieceSet({ name: name || 'My pieces', tint, url: url.trim() }, true) }]); }
            catch (x) { setMsg({ t: errText(x), bad: true }); }
          }}>Add from URL</button>
        </div>
        <p className="mute">In a pattern, <code>{'{c}'}</code> becomes w or b, <code>{'{P}'}</code> K Q R B N P, <code>{'{p}'}</code> the same in lower case, <code>{'{color}'}</code> white or black and <code>{'{piece}'}</code> king, queen…</p>
        <Msg m={msg} />
      </div>
    </details>
  </>;
}

const editorText = (a: AnimStyle) => { const j = animJson(a); if (!a.custom) j.name = a.name + ' (mine)'; return JSON.stringify(j, null, 2); };

export function AnimPicker() {
  const a = curAnim();
  const [text, setText] = useState(() => editorText(a)), [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  // the editor follows the picked style until you start typing in it
  useEffect(() => { if (!dirty) setText(editorText(a)); }, [a, dirty]);
  const pick = (id: string) => { setDirty(false); setMsg(null); pickAnim(id); };
  return <>
    <Field>
      <FieldLabel>Animation style</FieldLabel>
      <div className="choices" role="group" aria-label="Animation style">
        {ANIMS.map(x => (
          <div key={x.id} className="choice">
            <button type="button" className="chbtn" aria-pressed={x.id === a.id} onClick={() => pick(x.id)}><span className="mname">{x.name}</span><span className="chabout">{x.about}</span></button>
            {x.saved && <span className="chtools"><RemoveButton name={x.name} onRemove={() => removePack('anim', x.id)} /></span>}
          </div>
        ))}
      </div>
    </Field>
    <details className="ocard addpack">
      <summary>Make your own animation</summary>
      <div className="form">
        <p className="mute">
          Edit a copy of the picked style and save it under a new name (the same name saves over it). Each part is a list of keyframes:
          <b> move</b> brings the piece in from <code>{'{dx}'}</code>,<code>{'{dy}'}</code> px away, <b>leave</b> plays on a copy at the old square,
          <b> capture</b> on the taken piece, <b>intro</b> when a game starts. Also: <code>{'{sq}'}</code> square size, <code>{'{dist}'}</code> squares moved, <code>{'{lift}'}</code> a hop height.
        </p>
        <textarea value={text} onChange={e => { setText(e.target.value); setDirty(true); }} rows={14} spellCheck={false} aria-label="Animation JSON" />
        <div className="row">
          <button type="button" className="pri" onClick={() => {
            let d: unknown;
            try { d = JSON.parse(text); } catch (x) { setMsg({ t: 'That isn’t valid JSON: ' + errText(x), bad: true }); return; }
            try { const id = addAnimation(d, true); setDirty(false); pickAnim(id); setMsg({ t: 'Saved “' + curAnim().name + '”. Make a move to see it.' }); }
            catch (x) { setMsg({ t: errText(x), bad: true }); }
          }}>Save style</button>
          <button type="button" onClick={() => { setDirty(false); setText(editorText(a)); setMsg(null); }}>Start over</button>
          <label className="filebtn">
            <input type="file" accept=".json,application/json" onChange={e => {
              const f = e.target.files?.[0]; e.target.value = '';
              if (f) importFiles([f], { name: '', tint: false }).then(added => { pickAdded(added); setDirty(false); setMsg({ t: 'Added ' + names(added.map(x => x.id), [...ANIMS, ...SETS]) + '.' }); }, x => setMsg({ t: errText(x), bad: true }));
            }} />
            <span>Import .json…</span>
          </label>
        </div>
        <Msg m={msg} />
      </div>
    </details>
  </>;
}
