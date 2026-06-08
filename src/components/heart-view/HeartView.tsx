/**
 * 3D Heart View Component
 *
 * Slice 2: Hosts the WebGL canvas with the GPU foundation test pattern.
 * Slice 6 will set up Three.js/R3F canvas.
 * Slice 7 will add excitation coloring.
 * Slice 8 will add slicing plane rendering.
 */
import React, { useEffect, useRef, useState } from 'react';
import { SimulationEngine } from '../../simulation/engine';

export const HeartView: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<SimulationEngine | null>(null);
  const [status, setStatus] = useState<'initializing' | 'running' | 'error'>('initializing');
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Size the canvas to match its display size
    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
    };
    resizeCanvas();

    try {
      const engine = new SimulationEngine({
        canvas,
        resolution: 128,
        onFrame: (f) => setFrame(f),
      });

      engineRef.current = engine;
      engine.start();
      setStatus('running');
    } catch (err) {
      console.error('Failed to initialize simulation engine:', err);
      setStatus('error');
    }

    const handleResize = () => resizeCanvas();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <div
      style={{
        flex: 1,
        background: '#0a0a1a',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
        }}
      />
      {/* Status overlay */}
      <div
        style={{
          position: 'absolute',
          top: 8,
          left: 8,
          fontSize: '0.75rem',
          color: '#666',
          fontFamily: 'monospace',
        }}
      >
        {status === 'running' && `GPU Test Pattern — Frame ${frame}`}
        {status === 'initializing' && 'Initializing WebGL 2.0...'}
        {status === 'error' && 'WebGL 2.0 Error — Check console'}
      </div>
    </div>
  );
};
