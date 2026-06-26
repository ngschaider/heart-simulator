import React, { useEffect, useRef } from 'react';

interface SliceViewProps {
  sliceCanvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export const SliceView: React.FC<SliceViewProps> = ({ sliceCanvasRef }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const zoom = useRef(1);
  const pan = useRef({ x: 0, y: 0 });
  const drag = useRef({ active: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });

  // Map a mouse event to canvas pixel coordinates
  const toCanvas = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current!;
    const rect = cvs.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * cvs.width,
      y: ((e.clientY - rect.top) / rect.height) * cvs.height,
    };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x, y } = toCanvas(e);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const newZoom = Math.min(Math.max(zoom.current * factor, 0.5), 20);
    pan.current = {
      x: x - (x - pan.current.x) * (newZoom / zoom.current),
      y: y - (y - pan.current.y) * (newZoom / zoom.current),
    };
    zoom.current = newZoom;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = toCanvas(e);
    drag.current = { active: true, startX: x, startY: y, startPanX: pan.current.x, startPanY: pan.current.y };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drag.current.active) return;
    const { x, y } = toCanvas(e);
    pan.current = {
      x: drag.current.startPanX + (x - drag.current.startX),
      y: drag.current.startPanY + (y - drag.current.startY),
    };
  };

  const handleMouseUp = () => { drag.current.active = false; };

  const handleDoubleClick = () => {
    zoom.current = 1;
    pan.current = { x: 0, y: 0 };
  };

  useEffect(() => {
    let animId: number;
    const draw = () => {
      animId = requestAnimationFrame(draw);
      const src = sliceCanvasRef.current;
      const dst = canvasRef.current;
      if (!src || !dst) return;
      const ctx = dst.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, dst.width, dst.height);
      ctx.save();
      ctx.translate(pan.current.x, pan.current.y);
      ctx.scale(zoom.current, zoom.current);
      ctx.drawImage(src, 0, 0, dst.width, dst.height);
      ctx.restore();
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
        width={512}
        height={512}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          cursor: drag.current.active ? 'grabbing' : 'grab',
        }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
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
