/* The 3D board component. Loaded on demand (three.js is only downloaded when the 3D board is on). */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { board3d, boardMounted, emit } from '../store';
import { createScene, type Scene3D } from './scene';

export default function Board3D() {
  const host = useRef<HTMLDivElement>(null), sc = useRef<Scene3D | null>(null);
  useEffect(() => {
    const el = host.current!;
    let s: Scene3D;
    try { s = createScene(el); }
    catch (e) { board3d.failed = 'The 3D board needs WebGL, which this browser could not start' + (e instanceof Error && e.message ? ' (' + e.message + ')' : '') + '. Showing the 2D board.'; emit(); return; }
    sc.current = s; board3d.api = s; s.sync(); boardMounted();
    const ro = new ResizeObserver(() => s.resize()); ro.observe(el);
    return () => { ro.disconnect(); if (board3d.api === s) board3d.api = null; sc.current = null; s.dispose(); };
  }, []);
  // after every store render, bring the scene up to date
  useLayoutEffect(() => { sc.current?.sync(); });
  return <div className="b3d" ref={host} role="img" aria-label="Chess board (3D). Turn off Settings › Board › 3D board for the board screen readers can read square by square." />;
}
