import React from 'react';
import { HudSnapshot, POWERUP_META } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  onTogglePause,
  onToggleMute,
  onRestart,
}) => {
  const showLaunchHint = hud.phase === 'playing' && hud.ballReadyToLaunch;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Top perimeter row: left score cluster, center stage info, right lives & utility icons */}
      <div className="flex items-start justify-between gap-4 w-full">
        {/* Top-left: Score & Best */}
        <div className="flex items-baseline gap-4 sm:gap-5 hud-text-shadow">
          <div>
            <div className="text-[10px] font-semibold tracking-widest text-[#B7B0A2]">分數</div>
            <div
              className="font-mono text-2xl sm:text-3xl font-bold leading-none text-[#F6F0E4] tabular-nums"
              data-testid="hud-score"
            >
              {hud.score.toLocaleString()}
            </div>
          </div>
          <div className="hidden sm:block">
            <div className="text-[10px] font-semibold tracking-widest text-[#948D80]">最高</div>
            <div className="font-mono text-base font-bold leading-none text-[#DFBC77] tabular-nums">
              {hud.bestScore.toLocaleString()}
            </div>
          </div>
          {hud.combo >= 2 && (
            <div className="ml-1">
              <div className="text-[10px] font-semibold tracking-widest text-[#E8A838]">連擊</div>
              <div className="font-mono text-lg sm:text-xl font-bold leading-none text-[#F2BE68] tabular-nums">
                ×{hud.combo}
              </div>
            </div>
          )}
        </div>

        {/* Top-center: Stage name & remaining brick counter */}
        <div className="hidden md:flex flex-col items-center hud-text-shadow">
          <div className="text-sm font-bold text-[#F1ECE2] tracking-wide whitespace-nowrap">
            第 {hud.levelIndex + 1} 關 · {hud.levelName}
          </div>
          <div className="text-[11px] font-mono text-[#B7B0A2] tabular-nums">
            剩餘磚塊 {hud.bricksRemaining} / {hud.bricksTotal}
          </div>
        </div>

        {/* Top-right: Lives sockets + compact square utility icon buttons */}
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-1.5" aria-label={`剩餘生命 ${hud.lives}`}>
            {Array.from({ length: Math.max(3, hud.lives) }).map((_, i) => {
              const filled = i < hud.lives;
              return (
                <svg
                  key={i}
                  viewBox="0 0 24 24"
                  className="w-5 h-5 sm:w-5.5 sm:h-5.5 drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]"
                  aria-hidden="true"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="8.5"
                    fill={filled ? '#ECE4D3' : 'rgba(20, 28, 44, 0.7)'}
                    stroke={filled ? '#4E473D' : '#58647A'}
                    strokeWidth="2"
                  />
                  {filled && <circle cx="9.5" cy="9.2" r="2.6" fill="#FFFFFF" opacity="0.9" />}
                </svg>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              aria-label={hud.muted ? '開啟音效' : '靜音'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="w-9 h-9 rounded-md bg-[#182235]/92 border border-[#C99A4E]/40 hover:border-[#F2BE68] text-[#EFE9DC] flex items-center justify-center cursor-pointer game-btn-transition"
            >
              {hud.muted ? (
                <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label="重新開始"
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              className="w-9 h-9 rounded-md bg-[#182235]/92 border border-[#C99A4E]/40 hover:border-[#F2BE68] text-[#EFE9DC] flex items-center justify-center cursor-pointer game-btn-transition"
            >
              <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={hud.phase === 'paused' ? '繼續遊戲' : '暫停遊戲'}
              onClick={(e) => {
                e.currentTarget.blur();
                onTogglePause();
              }}
              className="w-9 h-9 rounded-md bg-[#182235]/92 border border-[#C99A4E]/40 hover:border-[#F2BE68] text-[#EFE9DC] flex items-center justify-center cursor-pointer game-btn-transition"
            >
              {hud.phase === 'paused' ? (
                <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" className="w-4.5 h-4.5" fill="currentColor">
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom strip: active power-ups & launch cue */}
      <div className="flex items-end justify-between w-full">
        <div className="flex items-center gap-2 min-h-[24px]">
          {hud.effects.map((eff) => {
            const meta = POWERUP_META[eff.type];
            const pct = Math.max(0, Math.min(100, (eff.remaining / eff.duration) * 100));
            return (
              <div
                key={eff.type}
                className="flex items-center gap-2 px-2.5 py-1 rounded bg-[#141D2E]/92 border border-[#C99A4E]/35"
              >
                <span className="text-xs font-bold whitespace-nowrap" style={{ color: meta.color }}>
                  {meta.short}
                </span>
                <div className="w-12 h-1.5 rounded-full bg-[#243047] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: meta.color }}
                  />
                </div>
                <span className="font-mono text-[11px] text-[#E6DFD1] tabular-nums w-6 text-right">
                  {eff.remaining.toFixed(0)}s
                </span>
              </div>
            );
          })}
        </div>

        {showLaunchHint && (
          <div className="text-xs font-medium text-[#F2BE68] tracking-wide hud-text-shadow whitespace-nowrap">
            按空白鍵或點擊發射
          </div>
        )}
      </div>
    </div>
  );
};
