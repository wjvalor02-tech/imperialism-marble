import { useState } from 'react';
import { QUIZZES } from '../../data/quiz';

export default function QuizView({ quizId, purpose, onAnswer }: { quizId: string; purpose?: 'ethiopia' | 'liberia' | 'china'; onAnswer: (a: boolean) => void }) {
  const q = QUIZZES.find((x) => x.id === quizId)!;
  const [picked, setPicked] = useState<boolean | null>(null);
  const correct = picked !== null && picked === q.answer;
  return (
    <>
      <h2 className="m-title">{purpose === 'ethiopia' ? '에티오피아 문제' : purpose === 'china' ? '중국의 반식민지화 문제' : purpose === 'liberia' ? '라이베리아 탈출 문제' : '황금열쇠 퀴즈'} · {q.topic}</h2>
      <p className="m-line quiz-q">{q.q}</p>
      {picked === null ? (
        <div className="btn-row">
          <button className="btn ox o" onClick={() => setPicked(true)}>O</button>
          <button className="btn ox x" onClick={() => setPicked(false)}>X</button>
        </div>
      ) : (
        <>
          <p className={`quiz-result ${correct ? 'ok' : 'no'}`}>{correct ? (purpose === 'ethiopia' ? '⭕ 정답! 커피교역 값을 내지 않습니다.' : purpose === 'china' ? '⭕ 정답! 납부금을 내지 않고 황금열쇠를 뽑습니다.' : purpose === 'liberia' ? '⭕ 정답! 라이베리아를 벗어나 바로 주사위를 굴립니다.' : '⭕ 정답! 황금열쇠 2장 중 1장을 고르세요.') : `❌ 아쉬워요. 정답은 ${q.answer ? 'O' : 'X'}`}</p>
          <p className="m-note">{q.explain}</p>
          <div className="btn-row">
            <button className="btn primary big" onClick={() => onAnswer(picked)} autoFocus>{purpose ? '확인' : correct ? '카드 고르기' : '황금열쇠 뽑기'}</button>
          </div>
        </>
      )}
    </>
  );
}
