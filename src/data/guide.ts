// 게임 룰 안내 페이지의 글. 숫자는 모두 gameData.ts에서 가져온다 (기본 설정 기준).
import { COLONIES, NATION_SKILLS, NATIONS, RULES, SPECIAL_TILES, type PlayerNation } from './gameData';

export interface GuideItem { icon: string; title: string; text: string; nation?: PlayerNation }
export interface GuidePage { title: string; lead: string; items: GuideItem[] }

const stages = COLONIES.egypt.stages; // 단계별 비용·대금은 모든 식민지가 같다 (마지막 특화 시설만 다름)
const v = RULES.victoryScore;
const t = SPECIAL_TILES;

export const GUIDE: GuidePage[] = [
  {
    title: '무엇을 하는 게임인가요?',
    lead: '19세기 말 제국주의 열강이 되어 식민지를 차지하고 개발합니다. 끝난 뒤에는 그 땅에 살던 사람들의 입장에서 돌아봅니다.',
    items: [
      { icon: '🏆', title: '목표', text: `시간이 끝났을 때 식민지 점수가 가장 높은 나라가 이깁니다. (기본 ${RULES.timeLimitMinutes}분)` },
      { icon: '🔢', title: '점수', text: `식민지 1곳 ${v.perColony}점 + 식민화 1단계마다 ${v.perStage}점 + 파쇼다 ${v.fashoda}점 + 역사 보너스 + 자금 점수(처음 자금보다 늘어난 돈 ${RULES.cashPerPoint}만원마다 1점, 남은 빚·담보 갚을 돈은 50만원마다(조금이라도 있으면) 1점 빼기). 처음에는 모두 0점입니다.` },
      { icon: '💰', title: '시작 자금', text: `${RULES.startingMoney}만원으로 시작합니다.` },
    ],
  },
  {
    title: '내 차례에는',
    lead: `결정마다 ${RULES.decisionTimeSec}초의 제한시간이 있습니다. 지나면 자동으로 진행됩니다.`,
    items: [
      { icon: '🎲', title: '주사위', text: `주사위 ${RULES.diceCount}개의 합만큼 이동합니다. 두 눈이 같으면(더블) 한 번 더 굴립니다.` },
      { icon: '🧭', title: '이동 선택권', text: `1장을 쓰면 주사위 하나만큼만 갈 수 있습니다. 나라마다 ${RULES.moveChoices}장, 영국은 ${RULES.skillUkMoveChoices}장입니다.` },
      { icon: '🏁', title: '출발을 지나면', text: `식민지 1곳마다 ${RULES.colonyIncome}만원을 받고 통행료 ${RULES.passStartToll}만원을 냅니다. 내 식민지 ${RULES.startDevelopLimit}곳을 개발할 수도 있습니다.` },
    ],
  },
  {
    title: '식민지 확보와 개발',
    lead: '도착한 칸에 주인이 있는지에 따라 할 일이 달라집니다.',
    items: [
      { icon: '🚩', title: '주인 없는 땅', text: '가격을 내고 식민지로 확보할 수 있습니다.' },
      { icon: '🏗', title: '내 식민지', text: `회사 → 농장 → 광산 순서로 한 단계씩 개발합니다. 무역대금이 ${stages[0].toll}만원에서 ${stages[4].toll}만원 이상까지 오릅니다.` },
      { icon: '💸', title: '다른 나라의 식민지', text: '그 나라에 무역대금을 냅니다.' },
      { icon: '🤝', title: '식민지 매입 협정', text: `식민지의 ${RULES.buyoutOwnedRatio * 100}% 이상에 주인이 생기면, 남의 식민지에 서서 대금을 낸 뒤 값을 제안해 사 올 수 있습니다. 상대가 받아들여야 하고, 제안은 나라마다 ${RULES.buyoutTries}번까지입니다.` },
      { icon: '🗺', title: '지역 독점', text: `한 대륙 식민지의 절반을 넘게 가지면 그 대륙의 무역대금이 ${RULES.monopolyMultiplier}배가 됩니다.` },
    ],
  },
  {
    title: '특별한 칸과 황금열쇠',
    lead: '칸을 누르면 자세한 설명과 역사 이야기를 볼 수 있습니다.',
    items: [
      { icon: '☕', title: t.ethiopia.name, text: `커피교역 값 ${t.ethiopia.fee}만원을 냅니다. 대신 제국주의 문제를 풀어 맞히면 내지 않습니다.` },
      { icon: '🐘', title: t.siam.name, text: '가장 가까운 내 식민지로 이동합니다.' },
      { icon: '⛓', title: t.liberia.name, text: `${t.liberia.skipTurns}턴을 쉽니다. 더블이 나오거나 문제를 맞히면 바로 나옵니다.` },
      { icon: '🏯', title: t.china.name, text: `${t.china.fee}만원을 내고 황금열쇠를 뽑습니다.` },
      { icon: '⚔', title: t.fashoda.name, text: `영국은 ${t.fashoda.price}만원을 내고 한 번 점령할 수 있습니다. 다른 나라는 황금열쇠를 뽑습니다.` },
      { icon: '🔑', title: '황금열쇠', text: '전쟁, 동맹, 저항 운동처럼 상황을 바꾸는 카드입니다. 뽑은 나라만 내용을 볼 수 있고, 보관 카드는 주사위 전에 원할 때 씁니다. 방어카드는 전쟁 카드만 막습니다.' },
    ],
  },
  {
    title: '나라마다 다른 점',
    lead: `국가 스킬은 한 바퀴를 돈 뒤부터 쓸 수 있고, 쓰고 나면 자기 차례로 ${RULES.skillCooldown}번째에 다시 쓸 수 있습니다.`,
    items: [
      ...(Object.keys(NATION_SKILLS) as PlayerNation[]).map((id) => ({
        icon: '✨', nation: id, title: `${NATIONS[id].name} — ${NATION_SKILLS[id].name}`, text: NATION_SKILLS[id].effect,
      })),
      { icon: '📜', title: '역사 보너스', text: `영국·프랑스는 실제 자기 식민지였던 곳을 가지면 1곳마다 +${RULES.historyBonus.own}점, 독일·미국은 영국·프랑스의 실제 식민지를 차지하면 1곳마다 +${RULES.historyBonus.block}점입니다.` },
    ],
  },
  {
    title: '돈이 모자라면? 끝나면?',
    lead: '돈이 떨어져도 탈락하지 않고 끝까지 참여합니다.',
    items: [
      { icon: '🏦', title: '담보와 매각', text: `식민지를 담보로 투자액의 ${RULES.mortgageRatio * 100}%를 빌리거나, 팔아서 돈을 마련합니다. 담보는 그 식민지의 수입으로 저절로 갚아지고, 주사위 전에 [🔓 담보 풀기]로 한 번에 갚을 수도 있습니다.` },
      { icon: '🤝', title: '국제은행 관리', text: '그래도 모자라면 빌려서 냅니다. 빚을 다 갚을 때까지 새 식민지는 확보할 수 없습니다.' },
      { icon: '⚔', title: '식민지 통치 비용', text: `출발을 지날 때 식민지가 ${RULES.upkeepFree}곳을 넘으면, 넘는 1곳마다 ${RULES.upkeepPer}만원을 냅니다.` },
      { icon: '✊', title: '독립 운동', text: `① 식민지가 ${RULES.revoltFrom}곳 이상이면 출발을 지날 때 주사위를 굴려, 많을수록 잘 일어나며 가장 덜 개발된 식민지가 독립해 주인 없는 땅이 됩니다(이번 바퀴에 새로 확보·개발한 곳은 안전). ② 2위보다 ${RULES.revoltLead}점 이상 앞선 채 출발을 지날 때마다 독립 운동 게이지가 1칸 쌓이고, ${RULES.revoltGaugeMax}/${RULES.revoltGaugeMax}이 되면 가장 많이 개발된 식민지가 1단계 내려갑니다. 앞선 점수가 줄면 게이지는 0으로. 위험해지면 그 나라에게만 잠깐 알림이 뜹니다.` },
      { icon: '📈', title: '후발 제국 지원', text: `출발을 지날 때 1위와의 점수 차 1점마다 ${RULES.catchUpPerPoint}만원을 더 받습니다. (최대 ${RULES.catchUpBonus}만원)` },
      { icon: '💬', title: '게임이 끝나면', text: '성찰 활동을 합니다. 우리가 거둔 돈은 누구의 땀과 자원에서 나왔을까요?' },
    ],
  },
];
