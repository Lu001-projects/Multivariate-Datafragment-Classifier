#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=============================================================================
Hochschule Niederrhein (HSNR) - Fachbereich Wirtschaftsinformatik
Bachelorarbeit: Multivariate Datenfragment-Klassifikation
Modul: analyzer.py (Mathematisch-statistisches Analyse-Backend auf Byte-Ebene)
=============================================================================

Dieses Modul implementiert multivariate statistische Metriken zur Unterscheidung
von Klartext, komprimierten Daten (ZIP/DEFLATE/GZIP) und kryptografisch
verschlüsselten Daten (AES/ChaCha20/Ransomware-Payloads) auf Block-Ebene.

Metriken:
- Shannon-Entropie (H) [0.0 - 8.0 bits/Byte]
- Chi-Quadrat-Anpassungstest (chi2) auf Gleichverteilung (df = 255)
- Arithmetischer Mittelwert (mu) [Erwartungswert bei Zufall = 127.5]
- Serienkorrelationskoeffizient 1. Ordnung (r1) [Erwartungswert bei Zufall = 0.0]
- Standardabweichung der Byte-Häufigkeiten (sigma)
- Monte-Carlo-Pi-Approximationsfehler
- Verteilungscharakteristika (ASCII-, Nullbyte- und Nicht-Druckbare Anteile)
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any, Dict, Generator, List, Optional, Sequence, Tuple, Union


@dataclass(frozen=True)
class ByteFragmentMetrics:
    """
    Unveränderlicher Datencontainer für die berechneten statistischen
    Kennzahlen eines einzelnen Datenblocks (Fragments).
    """
    block_index: int
    offset_start: int
    offset_end: int
    size_bytes: int
    entropy: float                 # Shannon-Entropie H in [0.0, 8.0]
    chi2: float                    # Chi-Quadrat-Wert bezüglich Gleichverteilung
    chi2_p_value: float            # P-Wert des Chi-Quadrat-Tests (df=255)
    mean_byte: float               # Arithmetischer Mittelwert mu in [0.0, 255.0]
    serial_correlation: float      # Serienkorrelation r1 in [-1.0, 1.0]
    std_dev: float                 # Standardabweichung sigma der Byte-Häufigkeiten
    monte_carlo_pi: float          # Geschätzter Pi-Wert über 2D-Bytepaare
    monte_carlo_error: float       # Relativer Fehler zu math.pi in Prozent
    ascii_ratio: float             # Anteil druckbarer ASCII-Zeichen [0.0, 1.0]
    zero_byte_ratio: float         # Anteil an Nullbytes (0x00)
    high_byte_ratio: float         # Anteil an Bytes >= 128 (0x80..0xFF)
    non_printable_ratio: float     # Anteil an Steuerzeichen & Nicht-ASCII

    def to_dict(self) -> Dict[str, Any]:
        """Konvertiert die Metriken in ein serialisierbares Dictionary."""
        return asdict(self)

    def to_feature_vector(self) -> List[float]:
        """
        Gibt den normalisierten 8-dimensionalen Merkmalsvektor für
        Machine-Learning-Klassifikatoren zurück:
        [entropy, chi2_norm, mean_byte_norm, serial_correlation,
         std_dev_norm, ascii_ratio, zero_byte_ratio, high_byte_ratio]
        """
        # Chi-Quadrat-Normalisierung auf [0, ~10] Skala (Log1p-Dämpfung für ML)
        chi2_norm = math.log1p(max(0.0, self.chi2)) / 10.0
        mean_norm = (self.mean_byte - 127.5) / 127.5
        std_dev_norm = min(1.0, self.std_dev / (self.size_bytes / 256.0 + 1e-6))

        return [
            self.entropy / 8.0,             # [0, 1]
            chi2_norm,                       # Gedämpfte Chi2
            mean_norm,                       # [-1, 1]
            self.serial_correlation,         # [-1, 1]
            std_dev_norm,                    # [0, 1]
            self.ascii_ratio,                # [0, 1]
            self.zero_byte_ratio,            # [0, 1]
            self.high_byte_ratio             # [0, 1]
        ]


class FragmentAnalyzer:
    """
    Hauptklasse für mathematisch-statistische Berechnungen auf Byte-Ebene.
    Entwickelt nach akademischen Standards für reproduzierbare Analysen.
    """

    # Kritische Chi-Quadrat-Schwellenwerte für df = 255 Freiheitsgrade
    CHI2_CRITICAL_90 = 284.34   # p = 0.10
    CHI2_CRITICAL_95 = 293.25   # p = 0.05
    CHI2_CRITICAL_99 = 310.46   # p = 0.01

    def __init__(self) -> None:
        """Initialisiert den Analyzer mit vorberechneten Lookup-Tabellen."""
        # ASCII druckbare Zeichen: 0x20 (Space) bis 0x7E (~), inklusive \t, \n, \r
        self._ascii_printable = set(range(0x20, 0x7F)).union({0x09, 0x0A, 0x0D})

    @staticmethod
    def calculate_byte_counts(data: Union[bytes, bytearray, Sequence[int]]) -> List[int]:
        """
        Erstellt ein 256-Elemente Histogramm der absoluten Byte-Häufigkeiten.
        """
        counts = [0] * 256
        for b in data:
            counts[b] += 1
        return counts

    @staticmethod
    def calculate_entropy(data: Union[bytes, bytearray, Sequence[int]], counts: Optional[List[int]] = None) -> float:
        """
        Berechnet die Shannon-Entropie H nach der Formel:
        H = - sum_{i=0}^{255} p_i * log2(p_i)

        Wertebereich: 0.0 (vollkommen monoton) bis 8.0 (maximal zufällig/gleichverteilt).
        """
        n = len(data)
        if n == 0:
            return 0.0

        if counts is None:
            counts = FragmentAnalyzer.calculate_byte_counts(data)

        entropy = 0.0
        log2 = math.log2
        for count in counts:
            if count > 0:
                p = count / n
                entropy -= p * log2(p)

        # Sicherstellen, dass Rundungsfehler 8.0 nicht überschreiten
        return max(0.0, min(8.0, float(entropy)))

    @staticmethod
    def calculate_chi_square(data: Union[bytes, bytearray, Sequence[int]], counts: Optional[List[int]] = None) -> Tuple[float, float]:
        """
        Führt den Chi-Quadrat-Anpassungstest (Pearson's Chi-Square Goodness-of-Fit)
        gegen die theoretische Gleichverteilung durch:
        chi2 = sum_{i=0}^{255} (O_i - E_i)^2 / E_i  mit E_i = N / 256

        Rückgabe: (chi2_wert, approximierter_p_wert)
        df = 255 Freiheitsgrade.
        """
        n = len(data)
        if n == 0:
            return 0.0, 1.0

        if counts is None:
            counts = FragmentAnalyzer.calculate_byte_counts(data)

        expected = n / 256.0
        if expected <= 0.0:
            return 0.0, 1.0

        chi2 = 0.0
        for count in counts:
            diff = count - expected
            chi2 += (diff * diff) / expected

        # Wilson-Hilferty / Z-Transformation Approximation für Chi2-P-Wert bei df=255
        df = 255.0
        z = (math.pow(chi2 / df, 1.0 / 3.0) - (1.0 - 2.0 / (9.0 * df))) / math.sqrt(2.0 / (9.0 * df))
        # Standard Normal CDF Komplement (Erf-Approximation)
        p_val = 0.5 * math.erfc(z / math.sqrt(2.0))
        p_val = max(0.0, min(1.0, float(p_val)))

        return float(chi2), float(p_val)

    @staticmethod
    def calculate_mean(data: Union[bytes, bytearray, Sequence[int]]) -> float:
        """
        Berechnet den arithmetischen Mittelwert aller Byte-Werte:
        mu = 1/N * sum_{k=1}^N x_k

        Erwartungswert bei gleichverteilten Bytes (z.B. AES): 127.5
        """
        n = len(data)
        if n == 0:
            return 0.0
        return float(sum(data)) / n

    @staticmethod
    def calculate_serial_correlation(data: Union[bytes, bytearray, Sequence[int]], mean_val: Optional[float] = None) -> float:
        """
        Berechnet die Serienkorrelation 1. Ordnung (Lag-1 Autokorrelation)
        zwischen aufeinanderfolgenden Bytes S_i und S_{i+1}:
        r1 = sum_{i=1}^{N-1} (S_i - mu) * (S_{i+1} - mu) / sum_{i=1}^N (S_i - mu)^2

        Erwartungswert bei kryptografischen Zufallsdaten: ~0.0
        """
        n = len(data)
        if n <= 1:
            return 0.0

        if mean_val is None:
            mean_val = FragmentAnalyzer.calculate_mean(data)

        numerator = 0.0
        denominator = 0.0

        # Vorab-Berechnung der Abweichungen
        deviations = [float(b) - mean_val for b in data]

        for i in range(n - 1):
            numerator += deviations[i] * deviations[i + 1]

        for dev in deviations:
            denominator += dev * dev

        if abs(denominator) < 1e-12:
            return 0.0

        r1 = numerator / denominator
        # Begrenzung auf mathematischen Wertebereich [-1.0, 1.0]
        return max(-1.0, min(1.0, float(r1)))

    @staticmethod
    def calculate_std_dev(data: Union[bytes, bytearray, Sequence[int]], counts: Optional[List[int]] = None) -> float:
        """
        Berechnet die Standardabweichung (sigma) der Byte-Häufigkeiten
        vom Erwartungswert E = N / 256:
        sigma = sqrt( 1/256 * sum_{i=0}^{255} (O_i - E)^2 )
        """
        n = len(data)
        if n == 0:
            return 0.0

        if counts is None:
            counts = FragmentAnalyzer.calculate_byte_counts(data)

        expected = n / 256.0
        variance = sum((c - expected) ** 2 for c in counts) / 256.0
        return float(math.sqrt(variance))

    @staticmethod
    def calculate_monte_carlo_pi(data: Union[bytes, bytearray, Sequence[int]]) -> Tuple[float, float]:
        """
        Führt einen 2D-Monte-Carlo-Zufallstest durch, indem aufeinanderfolgende
        Byte-Paare als (X, Y) Koordinaten im Einheitsquadrat interpretiert werden.
        Testet, ob Punkte im Viertelkreis x^2 + y^2 <= 1.0 liegen.

        Rückgabe: (geschätztes_pi, fehler_in_prozent)
        """
        n = len(data)
        pairs_count = n // 2
        if pairs_count == 0:
            return 0.0, 100.0

        in_circle = 0
        for i in range(0, pairs_count * 2, 2):
            x = (data[i] + 0.5) / 256.0
            y = (data[i + 1] + 0.5) / 256.0
            if (x * x + y * y) <= 1.0:
                in_circle += 1

        estimated_pi = 4.0 * in_circle / pairs_count
        error_pct = abs(estimated_pi - math.pi) / math.pi * 100.0
        return float(estimated_pi), float(error_pct)

    def analyze_fragment(
        self,
        data: Union[bytes, bytearray, Sequence[int]],
        block_index: int = 0,
        offset_start: int = 0,
        offset_end: Optional[int] = None
    ) -> ByteFragmentMetrics:
        """
        Führt die vollständige multivariate statistische Analyse für einen
        Datenblock durch und liefert ein ByteFragmentMetrics-Objekt.
        """
        n = len(data)
        if offset_end is None:
            offset_end = offset_start + n

        if n == 0:
            return ByteFragmentMetrics(
                block_index=block_index,
                offset_start=offset_start,
                offset_end=offset_end,
                size_bytes=0,
                entropy=0.0,
                chi2=0.0,
                chi2_p_value=1.0,
                mean_byte=0.0,
                serial_correlation=0.0,
                std_dev=0.0,
                monte_carlo_pi=0.0,
                monte_carlo_error=100.0,
                ascii_ratio=0.0,
                zero_byte_ratio=0.0,
                high_byte_ratio=0.0,
                non_printable_ratio=0.0
            )

        counts = self.calculate_byte_counts(data)
        entropy = self.calculate_entropy(data, counts)
        chi2, chi2_p = self.calculate_chi_square(data, counts)
        mean_val = self.calculate_mean(data)
        r1 = self.calculate_serial_correlation(data, mean_val)
        sigma = self.calculate_std_dev(data, counts)
        mc_pi, mc_err = self.calculate_monte_carlo_pi(data)

        # Byte-Kategorien-Anteile
        ascii_count = sum(1 for b in data if b in self._ascii_printable)
        zero_count = counts[0]
        high_byte_count = sum(counts[128:256])

        ascii_ratio = ascii_count / n
        zero_ratio = zero_count / n
        high_ratio = high_byte_count / n
        non_printable_ratio = 1.0 - ascii_ratio

        return ByteFragmentMetrics(
            block_index=block_index,
            offset_start=offset_start,
            offset_end=offset_end,
            size_bytes=n,
            entropy=entropy,
            chi2=chi2,
            chi2_p_value=chi2_p,
            mean_byte=mean_val,
            serial_correlation=r1,
            std_dev=sigma,
            monte_carlo_pi=mc_pi,
            monte_carlo_error=mc_err,
            ascii_ratio=ascii_ratio,
            zero_byte_ratio=zero_ratio,
            high_byte_ratio=high_ratio,
            non_printable_ratio=non_printable_ratio
        )


class SlidingWindowAnalyzer:
    """
    Führt gleitende Fensteranalysen (Sliding Window) über kontinuierliche
    Dateien oder Byte-Streams zur Erkennung abrupter Entropieänderungen
    (z.B. Beginn einer verschlüsselten Ransomware-Payload) durch.
    """

    def __init__(self, block_size: int = 2048, step_size: Optional[int] = None) -> None:
        """
        :param block_size: Fenstergröße in Bytes (Standard: 2048 = 2 KB)
        :param step_size: Schrittweite des Fensters (Standard: block_size = disjunkt)
        """
        self.block_size = max(64, int(block_size))
        self.step_size = max(16, int(step_size if step_size is not None else block_size))
        self.analyzer = FragmentAnalyzer()

    def analyze_bytes(
        self,
        data: bytes,
        yield_progress: bool = False
    ) -> Generator[ByteFragmentMetrics, None, None]:
        """
        Generator zur sequentiellen Blockanalyse.
        """
        total_len = len(data)
        if total_len == 0:
            return

        block_idx = 0
        offset = 0

        while offset < total_len:
            end_offset = min(offset + self.block_size, total_len)
            block = data[offset:end_offset]

            metrics = self.analyzer.analyze_fragment(
                block,
                block_index=block_idx,
                offset_start=offset,
                offset_end=end_offset
            )
            yield metrics

            block_idx += 1
            offset += self.step_size

            # Abbruchbedingung bei nicht überlappenden Fenstern am Dateiende
            if self.step_size >= self.block_size and offset >= total_len:
                break

    def analyze_all(self, data: bytes) -> List[ByteFragmentMetrics]:
        """
        Führt die Analyse über den gesamten Datenstrom aus und liefert eine Liste.
        """
        return list(self.analyze_bytes(data))


if __name__ == "__main__":
    # Schneller Selbsttest
    import os
    import zlib

    test_analyzer = FragmentAnalyzer()

    # 1. Klartext
    sample_text = ("Hochschule Niederrhein Cybersecurity Research Group\n" * 40).encode("utf-8")
    m_text = test_analyzer.analyze_fragment(sample_text)
    print(f"[Self-Test] Klartext:      Entropie={m_text.entropy:.3f}, Chi2={m_text.chi2:.1f}, Mean={m_text.mean_byte:.1f}")

    # 2. Komprimiert
    sample_zip = zlib.compress(sample_text, level=9)
    m_zip = test_analyzer.analyze_fragment(sample_zip)
    print(f"[Self-Test] Komprimiert:   Entropie={m_zip.entropy:.3f}, Chi2={m_zip.chi2:.1f}, Mean={m_zip.mean_byte:.1f}")

    # 3. Verschlüsselt (simuliert durch Pseudozufall)
    sample_enc = os.urandom(len(sample_text))
    m_enc = test_analyzer.analyze_fragment(sample_enc)
    print(f"[Self-Test] Verschlüsselt: Entropie={m_enc.entropy:.3f}, Chi2={m_enc.chi2:.1f}, Mean={m_enc.mean_byte:.1f}")
