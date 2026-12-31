#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=============================================================================
Hochschule Niederrhein (HSNR) - Fachbereich Wirtschaftsinformatik
Bachelorarbeit: Multivariate Datenfragment-Klassifikation
Modul: ml_classifier.py (Machine Learning & Heuristik-Klassifikatoren)
=============================================================================

Dieses Modul implementiert die Merkmalsextraktion und Klassifikation von
Byte-Fragmenten in die drei Kernklassen:
1. Klartext (Plaintext: ASCII, UTF-8, Quellcode, Logs, Dokumente)
2. Komprimierte Daten (Compressed: DEFLATE, ZIP, GZIP, BZIP2, PNG/JPEG-Daten)
3. Verschlüsselte Daten (Encrypted: AES-128/256-CBC/GCM, ChaCha20, Ransomware-Payloads)

Features:
- Heuristischer Klassifikator (Hypothesentest & Schwellenwerte)
- Random-Forest-Klassifikator (Scikit-Learn Ensemble)
- Logistischer Regressions-Klassifikator (Wahrscheinlichkeitskalibrierung)
- Synthetischer Generator & On-the-Fly-Training
- Vorhersagewahrscheinlichkeiten (Prediction Probabilities)
- Feature Importance & Confusion Matrix Evaluation
"""

from __future__ import annotations

import json
import math
import os
import random
import zlib
from dataclasses import dataclass
from enum import IntEnum
from typing import Any, Dict, List, Optional, Tuple, Union

from analyzer import ByteFragmentMetrics, FragmentAnalyzer

# Scikit-Learn Import mit robustem Fallback
try:
    import numpy as np
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support
    from sklearn.model_selection import train_test_split
    SKLEARN_AVAILABLE = True
except ImportError:
    SKLEARN_AVAILABLE = False
    np = None  # type: ignore


class DataCategory(IntEnum):
    """Klassen-Enumeration für die Fragment-Klassifikation."""
    PLAINTEXT = 0
    COMPRESSED = 1
    ENCRYPTED = 2

    @property
    def label_de(self) -> str:
        names = {
            DataCategory.PLAINTEXT: "Klartext",
            DataCategory.COMPRESSED: "Komprimiert",
            DataCategory.ENCRYPTED: "Verschlüsselt / Ransomware"
        }
        return names[self]

    @property
    def color_hex(self) -> str:
        """Farbcodierung gemäß HSNR UI / SOC Richtlinien."""
        colors = {
            DataCategory.PLAINTEXT: "#28a745",     # Grün
            DataCategory.COMPRESSED: "#ffc107",    # Gelb/Orange
            DataCategory.ENCRYPTED: "#dc3545"      # Rot (Ransomware-Alarm)
        }
        return colors[self]


@dataclass
class ClassificationResult:
    """Ergebnisobjekt einer Fragment-Klassifikation."""
    predicted_category: DataCategory
    class_name: str
    confidence: float
    probabilities: Dict[str, float]
    metrics: ByteFragmentMetrics
    is_ransomware_suspect: bool
    model_name: str

    def to_dict(self) -> Dict[str, Any]:
        return {
            "block_index": self.metrics.block_index,
            "offset_start": self.metrics.offset_start,
            "offset_end": self.metrics.offset_end,
            "predicted_class": self.class_name,
            "predicted_category_id": int(self.predicted_category),
            "confidence": round(self.confidence, 4),
            "prob_plaintext": round(self.probabilities.get("Klartext", 0.0), 4),
            "prob_compressed": round(self.probabilities.get("Komprimiert", 0.0), 4),
            "prob_encrypted": round(self.probabilities.get("Verschlüsselt", 0.0), 4),
            "entropy": round(self.metrics.entropy, 4),
            "chi2": round(self.metrics.chi2, 2),
            "mean_byte": round(self.metrics.mean_byte, 2),
            "serial_correlation": round(self.metrics.serial_correlation, 4),
            "is_ransomware_suspect": self.is_ransomware_suspect,
            "model_name": self.model_name
        }


class HeuristicClassifier:
    """
    Wissenschaftlich fundierter Schwellenwert- und Hypothesen-Klassifikator
    basierend auf NIST SP 800-22 und Lyda & Hamrock Kriterien.
    """

    def __init__(self, entropy_threshold: float = 7.90, chi2_critical: float = 310.46) -> None:
        self.entropy_threshold = entropy_threshold
        self.chi2_critical = chi2_critical  # p = 0.01 bei df = 255

    def predict(self, metrics: ByteFragmentMetrics) -> ClassificationResult:
        h = metrics.entropy
        chi2 = metrics.chi2
        ascii_r = metrics.ascii_ratio
        mean_b = metrics.mean_byte
        r1 = metrics.serial_correlation

        # 1. Klartext-Erkennung (hohe ASCII-Dichte, niedrige Entropie, hoher Chi2)
        if ascii_r > 0.65 or h < 6.80 or chi2 > 2500.0 or metrics.zero_byte_ratio > 0.15:
            conf = min(0.99, max(0.60, ascii_r + (8.0 - h) / 8.0 * 0.4))
            probs = {
                "Klartext": conf,
                "Komprimiert": (1.0 - conf) * 0.85,
                "Verschlüsselt": (1.0 - conf) * 0.15
            }
            cat = DataCategory.PLAINTEXT
            is_suspect = False

        # 2. Kryptografisch verschlüsselt vs. Komprimiert
        # Verschlüsselte Daten (AES) haben:
        # - Entropie sehr nah an 8.0 (>= 7.91)
        # - Chi2 im Erwartungsintervall der Gleichverteilung (<= 310.46)
        # - Mittelwert nah an 127.5 (|mu - 127.5| < 4.0)
        # - Serienkorrelation r1 nah an 0.0 (|r1| < 0.06)
        elif (h >= self.entropy_threshold and
              chi2 <= self.chi2_critical and
              abs(mean_b - 127.5) < 5.0 and
              abs(r1) < 0.07):
            
            # Sehr hohe Wahrscheinlichkeit für echte Verschlüsselung
            conf = min(0.98, 0.70 + (h - 7.90) * 2.5 + (1.0 - chi2 / 310.0) * 0.15)
            probs = {
                "Klartext": 0.01,
                "Komprimiert": max(0.02, 1.0 - conf - 0.01),
                "Verschlüsselt": conf
            }
            cat = DataCategory.ENCRYPTED
            is_suspect = True

        else:
            # Komprimierte Daten (DEFLATE/ZIP) haben hohe Entropie (7.0 - 7.92),
            # aber noch leichte statistische Spuren (Chi2 > 300, leichte Korrelationen)
            conf = min(0.96, 0.65 + (h / 8.0) * 0.25)
            probs = {
                "Klartext": 0.04,
                "Komprimiert": conf,
                "Verschlüsselt": max(0.01, 1.0 - conf - 0.04)
            }
            cat = DataCategory.COMPRESSED
            is_suspect = False

        return ClassificationResult(
            predicted_category=cat,
            class_name=cat.label_de,
            confidence=probs[cat.label_de],
            probabilities=probs,
            metrics=metrics,
            is_ransomware_suspect=is_suspect,
            model_name="Heuristik (NIST-Kriterien)"
        )


class MLFragmentClassifier:
    """
    Multivariater Machine-Learning-Klassifikator mit Scikit-Learn.
    Unterstützt Random Forest und Logistische Regression mit Wahrscheinlichkeitsausgabe.
    """

    FEATURE_NAMES = [
        "Shannon-Entropie (H)",
        "Chi-Quadrat (log1p)",
        "Mittelwert-Abweichung (mu)",
        "Serienkorrelation (r1)",
        "Häufigkeits-StdAbw (sigma)",
        "ASCII-Anteil",
        "Nullbyte-Anteil",
        "High-Byte-Anteil (>127)"
    ]

    def __init__(self, model_type: str = "random_forest") -> None:
        """
        :param model_type: "random_forest" oder "logistic_regression"
        """
        self.model_type = model_type
        self.is_trained = False
        self.model = None
        self.feature_importances_: Optional[Dict[str, float]] = None
        self.evaluation_metrics: Dict[str, Any] = {}
        self.heuristic = HeuristicClassifier()

        if SKLEARN_AVAILABLE:
            if model_type == "logistic_regression":
                self.model = LogisticRegression(max_iter=1000, random_state=42)
            else:
                self.model = RandomForestClassifier(
                    n_estimators=100,
                    max_depth=12,
                    min_samples_split=4,
                    random_state=42,
                    n_jobs=-1
                )
            # Automatisch mit balanciertem Initialdatensatz trainieren
            self.train_on_synthetic_data(samples_per_class=120, block_size=2048)

    @staticmethod
    def generate_synthetic_samples(
        samples_per_class: int = 100,
        block_size: int = 2048
    ) -> Tuple[List[List[float]], List[int]]:
        """
        Erzeugt einen balancierten synthetischen Trainingsdatensatz aus echten
        Byte-Strukturen:
        1. Klartext (Code, Deutsche/Englische Texte, JSON, Logs)
        2. Komprimiert (Zlib/DEFLATE, BZ2 Kompression von Texten)
        3. Verschlüsselt (Kryptografische Pseudozufallsgeneratoren / AES-Simulation)
        """
        analyzer = FragmentAnalyzer()
        x_features: List[List[float]] = []
        y_labels: List[int] = []

        text_corpora = [
            "Hochschule Niederrhein Cybersecurity & Informatik Bachelorarbeit ",
            "SELECT * FROM security_audit_logs WHERE event_type = 'UNAUTHORIZED_ACCESS'; ",
            "def analyze_fragment(data: bytes) -> ByteFragmentMetrics: return analyzer.calc(data) ",
            "<html><head><title>HSNR SOC Dashboard</title></head><body><h1>Alert</h1></body></html> ",
            "The quick brown fox jumps over the lazy dog. Continuous statistical analysis of data streams. ",
            "{\"timestamp\": \"2026-08-21T12:00:00Z\", \"threat_level\": \"CRITICAL\", \"ip\": \"192.168.1.10\"} "
        ]

        # 1. Klartext-Fragmente generieren
        for _ in range(samples_per_class):
            corpus = random.choice(text_corpora)
            repeat_count = (block_size // len(corpus)) + 2
            raw_text = (corpus * repeat_count)[:block_size].encode("utf-8")

            # Leichtes Rauschen / Variationen einstreuen
            byte_arr = bytearray(raw_text)
            if random.random() < 0.3:
                # Simulierte Einbettung von Binärwerten
                for _ in range(random.randint(2, 20)):
                    idx = random.randint(0, len(byte_arr) - 1)
                    byte_arr[idx] = random.choice([0x00, 0x0A, 0x20, 0xFF])

            m = analyzer.analyze_fragment(byte_arr)
            x_features.append(m.to_feature_vector())
            y_labels.append(int(DataCategory.PLAINTEXT))

        # 2. Komprimierte Fragmente generieren
        for _ in range(samples_per_class):
            # Erzeuge variable Textdaten und komprimiere mit verschiedenen Leveln
            var_text = ("".join(random.choices("abcdefghijklmnopqrstuvwxyz \n.,;1234567890", k=block_size * 4))).encode("utf-8")
            comp_level = random.randint(1, 9)
            compressed = zlib.compress(var_text, level=comp_level)

            if len(compressed) >= block_size:
                comp_block = compressed[:block_size]
            else:
                # Wiederholen bis Blockgröße erreicht ist
                comp_block = (compressed * (block_size // len(compressed) + 1))[:block_size]

            m = analyzer.analyze_fragment(comp_block)
            x_features.append(m.to_feature_vector())
            y_labels.append(int(DataCategory.COMPRESSED))

        # 3. Verschlüsselte Fragmente (AES / True Random)
        for _ in range(samples_per_class):
            enc_block = os.urandom(block_size)
            m = analyzer.analyze_fragment(enc_block)
            x_features.append(m.to_feature_vector())
            y_labels.append(int(DataCategory.ENCRYPTED))

        return x_features, y_labels

    def train_on_synthetic_data(
        self,
        samples_per_class: int = 150,
        block_size: int = 2048
    ) -> Dict[str, Any]:
        """
        Trainiert das Modell auf frisch generierten synthetischen Samples.
        """
        if not SKLEARN_AVAILABLE or self.model is None:
            self.is_trained = True
            return {"status": "Fallback auf Heuristik aktiv (Scikit-Learn nicht verfügbar)"}

        x, y = self.generate_synthetic_samples(samples_per_class, block_size)
        x_arr = np.array(x)
        y_arr = np.array(y)

        x_train, x_test, y_train, y_test = train_test_split(
            x_arr, y_arr, test_size=0.25, random_state=42, stratify=y_arr
        )

        self.model.fit(x_train, y_train)
        self.is_trained = True

        # Evaluierung
        y_pred = self.model.predict(x_test)
        acc = float(accuracy_score(y_test, y_pred))
        prec, rec, f1, _ = precision_recall_fscore_support(y_test, y_pred, average="weighted")
        cm = confusion_matrix(y_test, y_pred).tolist()

        # Feature Importances berechnen
        importances: Dict[str, float] = {}
        if hasattr(self.model, "feature_importances_"):
            for name, imp in zip(self.FEATURE_NAMES, self.model.feature_importances_):
                importances[name] = float(round(imp, 4))
        elif hasattr(self.model, "coef_"):
            # Bei Logistic Regression Durchschnitt der absoluten Koeffizienten
            avg_coef = np.mean(np.abs(self.model.coef_), axis=0)
            total = float(np.sum(avg_coef)) or 1.0
            for name, coef in zip(self.FEATURE_NAMES, avg_coef):
                importances[name] = float(round(coef / total, 4))

        self.feature_importances_ = importances
        self.evaluation_metrics = {
            "accuracy": round(acc, 4),
            "precision": round(float(prec), 4),
            "recall": round(float(rec), 4),
            "f1_score": round(float(f1), 4),
            "confusion_matrix": cm,
            "samples_total": len(x),
            "test_samples": len(y_test),
            "feature_importances": importances
        }

        return self.evaluation_metrics

    def predict(self, metrics: ByteFragmentMetrics) -> ClassificationResult:
        """
        Klassifiziert ein einzelnes Fragment mit Vorhersagewahrscheinlichkeiten.
        """
        if not SKLEARN_AVAILABLE or not self.is_trained or self.model is None:
            return self.heuristic.predict(metrics)

        feat = np.array([metrics.to_feature_vector()])
        pred_cat_id = int(self.model.predict(feat)[0])
        pred_cat = DataCategory(pred_cat_id)

        # Wahrscheinlichkeiten
        if hasattr(self.model, "predict_proba"):
            proba_arr = self.model.predict_proba(feat)[0]
            # Mapping auf Klassen [0: Klartext, 1: Komprimiert, 2: Verschlüsselt]
            class_order = [DataCategory.PLAINTEXT, DataCategory.COMPRESSED, DataCategory.ENCRYPTED]
            probs = {}
            for idx, c in enumerate(class_order):
                p_val = float(proba_arr[idx]) if idx < len(proba_arr) else 0.0
                probs[c.label_de] = round(p_val, 4)
            conf = probs[pred_cat.label_de]
        else:
            conf = 0.90
            probs = {
                "Klartext": 1.0 if pred_cat == DataCategory.PLAINTEXT else 0.0,
                "Komprimiert": 1.0 if pred_cat == DataCategory.COMPRESSED else 0.0,
                "Verschlüsselt": 1.0 if pred_cat == DataCategory.ENCRYPTED else 0.0
            }

        # Ransomware-Verdacht: Klassifiziert als verschlüsselt mit hoher Konfidenz
        is_suspect = (pred_cat == DataCategory.ENCRYPTED and conf >= 0.70)

        model_display = "Random Forest (Scikit-Learn)" if self.model_type == "random_forest" else "Logistische Regression"

        return ClassificationResult(
            predicted_category=pred_cat,
            class_name=pred_cat.label_de,
            confidence=conf,
            probabilities=probs,
            metrics=metrics,
            is_ransomware_suspect=is_suspect,
            model_name=model_display
        )


def get_classifier(model_name: str = "random_forest") -> Union[MLFragmentClassifier, HeuristicClassifier]:
    """Factory-Funktion zur Instanziierung des gewünschten Klassifikators."""
    if model_name.lower() in ("heuristic", "heuristik", "rule_based"):
        return HeuristicClassifier()
    elif model_name.lower() in ("logreg", "logistic_regression", "lr"):
        return MLFragmentClassifier(model_type="logistic_regression")
    else:
        return MLFragmentClassifier(model_type="random_forest")


if __name__ == "__main__":
    # Schneller Modell-Selbsttest
    print("[Self-Test] Initialisiere Machine-Learning Klassifikator...")
    clf = MLFragmentClassifier(model_type="random_forest")
    print(f"[Self-Test] Modell trainiert! Metriken: {json.dumps(clf.evaluation_metrics, indent=2)}")

    analyzer = FragmentAnalyzer()
    test_block = os.urandom(2048)
    metrics = analyzer.analyze_fragment(test_block)
    res = clf.predict(metrics)
    print(f"[Self-Test] AES/Zufallsblock Klassifikation: {res.class_name} (Konfidenz: {res.confidence*100:.1f}%)")
    print(f"[Self-Test] Wahrscheinlichkeiten: {res.probabilities}")
