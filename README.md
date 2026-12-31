# Hochschule Niederrhein (HSNR) - Elektrotechnik und Informatik
## Bachelorarbeit: Multivariate Datenfragment-Klassifikation
### Unterscheidung von Klartext, komprimierten Daten (ZIP/DEFLATE) und verschlüsselten Daten (AES / Ransomware)

---

## 📖 Übersicht & Motivation

In modernen Security Operations Centern (SOC), der digitalen Forensik und der Malware-Analyse stellt die verlässliche Erkennung von verschlüsselten Datenfragmenten eine zentrale Herausforderung dar. Insbesondere moderne **Ransomware** verschlüsselt Dateien selektiv oder partiell in Blöcken (Intermittent Encryption).

Dieses Software-Framework implementiert ein multivariates statistisches Analyseverfahren auf Byte-Ebene kombiniert mit maschinellem Lernen (Scikit-Learn Random Forest & Logistische Regression), um Datenfragmente beliebiger Größe ($512\,\text{B}$ bis $8\,\text{KB}$) in drei Hauptklassen zu unterteilen:
1. **Klartext (Plaintext):** ASCII, UTF-8, Quelltexte, Logdateien, strukturierte Dokumente.
2. **Komprimierte Daten (Compressed):** DEFLATE, ZIP, GZIP, BZIP2, PNG/JPEG-Ströme.
3. **Verschlüsselte Daten (Encrypted / Ransomware):** AES-128/256-CBC/GCM, ChaCha20, Pseudozufall.

---

## 📐 Mathematisch-Statistisches Fundament (`analyzer.py`)

### 1. Shannon-Entropie ($H$)
Die Entropie misst den mittleren Informationsgehalt pro Byte:
$$H(X) = -\sum_{i=0}^{255} p_i \log_2(p_i) \quad \text{mit} \quad p_i = \frac{O_i}{N}$$
* **Wertebereich:** $0.0 \le H \le 8.0\,\text{bit/Byte}$
* **Klartext:** $3.0 - 5.8\,\text{bit/Byte}$
* **Komprimiert:** $6.8 - 7.85\,\text{bit/Byte}$
* **Kryptografisch verschlüsselt (AES):** $\ge 7.91\,\text{bit/Byte}$

### 2. Chi-Quadrat-Anpassungstest ($\chi^2$)
Testet die Nullhypothese $H_0$, dass alle 256 Bytewerte gleichverteilt auftreten ($E_i = N / 256$):
$$\chi^2 = \sum_{i=0}^{255} \frac{(O_i - E_i)^2}{E_i}, \quad df = 255$$
* **Erwartungswert bei reinem Zufall:** $\mathbb{E}[\chi^2] = 255.0$
* **Kritischer Schwellenwert:** $\chi^2_{\alpha=0.01} = 310.46$

### 3. Arithmetischer Mittelwert ($\mu$)
$$\mu = \frac{1}{N}\sum_{k=1}^N x_k \quad (\text{Sollwert bei Gleichverteilung} = 127.50)$$

### 4. Serienkorrelation 1. Ordnung ($r_1$)
Lag-1 Autokorrelation zwischen aufeinanderfolgenden Bytes $S_i$ und $S_{i+1}$:
$$r_1 = \frac{\sum_{i=1}^{N-1} (S_i - \mu)(S_{i+1} - \mu)}{\sum_{i=1}^N (S_i - \mu)^2} \quad (\text{Sollwert bei Chiffre} \approx 0.00)$$

### 5. Häufigkeits-Standardabweichung ($\sigma$)
$$\sigma = \sqrt{\frac{1}{256}\sum_{i=0}^{255}(O_i - E_i)^2}$$

---

## 🏗️ Projekt- und Modul-Architektur

```text
├── analyzer.py          # Mathematische Berechnungen & Sliding Window
├── ml_classifier.py     # Scikit-Learn Random Forest, LogReg & Heuristik
├── cli.py               # Rich CLI mit Fortschrittsbalken & Farbtabellen
├── app.py               # Streamlit Dashboard im HSNR Corporate Design (#003366)
├── requirements.txt     # Python Abhängigkeiten
└── README.md            # Dokumentation
```

---

## 🚀 Installation & Schnellstart

### 1. Python-Umgebung einrichten
```bash
# Virtuelle Umgebung erstellen (empfohlen)
python3 -m venv venv
source venv/bin/activate  # Auf Windows: venv\Scripts\activate

# Abhängigkeiten installieren
pip install -r requirements.txt
```

### 2. Command Line Interface (CLI) nutzen

```bash
# 1. Synthetische Testdatei mit 3 Datenabschnitten erstellen:
python cli.py --generate-test-file demo.bin --size-kb 64

# 2. Datei mit Random Forest und 2 KB Blockgröße analysieren:
python cli.py -f demo.bin -b 2KB --model random_forest

# 3. Analyse mit JSON und CSV Export:
python cli.py -f demo.bin -b 1KB --export-json results.json --export-csv results.csv

# 4. Modell-Benchmark durchführen:
python cli.py --benchmark
```

### 3. Streamlit Web-Dashboard starten

```bash
streamlit run app.py
```
Das Dashboard öffnet sich automatisch unter `http://localhost:8501`.

---

## 🎨 HSNR Corporate Design Spezifikation

* **Primärfarbe:** `#003366` (HSNR Dunkelblau für Titles, Hauptbuttons & Rahmen)
* **Sekundärfarbe:** `#0066B3` (Mittelblau für Diagramme & Badges)
* **Akzentfarbe:** `#3399FF` (Hellblau für Highlights)
* **Klassen-Farben:**
  * Klartext: `#28a745` (Grün)
  * Komprimiert: `#ffc107` / `#f59e0b` (Gelb/Orange)
  * Verschlüsselt / Ransomware: `#dc3545` (Rot)

---

## 🧪 Akademische Referenzen

1. **Shannon, C. E. (1948):** *A Mathematical Theory of Communication.* Bell System Technical Journal, 27(3), 379–423.
2. **Rukhin, A. et al. (2010):** *A Statistical Test Suite for Random and Pseudorandom Number Generators for Cryptographic Applications.* NIST Special Publication 800-22 Rev. 1a.
3. **Lyda, R., & Hamrock, J. (2007):** *Using Entropy Analysis to Find Encrypted and Packed Malware.* IEEE Security & Privacy, 5(2), 40–45.
4. **Hochschule Niederrhein (HSNR):** *Leitfaden zur Erstellung wissenschaftlicher Arbeiten am Fachbereich 03 Elektrotechnik und Informatik.*
