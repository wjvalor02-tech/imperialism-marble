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
  RESISTANCE: '저항 운동', OPEN_DOOR: '문호 개방', BERLIN: '베를린 회의',
};
export const keyTitle = (id: string) => KEY_TITLES[keyById(id).effect];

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
  return c.stage + RULES.provokeHomeBonus + (allied ? RULES.provokeAllyBonus : 0);
}
/** 독일이 지금(대금을 낼 차례에) 도발할 수 있는지 */
export function canProvoke(s: GameState): boolean {
  const pd = s.pending;
  const p = currentPlayer(s);
  if (pd?.type !== 'PAY_TOLL' || p.id !== 'GERMANY' || p.receivership || pd.allied || !skillReady(s, p.id) || !provokePhase(s)) return false;
  const c = s.colonies[pd.colonyId]; // 파쇼다는 대상이 아님
  if (!c || c.stage > RULES.provokeMaxStage) return false;
  const rivals = s.players.filter((x) => x.id !== p.id && !x.bankrupt).length;
  return rivals < 2 || p.lastProvoked !== pd.owner;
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
  const debtPenalty = Math.floor(p.loan / RULES.debtScorePer);
  return {
    id: p.id, cash: p.money, investment, loan: p.loan,
    total: p.bankrupt ? 0 : p.money + investment - p.loan,
    colonies: cols.length, stages, fashoda, history, debtPenalty,
    // 남은 빚 100만원마다 −1점 (국제은행 관리·대출)
    score: p.bankrupt ? 0 : cols.length * v.perColony + stages * v.perStage + (fashoda ? v.fashoda : 0) + history - debtPenalty,
    bankrupt: p.bankrupt,
  };
}

/** 순위: 식민지 점수 → 현금 − 대출 → 총자산. 파산국은 늦게 파산한 순서로 뒤에 */
export function computeRanking(s: GameState): RankRow[] {
  const alive = alivePlayers(s).map((p) => assetRow(s, p));
  alive.sort((a, b) => b.score - a.score || (b.cash - b.loan) - (a.cash - a.loan) || b.total - a.total);
  const dead = [...s.bankruptOrder].reverse().map((id) => assetRow(s, getPlayer(s, id)));
  return [...alive, ...dead];
}
