import { BOARD, BUYOUT_INFO, COLONIES, GERMANY_PROVOKE, RULES, SPECIAL_TILES } from '../data/gameData';
import { QUIZZES } from '../data/quiz';
import { addLog, declareBankrupt, transfer } from './money';
import { randInt, shuffle } from './rng';
import {
  assetRow, colonyToll, computeRanking, currentPlayer, getPlayer, investmentFor, isAllied, josa, keyById, keyRegions, keyTitle, resistanceTarget,
  buyoutBlock, buyoutOffers, canProvoke, nationName, provokeDefense, provokeWins, provokePhase, skillBuyPrice, skillDevelopCost, skillInfo, skillReady, skillRefund, tileName, won,
  revoltRisk, leadOverRest, topDeveloped,
} from './selectors';
import { emptyColony } from './setup';
import type { Action, Charge, Continuation, GameState, Pending, PlayerId, PlayerState } from './types';

const BOARD_SIZE = BOARD.length;

/**
 * 순수 reducer: (state, action) => newState.
 * 규칙상 불가능한 액션이면 원래 state를 그대로 돌려준다.
 */
export function reduce(prev: GameState, action: Action): GameState {
  const s = structuredClone(prev);
  return apply(s, action) ? s : prev;
}

/** 지금 이 액션이 유효한지 (버튼 활성화 판단용) */
export function canApply(s: GameState, action: Action): boolean {
  return reduce(s, action) !== s;
}

function apply(s: GameState, a: Action): boolean {
  if (a.type === 'GO_REFLECTION') {
    if (s.phase !== 'GAME_OVER') return false;
    s.phase = 'REFLECTION';
    return true;
  }
  if (s.phase !== 'PLAYING') return false;
  const p = currentPlayer(s);
  const pd = s.pending;

  switch (a.type) {
    // ── 차례 시작 ──────────────────────────────
    case 'ROLL_DICE': {
      if (pd) return false;
      const n = s.settings.diceCount ?? 1;
      if (p.skipTurns > 0 && n < 2) return false; // 주사위 1개면 더블이 없으니 쉬기만
      const dice = Array.from({ length: n }, () => randInt(s, 1, 6));
      s.lastRoll = dice;
      const steps = dice.reduce((x, y) => x + y, 0);
      const double = dice.length >= 2 && dice.every((v) => v === dice[0]);
      if (p.skipTurns > 0) {
        // 라이베리아: 더블이면 바로 탈출해 나온 눈만큼 이동(추가 굴림 없음), 아니면 한 턴 소모
        s.bonusRoll = false;
        if (!double) {
          p.skipTurns -= 1;
          s.rollSeq = (s.rollSeq ?? 0) + 1;
          addLog(s, { kind: 'event', player: p.id, text: `⛓ ${nationName(p.id)} 주사위 ${dice.join('+')} — 더블이 아니라 라이베리아에 머묾 (남은 ${p.skipTurns}턴)` });
          notice(s, {
            tone: 'info', icon: '⛓', title: '라이베리아 탈출 실패',
            lines: [`주사위 ${dice.join(' · ')} — 더블이 아닙니다.`, p.skipTurns ? `남은 ${p.skipTurns}턴. 다음 차례에 다시 굴려 보세요.` : '다음 차례부터는 자유롭게 움직입니다.'],
            then: 'END_TURN',
          });
          return true;
        }
        p.skipTurns = 0;
        addLog(s, { kind: 'event', player: p.id, text: `🎉 ${nationName(p.id)} 더블(${dice.join('+')})! 라이베리아 탈출 → ${steps}칸` });
      } else {
        s.bonusRoll = double && s.settings.doubleRollAgain;
        const canSingle = s.settings.diceChoice && dice.length >= 2 && (p.moveChoicesLeft ?? s.settings.moveChoices ?? 0) > 0;
        const navy = p.id === 'UK' && skillReady(s, p.id);
        if (canSingle || navy) {
          // 주사위 고르기: 합계 또는 한 개만큼 — 먼저 굴림만 보여 주고 이동할 칸을 고르게 한다
          s.rollSeq = (s.rollSeq ?? 0) + 1;
          const options = canSingle ? [...new Set([steps, ...dice])].sort((x, y) => y - x) : [steps];
          addLog(s, { kind: 'event', player: p.id, text: `🎲 ${nationName(p.id)} 주사위 ${dice.join('+')}${s.bonusRoll ? ' (더블! 한 번 더)' : ''}` });
          const shift = [steps + RULES.skillUkShift, steps - RULES.skillUkShift].filter((x) => x > 0);
          s.pending = { type: 'MOVE_CHOICE', options, ...(navy ? { skillOptions: shift } : {}) };
          return true;
        }
        addLog(s, { kind: 'event', player: p.id, text: `🎲 ${nationName(p.id)} 주사위 ${dice.join('+')} → ${steps}칸${s.bonusRoll ? ' (더블! 한 번 더)' : ''}` });
      }
      const charges = moveSteps(s, p, steps, 'dice');
      processCharges(s, p.id, charges, afterMove(s));
      return true;
    }
    case 'MOVE_CHOOSE': {
      if (pd?.type !== 'MOVE_CHOICE') return false;
      if (a.skill) {
        if (p.id !== 'UK' || !skillReady(s, p.id) || !pd.skillOptions?.includes(a.steps)) return false;
        s.pending = null;
        const first = spendSkill(s, p, `합계 ${s.lastRoll.reduce((x, y) => x + y, 0)}칸 대신 ${a.steps}칸 이동`, (p.position + a.steps) % BOARD_SIZE);
        const moved = moveSteps(s, p, a.steps, 'walk');
        processCharges(s, p.id, moved, first ? 'SKILL_NOTE' : afterMove(s));
        return true;
      }
      if (!pd.options.includes(a.steps)) return false;
      const sumSteps = s.lastRoll.reduce((x, y) => x + y, 0);
      const single = a.steps !== sumSteps;
      if (single) {
        // 주사위 하나만큼 가려면 이동 선택권 1장을 쓴다
        const left = p.moveChoicesLeft ?? s.settings.moveChoices ?? 0;
        if (left <= 0) return false;
        p.moveChoicesLeft = left - 1;
      }
      s.pending = null;
      addLog(s, { kind: 'event', player: p.id, text: single
        ? `🧭 ${nationName(p.id)}, 이동 선택권으로 주사위 하나(${a.steps})만큼 이동 (합계 ${sumSteps}칸 대신 · 남은 선택권 ${p.moveChoicesLeft}장)`
        : `🧭 ${nationName(p.id)}, 합계 ${sumSteps}칸 이동` });
      const charges = moveSteps(s, p, a.steps, 'walk');
      processCharges(s, p.id, charges, afterMove(s));
      return true;
    }
    case 'MORTGAGE': {
      // 자기 차례 주사위 전, 또는 빚을 갚아야 할 때 (빚진 나라의 식민지)
      const c = s.colonies[a.colonyId];
      const who = pd?.type === 'DEBT' ? pd.debtor : !pd ? p.id : null;
      if (!c || !who || c.owner !== who || c.mortgage) return false;
      const amount = Math.floor(c.invested * RULES.mortgageRatio);
      if (amount <= 0) return false;
      transfer(s, 'BANK', who, amount, `${COLONIES[a.colonyId].name} 담보 대출`);
      c.mortgage = Math.ceil(amount * (1 + RULES.mortgageInterest)); // 갚을 돈 (이자 포함)
      addLog(s, { kind: 'event', player: who, text: `🏦 ${nationName(who)}, ${COLONIES[a.colonyId].name}을(를) 담보로 ${won(amount)} 대출 (갚을 돈 ${won(c.mortgage)} — 이 식민지의 무역대금·수입으로 갚아 나감)` });
      return true;
    }
    case 'REDEEM': {
      const c = s.colonies[a.colonyId];
      if (pd || !c || c.owner !== p.id || !c.mortgage) return false;
      const cost = c.mortgage;
      if (p.money < cost) return false;
      transfer(s, p.id, 'BANK', cost, `${COLONIES[a.colonyId].name} 담보 되찾기`);
      c.mortgage = 0;
      addLog(s, { kind: 'event', player: p.id, text: `🔓 ${nationName(p.id)}, ${COLONIES[a.colonyId].name} 담보를 되찾음` });
      return true;
    }
    case 'LIBERIA_QUIZ': {
      if (pd || p.skipTurns <= 0 || !s.settings.tileQuiz) return false;
      s.pending = { type: 'QUIZ', quizId: QUIZZES[randInt(s, 0, QUIZZES.length - 1)].id, purpose: 'liberia' };
      return true;
    }
    case 'TILE_QUIZ': {
      if (pd?.type !== 'QUIZ_OFFER') return false;
      if (a.accept) s.pending = { type: 'QUIZ', quizId: QUIZZES[randInt(s, 0, QUIZZES.length - 1)].id, purpose: pd.tile };
      else if (pd.tile === 'china') chinaFee(s);
      else ethiopiaFee(s);
      return true;
    }
    case 'LIBERIA_WAIT': {
      if (pd || p.skipTurns <= 0) return false;
      p.skipTurns -= 1;
      addLog(s, { kind: 'event', player: p.id, text: `⛓ ${nationName(p.id)} 라이베리아에서 대기 (남은 ${p.skipTurns}턴)` });
      endTurn(s);
      return true;
    }

    // ── 칸 결정 ──────────────────────────────
    case 'BUY_COLONY': {
      if (pd?.type !== 'BUY') return false;
      const col = COLONIES[pd.colonyId];
      if (a.skill && (p.id !== 'GERMANY' || !skillReady(s, p.id) || provokePhase(s))) return false;
      const price = a.skill ? skillBuyPrice(col.price) : col.price;
      if (p.money < price) return false;
      const reflect = skillReflect(s, p); // 확보하면 빈 땅 수가 바뀌므로 먼저 구해 둔다
      const first = a.skill && spendSkill(s, p, `${col.name}을(를) ${won(col.price)} → ${won(price)}에 확보`);
      transfer(s, p.id, 'BANK', price, `${col.name} 확보`);
      const c = s.colonies[pd.colonyId];
      c.owner = p.id;
      c.stage = 0;
      c.invested = price;
      c.lastDevelopedLap = p.lap;
      if (!c.everOwned.includes(p.id)) c.everOwned.push(p.id);
      addLog(s, { kind: 'event', player: p.id, text: `🚩 ${nationName(p.id)}, ${col.name}을(를) 식민지로 확보` });
      notice(s, {
        tone: 'good', icon: '🚩', title: `${col.name} — ${nationName(p.id)}의 식민지가 되었습니다`,
        lines: [`${won(price)}을 내고 ${col.name}을(를) 확보했습니다. 다른 나라가 이곳에 서면 무역대금 ${won(col.stages[0].toll)}을 받습니다.`, ...(first ? [reflect] : [])],
        note: `실제 역사에서의 지배국: ${col.historicalRuler}`, then: 'END_TURN',
      });
      return true;
    }
    case 'DEVELOP_COLONY': {
      if (pd?.type !== 'DEVELOP') return false;
      const col = COLONIES[pd.colonyId];
      const c = s.colonies[pd.colonyId];
      const next = col.stages[c.stage + 1];
      if (!next || (a.skill && (p.id !== 'FRANCE' || !skillReady(s, p.id)))) return false;
      const cost = a.skill ? skillDevelopCost(next.cost) : next.cost;
      if (p.money < cost) return false;
      const oldToll = col.stages[c.stage].toll;
      const first = a.skill && spendSkill(s, p, `${col.name} ${next.name} 비용 ${won(next.cost)} → ${won(cost)}`);
      transfer(s, p.id, 'BANK', cost, `${col.name} ${next.name}`);
      c.stage += 1;
      c.invested += cost;
      c.lastDevelopedLap = p.lap;
      addLog(s, { kind: 'event', player: p.id, text: `🏗 ${col.name}: ${next.name} (무역대금 ${won(next.toll)})` });
      notice(s, {
        tone: 'good', icon: '🏗', title: `${col.name} — ${next.name}`,
        lines: [`무역대금이 ${won(oldToll)} → ${won(next.toll)}(으)로 오릅니다.`, ...(first ? [skillReflect(s, p)] : [])], then: 'END_TURN',
      });
      return true;
    }
    case 'DEVELOP_MANY': {
      if (pd?.type !== 'START_DEVELOP') return false;
      const ids = [...new Set(a.colonyIds)];
      if (ids.some((id) => !pd.colonyIds.includes(id))) return false;
      const lim = s.settings.startDevelopLimit ?? 0;
      if (lim > 0 && ids.length > lim) return false;
      // 자본 수출은 식민화 '1단계'에만: 한 곳만 고른 경우
      if (a.skill && (p.id !== 'FRANCE' || !skillReady(s, p.id) || ids.length !== 1)) return false;
      const costOf = (id: string) => {
        const full = COLONIES[id].stages[s.colonies[id].stage + 1].cost;
        return a.skill ? skillDevelopCost(full) : full;
      };
      if (ids.reduce((sum, id) => sum + costOf(id), 0) > p.money) return false;
      const first = a.skill && spendSkill(s, p, `${COLONIES[ids[0]].name} 식민화 비용을 ${won(costOf(ids[0]))}(으)로 줄임`, BOARD.findIndex((t) => t.kind === 'colony' && t.colonyId === ids[0]));
      for (const id of ids) {
        const col = COLONIES[id];
        const c = s.colonies[id];
        const next = col.stages[c.stage + 1];
        const cost = costOf(id);
        transfer(s, p.id, 'BANK', cost, `${col.name} ${next.name}`);
        c.stage += 1;
        c.invested += cost;
        // 출발 통과 개발은 도착 개발과 별개: 이번 바퀴에 그 식민지에 도착하면 또 개발할 수 있다 (선생님 결정)
        addLog(s, { kind: 'event', player: p.id, text: `🏗 ${col.name}: ${next.name} (무역대금 ${won(next.toll)})` });
      }
      if (first) skillNotice(s, p, pd.then);
      else cont(s, pd.then);
      return true;
    }
    case 'SKIP': {
      if (pd?.type !== 'BUY' && pd?.type !== 'DEVELOP') return false;
      endTurn(s);
      return true;
    }
    case 'PAY_TOLL': {
      if (pd?.type !== 'PAY_TOLL') return false;
      if (a.useExempt) {
        const card = p.heldCards.find((id) => keyById(id).effect === 'TOLL_EXEMPT');
        if (!card) return false;
        discardCard(s, p, card);
        addLog(s, { kind: 'key', player: p.id, text: `🎟 ${nationName(p.id)}, 무역대금 면제권 사용 (${tileName(p.position)} ${won(pd.amount)} 면제)` });
        cont(s, pd.then ?? 'END_TURN');
        return true;
      }
      const charges: Charge[] = [{
        to: pd.owner, amount: pd.amount, colonyId: pd.colonyId,
        reason: `${tileName(p.position)} 무역대금${pd.allied ? '(동맹 절반)' : ''}`,
      }];
      if (a.skill) {
        // 달러 외교: 받는 나라는 전액을 받고, 국제은행이 일부를 투자 수익으로 돌려준다 (전액 낼 돈이 있어야 함)
        if (p.id !== 'USA' || !skillReady(s, p.id) || p.money < pd.amount) return false;
        const back = skillRefund(pd.amount);
        const first = spendSkill(s, p, `무역대금 ${won(pd.amount)} 중 ${won(back)}을 투자 수익으로 돌려받음`);
        applyCharges(s, p.id, charges);
        transfer(s, 'BANK', p.id, back, '달러 외교 투자 수익');
        if (first) skillNotice(s, p, pd.then ?? 'END_TURN');
        else cont(s, pd.then ?? 'END_TURN');
        return true;
      }
      processCharges(s, p.id, charges, pd.then ?? 'END_TURN');
      return true;
    }
    case 'FASHODA': {
      if (pd?.type !== 'FASHODA_OFFER') return false;
      if (!a.accept) {
        addLog(s, { kind: 'event', player: p.id, text: `영국, 파쇼다 점령을 보류 → 황금열쇠` });
        drawKey(s);
        return true;
      }
      const f = SPECIAL_TILES.fashoda;
      if (p.money < f.price) return false;
      const france = s.players.find((x) => x.id === 'FRANCE' && !x.bankrupt);
      transfer(s, p.id, france ? 'FRANCE' : 'BANK', f.price, '파쇼다 점령 (프랑스에 지불)');
      s.fashoda = { owner: p.id, occupied: true };
      addLog(s, { kind: 'event', player: p.id, text: `⚔ 파쇼다 사건: 영국이 파쇼다를 점령 (무역대금 ${won(f.toll)})` });
      notice(s, {
        tone: 'history', icon: '⚔', title: '파쇼다 사건 (1898)',
        lines: [
          '영국의 종단 정책(카이로–케이프타운)과 프랑스의 횡단 정책(알제리–마다가스카르)이 수단의 파쇼다에서 충돌하였습니다.',
          '실제 역사에서는 프랑스가 물러났고, 두 나라는 1904년 영·프 협상으로 서로의 세력권을 인정하였습니다.',
        ],
        note: '생각해 보기: 열강이 땅을 나눌 때, 그곳에 살던 수단 사람들의 의사는 반영되었을까?',
        minMs: 3000, then: 'END_TURN',
      });
      return true;
    }
    case 'ACK': {
      if (pd?.type === 'NOTICE') {
        if (pd.charges?.length) processCharges(s, p.id, pd.charges, pd.then);
        else cont(s, pd.then);
        return true;
      }
      if (pd?.type === 'KEY_DRAWN') {
        endTurn(s);
        return true;
      }
      return false;
    }

    // ── 황금열쇠 ──────────────────────────────
    case 'ANSWER_QUIZ': {
      if (pd?.type !== 'QUIZ') return false;
      const q = QUIZZES.find((x) => x.id === pd.quizId)!;
      const correct = q.answer === a.answer;
      addLog(s, { kind: 'key', player: p.id, text: `❓ 퀴즈 ${correct ? '정답' : '오답'}: ${q.q}` });
      if (pd.purpose === 'ethiopia') {
        const t = SPECIAL_TILES.ethiopia;
        notice(s, correct
          ? { tone: 'good', icon: '⭕', title: '정답 — 커피교역 값 면제', lines: [`${t.name}에 ${won(t.fee)}을 내지 않습니다.`], note: `독립 유지: ${t.historyNote}`, then: 'END_TURN' }
          : { tone: 'info', icon: '❌', title: '오답 — 커피교역 값', lines: [`${t.name}에 ${won(t.fee)}을 냅니다.`], note: `독립 유지: ${t.historyNote}`, then: 'END_TURN',
              charges: [{ to: 'BANK', amount: t.fee, reason: '에티오피아 커피교역 값' }] });
        return true;
      }
      if (pd.purpose === 'china') {
        const t = SPECIAL_TILES.china;
        notice(s, correct
          ? { tone: 'good', icon: '⭕', title: '정답 — 납부 면제', lines: [`중국 공동 식민통치기구에 ${won(t.fee)}을 내지 않고 황금열쇠를 뽑습니다.`], note: t.historyNote, then: 'DRAW_KEY' }
          : { tone: 'info', icon: '❌', title: '오답 — 납부', lines: [`중국 공동 식민통치기구에 ${won(t.fee)}을 내고 황금열쇠를 뽑습니다.`], note: t.historyNote, then: 'DRAW_KEY',
              charges: [{ to: 'CHINA_POOL', amount: t.fee, reason: '중국 공동 식민통치기구 납부' }] });
        return true;
      }
      if (pd.purpose === 'liberia') {
        if (correct) {
          p.skipTurns = 0;
          addLog(s, { kind: 'event', player: p.id, text: `🎉 ${nationName(p.id)}, 문제를 맞혀 라이베리아 탈출` });
          s.pending = null; // 바로 주사위를 굴린다
        } else {
          p.skipTurns -= 1;
          addLog(s, { kind: 'event', player: p.id, text: `⛓ ${nationName(p.id)}, 문제를 틀려 라이베리아에 머묾 (남은 ${p.skipTurns}턴)` });
          notice(s, { tone: 'info', icon: '⛓', title: '라이베리아 탈출 실패', then: 'END_TURN',
            lines: ['문제를 틀렸습니다.', p.skipTurns ? `남은 ${p.skipTurns}턴. 다음 차례에 다시 해 보세요.` : '다음 차례부터는 자유롭게 움직입니다.'] });
        }
        return true;
      }
      if (correct) {
        const c1 = takeCard(s);
        const c2 = takeCard(s);
        if (c1 && c2) s.pending = { type: 'KEY_CHOICE', cardIds: [c1, c2] };
        else if (c1) applyDrawn(s, c1);
        else noKeys(s);
      } else drawOne(s);
      return true;
    }
    case 'CHOOSE_KEY': {
      if (pd?.type !== 'KEY_CHOICE' || !pd.cardIds.includes(a.cardId)) return false;
      const other = pd.cardIds.find((id) => id !== a.cardId)!;
      s.deck.unshift(other); // 고르지 않은 카드는 더미 맨 아래로
      applyDrawn(s, a.cardId);
      return true;
    }
    case 'USE_KEY': {
      if (pd || !p.heldCards.includes(a.cardId)) return false;
      const k = keyById(a.cardId);
      switch (k.effect) {
        case 'WAR': {
          const cid = a.targetColonyId;
          const c = cid ? s.colonies[cid] : undefined;
          if (!cid || !c?.owner || c.owner === p.id || p.money < (k.cost ?? 0)) return false;
          transfer(s, p.id, 'BANK', k.cost ?? 0, `전쟁 비용 (${COLONIES[cid].name})`);
          discardCard(s, p, a.cardId);
          const defender = getPlayer(s, c.owner);
          addLog(s, { kind: 'key', player: p.id, text: `⚔ ${nationName(p.id)}이(가) ${nationName(defender.id)}의 ${COLONIES[cid].name}에 전쟁 선포` });
          if (defender.heldCards.some((id) => keyById(id).effect === 'DEFENSE')) {
            s.pending = { type: 'DEFENSE_PROMPT', attacker: p.id, defender: defender.id, colonyId: cid };
          } else conquer(s, p.id, cid, '방어카드가 없어');
          return true;
        }
        case 'SABOTAGE': {
          const cid = a.targetColonyId;
          const c = cid ? s.colonies[cid] : undefined;
          if (!cid || !c?.owner || c.owner === p.id || c.stage <= 0 || p.money < (k.cost ?? 0)) return false;
          const col = COLONIES[cid];
          const victim = c.owner;
          transfer(s, p.id, 'BANK', k.cost ?? 0, `중요시설 파괴 비용 (${col.name})`);
          discardCard(s, p, a.cardId);
          const top = col.stages[c.stage];
          const down = Math.min(RULES.sabotageStages, c.stage);
          const names: string[] = [];
          for (let i = 0; i < down; i++) {
            const lost = col.stages[c.stage];
            c.invested = Math.max(0, c.invested - lost.cost); // 할인받아 개발했을 수 있음
            c.stage -= 1;
            names.push(lost.name);
          }
          const what = names.map((n) => `'${n}'`).join('·');
          addLog(s, { kind: 'key', player: p.id, tile: BOARD.findIndex((t) => t.kind === 'colony' && t.colonyId === cid), text: `💣 ${nationName(p.id)}, ${nationName(victim)}의 ${col.name} ${what} 파괴 (${down}단계 후퇴)` });
          notice(s, {
            tone: 'bad', icon: '💣', title: `${col.name} 중요시설 파괴`,
            lines: [`${nationName(victim)}의 ${col.name}에서 ${what}이(가) 파괴되어 식민화 단계가 ${down}단계 낮아졌습니다.`,
              `무역대금 ${won(top.toll)} → ${won(col.stages[c.stage].toll)}`],
            then: 'RESUME',
          });
          return true;
        }
        case 'BERLIN': {
          // 베를린 회의: 주인 없는 아프리카 식민지 1곳을 가격대로 바로 확보
          const cid = a.targetColonyId;
          const c = cid ? s.colonies[cid] : undefined;
          if (!cid || !c || c.owner || p.receivership || !keyRegions(a.cardId).includes(COLONIES[cid].region) || p.money < COLONIES[cid].price) return false;
          const title = keyTitle(a.cardId);
          const col = COLONIES[cid];
          discardCard(s, p, a.cardId);
          transfer(s, p.id, 'BANK', col.price, `${col.name} 확보 (${title})`);
          c.owner = p.id;
          c.stage = 0;
          c.invested = col.price;
          c.lastDevelopedLap = p.lap;
          if (!c.everOwned.includes(p.id)) c.everOwned.push(p.id);
          addLog(s, { kind: 'key', player: p.id, text: `📜 ${title}: ${nationName(p.id)}, ${col.name}을(를) 식민지로 확보` });
          notice(s, {
            tone: 'history', icon: '📜', title: `${title} — ${col.name}`,
            lines: [`${won(col.price)}을 내고 ${col.name}을(를) ${nationName(p.id)}의 식민지로 확보했습니다.`],
            note: keyById(a.cardId).reflect, then: 'RESUME',
          });
          return true;
        }
        case 'RESISTANCE': {
          const r = resistanceTarget(s, p.id);
          if (r.block || !r.colonyId) return false;
          discardCard(s, p, a.cardId);
          const cid = r.colonyId;
          const c = s.colonies[cid];
          const col = COLONIES[cid];
          const lost = col.stages[c.stage];
          c.invested = Math.max(0, c.invested - lost.cost);
          c.stage -= 1;
          addLog(s, { kind: 'key', player: r.leader, tile: BOARD.findIndex((t) => t.kind === 'colony' && t.colonyId === cid), text: `✊ ${nationName(p.id)}의 저항 운동 카드: ${nationName(r.leader)}의 ${col.name}에서 '${lost.name}' 후퇴` });
          notice(s, {
            tone: 'reflect', icon: '✊', title: `저항 운동 — ${col.name}`, then: 'RESUME', note: keyById(a.cardId).reflect,
            lines: [`1위 제국 ${nationName(r.leader)}의 ${col.name}에서 저항이 일어나 '${lost.name}'이(가) 무너졌습니다.`, `무역대금 ${won(lost.toll)} → ${won(col.stages[c.stage].toll)}`],
          });
          return true;
        }
        case 'LOAN': { // 조정 22: 보관했다가 원할 때 대출
          if (p.receivership) return false;
          discardCard(s, p, a.cardId);
          transfer(s, 'BANK', p.id, k.gain ?? 0, '국제은행 대출 (황금열쇠)');
          p.loan += k.gain ?? 0;
          addLog(s, { kind: 'key', player: p.id, text: `🏦 ${nationName(p.id)}, 대출 카드로 국제은행에서 ${won(k.gain ?? 0)} 대출` });
          notice(s, { tone: 'info', icon: '🏦', title: '국제은행 대출', then: 'RESUME',
            lines: [`국제은행에서 ${won(k.gain ?? 0)}을 빌렸습니다.`, `출발을 지날 때마다 ${won(s.settings.loanRepayment)}씩 갚습니다. 남은 빚은 자금 점수에서 빠집니다.`] });
          return true;
        }
        case 'ALLIANCE': {
          const t = a.targetPlayer;
          if (!t || t === p.id) return false;
          const tp = s.players.find((x) => x.id === t);
          if (!tp || tp.bankrupt || isAllied(s, p.id, t)) return false;
          discardCard(s, p, a.cardId);
          addLog(s, { kind: 'key', player: p.id, text: `🤝 ${nationName(p.id)}이(가) ${nationName(t)}에 동맹 제안` });
          s.pending = { type: 'ALLIANCE_PROMPT', from: p.id, to: t };
          return true;
        }
        default:
          return false; // 면제·방어는 상황이 생길 때 자동으로 묻는다
      }
    }
    case 'RESPOND_DEFENSE': {
      if (pd?.type !== 'DEFENSE_PROMPT') return false;
      const d = getPlayer(s, pd.defender);
      const card = d.heldCards.find((id) => keyById(id).effect === 'DEFENSE');
      const cost = card ? keyById(card).cost ?? 0 : 0;
      if (a.defend) {
        if (!card || d.money < cost) return false;
        transfer(s, d.id, 'BANK', cost, '방어 비용');
        discardCard(s, d, card);
        addLog(s, { kind: 'key', player: d.id, text: `🛡 ${nationName(d.id)}, 방어 성공! ${COLONIES[pd.colonyId].name}을(를) 지켰습니다` });
        notice(s, {
          tone: 'good', icon: '🛡', title: '방어 성공',
          lines: [`${nationName(d.id)}이(가) 방어카드로 ${COLONIES[pd.colonyId].name}을(를) 지켰습니다.`,
            `${nationName(pd.attacker)}은(는) 전쟁 비용만 잃었습니다.`],
          then: 'RESUME',
        });
      } else conquer(s, pd.attacker, pd.colonyId, card && d.money < cost ? `방어카드는 있었지만 방어 비용(${won(cost)})이 모자라` : '방어하지 않기로 해');
      return true;
    }
    // ── 독일 세계 정책(도발) ──────────────────
    case 'PROVOKE': {
      if (pd?.type !== 'PAY_TOLL' || !canProvoke(s)) return false;
      spendSkill(s, p, `${nationName(pd.owner)}의 ${COLONIES[pd.colonyId].name}을(를) 두고 도발`);
      s.pending = { type: 'PROVOKE_PROMPT', attacker: p.id, defender: pd.owner, colonyId: pd.colonyId, toll: pd.amount };
      return true;
    }
    // ── 식민지 매입 협정 (합의제): 대금 납부 → 값 제안 → 주인이 수락/거절 ──
    case 'TOLL_AND_PROPOSE': {
      if (pd?.type !== 'PAY_TOLL' || buyoutBlock(s) !== null) return false;
      const owner = s.colonies[pd.colonyId].owner!;
      applyCharges(s, p.id, [{ to: owner, amount: pd.amount, colonyId: pd.colonyId, reason: `${tileName(p.position)} 무역대금` }]);
      s.pending = { type: 'BUYOUT_CHOOSE', colonyId: pd.colonyId, owner, then: pd.then ?? 'END_TURN' };
      return true;
    }
    case 'BUYOUT_CANCEL': {
      if (pd?.type !== 'BUYOUT_CHOOSE') return false;
      cont(s, pd.then);
      return true;
    }
    case 'BUYOUT_OFFER': {
      if (pd?.type !== 'BUYOUT_CHOOSE' || !buyoutOffers(s, pd.colonyId).includes(a.price) || p.money < a.price) return false;
      p.buyoutTries = (p.buyoutTries ?? 0) + 1;
      addLog(s, { kind: 'event', player: p.id, tile: p.position, text: `📜 매입 협정 제안: ${nationName(p.id)} → ${nationName(pd.owner)}, ${COLONIES[pd.colonyId].name}을(를) ${won(a.price)}에 (남은 제안 ${RULES.buyoutTries - p.buyoutTries}번)` });
      s.pending = { type: 'BUYOUT_RESPONSE', buyer: p.id, owner: pd.owner, colonyId: pd.colonyId, price: a.price, then: pd.then };
      return true;
    }
    case 'RESPOND_BUYOUT': {
      if (pd?.type !== 'BUYOUT_RESPONSE') return false;
      const b = getPlayer(s, pd.buyer);
      const c = s.colonies[pd.colonyId];
      const name = COLONIES[pd.colonyId].name;
      if (!a.accept || b.money < pd.price || c.owner !== pd.owner) {
        addLog(s, { kind: 'event', player: pd.owner, text: `✋ ${nationName(pd.owner)}, ${name} 매입 제안을 거절` });
        notice(s, { tone: 'info', icon: '✋', title: `${name} — 매입 제안 거절`, then: pd.then,
          lines: [josa(`${nationName(pd.owner)}이(가) ${won(pd.price)} 제안을 거절했습니다. ${nationName(pd.buyer)}의 남은 제안 ${RULES.buyoutTries - (b.buyoutTries ?? 0)}번`)] });
        return true;
      }
      transfer(s, b.id, pd.owner, pd.price, `${name} 매입 협정`);
      c.owner = b.id;
      c.invested = pd.price;
      c.lastDevelopedLap = b.lap;
      if (!c.everOwned.includes(b.id)) c.everOwned.push(b.id);
      const first = !s.log.some((l) => l.text.startsWith('🤝 매입 협정'));
      addLog(s, { kind: 'event', player: b.id, tile: b.position, text: `🤝 매입 협정: ${nationName(b.id)}이(가) ${nationName(pd.owner)}에게 ${won(pd.price)}을 주고 ${name}을(를) 사들임` });
      notice(s, {
        tone: 'history', icon: '🤝', title: `${BUYOUT_INFO.name} — ${name}`, then: pd.then,
        lines: [josa(`${nationName(pd.owner)}이(가) 받아들여, ${nationName(b.id)}이(가) ${won(pd.price)}을 주고 ${name}을(를) 사들였습니다. 개발 단계는 그대로입니다.`)],
        note: first ? `${BUYOUT_INFO.history} ${BUYOUT_INFO.reflect}` : undefined,
      });
      return true;
    }
    case 'RESPOND_PROVOKE': {
      if (pd?.type !== 'PROVOKE_PROMPT') return false;
      const g = getPlayer(s, pd.attacker);
      const d = getPlayer(s, pd.defender);
      const c = s.colonies[pd.colonyId];
      const name = COLONIES[pd.colonyId].name;
      if (a.concede && d.money < RULES.provokeCompensation) return false;
      const note = g.lastProvoked ? undefined : `${GERMANY_PROVOKE.history} ${GERMANY_PROVOKE.reflect}`; // 첫 도발 때만
      g.lastProvoked = d.id;
      if (a.concede) {
        if (RULES.provokeCompensation) transfer(s, d.id, g.id, RULES.provokeCompensation, `${name} 타협 보상금`);
        addLog(s, { kind: 'event', player: d.id, text: `🤝 ${nationName(d.id)}, 타협해 ${name}을(를) 지킴 (독일 대금 면제)` });
        notice(s, { tone: 'info', icon: '🤝', title: `${name} — 타협`, note, then: 'END_TURN',
          lines: [`${nationName(d.id)}이(가) 타협해 식민지를 지켰습니다.${RULES.provokeCompensation ? ` 보상금 ${won(RULES.provokeCompensation)}을 주었습니다.` : ''} ${nationName(g.id)}은(는) 이번 무역대금을 내지 않습니다.`] });
        return true;
      }
      const gd = randInt(s, 1, 6);
      const dd = randInt(s, 1, 6);
      const plus = provokeDefense(s, pd.colonyId);
      const duel = `🎲 ${nationName(g.id)} ${gd} 대 ${nationName(d.id)} ${dd}${plus ? ` + ${plus} = ${dd + plus}` : ''}`;
      const win = provokeWins(gd, dd, plus);
      const show = { a: g.id, d: d.id, ga: gd, dd, plus, win };
      if (win) {
        c.owner = g.id;
        c.mortgage = 0;
        c.lastDevelopedLap = g.lap;
        if (!c.everOwned.includes(g.id)) c.everOwned.push(g.id);
        addLog(s, { kind: 'event', player: g.id, text: `⚔ 도발 성공 (${gd} 대 ${dd + plus}): ${nationName(g.id)}이(가) ${nationName(d.id)}의 ${name}을(를) 빼앗음` });
        notice(s, { tone: 'bad', icon: '⚔', title: `도발 성공 — ${name}`, duel: show, note: note ?? '지배국이 바뀌어도 그 땅에 사는 사람들의 삶은 나아졌을까?', then: 'END_TURN',
          lines: [duel, `${name}이(가) ${nationName(g.id)}의 식민지가 되었습니다. 개발 단계는 그대로입니다.`,
            ...(d.heldCards.some((id) => keyById(id).effect === 'DEFENSE') ? [`🛡 방어카드는 '전쟁' 카드만 막습니다. 도발을 거부해 벌어진 주사위 대결에서는 쓸 수 없습니다.`] : [])] });
      } else {
        const fine = pd.toll * RULES.provokeTollPenalty;
        addLog(s, { kind: 'event', player: g.id, text: `🚫 도발 실패 (${gd} 대 ${dd + plus}): ${nationName(g.id)}, 외교적으로 고립 — 무역대금 ${won(fine)}` });
        notice(s, { tone: 'bad', icon: '🚫', title: '도발 실패 — 외교적 고립', duel: show, note, then: 'END_TURN',
          lines: [duel, `${nationName(g.id)}은(는) 무역대금을 ${RULES.provokeTollPenalty}배인 ${won(fine)}으로 냅니다.`],
          charges: [{ to: d.id, amount: fine, colonyId: pd.colonyId, reason: `${name} 무역대금 (도발 실패 ${RULES.provokeTollPenalty}배)` }] });
      }
      return true;
    }
    case 'RESPOND_ALLIANCE': {
      if (pd?.type !== 'ALLIANCE_PROMPT') return false;
      if (a.accept) {
        s.alliances.push({ a: pd.from, b: pd.to, endLap: getPlayer(s, pd.from).lap + 2 });
        addLog(s, { kind: 'key', text: `🤝 ${nationName(pd.from)}–${nationName(pd.to)} 동맹 성립 (2바퀴, 서로 무역대금 절반)` });
      } else addLog(s, { kind: 'key', text: `✋ ${nationName(pd.to)}이(가) 동맹을 거절` });
      notice(s, {
        tone: a.accept ? 'good' : 'info', icon: '🤝', title: a.accept ? '동맹 성립' : '동맹 거절',
        lines: a.accept
          ? [`${nationName(pd.from)}과(와) ${nationName(pd.to)}은(는) ${nationName(pd.from)}이(가) 2바퀴를 도는 동안 서로의 식민지에서 무역대금을 절반만 냅니다.`]
          : [`${nationName(pd.to)}이(가) 동맹 제안을 거절했습니다. 카드는 사용되었습니다.`],
        then: 'RESUME',
      });
      return true;
    }

    // ── 부채·파산 ──────────────────────────────
    case 'SELL_FOR_DEBT': {
      if (pd?.type !== 'DEBT' || s.colonies[a.colonyId]?.owner !== pd.debtor || s.colonies[a.colonyId].mortgage) return false;
      sellColony(s, pd.debtor, a.colonyId);
      return true;
    }
    case 'PAY_DEBT': {
      if (pd?.type !== 'DEBT') return false;
      const total = sum(pd.charges);
      if (getPlayer(s, pd.debtor).money < total) return false;
      applyCharges(s, pd.debtor, pd.charges);
      cont(s, pd.then);
      return true;
    }
    case 'RECEIVERSHIP': {
      // 파산 대신 국제은행 관리: 모자란 돈을 빌려 다 내고 계속 참여 (빚은 출발할 때마다 갚음)
      if (pd?.type !== 'DEBT' || !s.settings.noBankruptcy) return false;
      const d = getPlayer(s, pd.debtor);
      const total = sum(pd.charges);
      if (d.money >= total) return false;
      const short = total - d.money;
      transfer(s, 'BANK', d.id, short, '국제은행 관리 대출');
      d.loan += short;
      d.receivership = true;
      applyCharges(s, d.id, pd.charges);
      addLog(s, { kind: 'event', player: d.id, text: `🏦 ${nationName(d.id)}, 국제은행 관리 — ${won(short)}을 빌려 냄 (빚 ${won(d.loan)})` });
      notice(s, {
        tone: 'bad', icon: '🏦', title: `${nationName(d.id)} — 국제은행 관리`,
        lines: [`모자란 ${won(short)}을 국제은행에서 빌려 냈습니다. 남은 빚은 ${won(d.loan)}입니다.`,
          `출발을 지날 때마다 ${won(s.settings.loanRepayment)}씩 갚고, 빚을 다 갚을 때까지 새 식민지를 확보할 수 없습니다.`,
          `남은 빚은 게임이 끝날 때 자금 점수에서 빠집니다.`],
        note: '열강의 돈을 빌린 나라들이 실제로 재정을 간섭받았다 (예: 이집트, 1876).',
        then: pd.then,
      });
      return true;
    }
    case 'DECLARE_BANKRUPTCY': {
      if (pd?.type !== 'DEBT' || s.settings.noBankruptcy) return false;
      if (getPlayer(s, pd.debtor).money >= sum(pd.charges)) return false;
      declareBankrupt(s, pd.debtor, pd.charges[0].to);
      endTurn(s);
      return true;
    }

    // ── 시간·관리 ──────────────────────────────
    case 'TIME_UP': {
      if (a.now) {
        if (s.phase !== 'PLAYING') return false;
        s.timeUp = true;
        addLog(s, { kind: 'event', text: '🏁 선생님이 게임을 끝냈습니다.' });
        finish(s, 'TIME_UP');
        return true;
      }
      if (s.timeUp) return false;
      s.timeUp = true;
      addLog(s, { kind: 'event', text: '⏰ 수업 시간이 끝났습니다. 진행 중인 차례까지만 마칩니다.' });
      if (!pd) finish(s, 'TIME_UP');
      return true;
    }
    case 'HOST_ADJUST_MONEY': {
      const t = s.players.find((x) => x.id === a.player);
      if (!t || !a.reason.trim() || a.delta === 0) return false;
      const reason = `수동 조정: ${a.reason}`;
      if (a.delta > 0) transfer(s, 'BANK', t.id, a.delta, reason);
      else transfer(s, t.id, 'BANK', Math.min(-a.delta, t.money), reason);
      addLog(s, { kind: 'host', player: t.id, text: `🛠 ${reason} — ${nationName(t.id)} ${a.delta > 0 ? '+' : ''}${won(a.delta)}` });
      return true;
    }
    case 'HOST_SET_OWNER': {
      const c = s.colonies[a.colonyId];
      if (!c || !a.reason.trim()) return false;
      if (a.owner && !s.players.some((x) => x.id === a.owner && !x.bankrupt)) return false;
      if (a.owner === null) {
        s.colonies[a.colonyId] = { ...emptyColony(), earned: c.earned, everOwned: c.everOwned };
      } else {
        if (!c.owner) { c.stage = 0; c.invested = COLONIES[a.colonyId].price; }
        c.owner = a.owner;
        if (!c.everOwned.includes(a.owner)) c.everOwned.push(a.owner);
      }
      addLog(s, { kind: 'host', text: `🛠 수동 조정: ${COLONIES[a.colonyId].name} 소유 → ${a.owner ? nationName(a.owner) : '없음'} (${a.reason})` });
      return true;
    }
    case 'HOST_SET_STAGE': {
      const c = s.colonies[a.colonyId];
      const max = COLONIES[a.colonyId]?.stages.length - 1;
      if (!c?.owner || !a.reason.trim() || a.stage < 0 || a.stage > max) return false;
      c.stage = a.stage;
      c.invested = investmentFor(a.colonyId, a.stage);
      addLog(s, { kind: 'host', text: `🛠 수동 조정: ${COLONIES[a.colonyId].name} 단계 → ${COLONIES[a.colonyId].stages[a.stage].name} (${a.reason})` });
      return true;
    }
    case 'HOST_SETTINGS': {
      s.settings = { ...s.settings, ...a.settings };
      addLog(s, { kind: 'host', text: '🛠 게임 설정 변경' });
      return true;
    }
  }
  return false;
}

// ── 내부 도우미 ─────────────────────────────────────────

const sum = (cs: Charge[]) => cs.reduce((x, c) => x + c.amount, 0);

function notice(s: GameState, n: Omit<Extract<Pending, { type: 'NOTICE' }>, 'type'>) {
  s.pending = { type: 'NOTICE', ...n, title: josa(n.title), lines: n.lines.map(josa), note: n.note && josa(n.note) };
}

function cont(s: GameState, then: Continuation) {
  s.pending = null;
  if (then === 'END_TURN') endTurn(s);
  else if (then === 'RESOLVE_TILE') resolveTile(s);
  else if (then === 'SIAM_JUMP') siamJump(s);
  else if (then === 'START_DEV') offerStartDevelop(s);
  else if (then === 'DRAW_KEY') drawKey(s);
  else if (then === 'LAP_SUMMARY') lapSummary(s);
  else if (then === 'SKILL_NOTE') skillNotice(s, currentPlayer(s), afterMove(s));
}

/** 이번 바퀴에 아직 개발하지 않은, 더 올릴 단계가 있는 내 식민지 */
export function developableColonies(s: GameState, p: PlayerState): string[] {
  return Object.keys(s.colonies).filter((id) => {
    const c = s.colonies[id];
    return c.owner === p.id && !c.mortgage && c.stage < COLONIES[id].stages.length - 1 && c.lastDevelopedLap !== p.lap;
  });
}

/** 출발을 지났다면 개발할 식민지를 고르게 하고, 아니면 바로 칸 처리 */
function offerStartDevelop(s: GameState) {
  const p = currentPlayer(s);
  const ids = s.settings.developOnPassStart && (s.move.passes ?? 0) > 0 ? developableColonies(s, p) : [];
  if (ids.length) s.pending = { type: 'START_DEVELOP', colonyIds: ids, then: 'RESOLVE_TILE' };
  else resolveTile(s);
}

/** 필수 납부. 돈이 모자라면 DEBT(식민지 매각 → 그래도 부족하면 파산) */
function processCharges(s: GameState, pid: PlayerId, charges: Charge[], then: Continuation) {
  const total = sum(charges);
  if (total <= 0) return cont(s, then);
  if (getPlayer(s, pid).money >= total) {
    applyCharges(s, pid, charges);
    cont(s, then);
  } else {
    s.pending = { type: 'DEBT', debtor: pid, charges, then };
    addLog(s, { kind: 'event', player: pid, text: `⚠ ${nationName(pid)} 자금 부족: ${won(total)} 납부 필요` });
  }
}

function applyCharges(s: GameState, pid: PlayerId, charges: Charge[]) {
  const p = getPlayer(s, pid);
  for (const c of charges) {
    const col = c.colonyId ? s.colonies[c.colonyId] : undefined;
    if (col?.mortgage && c.to === col.owner) {
      // 담보 중인 식민지의 무역대금은 담보 갚기에 먼저 쓰인다
      const repay = Math.min(c.amount, col.mortgage);
      transfer(s, pid, 'BANK', repay, `${COLONIES[c.colonyId!].name} 담보 갚기 (무역대금)`);
      if (c.amount > repay) transfer(s, pid, c.to, c.amount - repay, c.reason);
      col.mortgage -= repay;
      if (!col.mortgage) addLog(s, { kind: 'event', player: col.owner!, text: `🔓 ${COLONIES[c.colonyId!].name} 담보를 다 갚아 되찾음` });
    } else transfer(s, pid, c.to, c.amount, c.reason);
    if (c.loanRepay) {
      p.loan = Math.max(0, p.loan - c.amount);
      if (p.loan === 0 && p.receivership) {
        p.receivership = false;
        addLog(s, { kind: 'event', player: p.id, text: `🎉 ${nationName(p.id)}, 빚을 모두 갚아 국제은행 관리에서 벗어남` });
      }
    }
    if (c.colonyId) {
      p.tollPaid += c.amount;
      p.lapTollOut = (p.lapTollOut ?? 0) + c.amount;
      if (c.to !== 'BANK' && c.to !== 'CHINA_POOL') {
        const r = getPlayer(s, c.to);
        r.tollReceived += c.amount;
        r.lapTollIn = (r.lapTollIn ?? 0) + c.amount;
      }
      if (s.colonies[c.colonyId]) s.colonies[c.colonyId].earned += c.amount;
    }
  }
}

/** 말 이동. 출발을 지날 때마다 바퀴 수 +1, 통행료·대출 상환 청구서를 돌려준다 */
function moveSteps(s: GameState, p: PlayerState, steps: number, kind: 'dice' | 'jump' | 'walk'): Charge[] {
  const from = p.position;
  const path: number[] = [];
  let passes = 0;
  for (let i = 1; i <= steps; i++) {
    const pos = (from + i) % BOARD_SIZE;
    path.push(pos);
    if (pos === 0) passes++;
  }
  p.position = path.length ? path[path.length - 1] : from;
  s.move = { seq: s.move.seq + 1, player: p.id, from, path, kind, passes };

  const charges: Charge[] = [];
  let loanLeft = p.loan;
  const owned = Object.values(s.colonies).filter((c) => c.owner === p.id && !c.mortgage).length;
  const mortgaged = Object.keys(s.colonies).filter((id) => s.colonies[id].owner === p.id && s.colonies[id].mortgage);
  const support = catchUpSupport(s, p.id);
  const report: NonNullable<PlayerState['lapReport']> = { colonies: owned, income: 0, toll: 0, repay: 0, bonus: 0, mortgagePaid: 0, upkeep: 0 };
  // 식민지 통치 비용: 거느린 식민지가 많을수록 관리·군대 비용이 든다 (담보 중인 곳 포함)
  const ruled = Object.values(s.colonies).filter((c) => c.owner === p.id).length;
  const upkeep = s.settings.colonyUpkeep ? Math.max(0, ruled - RULES.upkeepFree) * RULES.upkeepPer : 0;
  const lapBefore = p.lap; // 이번 바퀴에 새로 확보·개발한 식민지는 독립 운동에서 빠짐 (조정 20)
  for (let i = 0; i < passes; i++) {
    p.lap += 1;
    addLog(s, { kind: 'event', player: p.id, text: `🏁 ${nationName(p.id)} 출발 통과 (${p.lap}바퀴 완료)` });
    // 식민지 수입: 식민지에서 거둔 이익이 본국으로 들어온다
    transfer(s, 'BANK', p.id, owned * (s.settings.colonyIncome ?? 0), `식민지 수입 ${owned}곳`);
    report.income += owned * (s.settings.colonyIncome ?? 0);
    // 담보 중인 식민지의 수입은 담보 갚기에 쓰인다
    for (const id of mortgaged) {
      const c = s.colonies[id];
      if (!c.mortgage) continue;
      const pay = Math.min(s.settings.colonyIncome ?? 0, c.mortgage);
      c.mortgage -= pay;
      report.mortgagePaid += pay;
      if (!c.mortgage) addLog(s, { kind: 'event', player: p.id, text: `🔓 ${COLONIES[id].name} 담보를 다 갚아 되찾음` });
    }
    // 후발 제국 지원: 점수 꼴찌 나라는 조금 더 받는다 (모두 같은 점수면 없음)
    if (support > 0) { transfer(s, 'BANK', p.id, support, '후발 제국 지원'); report.bonus += support; }
    charges.push({ to: 'BANK', amount: s.settings.passStartToll, reason: '출발 통행료' });
    report.toll += s.settings.passStartToll;
    if (upkeep > 0) { charges.push({ to: 'BANK', amount: upkeep, reason: `식민지 통치 비용 (${RULES.upkeepFree}곳 넘는 ${ruled - RULES.upkeepFree}곳)` }); report.upkeep = (report.upkeep ?? 0) + upkeep; }
    if (loanLeft > 0) {
      const r = Math.min(s.settings.loanRepayment, loanLeft);
      loanLeft -= r;
      charges.push({ to: 'BANK', amount: r, reason: '대출 상환', loanRepay: true });
      report.repay += r;
    }
  }
  // 독립 운동: 거느린 식민지가 많을수록 가장 덜 개발된 식민지에서 독립 운동이 일어나기 쉽다
  const risk = revoltRisk(s, p, lapBefore);
  if (passes > 0 && risk.chance > 0 && risk.target) {
    const roll = randInt(s, 1, 6);
    if (roll <= risk.chance) {
      const cid = risk.target;
      const c = s.colonies[cid];
      report.revoltMortgaged = !!c.mortgage;
      s.colonies[cid] = { ...emptyColony(), earned: c.earned, everOwned: c.everOwned };
      report.revolt = COLONIES[cid].name;
      addLog(s, { kind: 'event', player: p.id, tile: BOARD.findIndex((t) => t.kind === 'colony' && t.colonyId === cid), text: `✊ 독립 운동: ${COLONIES[cid].name}이(가) ${nationName(p.id)}의 지배에서 벗어나 주인 없는 땅이 됨 (주사위 ${roll})` });
    }
  }
  // 조정 22: 점수 차 독립 운동 게이지 — 2위보다 크게 앞선 채 출발을 지날 때마다 1칸, 다 차면 가장 많이 개발된 식민지 1단계 후퇴
  if (passes > 0 && s.settings.colonyRevolt && RULES.revoltLead > 0) {
    if (leadOverRest(s, p) >= RULES.revoltLead) {
      p.revoltGauge = (p.revoltGauge ?? 0) + 1;
      if (p.revoltGauge >= RULES.revoltGaugeMax) {
        p.revoltGauge = 0;
        const cid = topDeveloped(s, p.id);
        if (cid) {
          const c = s.colonies[cid];
          const col = COLONIES[cid];
          const lost = col.stages[c.stage];
          c.invested = Math.max(0, c.invested - lost.cost);
          c.stage -= 1;
          report.stageDrop = { colony: col.name, from: lost.name, to: col.stages[c.stage].name };
          addLog(s, { kind: 'event', player: p.id, tile: BOARD.findIndex((t) => t.kind === 'colony' && t.colonyId === cid), text: `✊ 독립 운동: ${nationName(p.id)}의 ${col.name}에서 '${lost.name}'이(가) 무너져 1단계 후퇴` });
        }
      }
      report.gauge = p.revoltGauge;
    } else p.revoltGauge = 0;
  }
  if (passes > 0) p.lapReport = report;
  return charges;
}

function resolveTile(s: GameState) {
  const p = currentPlayer(s);
  const tile = BOARD[p.position];
  switch (tile.kind) {
    case 'start':
      notice(s, { tone: 'info', icon: '🏁', title: '출발', lines: ['출발 칸에 멈췄습니다.'], then: 'END_TURN' });
      return;
    case 'colony': {
      const id = tile.colonyId as string;
      const c = s.colonies[id];
      const col = COLONIES[id];
      if (!c.owner) {
        if (p.receivership) {
          notice(s, { tone: 'info', icon: '🏦', title: `${col.name} — 주인 없는 땅`, lines: ['국제은행 관리 중이라 빚을 다 갚을 때까지 새 식민지를 확보할 수 없습니다.'], then: 'END_TURN' });
          return;
        }
        s.pending = { type: 'BUY', colonyId: id };
        return;
      }
      if (c.owner === p.id) {
        if (c.mortgage) {
          notice(s, { tone: 'info', icon: '🏦', title: `${col.name} (내 식민지 · 담보 중)`, lines: ['담보로 잡힌 식민지는 개발할 수 없습니다. 주사위를 굴리기 전에 담보를 되찾을 수 있습니다.'], then: 'END_TURN' });
          return;
        }
        if (c.stage >= col.stages.length - 1) {
          notice(s, { tone: 'info', icon: '🏛', title: `${col.name} (내 식민지)`, lines: ['이미 최고 단계까지 식민화가 진행되었습니다.'], then: 'END_TURN' });
        } else if (c.lastDevelopedLap === p.lap) {
          notice(s, { tone: 'info', icon: '⏳', title: `${col.name} (내 식민지)`, lines: ['이번 바퀴에는 이미 식민화를 진행했습니다. (1바퀴에 1단계씩)'], then: 'END_TURN' });
        } else s.pending = { type: 'DEVELOP', colonyId: id };
        return;
      }
      makeToll(s, p, id, c.owner, colonyToll(s, id)); // 지역 독점이면 1.5배
      return;
    }
    case 'ethiopia': {
      if (s.settings.tileQuiz) s.pending = { type: 'QUIZ_OFFER', tile: 'ethiopia' };
      else ethiopiaFee(s);
      return;
    }
    case 'china': {
      if (s.settings.tileQuiz) s.pending = { type: 'QUIZ_OFFER', tile: 'china' }; // 조정 21
      else chinaFee(s);
      return;
    }
    case 'liberia': {
      const t = SPECIAL_TILES.liberia;
      p.skipTurns = t.skipTurns;
      addLog(s, { kind: 'event', player: p.id, text: `⛓ ${nationName(p.id)} 라이베리아 도착 — ${t.skipTurns}턴 이동 불가` });
      notice(s, { kind: 'tile', tone: 'history', icon: '🗽', title: t.name, lines: [t.text], note: `독립 유지: ${t.historyNote}`, then: 'END_TURN' });
      return;
    }
    case 'siam': {
      const t = SPECIAL_TILES.siam;
      const d = nearestOwnColony(s, p);
      notice(s, {
        kind: 'tile', tone: 'history', icon: '🐘', title: t.name,
        lines: [t.text, d ? `→ 가장 가까운 내 식민지 ${tileName((p.position + d) % BOARD_SIZE)}(으)로 이동합니다.` : '→ 보유한 식민지가 없어 제자리에 머뭅니다.'],
        note: `독립 유지: ${t.historyNote}`, then: d ? 'SIAM_JUMP' : 'END_TURN',
      });
      return;
    }
    case 'fashoda': {
      const f = s.fashoda;
      if (!f.owner && !f.occupied && p.id === 'UK' && !p.receivership) s.pending = { type: 'FASHODA_OFFER' };
      else if (f.owner && f.owner !== p.id) makeToll(s, p, 'fashoda', f.owner, SPECIAL_TILES.fashoda.toll, 'DRAW_KEY'); // 대금을 내고 황금열쇠
      else drawKey(s);
      return;
    }
  }
}

/** 국가 스킬을 쓴다: 쿨타임 시작 + 기록. 처음 쓰는 것이면 true (성찰 문구용) */
function spendSkill(s: GameState, p: PlayerState, what: string, tile = p.position): boolean {
  const first = !p.skillUsed;
  p.skillUsed = (p.skillUsed ?? 0) + 1;
  p.skillCd = p.id === 'GERMANY' && provokePhase(s) ? RULES.provokeCooldown : RULES.skillCooldown;
  addLog(s, { kind: 'event', player: p.id, tile, text: `✨ ${nationName(p.id)} 「${skillInfo(s, p.id).name}」: ${what}` });
  return first;
}
const skillReflect = (s: GameState, p: PlayerState) => `✨ ${skillInfo(s, p.id).name} — ${skillInfo(s, p.id).reflect}`;
function skillNotice(s: GameState, p: PlayerState, then: Continuation) {
  const k = skillInfo(s, p.id);
  notice(s, { tone: 'reflect', icon: '✨', title: `${nationName(p.id)} — ${k.name}`, lines: [k.history], note: k.reflect, then });
}

/** 이동한 뒤 할 일: 출발을 지났으면 한 바퀴 결산부터 */
function afterMove(s: GameState): Continuation {
  // 독립 운동이 일어났으면 결산 설정이 꺼져 있어도 이유를 보여 준다 (조정 20)
  return (s.move.passes ?? 0) > 0 && (s.settings.lapSummary || currentPlayer(s).lapReport?.revolt || currentPlayer(s).lapReport?.gauge || currentPlayer(s).lapReport?.stageDrop) ? 'LAP_SUMMARY' : 'START_DEV';
}

/** 한 바퀴 결산: 지난 바퀴에 거둔·낸 무역대금과 출발 통과 수입·지출, 자금 변화 */
function chinaFee(s: GameState) {
  const t = SPECIAL_TILES.china;
  notice(s, { tone: 'history', icon: '🏯', title: t.name, lines: [t.text], note: t.historyNote,
    charges: [{ to: 'CHINA_POOL', amount: t.fee, reason: '중국 공동 식민통치기구 납부' }], then: 'DRAW_KEY' }); // 납부 후 황금열쇠
}

function ethiopiaFee(s: GameState) {
  const t = SPECIAL_TILES.ethiopia;
  notice(s, { kind: 'tile', tone: 'history', icon: '☕', title: t.name, lines: [t.text], note: `독립 유지: ${t.historyNote}`,
    charges: [{ to: 'BANK', amount: t.fee, reason: '에티오피아 커피교역 값' }], then: 'END_TURN' });
}

function lapSummary(s: GameState) {
  const p = currentPlayer(s);
  const r = p.lapReport ?? { colonies: 0, income: 0, toll: 0, repay: 0, bonus: 0, mortgagePaid: 0 };
  const start = p.lapStart ?? s.settings.startingMoney;
  const diff = p.money - start;
  const sign = (n: number) => (n === 0 ? '변화 없음' : n > 0 ? `+${won(n)}` : `−${won(-n)}`);
  const lines = [
    ...(r.revolt ? [`✊ 독립 운동: ${r.revolt}이(가) 지배에서 벗어나 주인 없는 땅이 되었습니다.${r.revoltMortgaged ? ' (담보 중이던 땅이라 남은 담보도 함께 사라졌습니다.)' : ''} 식민지가 ${RULES.revoltFrom}곳 이상이면 출발을 지날 때 가장 덜 개발된 식민지에서 일어날 수 있습니다. 이번 바퀴에 새로 확보하거나 개발한 식민지는 안전하고, 방어카드로는 막을 수 없습니다.`] : []),
    ...(r.stageDrop ? [`✊ 독립 운동 게이지가 ${RULES.revoltGaugeMax}/${RULES.revoltGaugeMax}에 차서 ${r.stageDrop.colony}의 '${r.stageDrop.from}'이(가) 무너졌습니다 (${r.stageDrop.to}(으)로 1단계 후퇴). 게이지는 0으로 돌아갑니다.`]
      : r.gauge ? [`✊ 독립 운동 게이지 ${r.gauge}/${RULES.revoltGaugeMax}: 2위보다 ${RULES.revoltLead}점 이상 앞선 채 출발을 지났습니다. ${RULES.revoltGaugeMax}/${RULES.revoltGaugeMax}이 되면 가장 많이 개발된 식민지가 1단계 내려갑니다. 앞선 점수가 ${RULES.revoltLead}점 밑으로 줄면 0으로 돌아갑니다.`] : []),
    `💰 다른 나라에게서 거둔 무역대금 +${won(p.lapTollIn ?? 0)}`,
    `💸 다른 나라에 낸 무역대금 −${won(p.lapTollOut ?? 0)}`,
    `🌍 식민지 수입 +${won(r.income)} (식민지 ${r.colonies}곳 × ${won(s.settings.colonyIncome ?? 0)})`,
    `🏁 출발 통행료 −${won(r.toll)}`,
  ];
  if (r.repay) lines.push(`🏦 빚 갚기 −${won(r.repay)} (남은 빚 ${won(p.loan)})`);
  if (r.upkeep) lines.push(`⚔ 식민지 통치 비용 −${won(r.upkeep)} (식민지가 ${RULES.upkeepFree}곳을 넘으면 1곳마다 ${won(RULES.upkeepPer)})`);
  if (r.mortgagePaid) lines.push(`🔓 담보 갚기 (담보 식민지 수입) ${won(r.mortgagePaid)}`);
  if (r.bonus) lines.push(`🤝 후발 제국 지원 +${won(r.bonus)} (1위와의 점수 차)`);
  lines.push(`📊 자금: 바퀴 시작 ${won(start)} → 지금 ${won(p.money)} (${sign(diff)})`);
  addLog(s, { kind: 'event', player: p.id, text: `📒 ${nationName(p.id)} ${p.lap}바퀴 결산: 무역대금 +${won(p.lapTollIn ?? 0)} / −${won(p.lapTollOut ?? 0)}, 자금 ${won(start)} → ${won(p.money)}` });
  // 다음 바퀴 집계를 새로 시작
  p.lapStart = p.money;
  p.lapTollIn = 0;
  p.lapTollOut = 0;
  notice(s, {
    tone: 'reflect', icon: '📒', title: `${nationName(p.id)} — ${p.lap}바퀴 결산`, lines,
    // 성찰 문구는 나라마다 첫 결산에서만
    note: p.lap === 1 ? '식민지에서 거둔 돈은 그 땅 사람들의 노동과 자원에서 나왔다. 그 사람들의 몫은 얼마였을까?' : undefined,
    then: 'START_DEV', kind: 'lap',
  });
}

/** 담보를 되찾는 데 드는 돈 */
export const redeemCost = (mortgage: number) => mortgage; // mortgage에 이미 이자가 포함됨

/** 후발 제국 지원: 1위와의 점수 차 1점마다 catchUpPerPoint만원 (최대 settings.catchUpBonus). 1위는 0 */
export function catchUpSupport(s: GameState, id: PlayerId): number {
  const max = Math.max(...s.players.filter((x) => !x.bankrupt).map((x) => assetRow(s, x).score));
  const gap = max - assetRow(s, getPlayer(s, id)).score;
  return gap > 0 ? Math.min(s.settings.catchUpBonus ?? 0, gap * RULES.catchUpPerPoint) : 0;
}

function makeToll(s: GameState, p: PlayerState, colonyId: string, owner: PlayerId, base: number, then?: Continuation) {
  const allied = isAllied(s, p.id, owner);
  s.pending = { type: 'PAY_TOLL', colonyId, owner, baseAmount: base, allied, amount: allied ? Math.ceil(base / 2) : base, ...(then ? { then } : {}) };
}

function nearestOwnColony(s: GameState, p: PlayerState): number {
  for (let d = 1; d < BOARD_SIZE; d++) {
    const t = BOARD[(p.position + d) % BOARD_SIZE];
    if (t.kind === 'colony' && s.colonies[t.colonyId as string].owner === p.id) return d;
  }
  return 0;
}

function siamJump(s: GameState) {
  const p = currentPlayer(s);
  const d = nearestOwnColony(s, p);
  if (!d) return endTurn(s);
  addLog(s, { kind: 'event', player: p.id, text: `🐘 시암 → ${tileName((p.position + d) % BOARD_SIZE)}(으)로 이동` });
  const charges = moveSteps(s, p, d, 'jump');
  processCharges(s, p.id, charges, afterMove(s));
}

function sellColony(s: GameState, pid: PlayerId, cid: string): number {
  const c = s.colonies[cid];
  const price = Math.floor(c.invested * s.settings.sellRatio);
  transfer(s, 'BANK', pid, price, `${COLONIES[cid].name} 매각`);
  s.colonies[cid] = { ...emptyColony(), earned: c.earned, everOwned: c.everOwned };
  return price;
}

function conquer(s: GameState, attacker: PlayerId, cid: string, why: string) {
  const c = s.colonies[cid];
  const loser = c.owner!;
  c.owner = attacker;
  c.mortgage = 0; // 담보는 전쟁으로 사라짐
  c.lastDevelopedLap = getPlayer(s, attacker).lap;
  if (!c.everOwned.includes(attacker)) c.everOwned.push(attacker);
  const col = COLONIES[cid];
  addLog(s, { kind: 'key', player: attacker, text: `⚔ ${nationName(attacker)}이(가) ${nationName(loser)}의 ${col.name}을(를) 빼앗음 (${col.stages[c.stage].name} 그대로)` });
  notice(s, {
    tone: 'bad', icon: '⚔', title: `${col.name} 점령`,
    lines: [`⚔ 전쟁 카드: ${why} ${nationName(loser)}의 ${col.name}이(가) ${nationName(attacker)}에게 넘어갔습니다.`,
      `식민화 단계(${col.stages[c.stage].name})는 그대로 유지됩니다.`],
    note: '지배국이 바뀌어도 그 땅에 사는 사람들의 삶은 나아졌을까?',
    then: 'RESUME',
  });
}

function discardCard(s: GameState, p: PlayerState, cardId: string) {
  p.heldCards = p.heldCards.filter((id) => id !== cardId);
  s.discard.push(cardId);
}

function takeCard(s: GameState): string | null {
  if (!s.deck.length) {
    if (!s.discard.length) return null;
    s.deck = shuffle(s, s.discard);
    s.discard = [];
    addLog(s, { kind: 'key', text: '🔄 사용한 황금열쇠를 다시 섞었습니다' });
  }
  return s.deck.pop() ?? null;
}

function drawKey(s: GameState) {
  if (s.settings.quizEnabled) {
    s.pending = { type: 'QUIZ', quizId: QUIZZES[randInt(s, 0, QUIZZES.length - 1)].id };
    return;
  }
  drawOne(s);
}

function drawOne(s: GameState) {
  const id = takeCard(s);
  if (id) applyDrawn(s, id);
  else noKeys(s);
}

function noKeys(s: GameState) {
  notice(s, { tone: 'info', icon: '🔑', title: '황금열쇠', lines: ['남은 황금열쇠가 없습니다. (모두 각 나라가 보관 중)'], then: 'END_TURN' });
}

function applyDrawn(s: GameState, id: string) {
  const p = currentPlayer(s);
  const k = keyById(id);
  // 카드 내용은 뽑은 나라만 본다 → 공개 기록에는 종류를 남기지 않음 (사용할 때 공개됨)
  addLog(s, { kind: 'key', player: p.id, text: `🔑 ${nationName(p.id)}, 황금열쇠를 뽑았습니다` });
  if (k.holdable) {
    p.heldCards.push(id);
    s.pending = { type: 'KEY_DRAWN', cardId: id, kept: true };
    return;
  }
  // 금액·사유가 카드 내용을 드러내므로 공개 화면(최근 사건)에서는 숨긴다
  let result: string;
  if (k.effect === 'EXPLOIT') {
    const n = Object.values(s.colonies).filter((c) => c.owner === p.id).length;
    const gain = n * (k.perColony ?? 0);
    transfer(s, 'BANK', p.id, gain, '착취 강화', true);
    result = n ? `내 식민지 ${n}곳 × ${won(k.perColony ?? 0)} = ${won(gain)}을 얻었습니다.` : '아직 식민지가 없어 얻은 돈이 없습니다.';
  } else if (k.effect === 'LOAN') {
    transfer(s, 'BANK', p.id, k.gain ?? 0, '국제은행 대출', true);
    p.loan += k.gain ?? 0;
    result = `국제은행에서 ${won(k.gain ?? 0)}을 빌렸습니다. 출발을 지날 때마다 ${won(s.settings.loanRepayment)}씩 갚습니다.`;
  } else if (k.effect === 'OPEN_DOOR') {
    const pool = s.chinaPool;
    transfer(s, 'CHINA_POOL', p.id, pool, '문호 개방 (중국 적립금)', true);
    result = pool ? `중국 공동 식민통치기구 적립금 ${won(pool)}을 모두 받았습니다.` : '아직 쌓인 적립금이 없습니다.';
  } else result = '';
  s.discard.push(id);
  s.pending = { type: 'KEY_DRAWN', cardId: id, kept: false, ...(result ? { result } : {}) };
}

function endTurn(s: GameState) {
  s.pending = null;
  // 빈 땅이 거의 없어지면 독일의 세계 정책이 '도발'로 바뀐다 (처음 한 번 알림)
  if (!s.provokeOn && s.settings.nationSkills && provokePhase(s) && s.players.some((x) => x.id === 'GERMANY' && !x.bankrupt)) {
    s.provokeOn = true;
    addLog(s, { kind: 'event', player: 'GERMANY', text: `⚠ 빈 땅이 ${RULES.skillGermanyEmptyMax}곳 이하 — 독일의 세계 정책이 '도발'로 전환` });
  }
  const ended = s.alliances.filter((al) => getPlayer(s, al.a).lap >= al.endLap);
  for (const al of ended) addLog(s, { kind: 'key', text: `🤝 ${nationName(al.a)}–${nationName(al.b)} 동맹 기간 종료` });
  s.alliances = s.alliances.filter((al) => !ended.includes(al));

  const alive = s.players.filter((x) => !x.bankrupt);
  if (alive.length <= 1) return finish(s, 'LAST_STANDING');
  if (s.timeUp) return finish(s, 'TIME_UP');
  const cur = s.players[s.currentIdx];
  const again = !!s.bonusRoll && !cur.bankrupt && cur.skipTurns === 0;
  s.bonusRoll = false;
  if (again) {
    // 더블: 같은 나라가 한 번 더 굴린다
    s.extraTurn = true;
    s.turn += 1;
    addLog(s, { kind: 'turn', player: cur.id, text: `— ${s.turn}번째 차례: ${nationName(cur.id)} (더블! 한 번 더) —` });
    return;
  }
  s.extraTurn = false;
  let i = s.currentIdx;
  do i = (i + 1) % s.players.length;
  while (s.players[i].bankrupt);
  s.currentIdx = i;
  s.players[i].skillCd = Math.max(0, (s.players[i].skillCd ?? 0) - 1); // 국가 스킬 쿨타임은 자기 차례마다 1 줄어듦
  s.turn += 1;
  addLog(s, { kind: 'turn', player: s.players[i].id, text: `— ${s.turn}번째 차례: ${nationName(s.players[i].id)} —` });
}

function finish(s: GameState, reason: 'LAST_STANDING' | 'TIME_UP') {
  s.pending = null;
  s.phase = 'GAME_OVER';
  s.ranking = computeRanking(s);
  s.winner = s.ranking[0].id;
  s.endReason = reason;
  addLog(s, { kind: 'event', player: s.winner, text: `🏆 게임 종료 — ${nationName(s.winner)} 승리 (${reason === 'TIME_UP' ? '식민지 점수 1위' : '마지막 생존국'})` });
}
