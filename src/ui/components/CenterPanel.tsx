import { COLONIES, NATIONS } from '../../data/gameData';
import rhodesImg from '../../assets/tiles/rhodes.jpg';
import { currentPlayer, ownedColonies, won } from '../../engine/selectors';
import { redeemCost } from '../../engine/reducer';
import type { GameState } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { useControlCtx } from '../controlContext';
import { REGION } from '../tileInfo';
import Dice from './Dice';
import Piece from './Piece';

/**
 * 게임판 가운데: 제목·색 안내 / 로즈 거상(원본 PPT처럼 크게) / 최근 사건 한 줄.
 * 차례가 오면 주사위 창이 로즈 거상 위에 팝업으로 뜬다.
 */
export default function CenterPanel({ game, shown = game, rolling, busy }: { game: GameState; shown?: GameState; rolling: boolean; busy: boolean }) {
  const dispatch = useGame((s) => s.dispatch);
  const p = currentPlayer(game);
  const n = NATIONS[p.id];
  const ctl = useControlCtx();
  const mine = ctl?.canControl ?? true;
  const idle = !game.pending && !busy && mine;
  // 주사위가 구르고 말이 움직이는 동안(busy)에는 계속 보여 주고, 결정 창이 뜨면 숨김
  const showTurn = !game.pending || busy;
  // 황금열쇠 내용이 드러나는 기록(secret)은 모두가 보는 '최근'에 띄우지 않는다
  const last = [...shown.log].reverse().find((l) => l.kind !== 'turn' && !l.secret);
  const twoDice = (game.settings.diceCount ?? 1) >= 2;

  return (
    <div className="center">
      <div className="center-title">
        <h1>제국주의 마블</h1>
        <p>열강의 식민지 분할 (19세기 말~20세기 초)</p>
        <div className="region-legend">
          {Object.values(REGION).map((r) => <span key={r.name}><i style={{ background: r.color }} />{r.name}</span>)}
        </div>
      </div>

      <figure className={`center-stage ${showTurn ? 'has-pop' : ''}`}>
        <img className="rhodes-img" src={rhodesImg} alt="케이프타운에서 카이로까지 아프리카를 가로질러 선 세실 로즈 풍자화" draggable={false} />
        <figcaption>로즈 거상 — 영국 잡지 「펀치」, 1892</figcaption>

        {showTurn && (
          <div key={game.turn} className="turn-pop" style={{ '--owner': n.color } as React.CSSProperties} role="region" aria-label={`${n.name}의 차례`}>
            <div className="turn-who">
              <span className="turn-pawn"><Piece id={p.id} /></span>
              <div>
                {game.extraTurn && <small className="double-badge">더블! 한 번 더</small>}
                <strong>{n.name}</strong>
              </div>
            </div>
            <div className="dice-row">
              {game.lastRoll.length ? game.lastRoll.map((v, i) => <Dice key={i} index={i} value={v} rolling={rolling} />) : Array.from({ length: game.settings.diceCount ?? 1 }, (_, i) => <Dice key={i} index={i} value={i + 1} rolling={rolling} />)}
            </div>
            {busy && !rolling && game.lastRoll.length > 1 && (
              <p className="dice-sum">{game.lastRoll.join(' + ')} = <b>{game.lastRoll.reduce((a, b) => a + b, 0)}칸</b>{game.lastRoll.every((v) => v === game.lastRoll[0]) && <span className="dbl">더블!</span>}</p>
            )}
            {idle && p.skipTurns > 0 && !twoDice ? (
              <div className="liberia-box">
                <p>라이베리아에 묶여 있습니다 (남은 {p.skipTurns}턴)</p>
                <div className="btn-row">
                  <button className="btn primary" onClick={() => dispatch({ type: 'LIBERIA_WAIT' })}>이번 턴 쉬기</button>
                </div>
              </div>
            ) : (
              <button className="btn primary roll" disabled={!idle} onClick={() => dispatch({ type: 'ROLL_DICE' })}>
                {busy ? (rolling ? '굴리는 중…' : '이동 중…') : !mine ? ctl?.waiting : p.skipTurns > 0 ? '더블이면 탈출! 주사위 굴리기' : '주사위 굴리기'}
              </button>
            )}
            {idle && mine && p.skipTurns > 0 && game.settings.tileQuiz && (
              <button className="btn gold" onClick={() => dispatch({ type: 'LIBERIA_QUIZ' })}>📝 문제를 맞혀 탈출하기</button>
            )}
            {idle && p.skipTurns > 0 && twoDice && <p className="hint">⛓ 라이베리아에 묶여 있습니다 (남은 {p.skipTurns}턴). 더블이 나오면 바로 탈출합니다.</p>}
            {idle && ownedColonies(game, p.id).filter((c) => game.colonies[c].mortgage).map((c) => {
              const cost = redeemCost(game.colonies[c].mortgage ?? 0);
              return (
                <button key={c} className="btn gold redeem" disabled={p.money < cost} onClick={() => dispatch({ type: 'REDEEM', colonyId: c })}
                  title={p.money < cost ? '돈이 모자랍니다' : '갚을 돈을 한 번에 내고 담보를 풉니다'}>
                  🔓 {COLONIES[c].name} 담보 풀기 ({won(cost)}){p.money < cost ? ' — 돈 부족' : ''}
                </button>
              );
            })}
            {idle && p.heldCards.length > 0 && p.skipTurns === 0 && <p className="hint">보관한 황금열쇠는 나라 현황 카드에서 주사위 전에 쓸 수 있어요.</p>}
          </div>
        )}
      </figure>

      <p className="ticker" aria-live="polite">
        <b>최근</b> {last ? last.text : '주사위를 굴려 게임을 시작하세요.'}
        {shown.chinaPool > 0 && <span className="muted"> · 중국 공동 식민통치기구 적립금 {won(shown.chinaPool)}</span>}
      </p>
    </div>
  );
}
