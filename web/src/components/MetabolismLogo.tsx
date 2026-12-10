import React from 'react';

interface MetabolismLogoProps {
  size?: number;
  className?: string;
}

function buildArrowArc(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  sweepAngle: number,
  strokeWidth: number,
) {
  const x1 = cx + radius * Math.cos(startAngle);
  const y1 = cy + radius * Math.sin(startAngle);
  const endAngle = startAngle + sweepAngle;
  const tipX = cx + radius * Math.cos(endAngle);
  const tipY = cy + radius * Math.sin(endAngle);

  const largeArcFlag = Math.abs(sweepAngle) > Math.PI ? 1 : 0;
  const sweepFlag = sweepAngle >= 0 ? 1 : 0;

  const arcPath = `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArcFlag} ${sweepFlag} ${tipX.toFixed(2)} ${tipY.toFixed(2)}`;

  const tangentX = -Math.sin(endAngle);
  const tangentY = Math.cos(endAngle);
  const normalX = Math.cos(endAngle);
  const normalY = Math.sin(endAngle);

  const arrowLength = strokeWidth * 2;
  const arrowWidth = strokeWidth * 1.15;

  const baseX = tipX - tangentX * arrowLength;
  const baseY = tipY - tangentY * arrowLength;

  const p1x = baseX + normalX * arrowWidth;
  const p1y = baseY + normalY * arrowWidth;
  const p2x = baseX - normalX * arrowWidth;
  const p2y = baseY - normalY * arrowWidth;

  const arrowPath = `M ${tipX.toFixed(2)} ${tipY.toFixed(2)} L ${p1x.toFixed(2)} ${p1y.toFixed(2)} L ${p2x.toFixed(2)} ${p2y.toFixed(2)} Z`;

  return { arcPath, arrowPath };
}

export const MetabolismLogo: React.FC<MetabolismLogoProps> = ({
  size = 100,
  className = '',
}) => {
  const vb = 100;
  const cx = vb / 2;
  const cy = vb / 2;
  const radius = vb * 0.36;
  const strokeWidth = vb * 0.075;

  const topArc = buildArrowArc(
    cx,
    cy,
    radius,
    -Math.PI * 0.82,
    Math.PI * 0.72,
    strokeWidth,
  );

  const bottomArc = buildArrowArc(
    cx,
    cy,
    radius,
    Math.PI * 0.18,
    Math.PI * 0.72,
    strokeWidth,
  );

  const boltPoints = [
    [cx - vb * 0.035, cy - vb * 0.25],
    [cx + vb * 0.13, cy - vb * 0.25],
    [cx + vb * 0.035, cy - vb * 0.035],
    [cx + vb * 0.17, cy - vb * 0.035],
    [cx - vb * 0.1, cy + vb * 0.27],
    [cx - vb * 0.025, cy + vb * 0.065],
    [cx - vb * 0.16, cy + vb * 0.065],
  ]
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d={topArc.arcPath}
        stroke="#83D5CF"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <path d={topArc.arrowPath} fill="#83D5CF" />

      <path
        d={bottomArc.arcPath}
        stroke="#20A99B"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <path d={bottomArc.arrowPath} fill="#20A99B" />

      <polygon points={boltPoints} fill="#F4B52E" />
    </svg>
  );
};
