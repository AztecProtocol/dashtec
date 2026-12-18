'use client';

import { Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js';
import type { TrendPoint } from '@/types/api/providerInsights';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);

export function TrendChart({ points, metric }: { points: TrendPoint[]; metric: 'attestation' | 'proposal' }) {
  const own = points.map((p) => (metric === 'attestation' ? p.attestationRate : p.proposalRate));
  const net = points.map((p) => (metric === 'attestation' ? p.networkAttestationRate : p.networkProposalRate));
  const values = [...own, ...net].filter((v): v is number => v !== null);
  const min = Math.max(0, Math.floor(Math.min(...values, 100) - 2));
  return (
    <div className="h-48">
      <Line
        data={{
          labels: points.map((p) => p.date.slice(5)),
          datasets: [
            { label: 'Provider', data: own, borderColor: '#7c3aed', backgroundColor: '#7c3aed', pointRadius: 0, borderWidth: 2, spanGaps: false, tension: 0.25 },
            { label: 'Network', data: net, borderColor: '#94a3b8', backgroundColor: '#94a3b8', pointRadius: 0, borderWidth: 1.5, borderDash: [4, 4], tension: 0.25 },
          ],
        }}
        options={{
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
            tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y === null ? 'no data' : `${c.parsed.y.toFixed(2)}%`}` } },
          },
          scales: {
            y: { min, max: 100, ticks: { callback: (v) => `${v}%`, font: { size: 10 } } },
            x: { ticks: { maxTicksLimit: 8, font: { size: 10 } }, grid: { display: false } },
          },
        }}
      />
    </div>
  );
}
