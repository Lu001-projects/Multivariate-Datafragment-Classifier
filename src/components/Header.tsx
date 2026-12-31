import React from 'react';
import { Shield, Cpu, Binary, Layers, Terminal, BookOpen } from 'lucide-react';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  selectedBlockSize: number;
  setSelectedBlockSize: (size: number) => void;
  selectedModel: 'random_forest' | 'logistic_regression' | 'heuristic';
  setSelectedModel: (model: 'random_forest' | 'logistic_regression' | 'heuristic') => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  selectedBlockSize,
  setSelectedBlockSize,
  selectedModel,
  setSelectedModel,
}) => {
  return (
    <header className="bg-[#003366] text-white shadow-lg border-b border-[#002244]">
      {/* Top Brand Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-[#0066B3] rounded-xl shadow-inner border border-blue-400/20">
              <Shield className="w-8 h-8 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold tracking-wider uppercase px-2 py-0.5 bg-[#0066B3] text-blue-100 rounded">
                  Hochschule Niederrhein
                </span>
                <span className="text-xs text-blue-200">Bachelorarbeit</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white mt-0.5">
                Multivariate Datenfragment-Klassifikation
              </h1>
              <p className="text-xs sm:text-sm text-blue-100/80">
                Statistische Erkennung: Klartext vs. Komprimiert (ZIP) vs. Verschlüsselt (AES / Ransomware)
              </p>
            </div>
          </div>

          {/* Global Quick Controls */}
          <div className="flex flex-wrap items-center gap-3 bg-[#002244]/80 p-2 rounded-xl border border-blue-400/20 backdrop-blur-sm">
            <div className="flex items-center space-x-1.5 text-xs text-blue-200">
              <Layers className="w-3.5 h-3.5" />
              <span>Block:</span>
              <select
                value={selectedBlockSize}
                onChange={(e) => setSelectedBlockSize(Number(e.target.value))}
                className="bg-[#003366] text-white text-xs font-medium rounded-lg px-2 py-1 border border-blue-400/30 focus:outline-none focus:ring-1 focus:ring-[#3399FF]"
              >
                <option value={512}>512 B</option>
                <option value={1024}>1 KB (1024 B)</option>
                <option value={2048}>2 KB (2048 B)</option>
                <option value={4096}>4 KB (4096 B)</option>
                <option value={8192}>8 KB (8192 B)</option>
              </select>
            </div>

            <div className="flex items-center space-x-1.5 text-xs text-blue-200">
              <Cpu className="w-3.5 h-3.5" />
              <span>Modell:</span>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value as any)}
                className="bg-[#003366] text-white text-xs font-medium rounded-lg px-2 py-1 border border-blue-400/30 focus:outline-none focus:ring-1 focus:ring-[#3399FF]"
              >
                <option value="random_forest">Random Forest (Scikit-Learn)</option>
                <option value="logistic_regression">Logistische Regression</option>
                <option value="heuristic">Heuristik (NIST-Kriterien)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <nav className="flex space-x-1 mt-4 pt-2 border-t border-blue-400/20 overflow-x-auto">
          {[
            { id: 'sliding_window', label: 'Sliding Window Analyse', icon: Binary },
            { id: 'batch_scanner', label: 'SOC Verzeichnis-Scanner', icon: Layers },
            { id: 'model_training', label: 'ML Live-Training', icon: Cpu },
            { id: 'cli_terminal', label: 'CLI & Terminal Runner', icon: Terminal },
            { id: 'methodology', label: 'Akademische Methodik', icon: BookOpen },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-[#003366] shadow-sm font-semibold'
                    : 'text-blue-100 hover:bg-[#0066B3]/60 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-[#0066B3]' : 'text-blue-200'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
