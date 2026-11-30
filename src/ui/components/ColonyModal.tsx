import { BOARD, COLONIES, NATIONS, RULES, SPECIAL_TILES, historicalNation } from '../../data/gameData';
import { canApply, redeemCost } from '../../engine/reducer';
import { colonyToll, currentPlayer, josa, won } from '../../engine/selectors';
import { useGame } from '../../store/gameStore';
import { useControlCtx } from '../controlContext';
import type { GameState } from '../../engine/types';
import { tileImage, tileTitle } from '../tileInfo';
import Flag from './Flag';
import Modal from './Modal';
import StageTable from './StageTable';

/** 칸을 눌렀을 때 보는 식민지/특수칸 카드 */
export default function ColonyModal({ game, index, onClose }: { game: GameState; index: number; onClose: () => void }) {
  const dispatch = useGame((s) => s.dispatch);
  const ctl = useControlCtx();
  const t = BOARD[index];
  if (t.kind === 'colony') {
    const id = t.colonyId as string;
    const col = COLONIES[id];
    const c = game.colonies[id];
    return (
      <Modal label={col.name} tone="history" wide onClose={onClose}>
        <h2 className="m-title">{col.name} <span className="sub">{col.region === 'africa' ? '아프리카' : col.region === 'asia' ? '아시아' : '오세아니아'} · {won(col.price)}</span></h2>
        <p className="m-owner">
          {c.owner ? <><Flag id={c.owner} size={18} /> 지금 {NATIONS[c.owner].name}의 식민지</> : '아직 주인이 없습니다'}
          {c.earned > 0 && <span> · 지금까지 빠져나간 무역대금 {won(c.earned)}</span>}
        </p>
        <p className="m-line">{col.history}</p>
        <p className="m-note">실제 역사에서의 지배국: <b>{col.historicalRuler}</b>{game.settings.historyBonus && historicalNation(id) && ['UK', 'FRANCE'].includes(historicalNation(id)!) && <> · 역사 보너스: {josa(`${NATIONS[historicalNation(id)!].name}이(가)`)} 가지면 +{RULES.historyBonus.own}점, 독일·미국이 차지하면 '저지' +{RULES.historyBonus.block}점</>}</p>
        <StageTable colonyId={id} current={c.owner ? c.stage : -1} />
        {c.owner && colonyToll(game, id) > col.stages[c.stage].toll && <p className="m-note">🗺 지역 독점 — 무역대금 {won(colonyToll(game, id))} ({RULES.monopolyMultiplier}배)</p>}
        {c.mortgage ? <p className="m-note">🏦 담보 중 — 갚을 돈 {won(c.mortgage)}. 이 식민지의 무역대금·식민지 수입이 먼저 담보 갚기에 쓰이고, 다 갚으면 저절로 되찾습니다. 담보 중에는 개발할 수 없습니다.</p> : null}
        {c.owner === currentPlayer(game).id && (ctl?.canControl ?? true) && !game.pending && (
          <div className="btn-row">
            {!c.mortgage
              ? <button className="btn gold" disabled={!canApply(game, { type: 'MORTGAGE', colonyId: id })} onClick={() => dispatch({ type: 'MORTGAGE', colonyId: id })}>🏦 담보로 {won(Math.floor(c.invested * RULES.mortgageRatio))} 빌리기</button>
              : <button className="btn primary" disabled={!canApply(game, { type: 'REDEEM', colonyId: id })} onClick={() => dispatch({ type: 'REDEEM', colonyId: id })}>🔓 {won(redeemCost(c.mortgage))} 내고 되찾기</button>}
          </div>
        )}
      </Modal>
    );
  }
  const info = t.kind === 'start' ? null : SPECIAL_TILES[t.kind];
  const img = tileImage(index);
  return (
    <Modal label={tileTitle(index)} tone="history" onClose={onClose}>
      {img && <img className="m-img" src={img.src} alt={img.alt} />}
      <h2 className="m-title">{tileTitle(index)}</h2>
      {info ? (
        <>
          <p className="m-line">{info.text}</p>
          <p className="m-note">{info.historyNote}</p>
          {t.kind === 'fashoda' && game.fashoda.owner && <p className="m-owner"><Flag id={game.fashoda.owner} size={18} /> {NATIONS[game.fashoda.owner].name} 점령 중 · 무역대금 {won(SPECIAL_TILES.fashoda.toll)}</p>}
        </>
      ) : (
        <p className="m-line">1바퀴 돌 때마다(출발을 지날 때마다) 통행료 {won(game.settings.passStartToll)}을 국제은행에 냅니다. 대출이 있으면 {won(game.settings.loanRepayment)}씩 함께 갚습니다.</p>
      )}
    </Modal>
  );
}
