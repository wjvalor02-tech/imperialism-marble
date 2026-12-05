// 국가 스킬 균형 확인: 스킬 끔/켬의 1위 비율·스킬 사용 횟수 비교. 실행: npx tsx scripts/simulate-skills.ts
// 4개국 모두 게임 AI, 순서 추첨, 순위는 게임과 같은 computeRanking.
import { RULES } from '../src/data/gameData';
import { chooseAiAction } from '../src/engine/ai';
import { reduce } from '../src/engine/reducer';
import { actorOf, computeRanking } from '../src/engine/selectors';
import { createGame } from '../src/engine/setup';
import type { PlayerId } from '../src/engine/types';

declare const process: { env: Record<string, string | undefined> };
const GAMES = Number(process.env.GAMES ?? 3000);
const ALL: PlayerId[] = ['UK', 'FRANCE', 'GERMANY', 'USA'];
// 수치 실험용: TWEAK='{"skillGermanyDiscount":0.2}' 처럼 RULES 값을 바꿔 본다
Object.assign(RULES, JSON.parse(process.env.TWEAK ?? '{}'));

console.log(`1위 비율 표준오차 약 ±${(Math.sqrt(0.1875 / GAMES) * 100).toFixed(1)}%p (${GAMES}판) ${process.env.TWEAK ?? ''}`);
for (const turns of (process.env.TURNS ?? '72,120').split(',').map(Number)) {
  for (const nationSkills of (process.env.ONLY_ON ? [true] : [false, true])) {
    const win: Record<string, number> = {}, used: Record<string, number> = {}, score: Record<string, number> = {};
    const duel = { 도발: 0, 타협: 0, 성공: 0, 실패: 0, 전환차례: 0, 매입제안: 0, 매입성립: 0 };
    for (let g = 0; g < GAMES; g++) {
      let seed = g * 7919 + 13;
      const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      let s = createGame(ALL, { randomOrder: true, nationSkills }, g + 1);
      let guard = 0;
      while (s.phase === 'PLAYING' && s.turn <= turns) {
        const n = reduce(s, chooseAiAction(s, actorOf(s), r));
        if (n === s || guard++ > 40000) throw new Error(`stuck: ${s.pending?.type}`);
        if (n.pending?.type === 'PROVOKE_PROMPT' && s.pending?.type !== 'PROVOKE_PROMPT') duel.도발++;
        if (s.pending?.type === 'PROVOKE_PROMPT' && n.pending?.type === 'NOTICE') duel[n.pending.icon === '🤝' ? '타협' : n.pending.icon === '⚔' ? '성공' : '실패']++;
        if (n.provokeOn && !s.provokeOn) duel.전환차례 += s.turn;
        s = n;
      }
      duel.매입제안 += s.log.filter((l) => l.text.startsWith('📜 매입 협정 제안')).length;
      duel.매입성립 += s.log.filter((l) => l.text.startsWith('🤝 매입 협정:')).length;
      const rank = computeRanking(s);
      win[rank[0].id] = (win[rank[0].id] ?? 0) + 1;
      for (const x of rank) score[x.id] = (score[x.id] ?? 0) + x.score;
      for (const p of s.players) used[p.id] = (used[p.id] ?? 0) + (p.skillUsed ?? 0);
    }
    const row = (f: (id: PlayerId) => string) => ALL.map(f).join('·');
    console.log(`${turns}차례 스킬 ${nationSkills ? '켬' : '끔'} | 1위% 영·프·독·미 ${row((i) => ((win[i] ?? 0) / GAMES * 100).toFixed(1))} | 평균 점수 ${row((i) => (score[i] / GAMES).toFixed(1))} | 판당 사용 ${row((i) => (used[i] / GAMES).toFixed(1))} | 판당 ${Object.entries(duel).map(([k, v]) => `${k} ${(v / GAMES).toFixed(2)}`).join(' ')}`);
  }
}
