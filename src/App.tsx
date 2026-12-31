/**
 * @license
 * Hochschule Niederrhein (HSNR) - Fachbereich Elektrotechnik und Informatik
 * Bachelorarbeit: Multivariate Datenfragment-Klassifikation
 */

import React, { useState } from 'react';
import { Header } from './components/Header';
import { SlidingWindowView } from './components/SlidingWindowView';
import { DirectoryScannerView } from './components/DirectoryScannerView';
import { ModelTrainingView } from './components/ModelTrainingView';
import { TerminalView } from './components/TerminalView';
import { TheoryView } from './components/TheoryView';

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('sliding_window');
  const [selectedBlockSize, setSelectedBlockSize] = useState<number>(2048);
  const [selectedModel, setSelectedModel] = useState<'random_forest' | 'logistic_regression' | 'heuristic'>('random_forest');

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex flex-col font-sans antialiased">
      {/* Top HSNR Navigation & Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedBlockSize={selectedBlockSize}
        setSelectedBlockSize={setSelectedBlockSize}
        selectedModel={selectedModel}
        setSelectedModel={setSelectedModel}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className={activeTab === 'sliding_window' ? '' : 'hidden'}>
          <SlidingWindowView
            selectedBlockSize={selectedBlockSize}
            selectedModel={selectedModel}
          />
        </div>

        <div className={activeTab === 'batch_scanner' ? '' : 'hidden'}>
          <DirectoryScannerView isActive={activeTab === 'batch_scanner'} />
        </div>

        {activeTab === 'model_training' && <ModelTrainingView />}

        {activeTab === 'cli_terminal' && <TerminalView />}

        {activeTab === 'methodology' && <TheoryView />}
      </main>

      {/* Academic Footer */}
      <footer className="bg-white border-t border-slate-200 py-4 mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center space-x-2">
            <span className="font-bold text-[#003366]">Hochschule Niederrhein (HSNR)</span>
            <span>•</span>
            <span>Elektrotechnik und Informatik</span>
          </div>
          <div>
            Bachelorarbeit: Multivariate Datenfragment-Klassifikation (Shannon-Entropie, Chi², Random Forest)
          </div>
        </div>
      </footer>
    </div>
  );
}
