import React, { useEffect, useRef } from 'react';

interface SliceViewProps {
  sliceCanvasRef: React.RefObject<HTMLCanvasElement | null>;
}

/**
 * 2D Slice View — mirrors the 128×128 GPU slice cross-section canvas produced
 * by the SlicingPlane component in HeartView. Reads from the shared canvas ref
 * on every animation frame and draws it scaled to fill this panel.
 */
export const SliceView: React.FC<SliceViewProps> = ({ sliceCanvasRef }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let animId: number;
    const draw = () => {
      animId = requestAnimationFrame(draw);
      const src = sliceCanvasRef.current;
      const dst = canvasRef.current;
      if (!src || !dst) return;
      const ctx = dst.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(src, 0, 0, dst.width, dst.height);
    };
    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, [sliceCanvasRef]);

  return (
    <div
      style={{
        flex: 1,
        background: '#0a0a1a',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvasRef}
        width={128}
        height={128}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          imageRendering: 'pixelated',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 8,
          left: 8,
          fontSize: '0.7rem',
          color: '#555',
          fontFamily: 'monospace',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
      >
        2D Slice View
      </div>
    </div>
  );
};
