import React from 'react';
import { HudSnapshot } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onTitle: () => void;
}

function formatSeconds(sec: number): string {
  const whole = Math.max(0, Math.floor(sec));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  hud,
  onResume,
  onRestart,
  onNextLevel,
  onTitle,
}) => {
  if (hud.phase === 'title' || hud.phase === 'playing') {
    return null;
  }

  const isPaused = hud.phase === 'paused';
  const isVictory = hud.phase === 'victory';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 12, 20, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-modal-title"
    >
      <div className="w-full max-w-sm rounded-xl bg-[#182235] border-2 border-[#C99A4E]/60 p-6 sm:p-7 shadow-[0_24px_60px_rgba(0,0,0,0.65)] text-center">
        <div className="text-xs font-semibold tracking-widest text-[#DFBC77] mb-1">
          第 {hud.levelIndex + 1} 關 · {hud.levelName}
        </div>

        <h2
          id="status-modal-title"
          className="text-2xl sm:text-3xl font-black text-[#F6F0E4] tracking-wide mb-5"
        >
          {isPaused ? '已暫停' : isVictory ? (hud.isFinalLevel ? '全數通關' : '關卡通過') : '遊戲結束'}
        </h2>

        {/* Key metrics row */}
        {!isPaused && (
          <div className="grid grid-cols-3 gap-2 mb-6 py-3 px-2 rounded-lg bg-[#111827] border border-[#2C3952]">
            <div>
              <div className="text-[11px] text-[#9AA4B6]">分數</div>
              <div className="font-mono text-lg font-bold text-[#F6F0E4] tabular-nums">
                {hud.score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#9AA4B6]">最高紀錄</div>
              <div className="font-mono text-lg font-bold text-[#F2BE68] tabular-nums">
                {hud.bestScore.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#9AA4B6]">{isVictory ? '用時' : '最高連擊'}</div>
              <div className="font-mono text-lg font-bold text-[#71BCAD] tabular-nums">
                {isVictory ? formatSeconds(hud.elapsedSeconds) : `×${hud.maxCombo}`}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {isPaused && (
            <>
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 rounded-lg bg-[#D95745] hover:bg-[#E56654] text-[#FFF9F2] font-bold tracking-wider cursor-pointer game-btn-transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2BE68]"
              >
                繼續遊戲
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="w-full py-2.5 rounded-lg bg-[#24314A] hover:bg-[#2F3F5E] text-[#F1ECE2] font-semibold cursor-pointer game-btn-transition"
              >
                重新開始
              </button>
              <button
                type="button"
                onClick={onTitle}
                className="w-full py-2 rounded-lg text-sm text-[#B7B0A2] hover:text-[#F6F0E4] cursor-pointer game-btn-transition"
              >
                返回標題
              </button>
            </>
          )}

          {isVictory && (
            <>
              {!hud.isFinalLevel ? (
                <button
                  type="button"
                  data-start="true"
                  onClick={onNextLevel}
                  className="w-full py-3 rounded-lg bg-[#469A8A] hover:bg-[#52AD9C] text-[#FFF9F2] font-bold tracking-wider cursor-pointer game-btn-transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2BE68]"
                >
                  下一關
                </button>
              ) : (
                <button
                  type="button"
                  data-start="true"
                  onClick={onRestart}
                  className="w-full py-3 rounded-lg bg-[#469A8A] hover:bg-[#52AD9C] text-[#FFF9F2] font-bold tracking-wider cursor-pointer game-btn-transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2BE68]"
                >
                  從頭挑戰
                </button>
              )}
              <button
                type="button"
                onClick={onTitle}
                className="w-full py-2 rounded-lg text-sm text-[#B7B0A2] hover:text-[#F6F0E4] cursor-pointer game-btn-transition"
              >
                返回標題
              </button>
            </>
          )}

          {!isPaused && !isVictory && (
            <>
              <button
                type="button"
                data-start="true"
                onClick={onRestart}
                className="w-full py-3 rounded-lg bg-[#D95745] hover:bg-[#E56654] text-[#FFF9F2] font-bold tracking-wider cursor-pointer game-btn-transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2BE68]"
              >
                再玩一次
              </button>
              <button
                type="button"
                onClick={onTitle}
                className="w-full py-2 rounded-lg text-sm text-[#B7B0A2] hover:text-[#F6F0E4] cursor-pointer game-btn-transition"
              >
                返回標題
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
