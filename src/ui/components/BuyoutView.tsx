import { RULES } from '../../data/gameData';
import { buyoutOffers, colonyPoints, getPlayer, josa, nationName, won } from '../../engine/selectors';
import type { GameState, Pending } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { COLONIES } from '../../data/gameData';

type Choose = Extract<Pending, { type: 'BUYOUT_CHOOSE' }>;
type Response = Extract<Pending, { type: 'BUYOUT_RESPONSE' }>;

/** 돈을 자금 점수로 바꾸면 몇 점인지 (소수 첫째 자리) */
const pts = (money: number) => (money / RULES.cashPerPoint).toFixed(1);

/** 매입 협정: 사는 쪽은 값을 고르고(choose), 파는 쪽은 수락·거절(response). 두 나라의 점수 변화를 함께 보여 준다 */
export default function BuyoutView({ game, pd }: { game: GameState; pd: Choose | Response }) {
  const dispatch = useGame((s) => s.dispatch);
  const name = COLONIES[pd.colonyId].name;
  const buyer = pd.type === 'BUYOUT_CHOOSE' ? game.players[game.currentIdx].id : pd.buyer;
  const owner = pd.owner;
  const lose = colonyPoints(game, owner, pd.colonyId);
  const gain = colonyPoints(game, buyer, pd.colonyId);
  const left = RULES.buyoutTries - (getPlayer(game, buyer).buyoutTries ?? 0);

  if (pd.type === 'BUYOUT_CHOOSE') {
    const money = getPlayer(game, buyer).money;
    return (
      <>
        <h2 className="m-title">🤝 매입 협정 — {name}</h2>
        <p className="m-line">무역대금은 냈습니다. {josa(`${nationName(owner)}에게 ${name}을(를)`)} 얼마에 사겠다고 제안할까요? 상대가 받아들여야 성립합니다.</p>
        <p className="m-note">{name}의 점수: {nationName(buyer)} +{gain}점 / {nationName(owner)} −{lose}점 · 돈은 {won(RULES.cashPerPoint)}마다 자금 점수 1점 · 남은 제안 {left}번</p>
        <div className="btn-row">
          {buyoutOffers(game, pd.colonyId).map((x) => (
            <button key={x} className="btn gold big" disabled={money < x} onClick={() => dispatch({ type: 'BUYOUT_OFFER', price: x })}>
              {won(x)} 제안 <small>상대 자금 +{pts(x)}점</small>
            </button>
          ))}
          <button className="btn big" onClick={() => dispatch({ type: 'BUYOUT_CANCEL' })}>제안하지 않음</button>
        </div>
      </>
    );
  }
  return (
    <>
      <h2 className="m-title">{josa(`${nationName(buyer)}이(가) ${name}을(를) 사고 싶어 합니다`)}</h2>
      <p className="m-line big-line">제안: <b>{won(pd.price)}</b></p>
      <p className="m-note">받아들이면 {nationName(owner)}: 식민지 점수 −{lose}점, 자금 점수 +{pts(pd.price)}점 · 앞으로 이곳의 무역대금은 {josa(`${nationName(buyer)}이(가)`)} 받습니다.</p>
      <div className="btn-row">
        <button className="btn primary big" onClick={() => dispatch({ type: 'RESPOND_BUYOUT', accept: true })}>받아들인다 <small>+{won(pd.price)}</small></button>
        <button className="btn big" onClick={() => dispatch({ type: 'RESPOND_BUYOUT', accept: false })}>거절한다</button>
      </div>
    </>
  );
}
