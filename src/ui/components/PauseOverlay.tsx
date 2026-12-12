import { useGame } from '../../store/gameStore';

/** 싱글모드 일시정지 화면: 타이머·AI·결정 제한시간이 모두 멈춘다. 게임은 늘 자동 저장된다 */
export default function PauseOverlay() {
  const setTimerRunning = useGame((s) => s.setTimerRunning);
  const suspend = useGame((s) => s.suspend);
  return (
    <div className="pause-overlay" role="dialog" aria-modal="true" aria-label="일시정지">
      <div className="pause-card">
        <h2>⏸ 일시정지</h2>
        <p>시간과 AI가 멈췄습니다. 게임은 이 기기에 자동으로 저장되어 있습니다.</p>
        <div className="btn-row">
          <button className="btn primary huge" onClick={() => setTimerRunning(true)} autoFocus>▶ 계속하기</button>
          <button className="btn big" onClick={suspend}>💾 저장하고 나가기</button>
        </div>
        <p className="muted">나중에 이 기기에서 다시 열면 [이어하기]로 계속할 수 있습니다.</p>
      </div>
    </div>
  );
}
