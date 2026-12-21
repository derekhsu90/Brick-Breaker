import React from 'react';
import { LEVELS } from '../game/levels';

interface TitleOverlayProps {
  selectedLevel: number;
  highestUnlockedLevel: number;
  bestScore: number;
  onSelectLevel: (idx: number) => void;
  onStart: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  selectedLevel,
  highestUnlockedLevel,
  bestScore,
  onSelectLevel,
  onStart,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col items-center justify-end pb-8 sm:pb-12 px-4 pointer-events-none"
      style={{
        background:
          'linear-gradient(180deg, rgba(10,15,24,0.12) 0%, rgba(10,15,24,0.34) 48%, rgba(10,15,24,0.88) 84%, rgba(10,15,24,0.96) 100%)',
      }}
    >
      <div className="flex flex-col items-center max-w-lg w-full pointer-events-auto">
        {/* Bespoke inline SVG enameled emblem lockup */}
        <svg
          viewBox="0 0 360 112"
          className="w-64 sm:w-80 h-auto mb-3 drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)]"
          role="img"
          aria-label="曜磚"
        >
          <defs>
            <linearGradient id="brassStroke" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F0CF89" />
              <stop offset="50%" stopColor="#C49647" />
              <stop offset="100%" stopColor="#8B6323" />
            </linearGradient>
          </defs>
          {/* Decorative miniature ceramic brick triad */}
          <rect x="116" y="8" width="38" height="12" rx="3" fill="#D95745" stroke="#5C1A11" strokeWidth="1.5" />
          <rect x="120" y="10" width="30" height="3" rx="1.5" fill="#EC7E6D" />
          <rect x="161" y="8" width="38" height="12" rx="3" fill="#DF9B35" stroke="#664008" strokeWidth="1.5" />
          <rect x="165" y="10" width="30" height="3" rx="1.5" fill="#F2BE68" />
          <rect x="206" y="8" width="38" height="12" rx="3" fill="#469A8A" stroke="#19443C" strokeWidth="1.5" />
          <rect x="210" y="10" width="30" height="3" rx="1.5" fill="#71BCAD" />

          {/* Main wordmark */}
          <text
            x="180"
            y="84"
            textAnchor="middle"
            fill="#F6F0E4"
            stroke="#0F1521"
            strokeWidth="8"
            paintOrder="stroke fill"
            style={{
              fontFamily: '"Noto Sans TC", sans-serif',
              fontSize: '64px',
              fontWeight: 900,
              letterSpacing: '0.18em',
            }}
          >
            曜磚
          </text>
          {/* Brass underline rule */}
          <line x1="88" y1="100" x2="272" y2="100" stroke="url(#brassStroke)" strokeWidth="2.5" strokeLinecap="round" />
        </svg>

        <div className="mb-3 text-xs sm:text-sm text-[#D9CBB0] tracking-wide tabular-nums hud-text-shadow flex items-center gap-2">
          <span>
            第 {selectedLevel + 1} 關 · {LEVELS[selectedLevel]?.name}
          </span>
          {bestScore > 0 && (
            <>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span>
                最高 <strong className="font-mono font-bold text-[#F2BE68] ml-0.5">{bestScore.toLocaleString()}</strong>
              </span>
            </>
          )}
        </div>

        {/* Stage selector segmented row */}
        <div
          className="flex items-center gap-1.5 mb-5 p-1 rounded-lg bg-[#161F31]/95 border border-[#C99A4E]/35"
          role="group"
          aria-label="選擇關卡"
        >
          {LEVELS.map((lvl, idx) => {
            const locked = idx > highestUnlockedLevel;
            const active = idx === selectedLevel;
            return (
              <button
                key={lvl.id}
                type="button"
                disabled={locked}
                onClick={() => onSelectLevel(idx)}
                aria-label={`關卡 ${lvl.id} ${lvl.name}${locked ? '（尚未解鎖）' : ''}`}
                aria-pressed={active}
                className={`px-3 py-1.5 rounded-md text-xs font-bold whitespace-nowrap shrink-0 game-btn-transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8A838] ${
                  active
                    ? 'bg-[#D95745] text-[#FFF9F2] shadow-sm'
                    : locked
                      ? 'text-[#6A768C] cursor-not-allowed'
                      : 'text-[#C8C0B0] hover:bg-[#24314A] hover:text-[#F6F0E4] cursor-pointer'
                }`}
              >
                {lvl.id}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-start="true"
          onClick={onStart}
          className="min-w-[200px] px-10 py-3.5 rounded-lg bg-[#D95745] hover:bg-[#E56654] text-[#FFF9F2] text-lg font-bold tracking-wider border border-[#F2A699]/60 shadow-[0_6px_0_#8C291C,0_12px_28px_rgba(0,0,0,0.5)] cursor-pointer game-btn-transition focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F2BE68]"
        >
          開始遊戲
        </button>

        {/* Single flat borderless control hint line */}
        <p className="mt-6 text-xs text-[#AEB8C9] tracking-wide whitespace-nowrap hud-text-shadow">
          ← → / 滑鼠 移動 <span aria-hidden="true" className="mx-1.5 opacity-50">·</span> 空白鍵 發射 <span aria-hidden="true" className="mx-1.5 opacity-50">·</span> P 暫停 <span aria-hidden="true" className="mx-1.5 opacity-50">·</span> M 靜音
        </p>
      </div>
    </div>
  );
};
