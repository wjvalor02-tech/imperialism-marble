import { useEffect, useState } from 'react';
import { timeoutAction } from '../engine/ai';
import { actorOf } from '../engine/selectors';
import type { GameState } from '../engine/types';
import { useNet } from '../net/netStore';
import { useGame } from '../store/gameStore';

/**
 * 결정 제한시간: 결정마다(상태가 바뀔 때마다) settings.decisionTimeSec초를 센다.
 * 0초가 되면 게임을 진행하는 기기(학생 기기가 아닌 쪽)가 돈을 쓰지 않는 기본 선택으로 대신 진행한다.
 * AI가 두는 나라, 말이 움직이는 중, 진행자가 타이머를 멈춘 동안에는 세지 않는다.
 * 돌려주는 값: 남은 초 (세지 않을 때는 null)
 */
export function useDecisionTimer(game: GameState, busy: boolean): number | null {
  const limit = game.settings.decisionTimeSec ?? 0;
  const ai = useGame((s) => s.session.ai);
  const running = useGame((s) => s.timerRunning);
  const role = useNet((s) => s.role);
  const actor = actorOf(game);
  const active = limit > 0 && game.phase === 'PLAYING' && !ai.includes(actor) && !busy && running;
  const key = `${game.logSeq}:${game.pending?.type ?? 'roll'}`;
  const [left, setLeft] = useState(limit);

  useEffect(() => { setLeft(limit); }, [key, limit]);

  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setLeft((x) => Math.max(0, x - 1)), 1000);
    return () => clearInterval(t);
  }, [active, key]);

  useEffect(() => {
    if (!active || left > 0 || role === 'client') return;
    useGame.getState().dispatch(timeoutAction(useGame.getState().game!));
  }, [left, active, role]);

  return active ? left : null;
}
