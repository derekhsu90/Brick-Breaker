import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { BrickBreakerEngine } from './game/engine';
import { LEVELS } from './game/levels';
import { HudSnapshot, STARTING_LIVES, MAX_LIVES } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  score: 0,
  bestScore: 0,
  lives: STARTING_LIVES,
  maxLives: MAX_LIVES,
  combo: 0,
  maxCombo: 0,
  levelIndex: 0,
  levelCount: LEVELS.length,
  levelName: LEVELS[0].name,
  bricksRemaining: 0,
  bricksTotal: 0,
  bricksBroken: 0,
  elapsedSeconds: 0,
  ballReadyToLaunch: true,
  muted: false,
  highestUnlockedLevel: 0,
  effects: [],
  isFinalLevel: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<BrickBreakerEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new BrickBreakerEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    // Honor ?autostart=1 for automated checks and direct entry links
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startGame(0);
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0F1521]">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        aria-label="曜磚打磚塊遊戲畫面"
        className="block w-full h-full touch-none outline-none"
      />

      {hud.phase === 'title' && (
        <TitleOverlay
          selectedLevel={hud.levelIndex}
          highestUnlockedLevel={hud.highestUnlockedLevel}
          bestScore={hud.bestScore}
          onSelectLevel={(idx) => engineRef.current?.selectLevel(idx)}
          onStart={() => engineRef.current?.startGame(hud.levelIndex)}
        />
      )}

      {hud.phase !== 'title' && (
        <GameHud
          hud={hud}
          onTogglePause={() => engineRef.current?.togglePause()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onRestart={() => engineRef.current?.restartCurrentLevel()}
        />
      )}

      <StatusModal
        hud={hud}
        onResume={() => engineRef.current?.togglePause()}
        onRestart={() => engineRef.current?.restartCurrentLevel()}
        onNextLevel={() => engineRef.current?.startNextLevel()}
        onTitle={() => engineRef.current?.returnToTitle()}
      />
    </main>
  );
}
