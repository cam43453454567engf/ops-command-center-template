// Inline SVG radar/spider chart. One vertex per dimension, value 0-10.
// No external chart library. Used on the Coaching tab to visualise
// per-call scores across the 15 dimensions in one glance.
//
// The shape encodes Pat's mental model: a balanced closer should
// trace a circle; a lopsided shape calls out which area needs work.

'use client';

interface Vertex {
  label: string;
  score: number; // 0-10
}

export default function RadarChart({
  vertices,
  size = 220,
  rings = 4,
  color = '#34d399',
  fillOpacity = 0.25,
}: {
  vertices: Vertex[];
  size?: number;
  rings?: number;
  color?: string;
  fillOpacity?: number;
}) {
  const n = vertices.length;
  if (n < 3) return <svg width={size} height={size} />;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 14;

  // Angle convention: vertex 0 at 12 o'clock, clockwise.
  const angleOf = (i: number) => (Math.PI * 2 * i) / n - Math.PI / 2;

  // Ring grid lines (concentric polygons)
  const ringPaths: string[] = [];
  for (let r = 1; r <= rings; r++) {
    const f = r / rings;
    const pts: string[] = [];
    for (let i = 0; i < n; i++) {
      const a = angleOf(i);
      pts.push(`${cx + Math.cos(a) * radius * f},${cy + Math.sin(a) * radius * f}`);
    }
    ringPaths.push(pts.join(' '));
  }

  // Spokes
  const spokes = vertices.map((_, i) => {
    const a = angleOf(i);
    return { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius };
  });

  // Data polygon
  const dataPts = vertices.map((v, i) => {
    const a = angleOf(i);
    const f = Math.max(0, Math.min(10, v.score)) / 10;
    return `${cx + Math.cos(a) * radius * f},${cy + Math.sin(a) * radius * f}`;
  });

  // Labels — positioned just outside the outer ring
  const labels = vertices.map((v, i) => {
    const a = angleOf(i);
    const lr = radius + 10;
    const x = cx + Math.cos(a) * lr;
    const y = cy + Math.sin(a) * lr;
    // Right side of circle: anchor start. Left side: anchor end. Top/bottom: middle.
    const anchor =
      Math.abs(Math.cos(a)) < 0.2 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
    return { x, y, label: v.label, anchor };
  });

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {/* Rings */}
      {ringPaths.map((p, idx) => (
        <polygon
          key={idx}
          points={p}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={1}
        />
      ))}
      {/* Spokes */}
      {spokes.map((s, i) => (
        <line key={i} x1={cx} y1={cy} x2={s.x} y2={s.y} stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
      ))}
      {/* Data polygon */}
      <polygon
        points={dataPts.join(' ')}
        fill={color}
        fillOpacity={fillOpacity}
        stroke={color}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      {/* Vertex dots */}
      {dataPts.map((p, i) => {
        const [x, y] = p.split(',').map(Number);
        return <circle key={i} cx={x} cy={y} r={2} fill={color} />;
      })}
      {/* Labels */}
      {labels.map((l, i) => (
        <text
          key={i}
          x={l.x}
          y={l.y}
          textAnchor={l.anchor}
          dominantBaseline="middle"
          fontSize={8}
          fill="rgba(255,255,255,0.55)"
        >
          {l.label.length > 16 ? l.label.slice(0, 14) + '…' : l.label}
        </text>
      ))}
    </svg>
  );
}
