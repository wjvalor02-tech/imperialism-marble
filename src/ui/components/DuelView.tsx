import { useEffect, useState } from 'react';
import { NATIONS } from '../../data/gameData';
import { josa } from '../../engine/selectors';
import type { Pending } from '../../engine/types';
import { sound } from '../sound';
import { ROLL_MS } from '../useMoveAnimation';
import Dice from './Dice';
import Flag from './Flag';

type Duel = NonNullable<Extract<Pending, { type: 'NOTICE' }>['duel']>;

/** 도발 주사위 대결: 두 나라가 주사위를 굴리고, 멈춘 뒤 승패를 보여 준다. 끝나면 onDone */
export default function DuelView({ duel, onDone }: { duel: Duel; onDone: () => void }) {
  const [rolling, setRolling] = useState(true);
  useEffect(() => {
    sound.dice();
    const t = window.setTimeout(() => { setRolling(false); onDone(); if (duel.win) sound.war(); }, ROLL_MS + 300);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const side = (id: Duel['a'], value: number, plus: number, i: number, winner: boolean) => (
    <div className={`duel-side ${!rolling ? (winner ? 'won' : 'lost') : ''}`}>
      <span className="duel-name"><Flag id={id} size={30} /> {NATIONS[id].name}</span>
      <Dice value={value} rolling={rolling} index={i} />
      <span className="duel-sum">{rolling ? '…' : plus ? `${value} + ${plus} = ${value + plus}` : `${value}`}</span>
    </div>
  );
  return (
    <div className="duel" aria-live="polite">
      {side(duel.a, duel.ga, 0, 0, duel.win)}
      <span className="duel-vs">VS</span>
      {side(duel.d, duel.dd, duel.plus, 1, !duel.win)}
      {!rolling && <p className={`duel-result ${duel.win ? 'win' : 'lose'}`}>{duel.win ? `${NATIONS[duel.a].name} 승리!` : josa(`${NATIONS[duel.d].name}이(가) 지켜 냄`)}</p>}
    </div>
  );
}
