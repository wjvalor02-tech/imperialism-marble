// AI 플레이어: 지금 상태에서 AI 나라가 낼 액션을 고른다 (순수 함수, rand만 주입).
import { BOARD, COLONIES, earnsHistoryBonus, RULES, SPECIAL_TILES } from '../data/gameData';
import { QUIZZES } from '../data/quiz';
import { canApply, redeemCost } from './reducer';
import { buyoutBlock, buyoutOffers, canProvoke, colonyPoints, colonyToll, getPlayer, provokeDefense, provokePhase, provokeWins, isAllied, keyById, keyRegions, ownedColonies, resistanceTarget, skillBuyPrice, skillDevelopCost, skillReady } from './selectors';
import type { Action, GameState, PlayerId } from './types';

const RESERVE = 60; // 무역대금·통행료에 대비해 남겨 두는 돈
// 퀴즈로 2장 중 고를 때의 선호 (저항 운동은 피함)
const KEY_PREF = ['OPEN_DOOR', 'EXPLOIT', 'BERLIN', 'WAR', 'TOLL_EXEMPT', 'DEFENSE', 'SABOTAGE', 'ALLIANCE', 'LOAN', 'RESISTANCE'];

export function chooseAiAction(s: GameState, me: PlayerId, rand: () => number = Math.random): Action {
  const pd = s.pending;
  const p = getPlayer(s, me);
  const nextCost = (id: string) => COLONIES[id].stages[s.colonies[id].stage + 1].cost;

  if (!pd) {
    if (p.skipTurns > 0) {
      if (s.settings.tileQuiz) return { type: 'LIBERIA_QUIZ' }; // 문제가 더블(1/6)보다 탈출하기 쉬움
      return (s.settings.diceCount ?? 1) >= 2 ? { type: 'ROLL_DICE' } : { type: 'LIBERIA_WAIT' }; // 더블이면 탈출
    }
    for (const id of p.heldCards) {
      const k = keyById(id);
      if (k.effect === 'WAR' && p.money >= (k.cost ?? 0) + RESERVE * 2) {
        // 무역대금이 가장 비싼 적국 식민지
        const target = enemyColonies(s, me).sort((a, b) => tollOf(s, b) - tollOf(s, a))[0];
        if (target) return { type: 'USE_KEY', cardId: id, targetColonyId: target };
      }
      if (k.effect === 'SABOTAGE' && p.money >= (k.cost ?? 0) + RESERVE * 2) {
        const target = enemyColonies(s, me).filter((c) => s.colonies[c].stage > 0).sort((a, b) => tollOf(s, b) - tollOf(s, a))[0];
        if (target && tollOf(s, target) >= 25) return { type: 'USE_KEY', cardId: id, targetColonyId: target };
      }
      if (k.effect === 'ALLIANCE') {
        // 식민지를 가장 많이 가진 상대와 동맹 (내가 낼 무역대금이 줄어듦)
        const t = s.players.filter((x) => x.id !== me && !x.bankrupt && !isAllied(s, me, x.id))
          .sort((a, b) => ownedColonies(s, b.id).length - ownedColonies(s, a.id).length)[0];
        if (t) return { type: 'USE_KEY', cardId: id, targetPlayer: t.id };
      }
      if (k.effect === 'RESISTANCE' && !resistanceTarget(s, me).block) return { type: 'USE_KEY', cardId: id };
      // 조정 22: 대출 카드는 보관했다가 돈이 모자라 보일 때 쓴다
      if (k.effect === 'LOAN' && !p.receivership && p.money < RESERVE * 3) return { type: 'USE_KEY', cardId: id };
      if (k.effect === 'BERLIN' && !p.receivership) { // 국제은행 관리 중에는 쓸 수 없음
        // 살 수 있는 가장 비싼 주인 없는 아프리카 식민지
        const c = Object.keys(s.colonies).filter((x) => !s.colonies[x].owner && keyRegions(id).includes(COLONIES[x].region) && p.money - COLONIES[x].price >= RESERVE)
          .sort((a, b) => COLONIES[b].price - COLONIES[a].price)[0];
        if (c) return { type: 'USE_KEY', cardId: id, targetColonyId: c };
      }
    }
    // 여유가 있으면 담보를 되찾는다
    const red = ownedColonies(s, me).find((c) => s.colonies[c].mortgage && p.money - redeemCost(s.colonies[c].mortgage ?? 0) >= RESERVE * 2);
    if (red) return { type: 'REDEEM', colonyId: red };
    return { type: 'ROLL_DICE' };
  }

  switch (pd.type) {
    case 'BUY': {
      const price = COLONIES[pd.colonyId].price;
      // 세계 정책: 할인이 쓸 만하거나(30만원 이상 땅), 할인받아야 살 수 있을 때
      const skill = me === 'GERMANY' && skillReady(s, me) && !provokePhase(s) && (price >= 30 || p.money - price < RESERVE);
      return p.money - (skill ? skillBuyPrice(price) : price) >= RESERVE ? { type: 'BUY_COLONY', skill } : { type: 'SKIP' };
    }
    case 'DEVELOP': {
      const cost = nextCost(pd.colonyId);
      const skill = me === 'FRANCE' && skillReady(s, me) && (cost >= 30 || p.money - cost < RESERVE);
      return p.money - (skill ? skillDevelopCost(cost) : cost) >= RESERVE ? { type: 'DEVELOP_COLONY', skill } : { type: 'SKIP' };
    }
    case 'START_DEVELOP': {
      // 무역대금이 많이 오르는 곳부터
      const gain = (id: string) => COLONIES[id].stages[s.colonies[id].stage + 1].toll - tollOf(s, id);
      let left = p.money - RESERVE;
      const ids = [...pd.colonyIds].sort((a, b) => gain(b) - gain(a)).filter((id) => {
        if (left < nextCost(id)) return false;
        left -= nextCost(id);
        return true;
      });
      const lim = s.settings.startDevelopLimit ?? 0;
      const picked = lim > 0 ? ids.slice(0, lim) : ids;
      const skill = me === 'FRANCE' && skillReady(s, me) && picked.length === 1 && nextCost(picked[0]) >= 30;
      return { type: 'DEVELOP_MANY', colonyIds: picked, skill };
    }
    case 'PAY_TOLL': {
      // 매입 협정: 상대가 받아들일 만한 값(상대가 잃는 점수 + 웃돈)이 나에게도 이득일 때만
      if (buyoutBlock(s) === null) {
        const offer = aiBuyoutOffer(s, me, pd.colonyId);
        if (offer && p.money - pd.amount - offer >= RESERVE * 1.5) return { type: 'TOLL_AND_PROPOSE' };
      }
      if (canProvoke(s)) {
        const w = provokeChance(s, pd.colonyId);
        // 상대가 거부해도 그냥 내는 것보다 나을 때 (지면 2배를 낼 돈도 있어야)
        if (p.money >= pd.amount * RULES.provokeTollPenalty && w * worthTo(s, me, pd.colonyId) - (1 - w) * pd.amount * RULES.provokeTollPenalty > -pd.amount) return { type: 'PROVOKE' };
      }
      const useExempt = pd.amount >= 25 && canApply(s, { type: 'PAY_TOLL', useExempt: true });
      const skill = !useExempt && me === 'USA' && pd.amount >= 15 && p.money >= pd.amount && skillReady(s, me);
      return { type: 'PAY_TOLL', useExempt, skill };
    }
    case 'FASHODA_OFFER':
      return { type: 'FASHODA', accept: p.money >= SPECIAL_TILES.fashoda.price + RESERVE * 2 };
    case 'QUIZ_OFFER': return { type: 'TILE_QUIZ', accept: true };
    case 'QUIZ': {
      const q = QUIZZES.find((x) => x.id === pd.quizId)!;
      return { type: 'ANSWER_QUIZ', answer: rand() < 0.7 ? q.answer : !q.answer }; // 70% 정답
    }
    case 'KEY_CHOICE': {
      const rank = (id: string) => KEY_PREF.indexOf(keyById(id).effect);
      const [a, b] = pd.cardIds;
      return { type: 'CHOOSE_KEY', cardId: rank(a) <= rank(b) ? a : b };
    }
    case 'DEFENSE_PROMPT': {
      const worth = s.colonies[pd.colonyId].invested >= 60 || s.colonies[pd.colonyId].stage >= 2;
      const card = p.heldCards.find((c) => keyById(c).effect === 'DEFENSE');
      const ok = !!card && canApply(s, { type: 'RESPOND_DEFENSE', defend: true }) && p.money >= (keyById(card).cost ?? 0) + 30;
      return { type: 'RESPOND_DEFENSE', defend: worth && ok };
    }
    case 'BUYOUT_CHOOSE': {
      const offer = aiBuyoutOffer(s, me, pd.colonyId);
      return offer && p.money >= offer ? { type: 'BUYOUT_OFFER', price: offer } : { type: 'BUYOUT_CANCEL' };
    }
    case 'BUYOUT_RESPONSE':
      return { type: 'RESPOND_BUYOUT', accept: aiAcceptsBuyout(s, me, pd.colonyId, pd.price) };
    case 'PROVOKE_PROMPT': {
      // 거부했을 때 기대값(식민지를 잃을 위험 대 2배 대금)이 보상금보다 나쁘면 타협
      const w = provokeChance(s, pd.colonyId);
      const refuse = -w * worthTo(s, me, pd.colonyId) + (1 - w) * pd.toll * RULES.provokeTollPenalty;
      return { type: 'RESPOND_PROVOKE', concede: refuse < -RULES.provokeCompensation && p.money >= RULES.provokeCompensation };
    }
    case 'ALLIANCE_PROMPT': {
      // 상대가 식민지를 나보다 많이 가졌으면 수락 (내가 이득)
      return { type: 'RESPOND_ALLIANCE', accept: ownedColonies(s, pd.from).length >= ownedColonies(s, me).length };
    }
    case 'DEBT': {
      if (canApply(s, { type: 'PAY_DEBT' })) return { type: 'PAY_DEBT' };
      // 담보로 먼저 (무역대금이 가장 적은 곳부터), 그래도 모자라면 국제은행 관리 / 파산
      const m = ownedColonies(s, pd.debtor).filter((c) => !s.colonies[c].mortgage).sort((a, b) => tollOf(s, a) - tollOf(s, b))[0];
      if (m) return { type: 'MORTGAGE', colonyId: m };
      if (s.settings.noBankruptcy) return { type: 'RECEIVERSHIP' };
      const c = cheapestColony(s, pd.debtor);
      return c ? { type: 'SELL_FOR_DEBT', colonyId: c } : { type: 'DECLARE_BANKRUPTCY' };
    }
    case 'MOVE_CHOICE':
      return bestMove(s, me, pd.options, pd.skillOptions ?? []);
    case 'NOTICE':
    case 'KEY_DRAWN':
      return { type: 'ACK' };
  }
}

/** AI가 행동하기 전 기다릴 시간 (사람이 화면을 읽을 수 있게) */
export function aiDelayMs(s: GameState): number {
  const pd = s.pending;
  if (!pd) return 1100;
  if (pd.type === 'NOTICE') return Math.max(2200, (pd.minMs ?? 0) + 400);
  if (pd.type === 'KEY_DRAWN' || pd.type === 'QUIZ') return 2200;
  return 1500;
}

const tollOf = (s: GameState, id: string) => COLONIES[id].stages[s.colonies[id].stage].toll;

/**
 * 결정 제한시간이 지났을 때의 기본 선택: 돈을 쓰지 않는 쪽 (굴리기·합계 이동·넘어가기·지불·확인).
 * 빚 처리만은 게임이 멈추지 않도록 AI처럼 담보 → 국제은행 관리.
 */
export function timeoutAction(s: GameState): Action {
  const pd = s.pending;
  const p = s.players[s.currentIdx];
  if (!pd) return p.skipTurns > 0 && (s.settings.diceCount ?? 1) < 2 ? { type: 'LIBERIA_WAIT' } : { type: 'ROLL_DICE' };
  switch (pd.type) {
    case 'MOVE_CHOICE': return { type: 'MOVE_CHOOSE', steps: s.lastRoll.reduce((a, b) => a + b, 0) };
    case 'BUY': case 'DEVELOP': return { type: 'SKIP' };
    case 'START_DEVELOP': return { type: 'DEVELOP_MANY', colonyIds: [] };
    case 'PAY_TOLL': return { type: 'PAY_TOLL', useExempt: false };
    case 'FASHODA_OFFER': return { type: 'FASHODA', accept: false };
    case 'QUIZ': return { type: 'ANSWER_QUIZ', answer: false };
    case 'KEY_CHOICE': return { type: 'CHOOSE_KEY', cardId: pd.cardIds[0] };
    case 'DEFENSE_PROMPT': return { type: 'RESPOND_DEFENSE', defend: canApply(s, { type: 'RESPOND_DEFENSE', defend: true }) }; // 식민지를 잃는 쪽보다 지키는 쪽으로
    case 'QUIZ_OFFER': return { type: 'TILE_QUIZ', accept: false };
    case 'PROVOKE_PROMPT': return { type: 'RESPOND_PROVOKE', concede: false };
    case 'BUYOUT_CHOOSE': return { type: 'BUYOUT_CANCEL' };
    case 'BUYOUT_RESPONSE': return { type: 'RESPOND_BUYOUT', accept: false };
    case 'ALLIANCE_PROMPT': return { type: 'RESPOND_ALLIANCE', accept: false };
    case 'DEBT': return chooseAiAction(s, pd.debtor);
    default: return { type: 'ACK' };
  }
}

/** 주사위 고르기: 도착 칸이 가장 좋은 이동 (합계 / 선택권 / 영국 제해권) */
function bestMove(s: GameState, me: PlayerId, options: number[], skillOptions: number[]): Action {
  const p = getPlayer(s, me);
  const value = (steps: number) => {
    const pos = (p.position + steps) % BOARD.length;
    const t = BOARD[pos];
    let v = p.position + steps >= BOARD.length ? 15 : 0; // 출발 통과: 수입·개발
    if (t.kind === 'colony') {
      const id = t.colonyId as string;
      const c = s.colonies[id];
      if (!c.owner) v += !p.receivership && p.money - COLONIES[id].price >= RESERVE ? 30 : 0;
      else if (c.owner === me) v += c.mortgage ? 0 : 20;
      else v -= colonyToll(s, id);
    } else if (t.kind === 'ethiopia') v -= SPECIAL_TILES.ethiopia.fee;
    else if (t.kind === 'china') v -= SPECIAL_TILES.china.fee - 10;
    else if (t.kind === 'liberia') v -= 40;
    else if (t.kind === 'fashoda') v += s.fashoda.owner && s.fashoda.owner !== me ? 10 - SPECIAL_TILES.fashoda.toll : 10;
    return v;
  };
  // 합계 이동은 공짜, 하나만큼 이동은 선택권을 쓰므로 합계보다 충분히(25 이상) 좋을 때만
  const sum = s.lastRoll.reduce((x, y) => x + y, 0);
  const best = [...options].sort((a, b) => value(b) - value(a) || b - a)[0];
  const pick = best !== sum && value(best) - value(sum) < 25 ? sum : best;
  // 제해권은 다시 채워지므로, 합계보다 15 이상 좋고 선택권을 쓰는 것보다 못하지 않으면 먼저 쓴다
  const navy = [...skillOptions].sort((a, b) => value(b) - value(a))[0];
  if (navy !== undefined && value(navy) - value(sum) >= 15 && value(navy) >= value(pick)) return { type: 'MOVE_CHOOSE', steps: navy, skill: true };
  return { type: 'MOVE_CHOOSE', steps: pick };
}
/** 매입 제안을 받은 AI: 받는 돈의 자금 점수가 잃는 식민지 점수 + 앞으로 받을 무역대금 값어치보다 크면 수락 */
function aiAcceptsBuyout(s: GameState, me: PlayerId, colonyId: string, price: number): boolean {
  const lose = colonyPoints(s, me, colonyId) * RULES.cashPerPoint + tollOf(s, colonyId) * 2;
  return price >= lose;
}
/** AI가 낼 제안값: 상대 AI가 받아들일 가장 낮은 값 중, 나에게도 이득인 것 (없으면 null) */
function aiBuyoutOffer(s: GameState, me: PlayerId, colonyId: string): number | null {
  const gain = colonyPoints(s, me, colonyId) * RULES.cashPerPoint + tollOf(s, colonyId) * 3; // 내가 얻는 점수 + 앞으로 받을 대금
  const owner = s.colonies[colonyId].owner!;
  return buyoutOffers(s, colonyId).find((x) => aiAcceptsBuyout(s, owner, colonyId, x) && x <= gain) ?? null;
}
/** 도발 대결에서 독일이 이길 확률 */
function provokeChance(s: GameState, colonyId: string): number {
  const plus = provokeDefense(s, colonyId);
  let win = 0;
  for (let g = 1; g <= 6; g++) for (let d = 1; d <= 6; d++) if (provokeWins(g, d, plus)) win++;
  return win / 36;
}
/** AI가 보는 식민지의 값어치(만원): 투자액 + 점수 1점당 20 */
function worthTo(s: GameState, id: PlayerId, colonyId: string): number {
  const c = s.colonies[colonyId];
  const bonus = s.settings.historyBonus && earnsHistoryBonus(id, colonyId) ? (id === 'UK' || id === 'FRANCE' ? RULES.historyBonus.own : RULES.historyBonus.block) : 0;
  return c.invested + 20 * (1 + c.stage + bonus);
}
const enemyColonies = (s: GameState, me: PlayerId) =>
  Object.keys(s.colonies).filter((c) => s.colonies[c].owner && s.colonies[c].owner !== me);
const cheapestColony = (s: GameState, me: PlayerId) =>
  ownedColonies(s, me).sort((a, b) => s.colonies[a].invested - s.colonies[b].invested)[0];

