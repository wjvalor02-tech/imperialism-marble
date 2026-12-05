import { useEffect, useRef, useState } from 'react';
import { NATIONS } from '../../data/gameData';
import type { GameState, PlayerId } from '../../engine/types';
import { sound } from '../sound';
import Flag from './Flag';

/** 나라마다 스킬 연출의 상징 */
const ICON: Record<PlayerId, string> = { UK: '⚓', FRANCE: '💰', GERMANY: '🦅', USA: '💵' };

/**
 * 국가 스킬·매입 협정을 쓰면 화면 가운데에 잠깐 떠오르는 연출 (게임판을 누르는 데는 방해하지 않음).
 * 기록(✨·🤝 매입 협정)을 보고 띄운다. 도발은 주사위 대결 창이 연출을 대신한다.
 */
export default function SkillBurst({ game }: { game: GameState }) {
  const [show, setShow] = useState<{ id: PlayerId; title: string; icon: string; key: number } | null>(null);
  const seen = useRef(game.logSeq);
  useEffect(() => {
    const fresh = game.log.filter((l) => l.id > seen.current);
    seen.current = game.logSeq;
    const hit = [...fresh].reverse().find((l) => l.player && ((l.text.startsWith('✨') && !l.text.includes('(도발)')) || l.text.startsWith('🤝 매입 협정')));
    if (!hit || !hit.player) return;
    const skill = hit.text.match(/「(.+?)」/)?.[1];
    setShow({ id: hit.player, title: skill ?? '식민지 매입 협정', icon: skill ? ICON[hit.player] : '🤝', key: hit.id });
    sound.fanfare();
    const t = window.setTimeout(() => setShow(null), 1900);
    return () => clearTimeout(t);
  }, [game.logSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show) return null;
  return (
    <div key={show.key} className={`skill-burst burst-${show.id}`} style={{ '--owner': NATIONS[show.id].color } as React.CSSProperties} aria-live="polite">
      <span className="burst-ring" aria-hidden />
      <span className="burst-icon" aria-hidden>{show.icon}</span>
      <span className="burst-text"><Flag id={show.id} size={30} /> {NATIONS[show.id].name}<b>✨ {show.title}</b></span>
    </div>
  );
}
