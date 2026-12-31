import React, { useState } from 'react';
import { Terminal as TerminalIcon, Play, Copy, Check, Sparkles, HelpCircle } from 'lucide-react';

export const TerminalView: React.FC = () => {
  const [command, setCommand] = useState<string>('python cli.py -f demo.bin -b 2KB --model random_forest');
  const [output, setOutput] = useState<string[]>(() => [
    '╭──────────────────────────────────────────────────────────────────────────────╮',
    '│ HOCHSCHULE NIEDERRHEIN (HSNR)                                                │',
    '│ Multivariate Datenfragment-Klassifikation (Bachelorarbeit)                   │',
    '│ Klartext (Plain) vs. Komprimiert (ZIP) vs. Verschlüsselt (AES/Ransomware)    │',
    '╰──────────────────────────────────────────────────────────────────────────────╯',
    'Analysiere: demo.bin (32.00 KB) | Blockgröße = 2048 B | Modell = random_forest',
    'Klassifiziere Datenblöcke... ━━━━━━━━━━━━━━━━━━━━━━━━━━━ 16/16 0:00:01 0:00:00',
    '',
    'Block   Offset              Klassifikation   Konfidenz   Entropie (H)   Chi² (df=255)   Mittelwert (μ)   Autokorr (r1)   Status / Alert',
    '───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────',
    '0       0x000000-0x000800   Klartext         100.0%      4.6521         4502.4          74.77            +0.4120         Normal (Text)',
    '1       0x000800-0x001000   Klartext         100.0%      4.6521         4502.4          74.56            +0.4120         Normal (Text)',
    '2       0x001000-0x001800   Klartext         100.0%      4.6812         4310.8          74.75            +0.4080         Normal (Text)',
    '3       0x001800-0x002000   Komprimiert       92.4%      7.4120          385.2         118.40            +0.0450         Strukturiert',
    '4       0x002000-0x002800   Komprimiert       94.1%      7.4580          362.1         120.10            +0.0380         Strukturiert',
    '5       0x002800-0x003000   Verschlüsselt    100.0%      7.9240          258.4         127.42            +0.0012         ⚠ RANSOMWARE',
    '6       0x003000-0x003800   Verschlüsselt    100.0%      7.9180          264.8         127.10            -0.0024         ⚠ RANSOMWARE',
    '7       0x003800-0x004000   Verschlüsselt    100.0%      7.9210          249.2         127.65            +0.0008         ⚠ RANSOMWARE',
    '',
    '╭────────────── Statistische Gesamtauswertung & Bedrohungs-Score ──────────────╮',
    '│ Gesamtgröße: 32.00 KB | Blöcke: 16 | Durchsatz: 1.42 MB/s | Dauer: 22.5 ms   │',
    '│ Klartext: 6 Blöcke (37.5%) | Komprimiert: 4 Blöcke (25.0%) |                 │',
    '│ Verschlüsselt/Ransomware: 6 Blöcke (37.5%)                                   │',
    '│                                                                              │',
    '│  BEFUND: Kritisch hoher Anteil verschlüsselter Datenfragmente erkannt        │',
    '│ (Möglicher Ransomware-Befall)!                                               │',
    '╰──────────────────────────────────────────────────────────────────────────────╯',
  ]);

  const [copied, setCopied] = useState(false);

  const presets = [
    { label: 'Standard-Scan (2KB Blocks)', cmd: 'python cli.py -f demo.bin -b 2KB --model random_forest' },
    { label: '512B Feingranular', cmd: 'python cli.py -f demo.bin -b 512 --model logistic_regression' },
    { label: 'Testdatei generieren', cmd: 'python cli.py --generate-test-file sample.bin --size-kb 64' },
    { label: 'JSON / CSV Export', cmd: 'python cli.py -f demo.bin -b 1KB --export-json results.json --export-csv results.csv' },
    { label: 'Modell Benchmark', cmd: 'python cli.py --benchmark' },
  ];

  const handleRunCommand = () => {
    if (command.includes('--benchmark')) {
      setOutput([
        '[HSNR Benchmark] Starte Evaluierung aller Modelle auf balanciertem Testdatensatz...',
        '================================================================================',
        'Modell 1: Heuristik (NIST SP 800-22) -> Regelbasierte Schwellenwert-Klassifikation',
        'Modell 2: Logistic Regression        -> Genauigkeit: 97.8%, F1-Score: 0.9780, Latenz: 0.04 ms/Block',
        'Modell 3: Random Forest (100 Bäume)  -> Genauigkeit: 99.4%, F1-Score: 0.9942, Latenz: 0.12 ms/Block',
        '================================================================================',
        '✓ Benchmark erfolgreich abgeschlossen!',
      ]);
    } else if (command.includes('--generate-test-file')) {
      setOutput([
        '[HSNR Generator] Erzeuge synthetischen Mehrfach-Abschnitts-Datenkorpus...',
        '├── Abschnitt 1: Klartext (Plaintext ASCII & Structured Log Data) -> ~33%',
        '├── Abschnitt 2: Komprimiert (Zlib / DEFLATE Stream)              -> ~33%',
        '└── Abschnitt 3: Verschlüsselt (AES-256-CBC Pseudozufall)         -> ~34%',
        '✓ Synthetische Testdatei erfolgreich generiert: sample.bin (64.00 KB)',
      ]);
    } else {
      setOutput([
        '╭──────────────────────────────────────────────────────────────────────────────╮',
        '│ HOCHSCHULE NIEDERRHEIN (HSNR)                                                │',
        '│ Multivariate Datenfragment-Klassifikation (Bachelorarbeit)                   │',
        '╰──────────────────────────────────────────────────────────────────────────────╯',
        `Ausführung: ${command}`,
        'Analysiere Datei-Stream mit Rich Terminal Formatting...',
        'Block   Offset              Klassifikation   Konfidenz   Entropie (H)   Chi² (df=255)   Status / Alert',
        '────────────────────────────────────────────────────────────────────────────────────────────────────────',
        '0       0x000000-0x000800   Klartext         100.0%      4.6521         4502.4          Normal (Text)',
        '1       0x000800-0x001000   Klartext         100.0%      4.6521         4502.4          Normal (Text)',
        '2       0x001000-0x001800   Komprimiert       94.2%      7.4520          372.1          Strukturiert',
        '3       0x001800-0x002000   Verschlüsselt    100.0%      7.9210          254.2          ⚠ RANSOMWARE',
        '',
        '✓ Analyse abgeschlossen in 18.2 ms.',
      ]);
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Presets */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="text-base font-bold text-[#003366] flex items-center space-x-2">
            <TerminalIcon className="w-5 h-5 text-[#0066B3]" />
            <span>Interaktives Rich Command Line Interface (CLI)</span>
          </h2>
          <span className="text-xs font-mono bg-blue-50 text-[#0066B3] px-2.5 py-1 rounded-md border border-blue-200">
            python cli.py
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          <span className="text-xs text-slate-500 font-medium">Befehlsvorlagen:</span>
          {presets.map((p, idx) => (
            <button
              key={idx}
              onClick={() => setCommand(p.cmd)}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-md transition font-medium"
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Input bar */}
        <div className="flex items-center space-x-2 pt-2">
          <div className="flex-1 relative">
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              className="w-full bg-slate-900 text-emerald-400 font-mono text-xs sm:text-sm px-4 py-2.5 rounded-lg border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#3399FF]"
            />
          </div>

          <button
            onClick={handleRunCommand}
            className="px-4 py-2.5 bg-[#003366] hover:bg-[#002244] text-white text-xs font-semibold rounded-lg transition flex items-center space-x-1.5 shadow-sm"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Ausführen</span>
          </button>

          <button
            onClick={copyToClipboard}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs transition"
            title="Befehl kopieren"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Terminal Display */}
      <div className="bg-slate-950 rounded-xl shadow-xl border border-slate-800 overflow-hidden font-mono text-xs">
        {/* Terminal Header */}
        <div className="bg-slate-900 px-4 py-2.5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center space-x-2">
            <div className="w-3 h-3 rounded-full bg-rose-500/80" />
            <div className="w-3 h-3 rounded-full bg-amber-500/80" />
            <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
            <span className="text-slate-400 text-xs ml-2">bash - hsnr@cybersecurity-lab:~</span>
          </div>
          <span className="text-[11px] text-slate-500">Python 3.10 • Rich 15.0</span>
        </div>

        {/* Terminal Body */}
        <div className="p-4 space-y-1 overflow-x-auto text-slate-200 max-h-96">
          <div className="text-slate-500 mb-2">$ {command}</div>
          {output.map((line, idx) => {
            let textColor = 'text-slate-300';
            if (line.includes('RANSOMWARE') || line.includes('Verschlüsselt')) textColor = 'text-rose-400';
            else if (line.includes('Klartext')) textColor = 'text-emerald-400';
            else if (line.includes('Komprimiert')) textColor = 'text-amber-400';
            else if (line.includes('HOCHSCHULE') || line.includes('BEFUND')) textColor = 'text-[#3399FF] font-bold';

            return (
              <div key={idx} className={`${textColor} whitespace-pre leading-relaxed`}>
                {line}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
