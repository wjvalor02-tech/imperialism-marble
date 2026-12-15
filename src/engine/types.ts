import type { PlayerNation } from '../data/gameData';

export type PlayerId = PlayerNation;
/** 금전 이동의 주체: 플레이어, 국제은행, 중국 공동 식민통치기구 */
export type Account = PlayerId | 'BANK' | 'CHINA_POOL';

export interface Settings {
  startingMoney: number;
  passStartToll: number;
  timeLimitMinutes: number; // 0이면 타이머 끔
  sellRatio: number; // 식민지 매각가 = 투자액 × sellRatio
  quizEnabled: boolean;
  loanRepayment: number; // 출발 통과 때마다 상환액
  diceCount: number; // 주사위 개수 (1 또는 2)
  developOnPassStart: boolean; // 출발을 지날 때 내 식민지를 1단계 개발할 수 있음
  startDevelopLimit: number; // 출발 통과 개발에서 고를 수 있는 식민지 수 (0 = 제한 없음)
  colonyIncome: number; // 출발을 지날 때 보유 식민지 1곳마다 받는 돈
  randomOrder: boolean; // 게임 시작 때 차례 순서를 추첨
  doubleRollAgain: boolean; // 주사위 2개가 더블이면 한 번 더
  diceChoice: boolean; // 주사위 2개: 합계 또는 한 개만큼 이동할지 고름
  lapSummary: boolean; // 출발을 지날 때 한 바퀴 결산 창
  historyBonus: boolean; // 역사 보너스 점수 사용
  tileQuiz?: boolean; // 조정 18: 에티오피아·라이베리아에서 문제 풀기 선택 (없으면 예전 규칙)
  colonyRevolt?: boolean; // 독립 운동 (조정 16, 없으면 예전 규칙)
  colonyUpkeep?: boolean; // 식민지 통치 비용 (조정 16, 없으면 예전 규칙)
  cashScore?: boolean; // 승리 점수에 자금 점수(현금 − 빚)를 더함 (조정 15, 없으면 예전 규칙)
  nationSkills: boolean; // 국가 스킬 사용
  decisionTimeSec: number; // 결정 제한시간(초), 0 = 끔
  moveChoices: number; // 나라마다 '주사위 하나만큼 이동'을 쓸 수 있는 횟수 (이동 선택권)
  noBankruptcy: boolean; // 파산 대신 국제은행 관리(채무국)로 계속 참여
  catchUpBonus: number; // 출발 통과 시 점수 꼴찌 나라 추가 지원금 (0 = 없음)
}

export interface PlayerState {
  id: PlayerId;
  money: number;
  position: number;
  lap: number; // 출발을 지난 횟수
  skipTurns: number; // 라이베리아 남은 턴
  loan: number; // 남은 대출 원금
  heldCards: string[];
  bankrupt: boolean;
  tollReceived: number; // 받은 무역대금 총액 (성찰 활동용)
  tollPaid: number;
  receivership?: boolean; // 국제은행 관리 중(채무국): 빚을 다 갚을 때까지 새 식민지 확보 불가
  moveChoicesLeft?: number; // 남은 이동 선택권
  skillCd?: number; // 국가 스킬을 다시 쓰기까지 남은 자기 차례 수 (0 = 준비됨)
  buyoutTries?: number; // 매입 협정을 제안한 횟수
  lastProvoked?: PlayerId; // 독일: 마지막으로 도발한 나라 (연달아 도발 금지)
  skillUsed?: number; // 국가 스킬을 쓴 횟수 (첫 사용 때 성찰 문구)
  // 한 바퀴 결산용: 이번 바퀴 시작 때 돈, 이번 바퀴에 받은/낸 무역대금, 마지막 출발 통과 내역
  lapStart?: number;
  lapTollIn?: number;
  lapTollOut?: number;
  lapReport?: { colonies: number; income: number; toll: number; repay: number; bonus: number; mortgagePaid: number; upkeep?: number; revolt?: string; revoltMortgaged?: boolean; gauge?: number; stageDrop?: { colony: string; from: string; to: string } };
  revoltGauge?: number; // 조정 22: 점수 차 독립 운동 게이지 (0 ~ RULES.revoltGaugeMax)
}

export interface ColonyState {
  owner: PlayerId | null;
  stage: number; // stages 배열의 인덱스 (0 = 확보만 한 상태)
  invested: number; // 확보 가격 + 진행한 식민화 비용 합계
  lastDevelopedLap: number; // 마지막으로 확보/개발한 소유국의 바퀴 수
  earned: number; // 이 식민지에서 거둔 무역대금 누계
  everOwned: PlayerId[];
  mortgage?: number; // 담보로 갚아야 할 남은 돈 (0/없음 = 담보 아님). 담보 중에는 무역대금·식민지 수입이 갚기에 쓰이고 개발 불가
}

export interface Alliance {
  a: PlayerId; // 제안국 (기간 기준)
  b: PlayerId;
  endLap: number; // a의 lap이 이 값에 도달하면 종료
}

export interface Charge {
  to: Account;
  amount: number;
  reason: string;
  loanRepay?: boolean;
  colonyId?: string; // 무역대금이면 식민지 id 또는 'fashoda'
}

/** 결정이 끝난 뒤 이어서 할 일 */
export type Continuation = 'END_TURN' | 'RESOLVE_TILE' | 'SIAM_JUMP' | 'RESUME' | 'START_DEV' | 'DRAW_KEY' | 'LAP_SUMMARY' | 'SKILL_NOTE';

export type NoticeTone = 'info' | 'good' | 'bad' | 'history' | 'reflect';

export type Pending =
  | { type: 'BUY'; colonyId: string }
  | { type: 'DEVELOP'; colonyId: string }
  | { type: 'START_DEVELOP'; colonyIds: string[]; then: Continuation } // 출발 통과: 개발할 식민지 고르기
  | { type: 'PAY_TOLL'; colonyId: string; owner: PlayerId; amount: number; baseAmount: number; allied: boolean; then?: Continuation } // then: 낸 뒤 할 일 (기본 차례 끝)
  | { type: 'FASHODA_OFFER' }
  | {
      type: 'NOTICE';
      tone: NoticeTone;
      icon?: string;
      title: string;
      lines: string[];
      note?: string; // 역사 메모·성찰 메모
      minMs?: number; // 최소 표시 시간 (역사 카드)
      charges?: Charge[]; // 확인 시 납부
      then: Continuation;
      kind?: 'lap' | 'tile'; // 한 바퀴 결산
      duel?: { a: PlayerId; d: PlayerId; ga: number; dd: number; plus: number; win: boolean }; // 도발 주사위 대결 연출
    }
  | { type: 'KEY_DRAWN'; cardId: string; kept: boolean; result?: string } // result: 바로 쓰인 카드의 결과 한 줄
  | { type: 'KEY_CHOICE'; cardIds: [string, string] }
  | { type: 'QUIZ'; quizId: string; purpose?: 'ethiopia' | 'liberia' | 'china' } // purpose 없으면 황금열쇠 퀴즈
  | { type: 'QUIZ_OFFER'; tile: 'ethiopia' | 'china' } // 조정 21: 중국 칸도 // 조정 18: 문제를 풀지, 벌금을 낼지
  | { type: 'DEFENSE_PROMPT'; attacker: PlayerId; defender: PlayerId; colonyId: string }
  | { type: 'BUYOUT_CHOOSE'; colonyId: string; owner: PlayerId; then: Continuation } // 매입 협정: 값을 고르는 중 (무역대금은 이미 냄)
  | { type: 'BUYOUT_RESPONSE'; buyer: PlayerId; owner: PlayerId; colonyId: string; price: number; then: Continuation } // 주인이 수락/거절
  | { type: 'PROVOKE_PROMPT'; attacker: PlayerId; defender: PlayerId; colonyId: string; toll: number } // 독일의 도발에 상대가 타협/거부
  | { type: 'ALLIANCE_PROMPT'; from: PlayerId; to: PlayerId }
  | { type: 'DEBT'; debtor: PlayerId; charges: Charge[]; then: Continuation }
  | { type: 'MOVE_CHOICE'; options: number[]; skillOptions?: number[] }; // skillOptions: 영국 제해권으로 갈 수 있는 칸 수
  // ↑ 주사위 고르기: 이동할 칸 수 후보

export type Phase = 'SETUP' | 'PLAYING' | 'GAME_OVER' | 'REFLECTION';

export type LogKind = 'money' | 'event' | 'key' | 'host' | 'turn';

export interface LogEntry {
  id: number;
  turn: number;
  kind: LogKind;
  text: string;
  player?: PlayerId;
  from?: Account;
  to?: Account;
  amount?: number;
  tile?: number; // 이 기록이 일어난 칸 (스킬 연출 위치)
  secret?: boolean; // 황금열쇠 내용이 드러나는 기록 → 공개 화면(최근 사건)에서는 숨김
}

export interface RankRow {
  id: PlayerId;
  cash: number;
  investment: number;
  loan: number;
  total: number; // 총자산 = 현금 + 투자액 − 대출
  colonies: number; // 식민지 수 (파쇼다 제외)
  stages: number; // 식민화 단계 합
  fashoda: boolean;
  history: number; // 역사 보너스 점수
  cashPoints: number; // 자금 점수 = 처음보다 늘어난 현금 ÷ cashPerPoint − 빚 ÷ cashPerPoint (조정 19)
  score: number; // 식민지 점수 (승리 기준)
  bankrupt: boolean;
}

export interface GameState {
  version: 1;
  phase: Phase;
  settings: Settings;
  players: PlayerState[]; // 차례 순서
  currentIdx: number;
  turn: number;
  colonies: Record<string, ColonyState>;
  fashoda: { owner: PlayerId | null; occupied: boolean };
  deck: string[]; // 뽑을 더미 (끝에서 뽑음)
  discard: string[];
  chinaPool: number;
  alliances: Alliance[];
  pending: Pending | null;
  lastRoll: number[];
  move: { seq: number; player: PlayerId | null; from: number; path: number[]; kind: 'dice' | 'jump' | 'walk'; passes?: number }; // walk: 주사위 고르기 뒤 걷기만
  rollSeq?: number; // 이동 없이 주사위만 굴린 횟수 (굴림 연출용)
  rngSeed: number;
  log: LogEntry[];
  logSeq: number;
  timeUp: boolean;
  bankruptOrder: PlayerId[];
  bonusRoll?: boolean; // 이번 굴림이 더블 → 차례를 마치면 같은 나라가 한 번 더
  provokeOn?: boolean; // 세계 정책이 '도발'로 전환됐다고 이미 알렸는지
  extraTurn?: boolean; // 지금 차례가 더블로 얻은 추가 굴림인지 (화면 안내용)
  ranking?: RankRow[];
  winner?: PlayerId;
  endReason?: 'LAST_STANDING' | 'TIME_UP';
}

export type Action =
  | { type: 'ROLL_DICE' }
  // skill: 국가 스킬을 함께 씀 (확보=독일, 개발=프랑스, 지불=미국, 이동=영국)
  | { type: 'BUY_COLONY'; skill?: boolean }
  | { type: 'DEVELOP_COLONY'; skill?: boolean }
  | { type: 'DEVELOP_MANY'; colonyIds: string[]; skill?: boolean } // 출발 통과 시 일괄 개발 (빈 배열 = 개발 안 함)
  | { type: 'SKIP' }
  | { type: 'ACK' }
  | { type: 'PAY_TOLL'; useExempt: boolean; skill?: boolean }
  | { type: 'FASHODA'; accept: boolean }
  | { type: 'ANSWER_QUIZ'; answer: boolean }
  | { type: 'CHOOSE_KEY'; cardId: string }
  | { type: 'USE_KEY'; cardId: string; targetColonyId?: string; targetPlayer?: PlayerId }
  | { type: 'RESPOND_DEFENSE'; defend: boolean }
  | { type: 'PROVOKE' } // 무역대금을 내는 대신 도발 (독일)
  | { type: 'TOLL_AND_PROPOSE' } // 무역대금을 내고 그 식민지의 매입 협정을 제안하러 감
  | { type: 'BUYOUT_OFFER'; price: number } // 제안할 값 (BUYOUT_CHOOSE에서)
  | { type: 'BUYOUT_CANCEL' } // 제안하지 않음 (시도 횟수를 쓰지 않음)
  | { type: 'RESPOND_BUYOUT'; accept: boolean }
  | { type: 'RESPOND_PROVOKE'; concede: boolean }
  | { type: 'RESPOND_ALLIANCE'; accept: boolean }
  | { type: 'SELL_FOR_DEBT'; colonyId: string }
  | { type: 'PAY_DEBT' }
  | { type: 'DECLARE_BANKRUPTCY' }
  | { type: 'RECEIVERSHIP' } // 파산 대신 국제은행 관리: 모자란 돈을 빌려 내고 계속 참여
  | { type: 'MORTGAGE'; colonyId: string }
  | { type: 'REDEEM'; colonyId: string }
  | { type: 'MOVE_CHOOSE'; steps: number; skill?: boolean }
  | { type: 'LIBERIA_WAIT' }
  | { type: 'LIBERIA_QUIZ' } // 조정 18: 주사위 대신 문제로 탈출 시도
  | { type: 'TILE_QUIZ'; accept: boolean } // 조정 18: 에티오피아에서 문제 풀기(true) / 벌금(false)
  | { type: 'TIME_UP'; now?: boolean } // now: 교사가 지금 바로 끝냄 (진행 중인 차례도 멈춤)
  | { type: 'GO_REFLECTION' }
  | { type: 'HOST_ADJUST_MONEY'; player: PlayerId; delta: number; reason: string }
  | { type: 'HOST_SET_OWNER'; colonyId: string; owner: PlayerId | null; reason: string }
  | { type: 'HOST_SET_STAGE'; colonyId: string; stage: number; reason: string }
  | { type: 'HOST_SETTINGS'; settings: Partial<Settings> };
