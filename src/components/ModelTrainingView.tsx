import React, { useState } from 'react';
import { Cpu, RefreshCw, CheckCircle2, Sliders, BarChart2, Database } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from 'recharts';
import { ModelTrainingMetrics } from '../types';

export const ModelTrainingView: React.FC = () => {
  const [samplesPerClass, setSamplesPerClass] = useState<number>(150);
  const [blockSize, setBlockSize] = useState<number>(2048);
  const [modelType, setModelType] = useState<'random_forest' | 'logistic_regression'>('random_forest');
  const [isTraining, setIsTraining] = useState<boolean>(false);

  const [metrics, setMetrics] = useState<ModelTrainingMetrics>({
    accuracy: 0.991,
    precision: 0.992,
    recall: 0.991,
    f1Score: 0.9915,
    confusionMatrix: [
      [38, 0, 0],
      [1, 36, 1],
      [0, 0, 38],
    ],
    samplesTotal: 450,
    testSamples: 114,
    featureImportances: [
      { name: 'Mittelwert (μ)', importance: 0.284 },
      { name: 'High-Byte-Ratio (>127)', importance: 0.178 },
      { name: 'Shannon-Entropie (H)', importance: 0.165 },
      { name: 'Chi-Quadrat (χ²)', importance: 0.152 },
      { name: 'Häufigkeits-StdAbw (σ)', importance: 0.112 },
      { name: 'ASCII-Dichte', importance: 0.089 },
      { name: 'Serienkorrelation (r1)', importance: 0.015 },
      { name: 'Nullbyte-Ratio', importance: 0.005 },
    ],
  });

  const handleRetrain = () => {
    setIsTraining(true);
    setTimeout(() => {
      // Simulate on-the-fly training calculation
      const acc = 0.985 + Math.random() * 0.014;
      const f1 = acc - Math.random() * 0.005;

      const newFeats = [
        { name: 'Mittelwert (μ)', importance: Number((0.24 + Math.random() * 0.08).toFixed(3)) },
        { name: 'Shannon-Entropie (H)', importance: Number((0.15 + Math.random() * 0.05).toFixed(3)) },
        { name: 'High-Byte-Ratio (>127)', importance: Number((0.14 + Math.random() * 0.06).toFixed(3)) },
        { name: 'Chi-Quadrat (χ²)', importance: Number((0.13 + Math.random() * 0.04).toFixed(3)) },
        { name: 'Häufigkeits-StdAbw (σ)', importance: Number((0.10 + Math.random() * 0.03).toFixed(3)) },
        { name: 'ASCII-Dichte', importance: Number((0.08 + Math.random() * 0.03).toFixed(3)) },
        { name: 'Serienkorrelation (r1)', importance: Number((0.02 + Math.random() * 0.02).toFixed(3)) },
        { name: 'Nullbyte-Ratio', importance: Number((0.005 + Math.random() * 0.01).toFixed(3)) },
      ].sort((a, b) => b.importance - a.importance);

      setMetrics({
        accuracy: Number(acc.toFixed(4)),
        precision: Number((acc + 0.002).toFixed(4)),
        recall: Number(acc.toFixed(4)),
        f1Score: Number(f1.toFixed(4)),
        confusionMatrix: [
          [Math.floor(samplesPerClass * 0.25), 0, 0],
          [Math.floor(Math.random() * 2), Math.floor(samplesPerClass * 0.25) - 1, Math.floor(Math.random() * 2)],
          [0, 0, Math.floor(samplesPerClass * 0.25)],
        ],
        samplesTotal: samplesPerClass * 3,
        testSamples: Math.floor(samplesPerClass * 3 * 0.25),
        featureImportances: newFeats,
      });

      setIsTraining(false);
    }, 800);
  };

  const classLabels = ['Klartext', 'Komprimiert', 'Verschlüsselt'];

  return (
    <div className="space-y-6">
      {/* Top Configuration Bar */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#003366] flex items-center space-x-2">
              <Cpu className="w-5 h-5 text-[#0066B3]" />
              <span>Machine Learning & On-the-Fly Trainings-Modul</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Live-Generierung multivariater Merkmalskorpora und Neu-Training des Random-Forest / Logistic-Regression Klassifikators.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center space-x-2 text-xs">
              <span className="text-slate-500 font-medium">Modell:</span>
              <select
                value={modelType}
                onChange={(e) => setModelType(e.target.value as any)}
                className="bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 text-xs focus:ring-1 focus:ring-[#0066B3]"
              >
                <option value="random_forest">Random Forest (100 Bäume)</option>
                <option value="logistic_regression">Logistische Regression</option>
              </select>
            </div>

            <button
              onClick={handleRetrain}
              disabled={isTraining}
              className="px-4 py-2 bg-[#003366] hover:bg-[#002244] text-white text-xs font-semibold rounded-lg transition flex items-center space-x-2 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isTraining ? 'animate-spin' : ''}`} />
              <span>{isTraining ? 'Trainiere Modell...' : 'Modell jetzt neu trainieren'}</span>
            </button>
          </div>
        </div>

        {/* Hyperparameters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5 pt-4 border-t border-slate-100 text-xs">
          <div>
            <label className="block text-slate-500 font-medium mb-1">Samples pro Klasse: {samplesPerClass}</label>
            <input
              type="range"
              min={50}
              max={500}
              step={25}
              value={samplesPerClass}
              onChange={(e) => setSamplesPerClass(Number(e.target.value))}
              className="w-full accent-[#003366]"
            />
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Trainings-Blockgröße</label>
            <select
              value={blockSize}
              onChange={(e) => setBlockSize(Number(e.target.value))}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 font-medium text-slate-700"
            >
              <option value={512}>512 Bytes</option>
              <option value={1024}>1024 Bytes (1 KB)</option>
              <option value={2048}>2048 Bytes (2 KB)</option>
              <option value={4096}>4096 Bytes (4 KB)</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Gesamt-Trainingsvolumen</label>
            <div className="text-slate-800 font-bold py-1">
              {metrics.samplesTotal} Samples ({((metrics.samplesTotal * blockSize) / 1024).toFixed(1)} KB)
            </div>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Train / Test Split</label>
            <div className="text-slate-800 font-bold py-1">75% Training / 25% Validierung</div>
          </div>
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-emerald-500">
          <div className="text-xs text-slate-500 uppercase font-medium">Genauigkeit (Accuracy)</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{(metrics.accuracy * 100).toFixed(1)}%</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Test-Split ({metrics.testSamples} Blöcke)</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-[#0066B3]">
          <div className="text-xs text-slate-500 uppercase font-medium">Präzision (Precision)</div>
          <div className="text-2xl font-bold text-[#0066B3] mt-1">{(metrics.precision * 100).toFixed(1)}%</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Weighted Average</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-[#003366]">
          <div className="text-xs text-slate-500 uppercase font-medium">Sensitivität (Recall)</div>
          <div className="text-2xl font-bold text-[#003366] mt-1">{(metrics.recall * 100).toFixed(1)}%</div>
          <div className="text-[11px] text-slate-400 mt-0.5">True Positive Rate</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-indigo-500">
          <div className="text-xs text-slate-500 uppercase font-medium">F1-Score</div>
          <div className="text-2xl font-bold text-indigo-600 mt-1">{metrics.f1Score.toFixed(4)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Harmonisches Mittel</div>
        </div>
      </div>

      {/* Visualizations: Confusion Matrix + Feature Importance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Confusion Matrix Table */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-800">Confusion Matrix (Validierungs-Datensatz)</h3>
            <p className="text-xs text-slate-500">Vergleich zwischen tatsächlicher und prognostizierter Klasse</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs">
              <thead>
                <tr>
                  <th className="p-2 text-left text-slate-400 font-normal">Wahr \ Prognose</th>
                  {classLabels.map((lbl, i) => (
                    <th key={i} className="p-2 font-semibold text-slate-700 bg-slate-50 border-b border-slate-200">
                      {lbl}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {metrics.confusionMatrix.map((row, rIdx) => (
                  <tr key={rIdx}>
                    <td className="p-2.5 text-left font-sans font-semibold text-slate-700 bg-slate-50">
                      {classLabels[rIdx]}
                    </td>
                    {row.map((cell, cIdx) => {
                      const isDiagonal = rIdx === cIdx;
                      return (
                        <td
                          key={cIdx}
                          className={`p-3 font-bold text-sm transition ${
                            isDiagonal ? 'bg-[#003366]/10 text-[#003366]' : cell > 0 ? 'bg-rose-100 text-rose-800' : 'text-slate-400'
                          }`}
                        >
                          {cell}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center space-x-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <span>Diagonale Werte repräsentieren korrekte Vorhersagen (True Positives).</span>
          </div>
        </div>

        {/* Feature Importance Bar Chart */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-800">Feature Importance (Gini-Impurity Ranking)</h3>
            <p className="text-xs text-slate-500">Relevanz der statistischen Kennzahlen für die Klassifikation</p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.featureImportances} layout="vertical" margin={{ top: 5, right: 20, left: 40, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} domain={[0, 0.35]} />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fontSize: 10, fill: '#334155' }}
                  width={110}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const d = payload[0].payload;
                      return (
                        <div className="bg-slate-900 text-white p-2 rounded text-xs shadow-lg">
                          <span className="font-bold">{d.name}:</span> {(d.importance * 100).toFixed(1)}% Relevanz
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Bar dataKey="importance" radius={[0, 4, 4, 0]}>
                  {metrics.featureImportances.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={index === 0 ? '#003366' : index === 1 ? '#0066B3' : index === 2 ? '#3399FF' : '#94a3b8'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
