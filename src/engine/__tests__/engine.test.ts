import { describe, expect, it } from 'vitest';
import { COLONIES, GOLDEN_KEYS, RULES, SPECIAL_TILES } from '../../data/gameData';
import { QUIZZES } from '../../data/quiz';
import { reduce } from '../reducer';
import { nextRandom } from '../rng';
import { buyoutBlock, computeRanking, getPlayer, provokeBlock, revoltRisk, skillReady } from '../selectors';
import { chooseAiAction, timeoutAction } from '../ai';
import { createGame } from '../setup';
import type { Action, GameState, PlayerId } from '../types';

const ALL: PlayerId[] = ['UK', 'FRANCE', 'GERMANY', 'USA'];
// 테스트는 원래 규칙 수치(주사위 1개, 500만원, 식민지 수입·개발 수 제한·더블 없음)로 시나리오를 검증한다
const BASE = { diceCount: 1, startingMoney: 500, colonyIncome: 0, startDevelopLimit: 0, doubleRollAgain: false, diceChoice: false, noBankruptcy: false, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: false, cashScore: false, colonyUpkeep: false, colonyRevolt: false, tileQuiz: false };
// 새 규칙(주사위 2개, 더블, 식민지 수입, 1곳 개발) 시나리오용
const NEW = { startingMoney: 500, diceChoice: false, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: false, cashScore: false, colonyUpkeep: false, colonyRevolt: false, tileQuiz: false };
const newGame = () => createGame(ALL, BASE, 42);
const keyId = (effect: string, nth = 0) => GOLDEN_KEYS.filter((k) => k.effect === effect)[nth].id;

/** 다음 주사위가 `face`가 되도록 시드를 맞춘다 */
function forceDie(s: GameState, face: number) {
  for (let seed = 1; ; seed++) {
    const [v] = nextRandom(seed);
    if (1 + Math.floor(v * 6) === face) { s.rngSeed = seed; return; }
  }
}
/** 다음 주사위 2개가 (a, b)가 되도록 시드를 맞춘다 */
function forceDice(s: GameState, a: number, b: number) {
  for (let seed = 1; ; seed++) {
    const [v1, n1] = nextRandom(seed);
    const [v2] = nextRandom(n1);
    if (1 + Math.floor(v1 * 6) === a && 1 + Math.floor(v2 * 6) === b) { s.rngSeed = seed; return; }
  }
}
function roll2(s: GameState, a: number, b: number) {
  const c = structuredClone(s);
  forceDice(c, a, b);
  return act(c, { type: 'ROLL_DICE' });
}
function act(s: GameState, a: Action): GameState {
  const n = reduce(s, a);
  if (n === s) throw new Error(`invalid action ${a.type} (pending=${s.pending?.type})`);
  return n;
}
function roll(s: GameState, face: number) {
  const c = structuredClone(s);
  forceDie(c, face);
  return act(c, { type: 'ROLL_DICE' });
}
const own = (s: GameState, cid: string, owner: PlayerId, stage = 0) => {
  s.colonies[cid].owner = owner;
  s.colonies[cid].stage = stage;
  s.colonies[cid].invested = COLONIES[cid].stages.slice(0, stage + 1).reduce((x, y) => x + y.cost, 0);
};
const money = (s: GameState, id: PlayerId) => getPlayer(s, id).money;

describe('식민지 확보와 무역대금', () => {
  it('주인 없는 식민지를 확보한다', () => {
    let s = roll(newGame(), 1); // 모로코
    expect(s.pending).toEqual({ type: 'BUY', colonyId: 'morocco' });
    s = act(s, { type: 'BUY_COLONY' });
    expect(s.colonies.morocco.owner).toBe('UK');
    expect(money(s, 'UK')).toBe(500 - 35);
    expect(s.pending?.type).toBe('NOTICE'); // 역사 카드
    s = act(s, { type: 'ACK' });
    expect(s.players[s.currentIdx].id).toBe('FRANCE');
  });

  it('남의 식민지에 서면 현재 단계 무역대금을 낸다', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 3); // 광산 1개 = 40만원
    s = roll(s, 2);
    expect(s.pending).toMatchObject({ type: 'PAY_TOLL', amount: 40, owner: 'FRANCE' });
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    expect(money(s, 'UK')).toBe(460);
    expect(money(s, 'FRANCE')).toBe(540);
    expect(getPlayer(s, 'FRANCE').tollReceived).toBe(40);
    expect(s.colonies.egypt.earned).toBe(40);
  });

  it('무역대금 면제권을 쓰면 내지 않고 카드가 소멸한다', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 3);
    getPlayer(s, 'UK').heldCards = [keyId('TOLL_EXEMPT')];
    s = roll(s, 2);
    s = act(s, { type: 'PAY_TOLL', useExempt: true });
    expect(money(s, 'UK')).toBe(500);
    expect(getPlayer(s, 'UK').heldCards).toEqual([]);
    expect(s.discard).toContain(keyId('TOLL_EXEMPT'));
  });
});

describe('식민화 단계', () => {
  it('같은 바퀴에 두 번 개발할 수 없다', () => {
    let s = newGame();
    own(s, 'morocco', 'UK', 0);
    s.colonies.morocco.lastDevelopedLap = 0; // 이번 바퀴(0)에 확보
    s = roll(s, 1);
    expect(s.pending?.type).toBe('NOTICE');
    expect((s.pending as { lines: string[] }).lines[0]).toContain('이번 바퀴');
  });

  it('다음 바퀴에는 1단계 개발할 수 있다', () => {
    let s = newGame();
    own(s, 'morocco', 'UK', 0);
    s.colonies.morocco.lastDevelopedLap = 0;
    getPlayer(s, 'UK').lap = 1;
    s = roll(s, 1);
    expect(s.pending).toEqual({ type: 'DEVELOP', colonyId: 'morocco' });
    s = act(s, { type: 'DEVELOP_COLONY' });
    expect(s.colonies.morocco.stage).toBe(1);
    expect(s.colonies.morocco.invested).toBe(55);
    expect(money(s, 'UK')).toBe(480);
  });

  it('광산은 두 번 개발한다 (40 → 80만원)', () => {
    let s = newGame();
    own(s, 'morocco', 'UK', 2);
    getPlayer(s, 'UK').lap = 1;
    s = roll(s, 1);
    s = act(s, { type: 'DEVELOP_COLONY' });
    expect(COLONIES.morocco.stages[s.colonies.morocco.stage]).toMatchObject({ name: '광산 개발(1개)', toll: 40 });
    s = act(s, { type: 'ACK' });
    // 다음 바퀴에 다시 도착
    const uk = getPlayer(s, 'UK');
    uk.lap = 2; uk.position = 0;
    s.currentIdx = 0;
    s = roll(s, 1);
    s = act(s, { type: 'DEVELOP_COLONY' });
    expect(COLONIES.morocco.stages[s.colonies.morocco.stage]).toMatchObject({ name: '광산 개발(2개)', toll: 80 });
  });
});

describe('출발·대출', () => {
  it('출발을 지나면 통행료 10만원을 내고 바퀴 수가 오른다', () => {
    let s = newGame();
    getPlayer(s, 'UK').position = 22;
    s = roll(s, 3); // 22 → 1 (모로코)
    expect(getPlayer(s, 'UK').lap).toBe(1);
    expect(money(s, 'UK')).toBe(490);
    expect(s.pending).toEqual({ type: 'BUY', colonyId: 'morocco' });
  });

  it('대출은 출발 통과 때마다 50만원씩 상환된다', () => {
    let s = newGame();
    const uk = getPlayer(s, 'UK');
    uk.position = 22; uk.loan = 500; uk.money = 1000;
    s = roll(s, 3);
    expect(getPlayer(s, 'UK').loan).toBe(450);
    expect(money(s, 'UK')).toBe(1000 - 10 - 50);
  });

  it('조정 22: 대출 카드는 보관했다가 원할 때 써서 200만원을 받는다', () => {
    let s = newGame();
    s.deck = [keyId('LOAN')];
    s.discard = [];
    getPlayer(s, 'USA').position = 8;
    s.currentIdx = 3;
    s = roll(s, 1); // 파쇼다, 영국 아님 → 황금열쇠
    expect(s.pending).toMatchObject({ type: 'KEY_DRAWN', kept: true });
    expect(money(s, 'USA')).toBe(500);
    expect(getPlayer(s, 'USA').loan).toBe(0);
    const u = newGame();
    getPlayer(u, 'UK').heldCards = [keyId('LOAN')];
    const used = act(u, { type: 'USE_KEY', cardId: keyId('LOAN') });
    expect(money(used, 'UK')).toBe(700);
    expect(getPlayer(used, 'UK').loan).toBe(200);
    expect(getPlayer(used, 'UK').heldCards).toHaveLength(0);
    expect(used.pending).toMatchObject({ type: 'NOTICE', then: 'RESUME' });
  });
});

describe('특수칸', () => {
  it('라이베리아: 정해진 턴만큼 쉬고 다음 턴에 움직인다', () => {
    let s = newGame();
    getPlayer(s, 'UK').position = 17;
    s = roll(s, 1);
    s = act(s, { type: 'ACK' });
    const n = SPECIAL_TILES.liberia.skipTurns;
    expect(getPlayer(s, 'UK').skipTurns).toBe(n);
    for (let i = 0; i < n; i++) {
      s.currentIdx = 0;
      expect(reduce(s, { type: 'ROLL_DICE' })).toBe(s); // 굴릴 수 없음
      s = act(s, { type: 'LIBERIA_WAIT' });
    }
    s.currentIdx = 0;
    expect(getPlayer(s, 'UK').skipTurns).toBe(0);
    s = roll(s, 1);
    expect(getPlayer(s, 'UK').position).toBe(19);
  });

  it('라이베리아(주사위 2개): 더블이 아니면 한 턴 소모, 더블이면 바로 탈출해 이동', () => {
    let s = createGame(ALL, NEW, 3);
    getPlayer(s, 'UK').skipTurns = 3;
    getPlayer(s, 'UK').position = 18;
    s = roll2(s, 1, 2);
    expect(getPlayer(s, 'UK').skipTurns).toBe(2);
    expect(getPlayer(s, 'UK').position).toBe(18);
    expect(s.pending).toMatchObject({ type: 'NOTICE', title: '라이베리아 탈출 실패' });
    s = act(s, { type: 'ACK' });
    expect(s.players[s.currentIdx].id).toBe('FRANCE');
    s.currentIdx = 0;
    s = roll2(s, 2, 2); // 더블 → 탈출, 4칸
    expect(getPlayer(s, 'UK').skipTurns).toBe(0);
    expect(getPlayer(s, 'UK').position).toBe(22);
    expect(s.bonusRoll).toBe(false); // 탈출 더블은 추가 굴림 없음
  });

  it('시암: 앞쪽으로 가장 가까운 내 식민지로 이동해 그 칸을 처리', () => {
    let s = newGame();
    own(s, 'indonesia', 'UK'); // 16번 칸
    own(s, 'morocco', 'UK');
    getPlayer(s, 'UK').lap = 1;
    getPlayer(s, 'UK').position = 11;
    s = roll(s, 1); // 시암
    expect(s.pending).toMatchObject({ type: 'NOTICE', then: 'SIAM_JUMP' });
    s = act(s, { type: 'ACK' });
    expect(getPlayer(s, 'UK').position).toBe(16);
    expect(s.move.kind).toBe('jump');
    expect(s.pending).toEqual({ type: 'DEVELOP', colonyId: 'indonesia' });
  });

  it('시암: 식민지가 없으면 제자리', () => {
    let s = newGame();
    getPlayer(s, 'UK').position = 11;
    s = roll(s, 1);
    s = act(s, { type: 'ACK' });
    expect(getPlayer(s, 'UK').position).toBe(12);
    expect(s.currentIdx).toBe(1);
  });

  it('에티오피아 50만원, 중국 20만원(공동기구 적립)', () => {
    let s = newGame();
    getPlayer(s, 'UK').position = 5;
    s = roll(s, 1);
    s = act(s, { type: 'ACK' });
    expect(money(s, 'UK')).toBe(450);
    getPlayer(s, 'FRANCE').position = 20;
    s.deck = [keyId('WAR')];
    s.discard = [];
    s = roll(s, 1);
    s = act(s, { type: 'ACK' });
    expect(money(s, 'FRANCE')).toBe(480);
    expect(s.chinaPool).toBe(20);
    // 중국 칸: 납부 후 황금열쇠를 뽑는다
    expect(s.pending).toMatchObject({ type: 'KEY_DRAWN', cardId: keyId('WAR'), kept: true });
    expect(getPlayer(s, 'FRANCE').heldCards).toEqual([keyId('WAR')]);
  });

  it('중국 칸에서 돈이 모자라 파산하면 황금열쇠는 뽑지 않는다', () => {
    let s = newGame();
    getPlayer(s, 'UK').position = 20;
    getPlayer(s, 'UK').money = 10;
    s = roll(s, 1);
    s = act(s, { type: 'ACK' });
    expect(s.pending?.type).toBe('DEBT');
    s = act(s, { type: 'DECLARE_BANKRUPTCY' });
    expect(getPlayer(s, 'UK').bankrupt).toBe(true);
    expect(s.pending).toBeNull();
  });

  it('파쇼다: 영국은 프랑스에 200만원을 주고 점령, 이후 다른 나라는 100만원', () => {
    let s = newGame();
    getPlayer(s, 'UK').position = 8;
    s = roll(s, 1);
    expect(s.pending?.type).toBe('FASHODA_OFFER');
    s = act(s, { type: 'FASHODA', accept: true });
    expect(s.fashoda.owner).toBe('UK');
    expect(money(s, 'UK')).toBe(300);
    expect(money(s, 'FRANCE')).toBe(700);
    s = act(s, { type: 'ACK' });
    getPlayer(s, 'FRANCE').position = 8;
    s = roll(s, 1);
    expect(s.pending).toMatchObject({ type: 'PAY_TOLL', amount: SPECIAL_TILES.fashoda.toll, owner: 'UK', then: 'DRAW_KEY' });
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    expect(money(s, 'UK')).toBe(300 + SPECIAL_TILES.fashoda.toll);
    expect(s.pending?.type).toBe('KEY_DRAWN'); // 대금을 낸 뒤 황금열쇠
  });

  it('파쇼다: 영국이 아니면 황금열쇠', () => {
    let s = newGame();
    s.currentIdx = 1;
    getPlayer(s, 'FRANCE').position = 8;
    s.deck = [keyId('WAR')];
    s = roll(s, 1);
    expect(s.pending).toMatchObject({ type: 'KEY_DRAWN', kept: true });
    expect(getPlayer(s, 'FRANCE').heldCards).toEqual([keyId('WAR')]);
  });

  it('퀴즈를 맞히면 황금열쇠 2장 중 고른다', () => {
    let s = createGame(ALL, { ...BASE, quizEnabled: true }, 7);
    s.currentIdx = 1;
    getPlayer(s, 'FRANCE').position = 8;
    s = roll(s, 1);
    expect(s.pending?.type).toBe('QUIZ');
    const q = QUIZZES.find((x) => x.id === (s.pending as { quizId: string }).quizId)!;
    s = act(s, { type: 'ANSWER_QUIZ', answer: q.answer });
    expect(s.pending?.type).toBe('KEY_CHOICE');
    const [a] = (s.pending as { cardIds: string[] }).cardIds;
    s = act(s, { type: 'CHOOSE_KEY', cardId: a });
    expect(s.deck.length + s.discard.length + getPlayer(s, 'FRANCE').heldCards.length).toBe(GOLDEN_KEYS.length);
  });
});

describe('황금열쇠: 전쟁·방어·파괴·매각·동맹', () => {
  it('방어카드가 없으면 식민지를 단계 그대로 빼앗는다', () => {
    let s = newGame();
    own(s, 'india', 'FRANCE', 3);
    getPlayer(s, 'UK').heldCards = [keyId('WAR')];
    s = act(s, { type: 'USE_KEY', cardId: keyId('WAR'), targetColonyId: 'india' });
    expect(s.colonies.india).toMatchObject({ owner: 'UK', stage: 3 });
    expect(money(s, 'UK')).toBe(500 - 100); // 전쟁 비용 100만원
    s = act(s, { type: 'ACK' });
    expect(s.pending).toBeNull(); // 아직 영국 차례, 주사위 굴리기 전
    expect(s.currentIdx).toBe(0);
  });

  it('방어카드로 막으면 전쟁비용만 잃는다', () => {
    let s = newGame();
    own(s, 'india', 'FRANCE', 3);
    getPlayer(s, 'UK').heldCards = [keyId('WAR')];
    getPlayer(s, 'FRANCE').heldCards = [keyId('DEFENSE')];
    s = act(s, { type: 'USE_KEY', cardId: keyId('WAR'), targetColonyId: 'india' });
    expect(s.pending).toMatchObject({ type: 'DEFENSE_PROMPT', defender: 'FRANCE' });
    s = act(s, { type: 'RESPOND_DEFENSE', defend: true });
    expect(s.colonies.india.owner).toBe('FRANCE');
    expect(money(s, 'UK')).toBe(500 - 100);
    expect(money(s, 'FRANCE')).toBe(500 - 50); // 방어 비용 50만원
    expect(getPlayer(s, 'FRANCE').heldCards).toEqual([]);
  });

  it('중요시설 파괴는 단계를 2 낮춘다 (1단계뿐이면 1)', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 4);
    getPlayer(s, 'UK').heldCards = [keyId('SABOTAGE')];
    s = act(s, { type: 'USE_KEY', cardId: keyId('SABOTAGE'), targetColonyId: 'egypt' });
    expect(s.colonies.egypt.stage).toBe(2);
    expect(s.colonies.egypt.invested).toBe(50 + 20 + 30);
    expect(money(s, 'UK')).toBe(450);
    let t = newGame();
    own(t, 'egypt', 'FRANCE', 1);
    getPlayer(t, 'UK').heldCards = [keyId('SABOTAGE')];
    t = act(t, { type: 'USE_KEY', cardId: keyId('SABOTAGE'), targetColonyId: 'egypt' });
    expect(t.colonies.egypt.stage).toBe(0);
  });

  it('베를린 회의: 주인 없는 아프리카 식민지만 가격대로 바로 확보', () => {
    let s = newGame();
    getPlayer(s, 'UK').heldCards = [keyId('BERLIN')];
    expect(reduce(s, { type: 'USE_KEY', cardId: keyId('BERLIN'), targetColonyId: 'india' })).toBe(s); // 아시아는 안 됨
    s = act(s, { type: 'USE_KEY', cardId: keyId('BERLIN'), targetColonyId: 'egypt' });
    expect(s.colonies.egypt.owner).toBe('UK');
    expect(money(s, 'UK')).toBe(500 - COLONIES.egypt.price);
    expect(getPlayer(s, 'UK').heldCards).toEqual([]);
  });

  it('저항 운동: 보관했다가 쓰면 1위 제국의 가장 많이 개발된 곳이 1단계 후퇴 (내가 1위면 못 씀)', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 1);
    own(s, 'india', 'FRANCE', 3);
    s.deck = [keyId('RESISTANCE')];
    s.discard = [];
    getPlayer(s, 'USA').position = 8;
    s.currentIdx = 3;
    s = roll(s, 1); // 파쇼다 → 황금열쇠
    expect(s.pending).toMatchObject({ type: 'KEY_DRAWN', kept: true });
    expect(s.colonies.india.stage).toBe(3); // 뽑을 때는 아무 일도 없음
    s = act(s, { type: 'ACK' });
    s.currentIdx = 3; s.pending = null;
    s = act(s, { type: 'USE_KEY', cardId: keyId('RESISTANCE') });
    expect(s.colonies.india.stage).toBe(2);
    expect(s.colonies.egypt.stage).toBe(1);
    expect(getPlayer(s, 'USA').heldCards).toEqual([]);
    const lead = newGame();
    own(lead, 'india', 'UK', 3);
    getPlayer(lead, 'UK').heldCards = [keyId('RESISTANCE')];
    expect(reduce(lead, { type: 'USE_KEY', cardId: keyId('RESISTANCE') })).toBe(lead); // 영국이 1위
  });

  it('문호 개방: 중국 적립금을 모두 받는다', () => {
    let s = newGame();
    s.chinaPool = 60;
    s.deck = [keyId('OPEN_DOOR')];
    s.discard = [];
    getPlayer(s, 'USA').position = 8;
    s.currentIdx = 3;
    s = roll(s, 1);
    expect(money(s, 'USA')).toBe(560);
    expect(s.chinaPool).toBe(0);
  });

  it('착취 강화: 내 식민지 1곳마다 30만원', () => {
    let s = newGame();
    own(s, 'egypt', 'USA', 0);
    own(s, 'india', 'USA', 0);
    s.deck = [keyId('EXPLOIT')];
    s.discard = [];
    getPlayer(s, 'USA').position = 8;
    s.currentIdx = 3;
    s = roll(s, 1);
    expect(money(s, 'USA')).toBe(560);
  });

  it('동맹 중에는 서로 무역대금이 절반', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 3); // 40
    getPlayer(s, 'UK').heldCards = [keyId('ALLIANCE')];
    s = act(s, { type: 'USE_KEY', cardId: keyId('ALLIANCE'), targetPlayer: 'FRANCE' });
    s = act(s, { type: 'RESPOND_ALLIANCE', accept: true });
    s = act(s, { type: 'ACK' });
    s = roll(s, 2);
    expect(s.pending).toMatchObject({ type: 'PAY_TOLL', amount: 20, allied: true });
  });

  it('동맹은 제안국이 2바퀴를 돌면 끝난다', () => {
    let s = newGame();
    s.alliances = [{ a: 'UK', b: 'FRANCE', endLap: 2 }];
    getPlayer(s, 'UK').lap = 1;
    getPlayer(s, 'UK').position = 23;
    s = roll(s, 1); // 출발 도착 → lap 2
    s = act(s, { type: 'ACK' });
    expect(s.alliances).toEqual([]);
  });
});

describe('파산과 승리', () => {
  it('돈이 모자라면 식민지를 팔고, 그래도 모자라면 파산', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 5); // 160
    own(s, 'algeria', 'UK', 0); // 매각가 5
    getPlayer(s, 'UK').money = 100;
    s = roll(s, 2);
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    expect(s.pending?.type).toBe('DEBT');
    expect(reduce(s, { type: 'PAY_DEBT' })).toBe(s);
    s = act(s, { type: 'SELL_FOR_DEBT', colonyId: 'algeria' });
    expect(money(s, 'UK')).toBe(105);
    s = act(s, { type: 'DECLARE_BANKRUPTCY' });
    expect(getPlayer(s, 'UK').bankrupt).toBe(true);
    expect(money(s, 'FRANCE')).toBe(605); // 남은 현금은 채권국으로
    expect(s.players[s.currentIdx].id).toBe('FRANCE');
  });

  it('파산 후 식민지는 은행으로 돌아간다', () => {
    let s = newGame();
    own(s, 'egypt', 'FRANCE', 5);
    own(s, 'india', 'UK', 2);
    getPlayer(s, 'UK').money = 10;
    s = roll(s, 2);
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    s = act(s, { type: 'DECLARE_BANKRUPTCY' });
    expect(s.colonies.india.owner).toBeNull();
  });

  it('한 나라만 남으면 즉시 GAME_OVER', () => {
    let s = createGame(['UK', 'FRANCE'], BASE, 1);
    own(s, 'egypt', 'FRANCE', 5);
    getPlayer(s, 'UK').money = 10;
    s = roll(s, 2);
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    s = act(s, { type: 'DECLARE_BANKRUPTCY' });
    expect(s.phase).toBe('GAME_OVER');
    expect(s.winner).toBe('FRANCE');
    s = act(s, { type: 'GO_REFLECTION' });
    expect(s.phase).toBe('REFLECTION');
  });

  it('TIME_UP: 진행 중인 차례를 마치고 식민지 점수 순위로 종료', () => {
    let s = newGame();
    own(s, 'india', 'GERMANY', 2); // 105
    getPlayer(s, 'GERMANY').money = 450; // 총자산 555
    getPlayer(s, 'USA').loan = 100; // 400
    s = roll(s, 1);
    s = act(s, { type: 'TIME_UP' });
    expect(s.phase).toBe('PLAYING');
    s = act(s, { type: 'SKIP' });
    expect(s.phase).toBe('GAME_OVER');
    expect(s.winner).toBe('GERMANY');
    const r = computeRanking(s);
    expect(r.find((x) => x.id === 'USA')!.total).toBe(400);
    expect(r[r.length - 1].id).toBe('USA');
  });

  it('식민지 점수 = 식민지 1점 + 단계마다 1점 + 파쇼다 3점', () => {
    const s = newGame();
    own(s, 'india', 'GERMANY', 2); // 1 + 2 = 3점
    own(s, 'algeria', 'FRANCE', 0);
    own(s, 'morocco', 'FRANCE', 1); // 1 + 2 = 3점
    s.fashoda.owner = 'UK'; // 3점
    own(s, 'congo', 'USA', 0); // 1점
    getPlayer(s, 'USA').money = 5000; // 돈이 많아도 점수가 낮으면 4위
    getPlayer(s, 'FRANCE').money = 300;
    getPlayer(s, 'UK').money = 280;
    getPlayer(s, 'GERMANY').money = 290;
    const r = computeRanking(s);
    expect(r.map((x) => [x.id, x.score])).toEqual([['FRANCE', 3], ['GERMANY', 3], ['UK', 3], ['USA', 1]]);
  });

  it('점수가 같으면 현금 − 대출이 많은 나라', () => {
    const s = newGame();
    own(s, 'algeria', 'USA', 0);
    own(s, 'morocco', 'UK', 0);
    getPlayer(s, 'UK').loan = 20; // 500 − 20
    getPlayer(s, 'USA').money = 490; // 490
    const r = computeRanking(s);
    expect(r[0].id).toBe('USA');
    expect(r[1].id).toBe('UK');
  });
});

describe('기타', () => {
  it('불가능한 액션은 상태를 바꾸지 않는다 (예: 돈 없이 확보)', () => {
    let s = newGame();
    getPlayer(s, 'UK').money = 5;
    s = roll(s, 1);
    expect(reduce(s, { type: 'BUY_COLONY' })).toBe(s);
  });

  it('수동 조정은 사유가 있어야 하고 로그에 남는다', () => {
    let s = newGame();
    expect(reduce(s, { type: 'HOST_ADJUST_MONEY', player: 'UK', delta: 50, reason: '' })).toBe(s);
    s = act(s, { type: 'HOST_ADJUST_MONEY', player: 'UK', delta: 50, reason: '보너스' });
    expect(money(s, 'UK')).toBe(550);
    expect(s.log.some((l) => l.kind === 'host')).toBe(true);
  });

  it('같은 시드면 같은 결과 (재현 가능)', () => {
    const a = reduce(createGame(ALL, BASE, 99), { type: 'ROLL_DICE' });
    const b = reduce(createGame(ALL, BASE, 99), { type: 'ROLL_DICE' });
    expect(a.lastRoll).toEqual(b.lastRoll);
    expect(a.deck).toEqual(b.deck);
  });
});

describe('출발 통과 시 일괄 개발 (밸런스 조정 규칙)', () => {
  const setup = () => {
    const s = newGame();
    own(s, 'egypt', 'UK', 0);
    own(s, 'india', 'UK', 1);
    own(s, 'congo', 'UK', 5); // 최고 단계 → 대상 아님
    s.colonies.egypt.lastDevelopedLap = 0;
    s.colonies.india.lastDevelopedLap = 0;
    getPlayer(s, 'UK').position = 22;
    return s;
  };

  it('출발을 지나면 개발할 수 있는 내 식민지를 고르게 한다', () => {
    const s = roll(setup(), 3); // 22 → 1 (모로코), 출발 통과
    expect(s.pending).toEqual({ type: 'START_DEVELOP', colonyIds: ['egypt', 'india'], then: 'RESOLVE_TILE' });
    expect(money(s, 'UK')).toBe(490); // 통행료는 먼저 냄
  });

  it('고른 식민지를 각각 1단계씩 올리고 도착 칸을 처리한다', () => {
    let s = roll(setup(), 3);
    s = act(s, { type: 'DEVELOP_MANY', colonyIds: ['egypt', 'india'] });
    expect(s.colonies.egypt.stage).toBe(1);
    expect(s.colonies.india.stage).toBe(2);
    expect(money(s, 'UK')).toBe(490 - 20 - 30);
    expect(s.pending).toEqual({ type: 'BUY', colonyId: 'morocco' });
  });

  it('출발 통과로 개발한 식민지라도 그 바퀴에 도착하면 한 번 더 개발할 수 있다', () => {
    let t = setup();
    getPlayer(t, 'UK').position = 23;
    t = roll(t, 3); // 23 → 2 (이집트)
    t = act(t, { type: 'DEVELOP_MANY', colonyIds: ['egypt'] });
    expect(t.colonies.egypt.stage).toBe(1);
    expect(t.pending).toEqual({ type: 'DEVELOP', colonyId: 'egypt' });
    t = act(t, { type: 'DEVELOP_COLONY' });
    expect(t.colonies.egypt.stage).toBe(2);
  });

  it('개발하지 않고 넘어갈 수 있다', () => {
    let s = roll(setup(), 3);
    s = act(s, { type: 'DEVELOP_MANY', colonyIds: [] });
    expect(s.colonies.egypt.stage).toBe(0);
    expect(s.pending).toEqual({ type: 'BUY', colonyId: 'morocco' });
  });

  it('돈이 모자라면 거부한다', () => {
    let s = setup();
    getPlayer(s, 'UK').money = 50;
    s = roll(s, 3); // 통행료 후 40
    expect(reduce(s, { type: 'DEVELOP_MANY', colonyIds: ['egypt', 'india'] })).toBe(s);
  });

  it('설정을 끄면 묻지 않는다 (원래 규칙)', () => {
    const s0 = setup();
    s0.settings.developOnPassStart = false;
    const s = roll(s0, 3);
    expect(s.pending).toEqual({ type: 'BUY', colonyId: 'morocco' });
  });
});

describe('새 규칙: 더블·1곳 개발·식민지 수입·순서 추첨·황금열쇠 비밀', () => {
  it('더블이면 같은 나라가 한 번 더, 아니면 다음 나라', () => {
    let s = createGame(ALL, NEW, 3);
    s = roll2(s, 2, 2); // 4칸: 알제리(빈 땅)
    expect(s.pending?.type).toBe('BUY');
    s = act(s, { type: 'SKIP' });
    expect(s.players[s.currentIdx].id).toBe('UK');
    expect(s.extraTurn).toBe(true);
    s = roll2(s, 1, 2);
    s = act(s, s.pending?.type === 'BUY' ? { type: 'SKIP' } : { type: 'ACK' });
    expect(s.players[s.currentIdx].id).toBe('FRANCE');
    expect(s.extraTurn).toBe(false);
  });

  it('출발을 지나면 식민지 1곳마다 10만원 수입 (통행료 10만원은 냄)', () => {
    let s = createGame(ALL, NEW, 3);
    own(s, 'egypt', 'UK', 1);
    own(s, 'india', 'UK', 1);
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2); // 22 → 1, 출발 통과
    expect(money(s, 'UK')).toBe(500 + 20 - 10);
  });

  it('출발 통과 개발은 1곳만 고를 수 있다', () => {
    let s = createGame(ALL, NEW, 3);
    own(s, 'egypt', 'UK', 1);
    own(s, 'india', 'UK', 1);
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2);
    expect(s.pending).toMatchObject({ type: 'START_DEVELOP' });
    expect(reduce(s, { type: 'DEVELOP_MANY', colonyIds: ['egypt', 'india'] })).toBe(s);
    s = act(s, { type: 'DEVELOP_MANY', colonyIds: ['india'] });
    expect(s.colonies.india.stage).toBe(2);
    expect(s.colonies.egypt.stage).toBe(1);
  });

  it('순서 추첨: 시작할 때 순서를 섞고 결과를 알려 준다', () => {
    const s = createGame(ALL, { ...NEW, randomOrder: true }, 11);
    expect(s.pending).toMatchObject({ type: 'NOTICE', title: '차례 순서 추첨 결과' });
    expect([...s.players.map((p) => p.id)].sort()).toEqual([...ALL].sort());
    const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => createGame(ALL, { randomOrder: true }, seed).players.map((p) => p.id).join()));
    expect(orders.size).toBeGreaterThan(1);
    const t = act(s, { type: 'ACK' });
    expect(t.pending).toBeNull();
  });

  it('착취·대출 카드의 돈 기록은 공개 화면에서 숨김(secret)', () => {
    let s = newGame();
    own(s, 'egypt', 'USA', 0);
    s.deck = [keyId('EXPLOIT')];
    s.discard = [];
    getPlayer(s, 'USA').position = 8;
    s.currentIdx = 3;
    s = roll(s, 1);
    const m = s.log.filter((l) => l.kind === 'money' && l.to === 'USA');
    expect(m.at(-1)?.secret).toBe(true);
  });
});

describe('기본 설정 (밸런스 조정 값)', () => {
  it('기본은 주사위 2개, 시작 자금 350만원', () => {
    const s = createGame(ALL, {}, 5);
    expect(s.settings.diceCount).toBe(2);
    expect(money(s, 'UK')).toBe(350);
    const r = reduce(s, { type: 'ROLL_DICE' });
    expect(r.lastRoll).toHaveLength(2);
    // 주사위 고르기: 합계와 각 주사위 눈이 후보
    expect(r.pending).toMatchObject({ type: 'MOVE_CHOICE' });
    const sum = r.lastRoll[0] + r.lastRoll[1];
    expect((r.pending as { options: number[] }).options).toContain(sum);
    const m = reduce(r, { type: 'MOVE_CHOOSE', steps: sum });
    expect(getPlayer(m, 'UK').position).toBe(sum);
  });
});

describe('조정 9: 전략·역전·자금·파산', () => {
  const G = { startingMoney: 500, diceChoice: true, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: false, cashScore: false, colonyUpkeep: false, colonyRevolt: false };

  it('주사위 고르기: 한 개만큼 이동할 수도 있고, 후보에 없는 칸 수는 거부', () => {
    let s = createGame(ALL, G, 3);
    s = roll2(s, 2, 5);
    expect(s.pending).toEqual({ type: 'MOVE_CHOICE', options: [7, 5, 2] });
    expect(reduce(s, { type: 'MOVE_CHOOSE', steps: 4 })).toBe(s);
    s = act(s, { type: 'MOVE_CHOOSE', steps: 2 });
    expect(getPlayer(s, 'UK').position).toBe(2);
    expect(s.pending).toEqual({ type: 'BUY', colonyId: 'egypt' });
  });

  it('식민지 담보: 투자액 50%를 받고 갚을 돈(+10%)이 생기며, 그 식민지의 무역대금이 담보 갚기에 먼저 쓰인다', () => {
    let s = createGame(ALL, { ...G, diceChoice: false }, 3);
    own(s, 'india', 'UK', 0); // 투자 55
    s = act(s, { type: 'MORTGAGE', colonyId: 'india' });
    expect(money(s, 'UK')).toBe(500 + 27);
    expect(s.colonies.india.mortgage).toBe(30); // 27 × 1.1 올림
    // 영국의 담보 식민지(이집트, 갚을 돈 10)에 프랑스가 서면: 대금 15 중 10은 담보 갚기, 5는 영국에
    own(s, 'egypt', 'UK', 1);
    s.colonies.egypt.mortgage = 10;
    s.currentIdx = 1;
    getPlayer(s, 'FRANCE').position = 0;
    s = roll2(s, 1, 1); // 2칸: 이집트
    expect(s.pending).toMatchObject({ type: 'PAY_TOLL', amount: 15 });
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    expect(s.colonies.egypt.mortgage).toBe(0);
    expect(money(s, 'UK')).toBe(527 + 5);
    expect(money(s, 'FRANCE')).toBe(485);
    s.currentIdx = 0;
    s.pending = null;
    s = act(s, { type: 'REDEEM', colonyId: 'india' });
    expect(s.colonies.india.mortgage).toBe(0);
    expect(money(s, 'UK')).toBe(532 - 30);
  });

  it('담보 중인 식민지의 출발 수입은 담보 갚기에 쓰인다', () => {
    let s = createGame(ALL, { ...G, diceChoice: false }, 3);
    own(s, 'india', 'UK', 0);
    s.colonies.india.mortgage = 25;
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2); // 출발 통과
    expect(s.colonies.india.mortgage).toBe(15);
    expect(money(s, 'UK')).toBe(500 - 10); // 수입 10은 담보로, 통행료 10
  });

  it('파산 대신 국제은행 관리: 모자란 돈을 빌려 내고 계속 참여, 빚이 있으면 새 식민지 확보 불가', () => {
    let s = createGame(ALL, { ...G, diceChoice: false }, 3);
    own(s, 'egypt', 'FRANCE', 4); // 무역대금 80
    getPlayer(s, 'UK').money = 30;
    s = roll2(s, 1, 1); // 이집트
    s = act(s, { type: 'PAY_TOLL', useExempt: false });
    expect(s.pending).toMatchObject({ type: 'DEBT' });
    expect(reduce(s, { type: 'DECLARE_BANKRUPTCY' })).toBe(s); // 파산 없음
    s = act(s, { type: 'RECEIVERSHIP' });
    const uk = getPlayer(s, 'UK');
    expect(uk.bankrupt).toBe(false);
    expect(uk.receivership).toBe(true);
    expect(uk.loan).toBe(50);
    expect(money(s, 'FRANCE')).toBe(580);
    expect(computeRanking(s).find((r) => r.id === 'UK')!.score).toBe(0); // 빚 50 → 감점 0
  });

  it('저항 운동은 점수 1위 제국의 식민지에서 일어난다', () => {
    let s = newGame();
    own(s, 'india', 'FRANCE', 3); // 프랑스 4점 → 1위
    own(s, 'egypt', 'USA', 1);
    getPlayer(s, 'USA').heldCards = [keyId('RESISTANCE')];
    s.currentIdx = 3;
    s = act(s, { type: 'USE_KEY', cardId: keyId('RESISTANCE') });
    expect(s.colonies.india.stage).toBe(2);
    expect(s.colonies.egypt.stage).toBe(1);
  });

  it('후발 제국 지원: 출발을 지날 때 1위와 점수 차 1점마다 10만원 (최대 50만원)', () => {
    let s = createGame(ALL, { ...G, diceChoice: false, catchUpBonus: 50, colonyIncome: 0 }, 3);
    own(s, 'india', 'FRANCE', 2); // 프랑스 3점, 영국 0점 → 차 3점
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2); // 출발 통과
    expect(money(s, 'UK')).toBe(500 - 10 + 30);
    let t = createGame(ALL, { ...G, diceChoice: false, catchUpBonus: 50, colonyIncome: 0 }, 3);
    own(t, 'india', 'FRANCE', 5); // 차 6점 → 최대 50
    getPlayer(t, 'UK').position = 22;
    t = roll2(t, 1, 2);
    expect(money(t, 'UK')).toBe(500 - 10 + 50);
  });

  it('이동 선택권: 하나만큼 이동하면 1장 쓰고, 다 쓰면 합계로 바로 이동', () => {
    let s = createGame(ALL, { ...G, moveChoices: 1 }, 3);
    s = roll2(s, 2, 5);
    s = act(s, { type: 'MOVE_CHOOSE', steps: 2 });
    expect(getPlayer(s, 'UK').moveChoicesLeft).toBe(0);
    s = act(s, { type: 'SKIP' });
    s.currentIdx = 0;
    s = roll2(s, 1, 3); // 선택권이 없으니 고르는 창 없이 합계 4칸
    expect(s.pending?.type).not.toBe('MOVE_CHOICE');
    expect(getPlayer(s, 'UK').position).toBe(6);
  });

  it('합계 이동은 선택권을 쓰지 않는다', () => {
    let s = createGame(ALL, { ...G, moveChoices: 1 }, 3);
    s = roll2(s, 2, 5);
    s = act(s, { type: 'MOVE_CHOOSE', steps: 7 });
    expect(getPlayer(s, 'UK').moveChoicesLeft).toBe(1);
  });

  it('한 바퀴 결산: 거둔·낸 무역대금과 출발 수입·통행료, 자금 변화를 보여 준다', () => {
    let s = createGame(ALL, { ...G, diceChoice: false, lapSummary: true }, 3);
    own(s, 'egypt', 'UK', 1);
    getPlayer(s, 'UK').lapTollIn = 30;
    getPlayer(s, 'UK').lapTollOut = 15;
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2); // 출발 통과
    expect(s.pending).toMatchObject({ type: 'NOTICE', kind: 'lap' });
    const lines = (s.pending as { lines: string[] }).lines.join(' / ');
    expect(lines).toContain('+30만원');
    expect(lines).toContain('−15만원');
    expect(lines).toContain('식민지 1곳');
    expect(lines).toContain('바퀴 시작 500만원 → 지금 500만원 (변화 없음)'); // +10 수입 −10 통행료
    s = act(s, { type: 'ACK' });
    expect(getPlayer(s, 'UK').lapTollIn).toBe(0);
    expect(s.pending).toMatchObject({ type: 'START_DEVELOP' });
  });

  it('지역 독점: 대륙 식민지의 과반(아프리카 5곳)을 가져야 무역대금 1.5배', () => {
    let s = createGame(ALL, { ...G, diceChoice: false }, 3);
    own(s, 'egypt', 'FRANCE', 1); // 15
    own(s, 'morocco', 'FRANCE', 0);
    own(s, 'algeria', 'FRANCE', 0);
    own(s, 'congo', 'FRANCE', 0);
    const four = roll2(s, 1, 1); // 4곳: 독점 아님
    expect(four.pending).toMatchObject({ type: 'PAY_TOLL', amount: 15 });
    own(s, 'gabon', 'FRANCE', 0);
    s = roll2(s, 1, 1); // 5곳: 독점
    expect(s.pending).toMatchObject({ type: 'PAY_TOLL', amount: 23 }); // 15 × 1.5 올림
  });

  it('역사 보너스: 영·프는 실제 자기 식민지, 독·미는 영·프의 실제 식민지를 차지하면 보너스 (영·프 +2, 독·미 +1)', () => {
    const s = createGame(ALL, { ...G, historyBonus: true }, 3);
    own(s, 'india', 'UK', 0); // 실제 영국 → 영국 +1
    own(s, 'indochina', 'UK', 0); // 실제 프랑스 → 영국은 보너스 없음
    own(s, 'algeria', 'GERMANY', 0); // 실제 프랑스 → 독일 '저지' +1
    own(s, 'cameroon', 'USA', 0); // 실제 독일 → 미국 보너스 없음
    const row = (id: PlayerId) => computeRanking(s).find((r) => r.id === id)!;
    expect(row('UK').history).toBe(2);
    expect(row('UK').score).toBe(4);
    expect(row('GERMANY').history).toBe(1);
    expect(row('USA').history).toBe(0);
  });

  it('결정 제한시간이 지나면 돈을 쓰지 않는 기본 선택으로 진행', () => {
    let s = createGame(ALL, { ...G, diceChoice: false }, 3);
    expect(timeoutAction(s)).toEqual({ type: 'ROLL_DICE' });
    s = roll2(s, 2, 2); // 알제리 (주인 없음)
    expect(timeoutAction(s)).toEqual({ type: 'SKIP' });
  });
});

describe('조정 12: 국가 스킬', () => {
  const K = { startingMoney: 500, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: true };
  const turnOf = (id: PlayerId, over = {}) => {
    const s = createGame(ALL, { ...K, ...over }, 3);
    s.currentIdx = ALL.indexOf(id);
    getPlayer(s, id).lap = 1; // 한 바퀴를 돈 뒤
    return s;
  };

  it('한 바퀴를 돌기 전에는 쓸 수 없고, 설정을 끄면 아예 쓸 수 없다', () => {
    const s = turnOf('GERMANY');
    s.pending = { type: 'BUY', colonyId: 'egypt' };
    getPlayer(s, 'GERMANY').lap = 0;
    expect(reduce(s, { type: 'BUY_COLONY', skill: true })).toBe(s);
    const off = turnOf('GERMANY', { nationSkills: false });
    off.pending = { type: 'BUY', colonyId: 'egypt' };
    expect(reduce(off, { type: 'BUY_COLONY', skill: true })).toBe(off);
  });

  it('쿨타임: 쓴 뒤 자기 차례로 5번째 차례에 다시 쓸 수 있다', () => {
    let s = turnOf('GERMANY', { diceCount: 1 });
    s.pending = { type: 'BUY', colonyId: 'egypt' };
    s = act(s, { type: 'BUY_COLONY', skill: true });
    s = act(s, { type: 'ACK' });
    const ready: boolean[] = [];
    for (let k = 0; k < 5; k++) {
      do { s.pending = { type: 'BUY', colonyId: 'india' }; s = act(s, { type: 'SKIP' }); } while (s.players[s.currentIdx].id !== 'GERMANY');
      ready.push(skillReady(s, 'GERMANY'));
    }
    expect(ready).toEqual([false, false, false, false, true]);
  });

  it('더블로 얻은 추가 굴림은 쿨타임을 줄이지 않는다', () => {
    let s = turnOf('GERMANY');
    getPlayer(s, 'GERMANY').skillCd = 3;
    s.bonusRoll = true;
    s.pending = { type: 'BUY', colonyId: 'egypt' };
    s = act(s, { type: 'SKIP' });
    expect(s.players[s.currentIdx].id).toBe('GERMANY');
    expect(getPlayer(s, 'GERMANY').skillCd).toBe(3);
  });

  it('독일 세계 정책: 30% 싸게 확보 (투자액도 낸 만큼), 다른 나라는 못 씀', () => {
    let s = turnOf('GERMANY');
    s.pending = { type: 'BUY', colonyId: 'egypt' }; // 50 → 35
    s = act(s, { type: 'BUY_COLONY', skill: true });
    expect(money(s, 'GERMANY')).toBe(465);
    expect(s.colonies.egypt.invested).toBe(35);
    const uk = turnOf('UK');
    uk.pending = { type: 'BUY', colonyId: 'egypt' };
    expect(reduce(uk, { type: 'BUY_COLONY', skill: true })).toBe(uk);
  });

  it('프랑스 자본 수출: 도착 개발·출발 개발 1곳의 비용 절반, 첫 사용 때만 성찰 창', () => {
    let s = turnOf('FRANCE');
    own(s, 'algeria', 'FRANCE', 2); // 다음 단계 50
    s.pending = { type: 'DEVELOP', colonyId: 'algeria' };
    s = act(s, { type: 'DEVELOP_COLONY', skill: true });
    expect(money(s, 'FRANCE')).toBe(475);
    expect(s.colonies.algeria.stage).toBe(3);

    let t = turnOf('FRANCE', { startDevelopLimit: 0 });
    own(t, 'algeria', 'FRANCE', 2);
    own(t, 'gabon', 'FRANCE', 0);
    t.pending = { type: 'START_DEVELOP', colonyIds: ['algeria', 'gabon'], then: 'END_TURN' };
    expect(reduce(t, { type: 'DEVELOP_MANY', colonyIds: ['algeria', 'gabon'], skill: true })).toBe(t); // 한 곳만
    const again = structuredClone(t);
    getPlayer(again, 'FRANCE').skillUsed = 1;
    t = act(t, { type: 'DEVELOP_MANY', colonyIds: ['algeria'], skill: true });
    expect(money(t, 'FRANCE')).toBe(475);
    expect(t.pending).toMatchObject({ type: 'NOTICE', tone: 'reflect' });
    expect(act(again, { type: 'DEVELOP_MANY', colonyIds: ['algeria'], skill: true }).pending).toBeNull();
  });

  it('미국 달러 외교: 상대는 전액을 받고 절반을 돌려받는다. 전액이 없으면 못 씀', () => {
    const s = turnOf('USA');
    own(s, 'egypt', 'FRANCE', 3); // 대금 40
    s.pending = { type: 'PAY_TOLL', colonyId: 'egypt', owner: 'FRANCE', amount: 40, baseAmount: 40, allied: false };
    const t = act(s, { type: 'PAY_TOLL', useExempt: false, skill: true });
    expect(money(t, 'FRANCE')).toBe(540);
    expect(money(t, 'USA')).toBe(480);
    getPlayer(s, 'USA').money = 30;
    expect(reduce(s, { type: 'PAY_TOLL', useExempt: false, skill: true })).toBe(s);
  });

  it('영국 제해권: 합계에서 ±1칸, 이동 선택권은 쓰지 않고 1장으로 시작', () => {
    let s = turnOf('UK');
    expect(getPlayer(s, 'UK').moveChoicesLeft).toBe(1);
    expect(getPlayer(s, 'FRANCE').moveChoicesLeft).toBe(3);
    s = roll2(s, 1, 4);
    expect(s.pending).toEqual({ type: 'MOVE_CHOICE', options: [5, 4, 1], skillOptions: [6, 4] });
    expect(reduce(s, { type: 'MOVE_CHOOSE', steps: 6 })).toBe(s); // 스킬 없이는 6칸 불가
    const t = act(s, { type: 'MOVE_CHOOSE', steps: 4, skill: true });
    expect(getPlayer(t, 'UK').position).toBe(4);
    expect(getPlayer(t, 'UK').moveChoicesLeft).toBe(1);
    expect(t.pending).toMatchObject({ type: 'NOTICE', tone: 'reflect' }); // 첫 사용 성찰
    expect(act(t, { type: 'ACK' }).pending).toEqual({ type: 'BUY', colonyId: 'algeria' });
  });

  it('선택권을 다 써도 제해권이 준비되면 고르는 창이 뜨고, 출발을 지나면 결산으로 이어진다', () => {
    let s = turnOf('UK', { lapSummary: true });
    getPlayer(s, 'UK').moveChoicesLeft = 0;
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2);
    expect(s.pending).toEqual({ type: 'MOVE_CHOICE', options: [3], skillOptions: [4, 2] });
    s = act(act(s, { type: 'MOVE_CHOOSE', steps: 4, skill: true }), { type: 'ACK' });
    expect(s.pending).toMatchObject({ type: 'NOTICE', kind: 'lap' });
  });
});

describe('조정 13: 세계 정책이 빈 땅 2곳 이하에서 도발로 전환', () => {
  const K = { startingMoney: 500, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: true };
  /** 빈 땅을 empty곳만 남기고, 독일이 프랑스의 알제리(stage단계)에 도착한 상태 */
  const at = (empty: number, stage = 0) => {
    const s = createGame(ALL, K, 3);
    s.currentIdx = ALL.indexOf('GERMANY');
    getPlayer(s, 'GERMANY').lap = 1;
    const ids = Object.keys(COLONIES).filter((c) => c !== 'algeria');
    ids.slice(empty).forEach((c) => own(s, c, 'USA', 0));
    own(s, 'algeria', 'FRANCE', stage);
    const toll = COLONIES.algeria.stages[stage].toll;
    s.pending = { type: 'PAY_TOLL', colonyId: 'algeria', owner: 'FRANCE', amount: toll, baseAmount: toll, allied: false };
    return s;
  };
  const duel = (s: GameState, g: number, d: number) => {
    const c = structuredClone(act(s, { type: 'PROVOKE' }));
    forceDice(c, g, d);
    return act(c, { type: 'RESPOND_PROVOKE', concede: false });
  };

  it('빈 땅 3곳이면 할인만, 2곳이면 도발만', () => {
    const three = at(3);
    expect(reduce(three, { type: 'PROVOKE' })).toBe(three);
    const empty = Object.keys(three.colonies).find((c) => !three.colonies[c].owner)!;
    three.pending = { type: 'BUY', colonyId: empty };
    expect(reduce(three, { type: 'BUY_COLONY', skill: true })).not.toBe(three);
    const two = at(2);
    expect(act(two, { type: 'PROVOKE' }).pending).toMatchObject({ type: 'PROVOKE_PROMPT', defender: 'FRANCE' });
    two.pending = { type: 'BUY', colonyId: Object.keys(two.colonies).find((c) => !two.colonies[c].owner)! };
    expect(reduce(two, { type: 'BUY_COLONY', skill: true })).toBe(two);
  });

  it('타협: 독일은 이번 대금을 내지 않고(보상금 RULES.provokeCompensation) 쿨타임이 돈다', () => {
    const s = act(act(at(2), { type: 'PROVOKE' }), { type: 'RESPOND_PROVOKE', concede: true });
    expect(money(s, 'GERMANY')).toBe(500 + RULES.provokeCompensation);
    expect(money(s, 'FRANCE')).toBe(500 - RULES.provokeCompensation);
    expect(s.colonies.algeria.owner).toBe('FRANCE');
    expect(skillReady(s, 'GERMANY')).toBe(false);
  });

  it('거부 후 대결: 독일 눈이 상대 눈 + 개발 단계의 절반 이상이면(비기면 독일) 빼앗고, 지면 대금 2배', () => {
    expect(duel(at(2, 0), 3, 3).colonies.algeria.owner).toBe('GERMANY');
    expect(duel(at(2, 0), 2, 3).colonies.algeria.owner).toBe('FRANCE');
    expect(duel(at(2, 1), 3, 3).colonies.algeria.owner).toBe('GERMANY'); // 1단계 ÷ 2 = 0
    const won2 = duel(at(2, 2), 4, 3);
    expect(won2.colonies.algeria).toMatchObject({ owner: 'GERMANY', stage: 2 });
    expect(won2.pending).toMatchObject({ type: 'NOTICE', duel: { a: 'GERMANY', d: 'FRANCE', ga: 4, dd: 3, plus: 1, win: true } });
    const lost = act(duel(at(2, 2), 3, 3), { type: 'ACK' });
    expect(lost.colonies.algeria.owner).toBe('FRANCE');
    const toll = COLONIES.algeria.stages[2].toll;
    expect(money(lost, 'GERMANY')).toBe(500 - toll * 2);
    expect(money(lost, 'FRANCE')).toBe(500 + toll * 2);
    expect(lost.players[lost.currentIdx].id).toBe('USA');
  });

  it('상대가 다른 나라와 동맹 중이면 상대 눈 +1', () => {
    const s = at(2, 0);
    s.alliances.push({ a: 'UK', b: 'FRANCE', endLap: 9 });
    expect(duel(s, 3, 3).colonies.algeria.owner).toBe('FRANCE');
    expect(duel(s, 4, 3).colonies.algeria.owner).toBe('GERMANY');
  });

  it('모든 단계를 도발할 수 있지만 독일과 동맹·국제은행 관리 중에는 안 되고, 같은 나라를 다시 도발할 수는 있다. 쿨타임은 provokeCooldown', () => {
    const no = (s: GameState) => expect(reduce(s, { type: 'PROVOKE' })).toBe(s);
    expect(provokeBlock(at(2, 4))).toBeNull();
    expect(getPlayer(act(at(2, 4), { type: 'PROVOKE' }), 'GERMANY').skillCd).toBe(RULES.provokeCooldown);
    expect(duel(at(2, 4), 5, 3).colonies.algeria.owner).toBe('GERMANY'); // 4단계 ÷ 2 = 2
    const again = at(2); getPlayer(again, 'GERMANY').lastProvoked = 'FRANCE';
    expect(act(again, { type: 'PROVOKE' }).pending).toMatchObject({ type: 'PROVOKE_PROMPT' });
    const ally = at(2); (ally.pending as { allied: boolean }).allied = true; no(ally);
    const debt = at(2); getPlayer(debt, 'GERMANY').receivership = true; no(debt);
  });

  it('전환은 한 번만 기록으로 알리고, 시간 초과면 거부로 처리', () => {
    let s = at(2);
    expect(timeoutAction(act(s, { type: 'PROVOKE' }))).toEqual({ type: 'RESPOND_PROVOKE', concede: false });
    for (let k = 0; k < 2; k++) { s.pending = { type: 'BUY', colonyId: 'algeria' }; s = act(s, { type: 'SKIP' }); }
    expect(s.log.filter((l) => l.text.includes('전환'))).toHaveLength(1);
  });
});

describe('조정 15: 자금 점수와 매입 협정(합의제)', () => {
  const K = { startingMoney: 500, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: false, cashScore: true };
  /** 미국 차례, 프랑스의 알제리(1단계, 투자 30)에 대금을 내야 하는 상태. owned곳에 주인이 있음 (전체 18곳) */
  const at = (owned = 15) => {
    const s = createGame(ALL, K, 3);
    s.currentIdx = ALL.indexOf('USA');
    Object.keys(COLONIES).filter((c) => c !== 'algeria').slice(0, owned - 1).forEach((c) => own(s, c, 'UK', 0));
    own(s, 'algeria', 'FRANCE', 1);
    s.pending = { type: 'PAY_TOLL', colonyId: 'algeria', owner: 'FRANCE', amount: 15, baseAmount: 15, allied: false };
    return s;
  };

  it('자금 점수(조정 19): 처음 자금보다 늘어난 돈 ÷ 50만원(줄면 0) − 빚 ÷ 50만원, 처음에는 0점', () => {
    const s = createGame(ALL, K, 3); // 처음 자금 500
    getPlayer(s, 'UK').money = 349; // 줄었으니 0
    getPlayer(s, 'FRANCE').money = 620; // +120 → 2점
    getPlayer(s, 'FRANCE').loan = 100; // −2점
    getPlayer(s, 'GERMANY').money = 599; // +99 → 1점
    const row = (id: PlayerId) => computeRanking(s).find((r) => r.id === id)!;
    expect(row('UK').cashPoints).toBe(0);
    expect(row('FRANCE').cashPoints).toBe(0);
    expect(row('GERMANY').cashPoints).toBe(1);
    expect(row('USA').score).toBe(0);
  });

  it('조정 21: 담보 갚을 돈도 빚처럼 자금 점수에서 뺀다 (조금이라도 있으면 −1점)', () => {
    const s = createGame(ALL, K, 3);
    own(s, 'algeria', 'UK', 0);
    own(s, 'egypt', 'FRANCE', 0);
    s.colonies.algeria.mortgage = 6;
    s.colonies.egypt.mortgage = 55;
    const row = (id: PlayerId) => computeRanking(s).find((r) => r.id === id)!;
    expect(row('UK').cashPoints).toBe(-1);
    expect(row('FRANCE').cashPoints).toBe(-2);
    s.colonies.algeria.mortgage = 0;
    expect(row('UK').cashPoints).toBe(0);
  });

  it('식민지 80% 이상에 주인이 생기기 전에는 열리지 않는다', () => {
    expect(buyoutBlock(at(14))).toBe('');
    expect(buyoutBlock(at(15))).toBeNull();
  });

  it('대금을 먼저 내고, 값을 제안해 상대가 받아들이면 사 온다', () => {
    let s = act(at(), { type: 'TOLL_AND_PROPOSE' });
    expect(money(s, 'USA')).toBe(485);
    expect(s.pending).toMatchObject({ type: 'BUYOUT_CHOOSE', colonyId: 'algeria', owner: 'FRANCE' });
    expect(reduce(s, { type: 'BUYOUT_OFFER', price: 77 })).toBe(s); // 정해진 값만
    s = act(s, { type: 'BUYOUT_OFFER', price: 60 }); // 투자 30 × 2
    expect(s.pending).toMatchObject({ type: 'BUYOUT_RESPONSE', price: 60 });
    s = act(s, { type: 'RESPOND_BUYOUT', accept: true });
    expect(s.colonies.algeria).toMatchObject({ owner: 'USA', stage: 1, invested: 60 });
    expect(money(s, 'USA')).toBe(425);
    expect(money(s, 'FRANCE')).toBe(575);
  });

  it('거절하면 그대로이고, 제안 횟수는 3번까지', () => {
    let s = act(act(act(at(), { type: 'TOLL_AND_PROPOSE' }), { type: 'BUYOUT_OFFER', price: 45 }), { type: 'RESPOND_BUYOUT', accept: false });
    expect(s.colonies.algeria.owner).toBe('FRANCE');
    expect(getPlayer(s, 'USA').buyoutTries).toBe(1);
    const used = at(); getPlayer(used, 'USA').buyoutTries = 3;
    expect(buyoutBlock(used)).toContain('3번');
    // 제안하지 않으면 횟수를 쓰지 않는다
    const c = act(act(at(), { type: 'TOLL_AND_PROPOSE' }), { type: 'BUYOUT_CANCEL' });
    expect(getPlayer(c, 'USA').buyoutTries ?? 0).toBe(0);
  });

  it('AI 주인은 받는 돈이 잃는 점수 값어치보다 클 때만 받아들인다', () => {
    const s = act(act(at(), { type: 'TOLL_AND_PROPOSE' }), { type: 'BUYOUT_OFFER', price: 45 });
    expect(chooseAiAction(s, 'FRANCE')).toEqual({ type: 'RESPOND_BUYOUT', accept: false }); // 2점 = 100만원 값어치
    const t = act(act(at(), { type: 'TOLL_AND_PROPOSE' }), { type: 'BUYOUT_OFFER', price: 90 });
    expect(chooseAiAction(t, 'FRANCE').type).toBe('RESPOND_BUYOUT');
  });
});

describe('조정 16: 식민지 통치 비용', () => {
  it('출발을 지날 때 식민지가 upkeepFree곳을 넘으면 넘는 1곳마다 upkeepPer만원', () => {
    let s = createGame(ALL, { startingMoney: 500, diceChoice: false, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: false, colonyIncome: 0, colonyRevolt: false }, 3);
    const n = RULES.upkeepFree + 2;
    Object.keys(COLONIES).slice(0, n).forEach((c) => own(s, c, 'UK', 0));
    getPlayer(s, 'UK').position = 22;
    s = roll2(s, 1, 2); // 출발 통과
    expect(money(s, 'UK')).toBe(500 - s.settings.passStartToll - 2 * RULES.upkeepPer);
  });
});

describe('조정 16: 독립 운동', () => {
  const K = { startingMoney: 500, diceChoice: false, catchUpBonus: 0, lapSummary: false, historyBonus: false, nationSkills: false, colonyIncome: 0, colonyUpkeep: false };
  /** 영국이 식민지 n곳(알제리만 0단계, 나머지 stage단계)을 가진 채 출발을 지나도록, 이동 뒤 독립 주사위가 face가 되게 */
  const pass = (n: number, face: number, stage = 0, rivals = true, hook?: (s: GameState) => void) => {
    const s = createGame(ALL, K, 3);
    const ids = Object.keys(COLONIES).filter((c) => c !== 'algeria');
    ids.slice(0, n - 1).forEach((c) => own(s, c, 'UK', stage));
    // 점수 차가 생기지 않게 다른 나라에도 같은 수의 식민지를 준다 (rivals=false면 영국 단독 선두)
    if (rivals) (['FRANCE', 'GERMANY', 'USA'] as const).forEach((id, k) => ids.slice(n - 1 + k * n, n - 1 + (k + 1) * n).forEach((c) => own(s, c, id, stage)));
    own(s, 'algeria', 'UK', 0);
    getPlayer(s, 'UK').position = 22;
    hook?.(s);
    for (let seed = 1; ; seed++) {
      const [v1, n1] = nextRandom(seed); const [v2, n2] = nextRandom(n1); const [v3] = nextRandom(n2);
      if (1 + Math.floor(v1 * 6) === 1 && 1 + Math.floor(v2 * 6) === 2 && 1 + Math.floor(v3 * 6) === face) { s.rngSeed = seed; break; }
    }
    return act(s, { type: 'ROLL_DICE' });
  };
  const f = RULES.revoltFrom;
  it('식민지가 revoltFrom곳이면 주사위 1에서만, 가장 덜 개발된 식민지가 독립', () => {
    expect(pass(f, 1).colonies.algeria.owner).toBeNull();
    expect(pass(f, 2).colonies.algeria.owner).toBe('UK');
    expect(pass(f - 1, 1).colonies.algeria.owner).toBe('UK'); // 한 곳 적으면 일어나지 않음
  });
  it('조정 22: 2위보다 revoltLead점 이상 앞선 채 출발을 지나면 게이지가 1칸, 다 차면 가장 많이 개발된 식민지 1단계 후퇴', () => {
    // 식민지 3곳(알제리 0단계, 나머지 1단계), 다른 나라는 0점 → 크게 앞섬. 식민지를 잃지는 않는다
    const one = pass(3, 1, 1, false);
    expect(getPlayer(one, 'UK').revoltGauge).toBe(1);
    expect(Object.values(one.colonies).filter((c) => c.owner === 'UK')).toHaveLength(3);
    expect(one.pending?.type).toBe('NOTICE'); // 결산이 꺼져 있어도 게이지 변화는 알림
    expect(JSON.stringify(one.pending)).toContain('게이지 1/3');
    const full = pass(3, 1, 1, false, (g) => { getPlayer(g, 'UK').revoltGauge = RULES.revoltGaugeMax - 1; });
    expect(getPlayer(full, 'UK').revoltGauge).toBe(0);
    const stages = Object.values(full.colonies).filter((c) => c.owner === 'UK').map((c) => c.stage).sort();
    expect(stages).toEqual([0, 0, 1]); // 1단계였던 두 곳 중 한 곳이 0단계로
    expect(getPlayer(full, 'UK').lapReport?.stageDrop).toBeTruthy();
    // 앞선 점수가 기준 밑이면 게이지는 0으로
    const even = pass(3, 6, 1, true, (g) => { getPlayer(g, 'UK').revoltGauge = 2; });
    expect(getPlayer(even, 'UK').revoltGauge).toBe(0);
  });
  it('조정 20: 이번 바퀴에 새로 확보·개발한 식민지는 독립하지 않고, 다음으로 덜 개발된 곳이 대상', () => {
    const s = pass(f, 1, 0, true, (g) => { g.colonies.algeria.lastDevelopedLap = getPlayer(g, 'UK').lap; });
    expect(s.colonies.algeria.owner).toBe('UK');
    expect(Object.values(s.colonies).filter((c) => c.owner === 'UK')).toHaveLength(f - 1);
    expect(getPlayer(s, 'UK').lapReport?.revolt).toBeTruthy();
  });
  it('조정 20: 대상이 모두 이번 바퀴 식민지면 일어나지 않고, 결산이 꺼져 있어도 독립 운동은 결산 창으로 알린다', () => {
    const safe = pass(f, 1, 0, true, (g) => { for (const c of Object.values(g.colonies)) if (c.owner === 'UK') c.lastDevelopedLap = getPlayer(g, 'UK').lap; });
    expect(Object.values(safe.colonies).filter((c) => c.owner === 'UK')).toHaveLength(f);
    const hit = pass(f, 1);
    expect(hit.pending?.type).toBe('NOTICE');
    expect(JSON.stringify(hit.pending)).toContain('독립 운동');
  });
  it('조정 20: revoltRisk가 화면에 보여 줄 확률과 대상을 계산한다', () => {
    const s = createGame(ALL, K, 3);
    Object.keys(COLONIES).slice(0, f).forEach((c) => own(s, c, 'UK', 1));
    own(s, 'algeria', 'UK', 0);
    const r = revoltRisk(s, getPlayer(s, 'UK'));
    expect(r.target).toBe('algeria');
    expect(r.chance).toBeGreaterThanOrEqual(1); // 조정 22: 식민지 수로만 (점수 차는 게이지로)
  });
});

describe('조정 17: 교사가 지금 게임 끝내기', () => {
  it('결정 창이 떠 있어도 바로 점수 순위로 끝난다', () => {
    let s = newGame();
    s = roll2(s, 1, 2);
    expect(s.pending).not.toBeNull();
    s = act(s, { type: 'TIME_UP', now: true });
    expect(s.phase).toBe('GAME_OVER');
    expect(s.pending).toBeNull();
    expect(s.endReason).toBe('TIME_UP');
  });
});

describe('조정 18: 문제 칸, 확보 카드, 식민지를 잃는 이유', () => {
  const Q = { ...BASE, tileQuiz: true };
  /** 다음 퀴즈 뽑기가 정답 answer인 문제가 되게 맞춘다 */
  const answerOf = (s: GameState) => QUIZZES.find((q) => q.id === (s.pending as { quizId: string }).quizId)!.answer;
  it('에티오피아: 문제를 맞히면 면제, 틀리면 50만원, 벌금을 고르면 50만원', () => {
    const go = () => { const s = createGame(ALL, Q, 42); getPlayer(s, 'UK').position = 5; return roll(s, 1); };
    let s = go();
    expect(s.pending).toMatchObject({ type: 'QUIZ_OFFER', tile: 'ethiopia' });
    s = act(s, { type: 'TILE_QUIZ', accept: true });
    expect(s.pending).toMatchObject({ type: 'QUIZ', purpose: 'ethiopia' });
    const ok = act(act(s, { type: 'ANSWER_QUIZ', answer: answerOf(s) }), { type: 'ACK' });
    expect(money(ok, 'UK')).toBe(500);
    const no = act(act(s, { type: 'ANSWER_QUIZ', answer: !answerOf(s) }), { type: 'ACK' });
    expect(money(no, 'UK')).toBe(500 - SPECIAL_TILES.ethiopia.fee);
    const pay = act(act(go(), { type: 'TILE_QUIZ', accept: false }), { type: 'ACK' });
    expect(money(pay, 'UK')).toBe(500 - SPECIAL_TILES.ethiopia.fee);
  });
  it('조정 21: 중국 칸도 문제를 맞히면 납부 면제, 틀리거나 납부를 고르면 적립, 어느 쪽이든 황금열쇠', () => {
    const go = () => { const s = createGame(ALL, Q, 42); getPlayer(s, 'UK').position = 20; return roll(s, 1); };
    let s = go();
    expect(s.pending).toMatchObject({ type: 'QUIZ_OFFER', tile: 'china' });
    s = act(s, { type: 'TILE_QUIZ', accept: true });
    expect(s.pending).toMatchObject({ type: 'QUIZ', purpose: 'china' });
    const ok = act(s, { type: 'ANSWER_QUIZ', answer: answerOf(s) });
    expect(ok.pending).toMatchObject({ type: 'NOTICE', then: 'DRAW_KEY' });
    expect(act(ok, { type: 'ACK' }).chinaPool).toBe(0);
    const no = act(act(s, { type: 'ANSWER_QUIZ', answer: !answerOf(s) }), { type: 'ACK' });
    expect(no.chinaPool).toBe(SPECIAL_TILES.china.fee);
    const pay = act(go(), { type: 'TILE_QUIZ', accept: false });
    expect(pay.pending).toMatchObject({ type: 'NOTICE', then: 'DRAW_KEY' });
    expect(act(pay, { type: 'ACK' }).chinaPool).toBe(SPECIAL_TILES.china.fee);
  });
  it('라이베리아: 주사위 대신 문제를 맞히면 바로 탈출해 굴리고, 틀리면 한 턴 소모', () => {
    const s = createGame(ALL, Q, 42);
    getPlayer(s, 'UK').skipTurns = 2;
    const q = act(s, { type: 'LIBERIA_QUIZ' });
    expect(q.pending).toMatchObject({ type: 'QUIZ', purpose: 'liberia' });
    const ok = act(q, { type: 'ANSWER_QUIZ', answer: answerOf(q) });
    expect(getPlayer(ok, 'UK').skipTurns).toBe(0);
    expect(ok.pending).toBeNull();
    expect(ok.currentIdx).toBe(0); // 아직 영국 차례 → 주사위
    const no = act(act(q, { type: 'ANSWER_QUIZ', answer: !answerOf(q) }), { type: 'ACK' });
    expect(getPlayer(no, 'UK').skipTurns).toBe(1);
    expect(no.currentIdx).toBe(1);
  });
  it('미국-에스파냐 전쟁 카드는 아시아·오세아니아, 영국-프랑스 협상 카드는 어느 대륙이든', () => {
    const s = newGame();
    getPlayer(s, 'UK').heldCards = ['gk15', 'gk16'];
    expect(reduce(s, { type: 'USE_KEY', cardId: 'gk15', targetColonyId: 'egypt' })).toBe(s);
    expect(act(s, { type: 'USE_KEY', cardId: 'gk15', targetColonyId: 'philippines' }).colonies.philippines.owner).toBe('UK');
    expect(act(s, { type: 'USE_KEY', cardId: 'gk16', targetColonyId: 'india' }).colonies.india.owner).toBe('UK');
  });
  it('전쟁으로 잃을 때 이유가 보이고, 시간 초과면 돈이 있으면 방어한다', () => {
    let s = newGame();
    own(s, 'india', 'FRANCE', 3);
    getPlayer(s, 'UK').heldCards = [keyId('WAR')];
    getPlayer(s, 'FRANCE').heldCards = [keyId('DEFENSE')];
    s = act(s, { type: 'USE_KEY', cardId: keyId('WAR'), targetColonyId: 'india' });
    expect(timeoutAction(s)).toEqual({ type: 'RESPOND_DEFENSE', defend: true });
    getPlayer(s, 'FRANCE').money = 10;
    expect(timeoutAction(s)).toEqual({ type: 'RESPOND_DEFENSE', defend: false });
    const lost = act(s, { type: 'RESPOND_DEFENSE', defend: false });
    expect(lost.colonies.india.owner).toBe('UK');
    expect((lost.pending as { lines: string[] }).lines[0]).toContain('방어 비용');
  });
});
