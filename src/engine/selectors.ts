import { BOARD, COLONIES, GOLDEN_KEYS, NATIONS, SPECIAL_TILES, RULES, earnsHistoryBonus, GERMANY_PROVOKE, NATION_SKILLS } from '../data/gameData';
import type { Account, GameState, PlayerId, PlayerState, RankRow } from './types';

export const won = (n: number) => `${n.toLocaleString('ko-KR')}만원`;

/** '프랑스이(가)' → '프랑스가', '영국은(는)' → '영국은' 처럼 앞 글자 받침에 맞춰 조사를 고른다 */
export function josa(text: string): string {
  return text.replace(/([가-힣])(이\(가\)|은\(는\)|을\(를\)|과\(와\)|\(으\)로)/g, (_, ch: string, p: string) => {
    const jong = (ch.charCodeAt(0) - 0xac00) % 28;
    const has = jong !== 0;
    const pick =
      p === '(으)로' ? (has && jong !== 8 ? '으로' : '로')
        : p === '이(가)' ? (has ? '이' : '가')
          : p === '은(는)' ? (has ? '은' : '는')
            : p === '을(를)' ? (has ? '을' : '를')
              : has ? '과' : '와';
    return ch + pick;
  });
}
export const nationName = (id: PlayerId) => NATIONS[id].name;
export const accountName = (a: Account) =>
  a === 'BANK' ? '국제은행' : a === 'CHINA_POOL' ? '중국 공동 식민통치기구' : NATIONS[a].name;

export const keyById = (id: string) => {
  const k = GOLDEN_KEYS.find((g) => g.id === id);
  if (!k) throw new Error(`unknown key ${id}`);
  return k;
};

export const KEY_TITLES: Record<string, string> = {
  WAR: '전쟁', SABOTAGE: '중요시설 파괴', EXPLOIT: '착취 강화',
  TOLL_EXEMPT: '무역대금 면제', DEFENSE: '방어', ALLIANCE: '동맹', LOAN: '대출',
  RESISTANCE: '저항 운동', OPEN_DOOR: '문호 개방', BERLIN: '빈 땅 확보',
};
export const keyTitle = (id: string) => keyById(id).title ?? KEY_TITLES[keyById(id).effect];

export function getPlayer(s: GameState, id: PlayerId): PlayerState {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new Error(`no player ${id}`);
  return p;
}
export const hasPlayer = (s: GameState, id: PlayerId) => s.players.some((p) => p.id === id);
export const currentPlayer = (s: GameState) => s.players[s.currentIdx];

/** 지금 결정을 내려야 하는 나라 (방어·동맹 응답, 부채 처리는 차례가 아닌 나라일 수 있음) */
export function actorOf(s: GameState): PlayerId {
  const pd = s.pending;
  if (pd?.type === 'DEFENSE_PROMPT' || pd?.type === 'PROVOKE_PROMPT') return pd.defender;
  if (pd?.type === 'BUYOUT_RESPONSE') return pd.owner;
  if (pd?.type === 'ALLIANCE_PROMPT') return pd.to;
  if (pd?.type === 'DEBT') return pd.debtor;
  return currentPlayer(s).id;
}
export const alivePlayers = (s: GameState) => s.players.filter((p) => !p.bankrupt);

export function tileName(index: number): string {
  const t = BOARD[index];
  if (t.kind === 'start') return '출발';
  if (t.kind === 'colony') return COLONIES[t.colonyId].name;
  return SPECIAL_TILES[t.kind].name;
}

/** 국가 스킬을 지금 쓸 수 있는지 (한 바퀴를 돈 뒤 + 쿨타임이 끝났을 때) */
export function skillReady(s: GameState, id: PlayerId): boolean {
  const p = getPlayer(s, id);
  return !!s.settings.nationSkills && !p.bankrupt && p.lap >= RULES.skillFromLap && !p.skillCd;
}
/** 세계 정책이 '도발' 단계인지: 빈 땅이 RULES.skillGermanyEmptyMax곳 이하 (빈 땅이 다시 늘면 할인으로 돌아감) */
export const provokePhase = (s: GameState) => Object.values(s.colonies).filter((c) => !c.owner).length <= RULES.skillGermanyEmptyMax;
/** 지금 적용되는 국가 스킬 설명 */
export const skillInfo = (s: GameState, id: PlayerId) => (id === 'GERMANY' && provokePhase(s) ? GERMANY_PROVOKE : NATION_SKILLS[id]);
/** 도발 대결에서 상대 눈에 더하는 수: 지키는 쪽 기본 + 개발 단계 + (독일이 아닌 나라와 동맹 중이면 동맹 보너스) */
export function provokeDefense(s: GameState, colonyId: string): number {
  const c = s.colonies[colonyId];
  const allied = s.players.some((x) => x.id !== c.owner && x.id !== 'GERMANY' && !x.bankrupt && isAllied(s, c.owner!, x.id));
  return Math.floor(c.stage / RULES.provokeStageDiv) + RULES.provokeHomeBonus + (allied ? RULES.provokeAllyBonus : 0);
}
/**
 * 독일이 지금(대금을 낼 차례에) 도발할 수 없는 이유. 쓸 수 있으면 null,
 * 스킬이 아직 준비되지 않았거나 도발 단계가 아니면 '' (버튼 자체를 보이지 않음)
 */
export function provokeBlock(s: GameState): string | null {
  const pd = s.pending;
  const p = currentPlayer(s);
  if (pd?.type !== 'PAY_TOLL' || p.id !== 'GERMANY' || !skillReady(s, p.id) || !provokePhase(s)) return '';
  const c = s.colonies[pd.colonyId];
  if (!c) return '파쇼다는 도발할 수 없습니다';
  if (p.receivership) return '국제은행 관리 중에는 도발할 수 없습니다';
  if (pd.allied) return '동맹국의 식민지는 도발할 수 없습니다';
  if (c.stage > RULES.provokeMaxStage) return `개발 ${RULES.provokeMaxStage}단계까지인 식민지만 도발할 수 있습니다 (이곳은 ${c.stage}단계)`;
  return null;
}
export const canProvoke = (s: GameState) => provokeBlock(s) === null;
/** 저항 운동 카드의 대상: 점수 1위 제국(내가 아님)의 가장 많이 개발된 식민지. 쓸 수 없으면 이유 */
export function resistanceTarget(s: GameState, me: PlayerId): { leader: PlayerId; colonyId: string | null; block: string | null } {
  const leader = computeRanking(s)[0].id;
  if (leader === me) return { leader, colonyId: null, block: '지금 점수 1위가 우리 나라라 쓸 수 없습니다' };
  const colonyId = Object.keys(s.colonies).filter((c) => s.colonies[c].owner === leader && s.colonies[c].stage > 0)
    .sort((a, b) => s.colonies[b].stage - s.colonies[a].stage || COLONIES[b].stages[s.colonies[b].stage].toll - COLONIES[a].stages[s.colonies[a].stage].toll)[0] ?? null;
  return { leader, colonyId, block: colonyId ? null : '1위 제국에 아직 개발한 식민지가 없습니다' };
}
/** 확보 카드(베를린 회의 등)로 고를 수 있는 대륙 */
export const keyRegions = (cardId: string) => keyById(cardId).regions ?? ['africa'];
/** 대결에서 독일이 이기는지: 독일 눈 ≥ 상대 눈 + 더하는 수 */
export const provokeWins = (g: number, d: number, plus: number) => g >= d + plus;

/** 매입 협정에서 제안할 수 있는 값들: 투자액 × buyoutOffers (올림, 최소 10만원) */
export const buyoutOffers = (s: GameState, colonyId: string) => RULES.buyoutOffers.map((r) => Math.max(10, Math.ceil(s.colonies[colonyId].invested * r)));
/** 식민지의 80% 이상에 주인이 생겼는지 (매입 협정이 열리는 때) */
export const buyoutOpen = (s: GameState) => {
  const all = Object.values(s.colonies);
  return all.filter((c) => c.owner).length >= Math.ceil(all.length * RULES.buyoutOwnedRatio);
};
/** 매입 협정을 맺은 뒤 두 나라 점수 변화를 계산할 때 쓰는, 그 식민지가 주는 점수 (식민지 1 + 단계 + 역사 보너스) */
export function colonyPoints(s: GameState, id: PlayerId, colonyId: string): number {
  const c = s.colonies[colonyId];
  const v = RULES.victoryScore;
  const hb = RULES.historyBonus;
  const bonus = s.settings.historyBonus && earnsHistoryBonus(id, colonyId) ? (id === 'UK' || id === 'FRANCE' ? hb.own : hb.block) : 0;
  return v.perColony + c.stage * v.perStage + bonus;
}
/**
 * 지금 대금을 내는 식민지에 매입 협정을 제안할 수 없는 이유. 가능하면 null, 아직 열리지 않았거나 대상이 아니면 ''.
 * 조건: 식민지의 80% 이상에 주인이 있음, 내 제안 횟수가 남음, 담보 아님, 국제은행 관리 아님, 대금 + 가장 낮은 제안값을 낼 돈
 */
export function buyoutBlock(s: GameState): string | null {
  const pd = s.pending;
  const p = currentPlayer(s);
  if (pd?.type !== 'PAY_TOLL' || !buyoutOpen(s)) return '';
  const c = s.colonies[pd.colonyId];
  if (!c || !c.owner) return '';
  const left = RULES.buyoutTries - (p.buyoutTries ?? 0);
  if (left <= 0) return `매입 협정 제안을 ${RULES.buyoutTries}번 모두 썼습니다`;
  if (c.mortgage) return '담보 중인 식민지는 매입할 수 없습니다';
  if (p.receivership) return '국제은행 관리 중에는 매입할 수 없습니다';
  if (p.money < pd.amount + buyoutOffers(s, pd.colonyId)[0]) return '대금과 제안할 돈이 모자랍니다';
  return null;
}
/** 스킬을 쓴 확보·개발 비용 (독일: 확보, 프랑스: 개발). 올림 */
export const skillBuyPrice = (price: number) => Math.ceil(price * (1 - RULES.skillGermanyDiscount));
export const skillDevelopCost = (cost: number) => Math.ceil(cost * (1 - RULES.skillFranceDiscount));
export const skillRefund = (toll: number) => Math.floor(toll * RULES.skillUsaRefund);

/** 지역 독점에 필요한 식민지 수: 그 대륙 식민지의 과반 (아프리카 9곳 → 5, 아시아·오세아니아 5곳 → 3) */
export const monopolyNeed = (region: string) => Math.floor(Object.values(COLONIES).filter((c) => c.region === region).length / 2) + 1;
/** 한 대륙 식민지의 과반을 가졌는지 (지역 독점 — 대륙마다 한 나라만 가능) */
export function hasMonopoly(s: GameState, owner: PlayerId, region: string): boolean {
  return Object.keys(s.colonies).filter((c) => s.colonies[c].owner === owner && COLONIES[c].region === region).length >= monopolyNeed(region);
}
export function monopolyRegions(s: GameState, owner: PlayerId): string[] {
  return ['africa', 'asia', 'oceania'].filter((r) => hasMonopoly(s, owner, r));
}
/** 지금 이 식민지에 서면 내는 무역대금 (지역 독점이면 1.5배, 올림) */
export const colonyToll = (s: GameState, colonyId: string) => {
  const c = s.colonies[colonyId];
  const base = COLONIES[colonyId].stages[c.stage].toll;
  return c.owner && hasMonopoly(s, c.owner, COLONIES[colonyId].region) ? Math.ceil(base * RULES.monopolyMultiplier) : base;
};

export function investmentFor(colonyId: string, stage: number): number {
  return COLONIES[colonyId].stages.slice(0, stage + 1).reduce((sum, st) => sum + st.cost, 0);
}

export function ownedColonies(s: GameState, id: PlayerId): string[] {
  return Object.keys(s.colonies).filter((c) => s.colonies[c].owner === id);
}

export function isAllied(s: GameState, x: PlayerId, y: PlayerId): boolean {
  return s.alliances.some((a) => (a.a === x && a.b === y) || (a.a === y && a.b === x));
}

export function allianceOf(s: GameState, id: PlayerId) {
  return s.alliances.find((a) => a.a === id || a.b === id);
}

/** 총자산(현금 + 식민지 투자액 − 대출)과 식민지 점수(승리 기준) */
export function assetRow(s: GameState, p: PlayerState): RankRow {
  const cols = ownedColonies(s, p.id);
  const fashoda = s.fashoda.owner === p.id;
  let investment = cols.reduce((sum, c) => sum + s.colonies[c].invested, 0);
  if (fashoda) investment += SPECIAL_TILES.fashoda.price;
  const stages = cols.reduce((sum, c) => sum + s.colonies[c].stage, 0);
  const v = RULES.victoryScore;
  const hb = RULES.historyBonus;
  const history = s.settings.historyBonus ? cols.filter((c) => earnsHistoryBonus(p.id, c)).length * (p.id === 'UK' || p.id === 'FRANCE' ? hb.own : hb.block) : 0;
  // 조정 19: 처음 자금은 빼고 늘어난 돈만 점수 (줄어도 0점)
  // 조정 21: 남은 빚(대출 + 담보 갚을 돈)은 50만원마다 −1점, 조금이라도 있으면 −1점 (올림)
  const mortgage = cols.reduce((sum, c) => sum + (s.colonies[c].mortgage ?? 0), 0);
  const cashPoints = s.settings.cashScore
    ? Math.floor(Math.max(0, p.money - s.settings.startingMoney) / RULES.cashPerPoint) - Math.ceil((p.loan + mortgage) / RULES.cashPerPoint) : 0;
  return {
    id: p.id, cash: p.money, investment, loan: p.loan,
    total: p.bankrupt ? 0 : p.money + investment - p.loan,
    colonies: cols.length, stages, fashoda, history, cashPoints,
    // 남은 빚 100만원마다 −1점 (국제은행 관리·대출)
    score: p.bankrupt ? 0 : cols.length * v.perColony + stages * v.perStage + (fashoda ? v.fashoda : 0) + history + cashPoints,
    bankrupt: p.bankrupt,
  };
}

/**
 * 독립 운동 위험 (조정 16·20): 출발을 지날 때 주사위(1~6)가 chance 이하이면
 * 대상 식민지 중 가장 덜 개발된 곳이 주인 없는 땅이 된다.
 * 조정 20: 이번 바퀴(lap)에 새로 확보하거나 개발한 식민지는 대상에서 빠진다.
 */
export function revoltRisk(s: GameState, p: PlayerState, lap = p.lap): { chance: number; target: string | null } {
  if (!s.settings.colonyRevolt || p.bankrupt) return { chance: 0, target: null };
  const owned = Object.keys(s.colonies).filter((c) => s.colonies[c].owner === p.id);
  const byCount = owned.length >= RULES.revoltFrom ? owned.length - RULES.revoltFrom + 1 : 0; // 조정 22: 식민지 수만
  const target = owned.filter((c) => s.colonies[c].lastDevelopedLap !== lap)
    .sort((a, b) => s.colonies[a].stage - s.colonies[b].stage || s.colonies[a].invested - s.colonies[b].invested)[0] ?? null;
  return { chance: target ? Math.min(6, byCount) : 0, target };
}

/** 2위와의 점수 차 (1위가 아니면 0 이하) */
export function leadOverRest(s: GameState, p: PlayerState): number {
  const others = s.players.filter((x) => x.id !== p.id && !x.bankrupt).map((x) => assetRow(s, x).score);
  return others.length ? assetRow(s, p).score - Math.max(...others) : 0;
}

/** 조정 22: 독립 운동 게이지가 차면 단계가 내려갈 식민지 = 가장 많이 개발된 곳 (같으면 무역대금이 큰 곳) */
export function topDeveloped(s: GameState, id: PlayerId): string | null {
  return Object.keys(s.colonies).filter((c) => s.colonies[c].owner === id && s.colonies[c].stage > 0)
    .sort((a, b) => s.colonies[b].stage - s.colonies[a].stage || COLONIES[b].stages[s.colonies[b].stage].toll - COLONIES[a].stages[s.colonies[a].stage].toll)[0] ?? null;
}

/** 순위: 식민지 점수 → 현금 − 대출 → 총자산. 파산국은 늦게 파산한 순서로 뒤에 */
export function computeRanking(s: GameState): RankRow[] {
  const alive = alivePlayers(s).map((p) => assetRow(s, p));
  alive.sort((a, b) => b.score - a.score || (b.cash - b.loan) - (a.cash - a.loan) || b.total - a.total);
  const dead = [...s.bankruptOrder].reverse().map((id) => assetRow(s, getPlayer(s, id)));
  return [...alive, ...dead];
}
