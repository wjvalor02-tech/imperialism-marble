import { BOARD, COLONIES, NATION_SKILLS, NATIONS, SPECIAL_TILES } from '../../data/gameData';
import { colonyToll, currentPlayer, won } from '../../engine/selectors';
import type { GameState } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { tileTitle } from '../tileInfo';
import Flag from './Flag';

/** 주사위 고르기: 합계 또는 한 개만큼 — 도착할 칸을 미리 보여 주고 고르게 한다 */
export default function MoveChoiceView({ game, options, skillOptions = [] }: { game: GameState; options: number[]; skillOptions?: number[] }) {
  const dispatch = useGame((s) => s.dispatch);
  const p = currentPlayer(game);
  const sum = game.lastRoll.reduce((x, y) => x + y, 0);

  const info = (steps: number) => {
    const pos = (p.position + steps) % BOARD.length;
    const t = BOARD[pos];
    const passes = p.position + steps >= BOARD.length;
    let what: React.ReactNode = '';
    if (t.kind === 'colony') {
      const id = t.colonyId as string;
      const c = game.colonies[id];
      if (!c.owner) what = p.receivership ? '주인 없는 땅 (국제은행 관리 중이라 확보 불가)' : `주인 없는 땅 · 확보 ${won(COLONIES[id].price)}`;
      else if (c.owner === p.id) what = c.mortgage ? '내 식민지 (담보 중)' : '내 식민지 · 개발 기회';
      else what = <><Flag id={c.owner} size={14} /> {NATIONS[c.owner].name} 식민지 · 대금 {won(colonyToll(game, id))}{c.mortgage ? ' (담보 갚기로)' : ''}</>;
    } else if (t.kind === 'ethiopia') what = `${won(SPECIAL_TILES.ethiopia.fee)} 납부`;
    else if (t.kind === 'china') what = `${won(SPECIAL_TILES.china.fee)} 납부 + 황금열쇠`;
    else if (t.kind === 'liberia') what = `${SPECIAL_TILES.liberia.skipTurns}턴 휴식`;
    else if (t.kind === 'siam') what = '가장 가까운 내 식민지로 이동';
    else if (t.kind === 'fashoda') what = game.fashoda.owner && game.fashoda.owner !== p.id ? `대금 ${won(SPECIAL_TILES.fashoda.toll)} + 황금열쇠` : '황금열쇠';
    else if (t.kind === 'start') what = '출발';
    return { name: tileTitle(pos), what, passes };
  };

  const label = (steps: number) => (steps === sum ? (game.lastRoll.length > 1 ? `합계 ${game.lastRoll.join(' + ')}` : '주사위 눈') : `주사위 ${steps} 하나 · 선택권 1장`);
  const choices = [...options.map((steps) => ({ steps, skill: false })), ...skillOptions.map((steps) => ({ steps, skill: true }))];
  const left = p.moveChoicesLeft ?? game.settings.moveChoices ?? 0;

  return (
    <>
      <h2 className="m-title">어디로 갈까요?</h2>
      <p className="m-line">주사위 <b>{game.lastRoll.join(' · ')}</b> — {options.length > 1 ? <>합계만큼 가거나, <b>이동 선택권</b>(남은 {left}장)을 1장 써서 주사위 하나만큼 갈 수 있습니다.</> : '나온 눈만큼 갑니다.'}{skillOptions.length > 0 && <> 국가 스킬 <b>✨ {NATION_SKILLS[p.id].name}</b>도 쓸 수 있습니다.</>}</p>
      <div className="move-choice">
        {choices.map(({ steps, skill }) => {
          const x = info(steps);
          return (
            <button key={`${steps}${skill}`} className={`btn move-opt ${skill ? 'gold' : ''}`} onClick={() => dispatch({ type: 'MOVE_CHOOSE', steps, skill })}>
              <span className="mo-steps"><b>{steps}칸</b><small>{skill ? `✨ ${NATION_SKILLS[p.id].name}` : label(steps)}</small></span>
              <span className="mo-dest"><b>{x.name}</b><small>{x.what}</small>{x.passes && <small className="mo-start">🏁 출발 통과 (수입·개발)</small>}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
