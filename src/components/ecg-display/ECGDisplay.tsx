/**
 * ECG Display Component
 * Slice 12: Canvas 2D waveform rendering with measurement button.
 *
 * Renders a static ECG trace captured on demand. The trace is synthesised
 * from a cardiac dipole model that depolarises and repolarises in sync with
 * the simulation's SA-node firing rate, then projected onto the selected lead
 * vector using the existing ECG computation pipeline.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSimulatorStore } from '../../store';
import { projectDipoleToLead } from '../../ecg/ecg-computation';
import type { Lead } from '../../types';
import { STRINGS } from '../../constants/strings';
import { LEAD_MODES } from '../../constants/simulation';

// ── Synthetic ECG dipole generator ──────────────────────────────────────────
// Produces a physiologically plausible PQRST waveform dipole over time.
// In a full implementation this would come from the voxel grid (read-back);
// for the MVP we model the cardiac dipole analytically from the heart rate.

/** Duration of one cardiac cycle segment (ms) */
const P_WAVE_DUR = 80;
const PR_INTERVAL = 160;
const QRS_DUR = 100;
const T_WAVE_DUR = 160;
const T_WAVE_OFFSET = 200; // offset from QRS onset

interface DipoleSample {
  time: number; // seconds
  value: number; // ECG signal (uncalibrated mV)
}

/**
 * Generate one PQRST cardiac dipole cycle.
 * Returns an array of {time, value} samples at 1ms resolution.
 */
function generateCardiacCycle(heartRate: number, lead: Lead): DipoleSample[] {
  const cycleDur = (60 / heartRate) * 1000; // ms
  const samples: DipoleSample[] = [];
  const dt = 1; // 1ms sample interval

  for (let t = 0; t < cycleDur; t += dt) {
    const time = t / 1000; // convert to seconds
    let signal = 0;

    // P wave — atrial depolarisation (small, smooth, ~1mm on ECG)
    const pCenter = P_WAVE_DUR / 2;
    const pWidth = P_WAVE_DUR / 2;
    if (t < P_WAVE_DUR) {
      signal += 0.15 * Math.exp(-((t - pCenter) ** 2) / (2 * (pWidth / 2.5) ** 2));
    }

    // PR segment — isoelectric
    // (nothing to add)

    // QRS complex — ventricular depolarisation (sharp, large deflection)
    const qrsStart = PR_INTERVAL;
    const qrsEnd = qrsStart + QRS_DUR;
    if (t >= qrsStart && t <= qrsEnd) {
      const qrsT = t - qrsStart;
      // Q (small negative)
      if (qrsT < 20) {
        signal -= 0.1 * Math.exp(-((qrsT - 10) ** 2) / (2 * 5 ** 2));
      }
      // R (tall positive — dominant deflection)
      if (qrsT >= 20 && qrsT <= 70) {
        signal += 1.0 * Math.exp(-((qrsT - 45) ** 2) / (2 * 15 ** 2));
      }
      // S (negative after R)
      if (qrsT > 60) {
        signal -= 0.3 * Math.exp(-((qrsT - 80) ** 2) / (2 * 10 ** 2));
      }
    }

    // ST segment — isoelectric (baseline)

    // T wave — ventricular repolarisation (broader, lower amplitude)
    const tCenter = T_WAVE_OFFSET + QRS_DUR / 2;
    const tWidth = T_WAVE_DUR / 2;
    if (t >= T_WAVE_OFFSET) {
      signal += 0.3 * Math.exp(-((t - tCenter) ** 2) / (2 * (tWidth / 2.5) ** 2));
    }

    // Project the scalar dipole magnitude through the selected lead vector
    // We use a synthetic 3D dipole: the dominant electrical axis is roughly
    // along lead II (inferior-left), so we weight accordingly.
    const dipoleSignal = signal * projectDipoleToLead(getDominantAxis(lead), lead);

    samples.push({ time, value: dipoleSignal });
  }

  return samples;
}

/**
 * Get the dominant electrical axis for a given lead.
 * The heart's mean electrical axis points roughly toward lead II
 * (inferior and leftward); we return a unit vector in that direction,
 * composed per-lead so that Lead II gives the largest signal.
 */
function getDominantAxis(_lead: Lead): [number, number, number] {
  // Mean cardiac axis: ~60° in the frontal plane (pointing inferior-left)
  // This aligns closely with Lead II orientation
  const angle = Math.PI / 3; // 60 degrees
  return [Math.cos(angle), Math.sin(angle), 0];
}

// ── Canvas 2D Renderer ────────────────────────────────────────────────────────

/** Total mm of grid in a given dimension */
function totalMmGrid(totalMm: number): number {
  return Math.ceil(totalMm);
}

interface ECGCanvasProps {
  data: number[];
  duration: number;
  gain: number;
  paperSpeed: number;
  height?: number;
}

const ECGCanvas: React.FC<ECGCanvasProps> = ({ data, duration, gain, paperSpeed, height = 200 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const zoom = useRef(1);
  const pan = useRef({ x: 0, y: 0 });
  const drag = useRef({ active: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });
  const needsDrawRef = useRef(true);

  const toCSS = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x, y } = toCSS(e);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const newZoom = Math.min(Math.max(zoom.current * factor, 0.5), 20);
    pan.current = {
      x: x - (x - pan.current.x) * (newZoom / zoom.current),
      y: y - (y - pan.current.y) * (newZoom / zoom.current),
    };
    zoom.current = newZoom;
    needsDrawRef.current = true;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = toCSS(e);
    drag.current = { active: true, startX: x, startY: y, startPanX: pan.current.x, startPanY: pan.current.y };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!drag.current.active) return;
    const { x, y } = toCSS(e);
    pan.current = {
      x: drag.current.startPanX + (x - drag.current.startX),
      y: drag.current.startPanY + (y - drag.current.startY),
    };
    needsDrawRef.current = true;
  };

  const handleMouseUp = () => { drag.current.active = false; };

  const handleDoubleClick = () => {
    zoom.current = 1;
    pan.current = { x: 0, y: 0 };
    needsDrawRef.current = true;
  };

  useEffect(() => {
    zoom.current = 1;
    pan.current = { x: 0, y: 0 };
    needsDrawRef.current = true;

    let animId: number;

    const loop = () => {
      animId = requestAnimationFrame(loop);
      if (!needsDrawRef.current) return;
      needsDrawRef.current = false;

      const canvas = canvasRef.current;
      if (!canvas || data.length === 0) return;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);

      const w = rect.width;
      const h = rect.height;

      // ECG paper conventions
      const mmPerSec = paperSpeed;
      const mmPerMv = gain;
      const gridMajorMm = 5;
      const totalMmWide = duration * mmPerSec;
      const totalMmTall = (4 / 3) * totalMmWide;
      const pxPerMmX = w / totalMmWide;
      const pxPerMmY = h / totalMmTall;
      const pxPerMm = Math.min(pxPerMmX, pxPerMmY);

      const ox = (w - totalMmWide * pxPerMm) / 2;
      const oy = h / 2;

      ctx.save();
      ctx.translate(pan.current.x, pan.current.y);
      ctx.scale(zoom.current, zoom.current);

      // ── Background ──
      ctx.fillStyle = '#fffef0';
      ctx.fillRect(0, 0, w, h);

      // ── Minor grid (1mm) ──
      ctx.strokeStyle = '#ffd0d0';
      ctx.lineWidth = 0.5;
      for (let mm = 0; mm <= totalMmGrid(totalMmWide); mm++) {
        const x = ox + mm * pxPerMm;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let mm = -totalMmGrid(totalMmTall) / 2; mm <= totalMmGrid(totalMmTall) / 2; mm++) {
        const y = oy + mm * pxPerMm;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // ── Major grid (5mm) ──
      ctx.strokeStyle = '#ffb0b0';
      ctx.lineWidth = 1;
      for (let mm = 0; mm <= totalMmGrid(totalMmWide); mm += gridMajorMm) {
        const x = ox + mm * pxPerMm;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let mm = -totalMmGrid(totalMmTall) / 2; mm <= totalMmGrid(totalMmTall) / 2; mm += gridMajorMm) {
        const y = oy + mm * pxPerMm;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // ── Baseline ──
      ctx.strokeStyle = '#ccaaaa';
      ctx.lineWidth = 0.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, oy);
      ctx.lineTo(w, oy);
      ctx.stroke();
      ctx.setLineDash([]);

      // ── ECG trace ──
      ctx.strokeStyle = '#006400';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();

      const samplesPerSec = data.length / duration;
      let first = true;
      for (let i = 0; i < data.length; i++) {
        const t = i / samplesPerSec;
        const x = ox + (t * mmPerSec) * pxPerMm;
        const y = oy - (data[i] / mmPerMv) * pxPerMm * 10;
        if (first) { ctx.moveTo(x, y); first = false; } else { ctx.lineTo(x, y); }
      }
      ctx.stroke();

      // ── Time axis labels (every second) ──
      ctx.fillStyle = '#666';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      for (let s = 0; s <= duration; s++) {
        const x = ox + (s * mmPerSec) * pxPerMm;
        ctx.fillText(`${s}s`, x, h - 4);
        ctx.strokeStyle = '#999';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, oy - 3);
        ctx.lineTo(x, oy + 3);
        ctx.stroke();
      }

      ctx.restore();
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [data, duration, gain, paperSpeed]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: `${height}px`, display: 'block', cursor: 'grab' }}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onDoubleClick={handleDoubleClick}
    />
  );
};

// ── Main Component ────────────────────────────────────────────────────────────

interface LeadTrace {
  lead: Lead;
  data: number[];
}

export const ECGDisplay: React.FC = () => {
  const leadMode = useSimulatorStore((s) => s.ecgConfig.leadMode);
  const captureDuration = useSimulatorStore((s) => s.ecgConfig.captureDuration);
  const amplitudeGain = useSimulatorStore((s) => s.ecgConfig.amplitudeGain);
  const paperSpeed = useSimulatorStore((s) => s.ecgConfig.paperSpeed);
  const heartRate = useSimulatorStore((s) => s.simulationParams.heartRate);
  const measurement = useSimulatorStore((s) => s.measurement);
  const startMeasurement = useSimulatorStore((s) => s.startMeasurement);
  const finishMeasurement = useSimulatorStore((s) => s.finishMeasurement);

  const [traces, setTraces] = useState<LeadTrace[]>([]);

  const modeConfig = LEAD_MODES.find((m) => m.id === leadMode);
  const activeLeads = modeConfig?.leads ?? ['II'];
  const canvasHeight = activeLeads.length >= 7 ? 100 : activeLeads.length >= 2 ? 140 : 200;

  const handleMeasure = useCallback(() => {
    startMeasurement();

    const totalSamples = Math.floor(captureDuration * 1000);
    const allTraces = activeLeads.map((l) => {
      const cycles = generateCardiacCycle(heartRate, l);
      const data: number[] = [];
      for (let i = 0; i < totalSamples; i++) {
        data.push(cycles[i % cycles.length].value);
      }
      return { lead: l, data };
    });

    setTraces(allTraces);
    finishMeasurement(allTraces[0]?.data ?? []);
  }, [startMeasurement, finishMeasurement, heartRate, activeLeads, captureDuration]);

  const modeLabel = modeConfig?.label ?? leadMode;

  return (
    <div
      style={{
        background: '#0a0a1a',
        borderTop: '1px solid #333',
        flexShrink: 0,
      }}
    >
      <div style={{ padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
        <button
          onClick={handleMeasure}
          disabled={measurement.isCapturing}
          style={{
            padding: '8px 16px',
            cursor: measurement.isCapturing ? 'not-allowed' : 'pointer',
            background: measurement.isCapturing ? '#444' : '#2a2a4e',
            color: '#fff',
            border: '1px solid #555',
            borderRadius: '4px',
            fontSize: '0.85rem',
          }}
        >
          {measurement.isCapturing ? STRINGS.capturing : STRINGS.measureECG}
        </button>
        <span style={{ color: '#999', fontSize: '0.8rem' }}>
          {modeLabel} · {captureDuration}s · {paperSpeed} mm/s
        </span>
      </div>
      {traces.length > 0 ? (
        <div style={{ overflowY: 'auto', maxHeight: 480 }}>
          {traces.map(({ lead: l, data }) => (
            <div key={l} style={{ borderTop: '1px solid #1a1a2e' }}>
              <div style={{ padding: '2px 8px', color: '#666', fontSize: '0.7rem', fontFamily: 'monospace' }}>
                Lead {l}
              </div>
              <ECGCanvas
                data={data}
                duration={captureDuration}
                gain={amplitudeGain}
                paperSpeed={paperSpeed}
                height={canvasHeight}
              />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ padding: '20px 16px', color: '#555', textAlign: 'center', fontSize: '0.85rem' }}>
          Press &ldquo;{STRINGS.measureECG}&rdquo; to capture an ECG trace
        </div>
      )}
    </div>
  );
};
