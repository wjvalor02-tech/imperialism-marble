import { COLONIES, NATIONS, RULES } from '../../data/gameData';
import { REGION } from '../tileInfo';
import { allianceOf, assetRow, computeRanking, currentPlayer, keyById, keyTitle, monopolyRegions, nationName, ownedColonies, revoltRisk, won } from '../../engine/selectors';
import type { GameState } from '../../engine/types';
import { useState } from 'react';
import { useCardVisibility } from '../useCardVisibility';
import Flag from './Flag';
import KeyCard from './KeyCard';
import SkillChip from './SkillChip';
import Modal from './Modal';

const ACTIVE_USE = new Set(['WAR', 'SABOTAGE', 'ALLIANCE', 'BERLIN', 'RESISTANCE']);

interface Props {
  game: GameState;
  canAct: boolean;
  onUseCard: (cardId: string) => void;
}

export default function PlayerPanel({ game, canAct, onUseCard }: Props) {
  const [viewing, setViewing] = useState<{ owner: string; cardId: string } | null>(null);
  const cur = currentPlayer(game);
  const canSee = useCardVisibility(game);
  // 실시간 순위: 게임 종료 때와 같은 기준(점수 → 현금 − 대출)으로 정렬. 순위 숫자는 점수만으로 (같은 점수는 같은 순위)
  const order = computeRanking(game).map((r) => r.id);
  const scores = Object.fromEntries(game.players.map((x) => [x.id, assetRow(game, x).score]));
  const rankOf = (id: string) => 1 + game.players.filter((x) => !x.bankrupt && scores[x.id] > scores[id]).length;
  const sorted = [...game.players].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <aside className="players" aria-label="제국 현황 (점수 순위 순)">
      {sorted.map((p) => {
        const n = NATIONS[p.id];
        const row = assetRow(game, p);
        const isCur = p.id === cur.id;
        const al = allianceOf(game, p.id);
        return (
          <section key={p.id} className={`pcard ${isCur ? 'current' : ''} ${p.bankrupt ? 'bankrupt' : ''}`} style={{ '--owner': n.color } as React.CSSProperties}>
            <header>
              {!p.bankrupt && <span className={`prank r${rankOf(p.id)}`} title="실시간 점수 순위">{rankOf(p.id)}위</span>}
              <Flag id={p.id} size={26} />
              <h3>{n.name}</h3>
              {!p.bankrupt && <span className="pmoney">{won(p.money)}</span>}
              {isCur && !p.bankrupt && <span className="badge now">차례</span>}
              {p.bankrupt && <span className="badge dead">파산</span>}
            </header>
            {!p.bankrupt && (
              <>
                <dl className="pstats">
                  <div><dt>식민지</dt><dd>{ownedColonies(game, p.id).length}곳{game.fashoda.owner === p.id ? ' + 파쇼다' : ''}</dd></div>
                  <div><dt>점수</dt><dd>{row.score}점</dd></div>
                  <div><dt>바퀴</dt><dd>{p.lap}</dd></div>
                  {game.settings.diceChoice && <div><dt>선택권</dt><dd>{p.moveChoicesLeft ?? game.settings.moveChoices ?? 0}장</dd></div>}
                  {p.loan > 0 && <div><dt>남은 대출</dt><dd className="neg">{won(p.loan)}</dd></div>}
                </dl>
                <p className="pscore" title="점수 내역">
                  식민지 {row.colonies}{row.fashoda ? ' + 파쇼다 ' + RULES.victoryScore.fashoda : ''} · 단계 {row.stages}
                  {game.settings.historyBonus && <> · 역사 {row.history > 0 ? '+' : ''}{row.history}</>}
                  {game.settings.cashScore && <> · 자금 {row.cashPoints > 0 ? '+' : ''}{row.cashPoints}</>}
                </p>
                {(() => {
                  const r = revoltRisk(game, p);
                  return r.chance > 0 && r.target ? (
                    <p className="revolt-risk" title="출발을 지날 때 주사위가 이 숫자 이하이면 독립 운동이 일어납니다. 이번 바퀴에 새로 확보·개발한 식민지는 안전합니다.">
                      ✊ 독립 운동 위험 {r.chance}/6 — 출발을 지나면 {COLONIES[r.target].name}{game.colonies[r.target].mortgage ? '(담보 중)' : ''}이(가) 떨어져 나갈 수 있음
                    </p>
                  ) : null;
                })()}
                <div className="pchips">
                {game.settings.nationSkills && <SkillChip game={game} player={p} />}
                <div className="pbadges">
                  {p.skipTurns > 0 && <span className="badge warn">⛓ 라이베리아 {p.skipTurns}턴</span>}
                  {al && <span className="badge ally">🤝 {nationName(al.a === p.id ? al.b : al.a)}과 동맹</span>}
                  {p.receivership && <span className="badge warn">🏦 국제은행 관리</span>}
                  {monopolyRegions(game, p.id).map((r) => <span key={r} className="badge ally">🗺 {REGION[r as keyof typeof REGION].name} 독점</span>)}
                </div>
                {p.heldCards.length > 0 && !canSee(p.id) && (
                  <div className="pkeys"><span className="keychip hidden-keys" title="카드 내용은 그 나라만 볼 수 있습니다">🔑 황금열쇠 {p.heldCards.length}장</span></div>
                )}
                {p.heldCards.length > 0 && canSee(p.id) && (
                  <div className="pkeys">
                    {[...new Set(p.heldCards.map(keyTitle))].map((title) => {
                      const ids = p.heldCards.filter((x) => keyTitle(x) === title);
                      const id = ids[0];
                      const k = keyById(id);
                      const usable = isCur && canAct && ACTIVE_USE.has(k.effect);
                      return (
                        <button key={title} className={`keychip ${usable ? 'usable' : ''}`}
                          title="눌러서 카드 내용 보기" onClick={() => setViewing({ owner: p.id, cardId: id })}>
                          🔑 {title}{ids.length > 1 && <b className="kcount"> ×{ids.length}</b>}
                          {!ACTIVE_USE.has(k.effect) && <small>상황 시 자동</small>}
                        </button>
                      );
                    })}
                  </div>
                )}
                </div>
              </>
            )}
          </section>
        );
      })}
      {viewing && (() => {
        const k = keyById(viewing.cardId);
        const owner = game.players.find((x) => x.id === viewing.owner)!;
        const usable = owner.id === cur.id && canAct && ACTIVE_USE.has(k.effect);
        return (
          <Modal label="보관한 황금열쇠" tone="gold" onClose={() => setViewing(null)}>
            <h2 className="m-title">{NATIONS[owner.id].name}의 황금열쇠 · {keyTitle(viewing.cardId)}</h2>
            <KeyCard cardId={viewing.cardId} flip={false} front />
            <p className="m-note">{ACTIVE_USE.has(k.effect) ? '자기 차례에 주사위를 굴리기 전에 사용할 수 있습니다.' : '필요한 상황이 오면 사용할지 묻습니다.'}</p>
            <div className="btn-row">
              {usable && <button className="btn primary big" onClick={() => { setViewing(null); onUseCard(viewing.cardId); }}>지금 사용하기</button>}
              <button className="btn big" onClick={() => setViewing(null)}>닫기</button>
            </div>
          </Modal>
        );
      })()}
    </aside>
  );
}
