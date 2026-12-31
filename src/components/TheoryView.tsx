import React from 'react';
import { BookOpen, Award, Layers, Cpu } from 'lucide-react';

export const TheoryView: React.FC = () => {
  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-3">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-[#003366] text-white rounded-xl">
            <BookOpen className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#003366]">
              Mathematische & Statistische Grundlagen der Bachelorarbeit
            </h2>
            <p className="text-xs text-slate-500">
              Hochschule Niederrhein • Elektrotechnik und Informatik • Multivariate Merkmalsanalyse, RQI &amp; ELDA
            </p>
          </div>
        </div>
      </div>

      {/* Grid of Classical & Extended Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Metric 1: Shannon Entropy */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">1. Shannon-Entropie (H)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              0.0 – 8.0 bit/Byte
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Quantifiziert den mittleren Informationsgehalt und die Ungewissheit der Byteverteilung innerhalb eines Datenblocks.
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            H(X) = - Σ (p_i · log₂(p_i)) &nbsp; mit &nbsp; p_i = O_i / N
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext:</strong> H ≈ 3.5 – 5.5 bit/Byte</div>
            <div>• <strong className="text-amber-700">Komprimiert (DEFLATE):</strong> H ≈ 6.8 – 7.85 bit/Byte</div>
            <div>• <strong className="text-rose-700">Verschlüsselt (AES):</strong> H ≥ 7.91 bit/Byte</div>
          </div>
        </div>

        {/* Metric 2: Chi-Square Test */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">2. Chi-Quadrat-Anpassungstest (χ²)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              df = 255 Freiheitsgrade
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Statistischer Hypothesentest gegen die theoretische Gleichverteilung aller 256 Bytewerte (E_i = N / 256).
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            χ² = Σ [ (O_i - E_i)² / E_i ]
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-slate-800">Erwartungswert bei Zufall:</strong> E[χ²] = 255.0</div>
            <div>• <strong className="text-slate-800">Standardabweichung:</strong> σ = √(2 · df) ≈ 22.58</div>
            <div>• <strong className="text-rose-700">Kritischer Wert (p=0.01):</strong> χ² ≤ 310.46 (Zufall)</div>
          </div>
        </div>

        {/* Metric 3: Arithmetic Mean */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">3. Arithmetischer Mittelwert (μ)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              Zielwert: 127.50
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Mittelwert aller Bytewerte eines Fragments. Bei perfekter Verschlüsselung sind alle Werte gleich wahrscheinlich.
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            μ = (1 / N) · Σ x_k
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext:</strong> μ ≈ 65 – 105 (ASCII-Schwerpunkt)</div>
            <div>• <strong className="text-rose-700">Verschlüsselt (AES):</strong> |μ - 127.5| &lt; 4.0</div>
          </div>
        </div>

        {/* Metric 4: Serial Correlation */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">4. Serienkorrelation 1. Ordnung (r1)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              -1.0 bis +1.0
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Misst die lineare Abhängigkeit zwischen aufeinanderfolgenden Bytes S_i und S_(i+1) (Lag-1 Autokorrelation).
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            r1 = Σ [ (S_i - μ)(S_(i+1) - μ) ] / Σ [ (S_i - μ)² ]
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext:</strong> r1 &gt; 0.20 (hohe Wortstruktur)</div>
            <div>• <strong className="text-rose-700">Verschlüsselt:</strong> |r1| &lt; 0.05 (keine Nachbarabhängigkeit)</div>
          </div>
        </div>

        {/* Metric 5: ASCII Ratio */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">5. ASCII-Anteil</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              0 % – 100 %
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Anteil druckbarer ASCII-Zeichen (0x20–0x7E sowie Tab, LF, CR) im Verhältnis zur Gesamtanzahl aller Bytes des Fragments.
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            ASCII-Anteil = |&#123; x_k ∈ A &#125;| / N &nbsp; mit &nbsp; |A| = 98
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext / Quellcode:</strong> typischerweise &gt; 85 %</div>
            <div>• <strong className="text-rose-700">Zufall / AES:</strong> Erwartungswert 98 / 256 ≈ 38.3 %</div>
          </div>
        </div>

        {/* Metric 6: Recompression Ratio */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">6. Rekompressionsquote (r_rek)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              zlib / DEFLATE
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Prüft die tatsächliche Komprimierbarkeit eines Blocks durch erneute verlustfreie Kompression mittels zlib (DEFLATE).
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            r_rek = |zlib(X)| / |X|
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext:</strong> r_rek ≈ 0.15 – 0.55 (stark komprimierbar)</div>
            <div>• <strong className="text-amber-700">Komprimiert:</strong> r_rek ≈ 0.90 – 1.00</div>
            <div>• <strong className="text-rose-700">Verschlüsselt (AES):</strong> r_rek ≥ 0.99 (nicht komprimierbar)</div>
          </div>
        </div>

        {/* Metric 7: Monte-Carlo-Pi */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">7. Monte-Carlo-Pi (π_MC)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              Zielwert: π ≈ 3.1416
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Aufeinanderfolgende Bytepaare (x, y) werden als Punkte im Einheitsquadrat [0, 1]² interpretiert; der Anteil im Viertelkreis schätzt π.
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            π_MC = 4 · (N_Kreis / N_Paare) &nbsp; mit &nbsp; x² + y² ≤ 1
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext (ASCII &lt; 128):</strong> π_MC ≈ 4.00 (Fehler ≈ 27.3 %)</div>
            <div>• <strong className="text-rose-700">Verschlüsselt (AES):</strong> |π_MC − π| / π gering (≈ 0.5 – 3 %)</div>
          </div>
        </div>

        {/* Metric 8: Standard Deviation */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">8. Standardabweichung (σ)</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              Streuungsmaß
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Erfasst die Streuung der Roh-Bytewerte um den Mittelwert μ (ergänzend zur Häufigkeits-Standardabweichung um E_i = N/256).
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            σ = √[ (1 / N) · Σ (x_k − μ)² ]
          </div>
          <div className="text-[11px] text-slate-500 space-y-1">
            <div>• <strong className="text-emerald-700">Klartext:</strong> σ ≈ 25 – 45 (enge ASCII-Konzentration)</div>
            <div>• <strong className="text-rose-700">Gleichverteilung (AES):</strong> σ_ideal = √((256² − 1) / 12) ≈ 73.90</div>
          </div>
        </div>

        {/* Metric 9: MC-pi / chi2 */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3 md:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#003366]">9. Kombiniertes Verhältnis: MC-π / χ²</h3>
            <span className="text-[11px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
              Verhältnismaß
            </span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Setzt die geometrische Zufallsschätzung (Monte-Carlo-π) ins direkte Verhältnis zur Chi-Quadrat-Abweichung von der Gleichverteilung.
            Bei unauffälligem Klartext wächst χ² stark an, wodurch der Quotient gegen 0 sinkt; bei gleichverteiltem Chiffretext stabilisiert er sich um π / 255.
          </p>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-center text-slate-800">
            Q = π_MC / χ² &nbsp;&nbsp;(Schutzbedingung: Q = 0 für χ² = 0)
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-500">
            <div>• <strong className="text-emerald-700">Klartext:</strong> Q &lt; 0.002 (dominantes χ²)</div>
            <div>• <strong className="text-amber-700">Komprimiert:</strong> Q ≈ 0.003 – 0.009</div>
            <div>• <strong className="text-rose-700">Verschlüsselt (AES):</strong> Q ≈ 3.1416 / 255 ≈ 0.0123</div>
          </div>
        </div>
      </div>

      {/* Custom Algorithm 1: RQI */}
      <div className="bg-white rounded-xl border border-indigo-200 shadow-sm p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#003366]">10. RQI — Randomness Quality Index (eigener Algorithmus)</h3>
              <p className="text-xs text-slate-500">Gewichteter Block-Index aus χ²-Nähe, Monte-Carlo-π-Genauigkeit und Nicht-Komprimierbarkeit</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded border border-indigo-200">
            Wertebereich: [0.0, 1.0]
          </span>
        </div>

        <div className="bg-indigo-50/70 p-4 rounded-lg border border-indigo-200 font-mono text-sm text-center font-bold text-indigo-950">
          RQI = 0.5 · D_χ² + 0.3 · D_π + 0.2 · D_rek
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1">
            <div className="font-bold text-[#003366]">D_χ² (Gewicht 0.5)</div>
            <div className="font-mono text-[11px] text-slate-700">clip(exp(−|χ² − 255| / 180), 0, 1)</div>
            <p className="text-slate-500 text-[11px]">Misst die Nähe des χ²-Werts zum idealen Zufallswert 255.</p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1">
            <div className="font-bold text-[#003366]">D_π (Gewicht 0.3)</div>
            <div className="font-mono text-[11px] text-slate-700">clip(1 − Fehler_% / 25, 0, 1)</div>
            <p className="text-slate-500 text-[11px]">Normierte Konvergenz der Monte-Carlo-Schätzung gegen π.</p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1">
            <div className="font-bold text-[#003366]">D_rek (Gewicht 0.2)</div>
            <div className="font-mono text-[11px] text-slate-700">clip((r_rek − 0.50) / 0.50, 0, 1)</div>
            <p className="text-slate-500 text-[11px]">Grad der Nicht-Komprimierbarkeit mittels zlib/DEFLATE.</p>
          </div>
        </div>
      </div>

      {/* Custom Algorithm 2: ELDA */}
      <div className="bg-white rounded-xl border border-[#0066B3]/40 shadow-sm p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-[#003366] text-white rounded-lg">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#003366]">11. ELDA — Dateibasiertes Mehrskalen-Verfahren (eigener Algorithmus)</h3>
              <p className="text-xs text-slate-500">Kombiniert globale/lokale Entropie, zlib-Veto, Markov-H₁, Partial-Encryption-Erkennung &amp; Formatkontext</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-white bg-[#0066B3] px-2.5 py-1 rounded">
            Score: 0 – 100
          </span>
        </div>

        <div className="bg-slate-900 text-blue-100 p-4 rounded-lg font-mono text-xs sm:text-sm text-center overflow-x-auto">
          ELDA = 100 · f_fmt · clip( p_perm · max( v_comp · S , f_partial ) + b , 0 , 1 )
          <div className="text-[11px] text-blue-300 mt-1">mit &nbsp; S = Σ w_i · s_i &nbsp; (Teil-Scores s_i ∈ [0, 1], &nbsp; Σ w_i = 1.0)</div>
        </div>

        {/* Weight Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#003366] text-white">
              <tr>
                <th className="py-2.5 px-3">Teil-Score s_i</th>
                <th className="py-2.5 px-3 text-right">ohne Markov (&lt; 32 KiB)</th>
                <th className="py-2.5 px-3 text-right">mit Markov (≥ 32 KiB)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[
                ['s_entropy (globale Entropie)', '0,18', '0,15'],
                ['s_windows (4-KiB-Fenster)', '0,16', '0,14'],
                ['s_incompressible (Rumpf nicht komprimierbar, zlib)', '0,16', '0,15'],
                ['s_block (256-B-Blockprofil)', '0,12', '0,10'],
                ['s_markov (bedingte Byte-Entropie H₁)', '—', '0,10'],
                ['s_body (Kopf/Rumpf/Ende-Gefälle)', '0,08', '0,07'],
                ['s_structure (Format/Magic/Endung/Struktur)', '0,08', '0,07'],
                ['s_coherence (Skalen-Konsistenz)', '0,04', '0,04'],
                ['s_partial (partielle/intermittierende High-Entropy-Regionen)', '0,18', '0,18'],
              ].map(([name, w1, w2], idx) => (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                  <td className="py-2 px-3 font-medium text-slate-800">{name}</td>
                  <td className="py-2 px-3 text-right font-mono text-slate-700">{w1}</td>
                  <td className="py-2 px-3 text-right font-mono text-slate-700">{w2}</td>
                </tr>
              ))}
              <tr className="bg-blue-50 font-bold text-[#003366]">
                <td className="py-2 px-3">Summe Σ w_i</td>
                <td className="py-2 px-3 text-right font-mono">1,00</td>
                <td className="py-2 px-3 text-right font-mono">1,00</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Factors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div className="font-bold text-[#003366] mb-1">v_comp — Kompressions-Veto</div>
            <p className="text-slate-600 leading-relaxed">
              <span className="font-mono">clip(ratio_body / 0,95, 0,10, 1,0)</span> für n ≥ 256 B, sonst 1,0. Bei starkem Partial-Signal
              (<span className="font-mono">s_partial ≥ 0,45</span>) gelockert: <span className="font-mono">max(v_comp, 0,55 + 0,35·s_partial)</span>.
            </p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div className="font-bold text-[#003366] mb-1">f_partial — Partial-Floor</div>
            <p className="text-slate-600 leading-relaxed">
              Nur bei <span className="font-mono">s_partial ≥ 0,45</span>: <span className="font-mono">max(0,45 + 0,35·s_partial, 0,58 + 0,25·s_partial</span> wenn
              Anteil_4KiB≥7,5 ≥ 0,25 oder |Gap_body-header| ≥ 2,0), sonst 0.
            </p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div className="font-bold text-[#003366] mb-1">p_perm — Permutations-Dämpfung</div>
            <p className="text-slate-600 leading-relaxed">
              <span className="font-mono">0,35</span> wenn <span className="font-mono">32 ≤ n ≤ 1024</span> und alle Bytes verschieden sind, sonst <span className="font-mono">1,0</span>.
            </p>
          </div>
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div className="font-bold text-[#003366] mb-1">b — Endungs-Bonus &amp; f_fmt — Formatkontext</div>
            <p className="text-slate-600 leading-relaxed">
              Bonus: <span className="font-mono">+0,08</span> bei Verschlüsselungs-Endung (.enc usw.) und s_entropy &gt; 0,60;{' '}
              <span className="font-mono">+0,03</span> bei .bin/.dat/.tmp/.payload (unbekanntes Format) und s_entropy &gt; 0,80.{' '}
              Formatkontext <span className="font-mono">f_fmt = 0,30</span> bei plausibler Formaterklärung (<em>baseline_expected_high</em>), sonst <span className="font-mono">1,0</span>.
            </p>
          </div>
        </div>

        {/* Classification thresholds */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[11px] font-semibold">
          <span className="text-slate-500 mr-1">Klassen:</span>
          <span className="px-2.5 py-1 rounded-full bg-rose-600 text-white">ELDA ≥ 70: stark verdächtig</span>
          <span className="px-2.5 py-1 rounded-full bg-orange-500 text-white">ELDA ≥ 50: verdächtig</span>
          <span className="px-2.5 py-1 rounded-full bg-amber-400 text-slate-900">ELDA ≥ 35: grenzwertig</span>
          <span className="px-2.5 py-1 rounded-full bg-[#0066B3] text-white">&lt; 50 (plausibles Format): formatbedingt unauffällig</span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white">&lt; 35: unauffällig</span>
        </div>
      </div>

      {/* Academic Literature Reference */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
        <h3 className="text-sm font-bold text-[#003366] flex items-center space-x-2">
          <Award className="w-4 h-4 text-[#0066B3]" />
          <span>Wissenschaftliche Referenzen &amp; Normen</span>
        </h3>
        <ul className="text-xs text-slate-600 space-y-2 list-disc list-inside">
          <li>
            <strong>Shannon, C. E. (1948):</strong> <em>A Mathematical Theory of Communication.</em> Bell System Technical Journal, 27(3), 379–423.
          </li>
          <li>
            <strong>Rukhin, A. et al. (2010):</strong> <em>A Statistical Test Suite for Random and Pseudorandom Number Generators for Cryptographic Applications.</em> NIST Special Publication 800-22 Rev. 1a.
          </li>
          <li>
            <strong>Lyda, R., &amp; Hamrock, J. (2007):</strong> <em>Using Entropy Analysis to Find Encrypted and Packed Malware.</em> IEEE Security &amp; Privacy, 5(2), 40–45.
          </li>
          <li>
            <strong>Hochschule Niederrhein (HSNR):</strong> Elektrotechnik und Informatik, Labor für IT-Sicherheit und Forensik.
          </li>
        </ul>
      </div>
    </div>
  );
};
