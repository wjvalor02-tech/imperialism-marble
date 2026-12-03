import { useState } from 'react';
import { GUIDE } from '../../data/guide';
import Flag from '../components/Flag';

/** 나라를 고르기 전에 보는 게임 룰 안내 (한 장씩 넘기기, 건너뛰기 가능) */
export default function GuideScreen({ onDone, onBack, doneLabel }: { onDone: () => void; onBack?: () => void; doneLabel: string }) {
  const [i, setI] = useState(0);
  const page = GUIDE[i];
  const last = i === GUIDE.length - 1;
  return (
    <main className="setup title-bg">
      <div className="setup-card guide">
        <div className="guide-top">
          {onBack ? <button className="btn small" onClick={onBack}>← 처음으로</button> : <span />}
          <span className="guide-count">게임 방법 {i + 1} / {GUIDE.length}</span>
          {last ? <span /> : <button className="btn small" onClick={onDone}>건너뛰기</button>}
        </div>
        <h1>{page.title}</h1>
        <p className="lead">{page.lead}</p>
        <ul className="guide-list">
          {page.items.map((x) => (
            <li key={x.title}>
              <span className="guide-icon" aria-hidden>{x.nation ? <Flag id={x.nation} size={34} /> : x.icon}</span>
              <span><b>{x.title}</b><span>{x.text}</span></span>
            </li>
          ))}
        </ul>
        <div className="btn-row">
          <button className="btn big" disabled={i === 0} onClick={() => setI(i - 1)}>이전</button>
          <button className="btn primary big" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? doneLabel : '다음'}</button>
        </div>
      </div>
    </main>
  );
}
