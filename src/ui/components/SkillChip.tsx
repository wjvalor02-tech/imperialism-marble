import { useState } from 'react';
import { NATIONS, RULES } from '../../data/gameData';
import { provokePhase, skillInfo, skillReady } from '../../engine/selectors';
import type { GameState, PlayerState } from '../../engine/types';
import Modal from './Modal';

const WHEN: Record<PlayerState['id'], string> = {
  UK: '주사위를 굴린 뒤 갈 곳을 고르는 창',
  FRANCE: '식민화를 진행하는 창',
  GERMANY: '주인 없는 땅을 확보하는 창',
  USA: '무역대금을 내는 창',
};

/** 나라 카드의 국가 스킬 표시: 누르면 설명 (사용은 해당 상황의 결정 창에서) */
export default function SkillChip({ game, player: p }: { game: GameState; player: PlayerState }) {
  const [open, setOpen] = useState(false);
  const k = skillInfo(game, p.id);
  const when = p.id === 'GERMANY' && provokePhase(game) ? '다른 나라 식민지의 무역대금을 내는 창' : WHEN[p.id];
  const ready = skillReady(game, p.id);
  const state = ready ? (p.id === 'GERMANY' && provokePhase(game) ? '준비됨 · 남의 식민지 대금 낼 때' : '준비됨') : p.lap < RULES.skillFromLap ? `${RULES.skillFromLap}바퀴 뒤부터` : `${p.skillCd}차례 뒤`;
  return (
    <>
      <div className="pkeys">
        <button className={`keychip skillchip ${ready ? 'usable' : ''}`} title="눌러서 스킬 설명 보기" onClick={() => setOpen(true)}>
          ✨ {k.name} <small>{state}</small>
        </button>
      </div>
      {open && (
        <Modal label="국가 스킬" tone="gold" onClose={() => setOpen(false)}>
          <h2 className="m-title">✨ {NATIONS[p.id].name} — {k.name}</h2>
          <p className="m-line">{k.effect}</p>
          <p className="m-line">{k.history}</p>
          <p className="m-note">지금: <b>{state}</b> · {when}에서 쓸 수 있습니다. 쓰고 나면 자기 차례로 {p.id === 'GERMANY' && provokePhase(game) ? RULES.provokeCooldown : RULES.skillCooldown}번째 차례에 다시 쓸 수 있습니다.</p>
          <div className="btn-row"><button className="btn big" onClick={() => setOpen(false)}>닫기</button></div>
        </Modal>
      )}
    </>
  );
}
