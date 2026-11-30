import { useState } from 'react';
import { COLONIES } from '../../data/gameData';
import { askConfirm } from '../confirm';
import { RULES } from '../../data/gameData';
import { getPlayer, josa, nationName, ownedColonies, won } from '../../engine/selectors';
import type { GameState, Pending } from '../../engine/types';
import { useGame } from '../../store/gameStore';

export default function DebtView({ game, d }: { game: GameState; d: Extract<Pending, { type: 'DEBT' }> }) {
  const dispatch = useGame((s) => s.dispatch);
  const p = getPlayer(game, d.debtor);
  const total = d.charges.reduce((x, c) => x + c.amount, 0);
  const cols = ownedColonies(game, p.id).filter((c) => !game.colonies[c].mortgage); // 담보 중인 곳은 팔거나 또 잡힐 수 없음
  const enough = p.money >= total;
  const [pick, setPick] = useState<string | null>(null);
  const price = (c: string) => Math.floor(game.colonies[c].invested * game.settings.sellRatio);
  return (
    <>
      <h2 className="m-title">{nationName(p.id)} 자금 부족</h2>
      <ul className="m-list">{d.charges.map((c, i) => <li key={i}>{c.reason}: {won(c.amount)}</li>)}</ul>
      <p className="m-line">내야 할 돈 <b>{won(total)}</b> · 가진 돈 <b className={enough ? '' : 'neg'}>{won(p.money)}</b></p>
      {cols.length > 0 && !enough && (
        <>
          <p className="m-note">식민지를 <b>담보로 잡혀</b>(투자액의 {Math.round(RULES.mortgageRatio * 100)}%, 그 식민지의 무역대금·수입으로 +10%를 갚아 나가면 되찾음) 또는 <b>팔아서</b>(투자액의 {Math.round(game.settings.sellRatio * 100)}%) 돈을 마련할 수 있습니다.</p>
          {!pick && (
            <div className="sell-grid">
              {cols.map((c) => (
                <button key={'m' + c} className="btn gold" onClick={() => dispatch({ type: 'MORTGAGE', colonyId: c })}>
                  {COLONIES[c].name} 담보 <small>+{won(Math.floor(game.colonies[c].invested * RULES.mortgageRatio))}</small>
                </button>
              ))}
            </div>
          )}
          {pick ? (
            <div className="sell-confirm">
              <p className="m-line">{josa(`${COLONIES[pick].name}을(를)`)} 국제은행에 팔고 <b>{won(price(pick))}</b>을 받을까요?</p>
              <p className="m-note">판 식민지는 주인 없는 땅이 되고, 식민지 점수도 줄어듭니다.</p>
              <div className="btn-row">
                <button className="btn primary big" onClick={() => { dispatch({ type: 'SELL_FOR_DEBT', colonyId: pick }); setPick(null); }}>매각하기</button>
                <button className="btn big" onClick={() => setPick(null)}>← 뒤로</button>
              </div>
            </div>
          ) : (
            <div className="sell-grid">
              {cols.map((c) => (
                <button key={c} className="btn" onClick={() => setPick(c)}>
                  {COLONIES[c].name} 매각 <small>+{won(price(c))}</small>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="btn-row">
        <button className="btn primary big" disabled={!enough || !!pick} onClick={() => dispatch({ type: 'PAY_DEBT' })}>{won(total)} 납부</button>
        {!enough && !pick && game.settings.noBankruptcy && <button className="btn danger big" onClick={() => askConfirm(`모자란 ${won(total - p.money)}을 국제은행에서 빌려 내고 '국제은행 관리'를 받을까요? 빚을 다 갚을 때까지 새 식민지를 확보할 수 없고, 끝날 때 남은 빚 ${won(RULES.debtScorePer)}마다 점수 −1입니다.`, () => dispatch({ type: 'RECEIVERSHIP' }), '국제은행 관리 받기')}>국제은행 관리 받기 <small>{won(total - p.money)} 빌림</small></button>}
        {!enough && !pick && !game.settings.noBankruptcy && <button className="btn danger big" onClick={() => askConfirm(josa(`${nationName(p.id)}이(가) 파산을 선언할까요? 식민지는 모두 국제은행으로 돌아가고 되돌릴 수 없습니다.`), () => dispatch({ type: 'DECLARE_BANKRUPTCY' }), '파산 선언')}>파산 선언</button>}
      </div>
    </>
  );
}
