import { useEffect, useRef, useState } from 'react';
import type { GameState } from '../../engine/types';
import { COLONIES, RULES } from '../../data/gameData';
import { currentPlayer, leadOverRest, revoltRisk, topDeveloped } from '../../engine/selectors';
import { useGame } from '../../store/gameStore';
import Board from '../components/Board';
import CardTargetModal from '../components/CardTargetModal';
import ColonyModal from '../components/ColonyModal';
import DecisionModal from '../components/DecisionModal';
import HostPanel from '../components/HostPanel';
import PlayerPanel from '../components/PlayerPanel';
import SkillBurst from '../components/SkillBurst';
import TopBar from '../components/TopBar';
import PauseOverlay from '../components/PauseOverlay';
import { sound } from '../sound';
import { ControlContext } from '../controlContext';
import { useAiDriver } from '../useAiDriver';
import { useControl } from '../useControl';
import { useMoveAnimation } from '../useMoveAnimation';
import { useDecisionTimer } from '../useDecisionTimer';

export default function GameScreen({ game }: { game: GameState }) {
  const { disp, rolling, busy, walker } = useMoveAnimation(game);
  const [tile, setTile] = useState<number | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const [host, setHost] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const elapsed = useGame((s) => s.elapsedSec);
  const session = useGame((s) => s.session);
  const running = useGame((s) => s.timerRunning);
  const paused = session.mode === 'single' && !running && game.phase === 'PLAYING';
  const control = useControl(game);
  useAiDriver(game, busy);
  const timeLeft = useDecisionTimer(game, busy);

  // 효과음: 새 로그를 보고 판단
  const seen = useRef(game.logSeq);
  useEffect(() => {
    const fresh = game.log.filter((l) => l.id > seen.current);
    seen.current = game.logSeq;
    if (fresh.some((l) => l.text.startsWith('⚔'))) sound.war();
    else if (fresh.some((l) => l.text.startsWith('🔑'))) sound.key();
    else if (fresh.some((l) => l.kind === 'money' && l.to !== 'BANK' && l.to !== 'CHINA_POOL')) sound.coin();
  }, [game.logSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  // 종료 5분 전 알림: 띄우는 것과 닫는 것을 따로 둔다
  // (예전에는 1초마다 타이머가 갱신되며 닫기 예약이 취소돼 알림이 계속 남아 게임판을 가렸음)
  const limit = game.settings.timeLimitMinutes * 60;
  useEffect(() => {
    if (limit > 0 && limit - elapsed === 300) setToast('⏰ 수업 종료 5분 전입니다! 타이머가 끝나면 식민지 점수 1위가 승리합니다.');
  }, [elapsed, limit]);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // 조정 22: 독립 운동 위험은 모두에게 늘 보이지 않고, 그 나라를 조작하는 기기에만 상황이 바뀔 때 잠깐 띄운다
  const warned = useRef<Record<string, string>>({});
  useEffect(() => {
    if (game.phase !== 'PLAYING' || !control.canControl || game.pending) return;
    const p = currentPlayer(game);
    const risk = revoltRisk(game, p);
    const gauge = p.revoltGauge ?? 0;
    const leading = RULES.revoltLead > 0 && leadOverRest(game, p) >= RULES.revoltLead;
    const key = `${risk.chance}-${gauge}-${leading}`;
    if (warned.current[p.id] === key) return;
    warned.current[p.id] = key;
    const lines: string[] = [];
    if (risk.chance > 0 && risk.target) lines.push(`식민지가 ${RULES.revoltFrom}곳 이상이라 출발을 지나면 ${risk.chance}/6 확률로 ${COLONIES[risk.target].name}이(가) 독립할 수 있습니다.`);
    if (leading || gauge > 0) {
      const top = topDeveloped(game, p.id);
      lines.push(`독립 운동 게이지 ${gauge}/${RULES.revoltGaugeMax}${leading ? ` — 2위보다 ${RULES.revoltLead}점 이상 앞서 있어 출발을 지나면 1칸 쌓입니다` : ''}. 다 차면 ${top ? COLONIES[top].name : '가장 많이 개발된 식민지'}이(가) 1단계 내려갑니다.`);
    }
    if (lines.length) setToast(`✊ ${lines.join(' ')}`);
  }, [game.turn, game.pending, control.canControl]); // eslint-disable-line react-hooks/exhaustive-deps

  // 말이 걷는 동안에는 나라 현황·최근 사건을 이동 전 상태로 보여 주고, 도착한 뒤에 결과를 반영한다
  const shown = useRef(game);
  if (!busy) shown.current = game;

  const canAct = !game.pending && !busy && control.canControl;

  return (
    <ControlContext.Provider value={control}>
    <div className="game">
      <TopBar game={game} onHost={() => setHost(true)} />
      {timeLeft !== null && (
        <div className={`decision-timer ${timeLeft <= 10 ? 'hurry' : ''}`} role="timer" aria-label={`결정 남은 시간 ${timeLeft}초`}>
          ⏱ {timeLeft}초<small>지나면 자동 진행</small>
        </div>
      )}
      {toast && <button className="toast" role="alert" onClick={() => setToast(null)} title="눌러서 닫기">{toast} <span aria-hidden>✕</span></button>}
      <main className="game-main">
        <Board game={game} shown={shown.current} disp={disp} rolling={rolling} busy={busy} walker={walker} onTile={(i) => { if (!game.pending && !busy) setTile(i); }} />
        <PlayerPanel game={shown.current} canAct={canAct} onUseCard={setCard} />
      </main>
      <SkillBurst game={game} />
      {!busy && !host && <DecisionModal game={game} />}
      {tile !== null && !game.pending && <ColonyModal game={game} index={tile} onClose={() => setTile(null)} />}
      {card && canAct && <CardTargetModal game={game} cardId={card} onClose={() => setCard(null)} />}
      {host && <HostPanel game={game} onClose={() => setHost(false)} />}
      {paused && <PauseOverlay />}
    </div>
    </ControlContext.Provider>
  );
}
