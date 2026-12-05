import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GameState, PlayerId } from '../../engine/types';

/** 칸 위 연출: 제해권은 파도, 자본 수출은 금화, 세계 정책은 독수리(도발은 칼), 달러 외교는 흩날리는 달러, 매입 협정은 악수 */
const PIECES: Record<PlayerId, string[]> = {
  UK: ['⚓'],
  FRANCE: ['🪙', '🪙', '💰', '🪙', '🪙', '🪙'],
  GERMANY: ['🦅'],
  USA: ['💵', '💵', '💵', '💵', '💵', '💵', '💵'],
};

/**
 * 게임판 칸 위에 잠깐 겹치는 스킬 연출. 기록의 tile을 보고 그 칸의 화면 위치에 띄운다.
 * 결과 창(어두운 배경)보다 위에 그려야 보이므로 body에 붙여 고정 위치로 그린다 (누르는 데는 방해하지 않음).
 */
export default function TileFx({ game }: { game: GameState }) {
  const [fx, setFx] = useState<{ tile: number; kind: string; pieces: string[]; key: number; rect: DOMRect } | null>(null);
  const seen = useRef(game.logSeq);
  useEffect(() => {
    const fresh = game.log.filter((l) => l.id > seen.current);
    seen.current = game.logSeq;
    const hit = [...fresh].reverse().find((l) => l.tile !== undefined && l.player && (l.text.startsWith('✨') || l.text.startsWith('🤝 매입')));
    if (!hit || hit.tile === undefined || !hit.player) return;
    const buyout = hit.text.startsWith('🤝');
    const provoke = hit.text.includes('(도발)');
    const kind = buyout ? 'buyout' : provoke ? 'provoke' : hit.player;
    const pieces = buyout ? ['🤝', '✨', '✨', '✨'] : provoke ? ['⚔'] : PIECES[hit.player];
    const el = document.querySelectorAll('.board > .tile')[hit.tile];
    if (!el) return;
    setFx({ tile: hit.tile, kind, pieces, key: hit.id, rect: el.getBoundingClientRect() });
  }, [game.logSeq]); // eslint-disable-line react-hooks/exhaustive-deps
  // 연출은 2.4초 뒤 반드시 지운다 (그 사이 기록이 더 쌓여도 타이머가 취소되지 않게 따로 둔다)
  const key = fx?.key;
  useEffect(() => {
    if (key === undefined) return;
    const t = window.setTimeout(() => setFx((f) => (f?.key === key ? null : f)), 2400);
    return () => clearTimeout(t);
  }, [key]);

  if (!fx) return null;
  const r = fx.rect;
  return createPortal(
    <div key={fx.key} className={`tile-fx fx-${fx.kind}`} aria-hidden
      style={{ left: r.left, top: r.top, width: r.width, height: r.height, '--tw': `${r.width}px` } as React.CSSProperties}>
      {fx.kind === 'UK' && <><i className="wave w1" /><i className="wave w2" /><i className="wave w3" /></>}
      {fx.pieces.map((x, i) => <span key={i} className="fx-p" style={{ '--i': i, '--n': fx.pieces.length } as React.CSSProperties}>{x}</span>)}
    </div>,
    document.body,
  );
}
