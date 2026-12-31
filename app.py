#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=============================================================================
Hochschule Niederrhein (HSNR) - Fachbereich Wirtschaftsinformatik
Bachelorarbeit: Multivariate Datenfragment-Klassifikation
Modul: app.py (Interaktives Streamlit-Web-Dashboard im HSNR Corporate Design)
=============================================================================
"""

import json
import os
import time
from typing import Dict, List

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import streamlit as st

from analyzer import ByteFragmentMetrics, FragmentAnalyzer, SlidingWindowAnalyzer
from ml_classifier import (
    DataCategory,
    HeuristicClassifier,
    MLFragmentClassifier,
    get_classifier,
)

# -----------------------------------------------------------------------------
# Streamlit Konfiguration & HSNR Corporate Design
# -----------------------------------------------------------------------------
st.set_page_config(
    page_title="HSNR | Datenfragment-Klassifikator",
    page_icon="🛡️",
    layout="wide",
    initial_sidebar_state="expanded",
)

# HSNR Farbschema Styling-Injection
HSNR_PRIMARY = "#003366"    # Dunkelblau
HSNR_SECONDARY = "#0066B3"  # Mittelblau
HSNR_ACCENT = "#3399FF"     # Hellblau
HSNR_BG = "#F8FAFC"         # Off-White

st.markdown(
    f"""
    <style>
        /* HSNR Corporate Identity Styles */
        :root {{
            --hsnr-primary: {HSNR_PRIMARY};
            --hsnr-secondary: {HSNR_SECONDARY};
            --hsnr-accent: {HSNR_ACCENT};
        }}
        .main {{
            background-color: {HSNR_BG};
        }}
        .hsnr-header {{
            background: linear-gradient(135deg, {HSNR_PRIMARY} 0%, {HSNR_SECONDARY} 100%);
            color: white;
            padding: 24px;
            border-radius: 12px;
            margin-bottom: 24px;
            box-shadow: 0 4px 14px rgba(0, 51, 102, 0.15);
        }}
        .hsnr-header h1 {{
            color: #FFFFFF !important;
            font-size: 28px;
            margin: 0;
            font-weight: 700;
        }}
        .hsnr-header p {{
            color: #E2E8F0 !important;
            margin-top: 6px;
            font-size: 14px;
        }}
        .metric-card {{
            background: white;
            padding: 16px 20px;
            border-radius: 10px;
            border-left: 5px solid {HSNR_SECONDARY};
            box-shadow: 0 2px 8px rgba(0,0,0,0.05);
            margin-bottom: 12px;
        }}
        .metric-card h3 {{
            color: #64748B;
            font-size: 13px;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-bottom: 4px;
        }}
        .metric-card p {{
            color: {HSNR_PRIMARY};
            font-size: 22px;
            font-weight: bold;
            margin: 0;
        }}
        .alert-box {{
            background-color: #FEF2F2;
            border-left: 5px solid #EF4444;
            padding: 14px 18px;
            border-radius: 8px;
            color: #991B1B;
            margin: 16px 0;
            font-weight: 600;
        }}
        .stButton>button {{
            background-color: {HSNR_PRIMARY};
            color: white;
            border-radius: 8px;
            font-weight: 600;
            border: none;
            transition: all 0.2s ease;
        }}
        .stButton>button:hover {{
            background-color: {HSNR_SECONDARY};
            color: white;
        }}
    </style>
    """,
    unsafe_allow_html=True,
)

# -----------------------------------------------------------------------------
# Session State & Initialisierung
# -----------------------------------------------------------------------------
if "rf_model" not in st.session_state:
    with st.spinner("Initialisiere Machine-Learning-Modelle (Random Forest & Logistic Regression)..."):
        st.session_state.rf_model = MLFragmentClassifier(model_type="random_forest")
        st.session_state.lr_model = MLFragmentClassifier(model_type="logistic_regression")
        st.session_state.heuristic = HeuristicClassifier()

# -----------------------------------------------------------------------------
# Sidebar Konfiguration
# -----------------------------------------------------------------------------
with st.sidebar:
    st.image("https://upload.wikimedia.org/wikipedia/commons/thumb/e/e0/Hochschule_Niederrhein_Logo.svg/320px-Hochschule_Niederrhein_Logo.svg.png", width=180)
    st.markdown("### ⚙️ Analyse-Parameter")

    block_size_label = st.selectbox(
        "Blockgröße (Fragment-Fenster)",
        options=["512 B", "1 KB (1024 B)", "2 KB (2048 B)", "4 KB (4096 B)", "8 KB (8192 B)"],
        index=2,
        help="Wissenschaftlicher Kompromiss: Kleinere Blöcke bieten höhere Ortsauflösung, größere Blöcke statistische Signifikanz."
    )
    block_size_map = {
        "512 B": 512,
        "1 KB (1024 B)": 1024,
        "2 KB (2048 B)": 2048,
        "4 KB (4096 B)": 4096,
        "8 KB (8192 B)": 8192
    }
    selected_block_size = block_size_map[block_size_label]

    overlap_pct = st.slider(
        "Fenster-Überlappung (Overlap)",
        min_value=0,
        max_value=75,
        value=0,
        step=25,
        help="Höhere Überlappung ermöglicht exakte Erkennung von Übergängen zwischen Klartext und verschlüsselten Bereichen."
    )
    step_size = int(selected_block_size * (1.0 - overlap_pct / 100.0))

    model_choice = st.radio(
        "Klassifikations-Modell",
        options=["Random Forest (Scikit-Learn)", "Logistische Regression", "Heuristik (NIST-Kriterien)"],
        index=0
    )

    st.markdown("---")
    st.markdown("### 🔬 Schwellenwerte")
    st.info("Chi²-Erwartungswert: 255.0\nKritischer Wert (p=0.01): 310.46\nEntropie-Maximum: 8.000 bit/Byte")

# -----------------------------------------------------------------------------
# Haupt-Header
# -----------------------------------------------------------------------------
st.markdown(
    """
    <div class="hsnr-header">
        <h1>Hochschule Niederrhein | Informatik</h1>
        <p>Bachelorarbeit: Multivariate Datenfragment-Klassifikation zur Unterscheidung von Klartext, komprimierten Daten (ZIP/DEFLATE) und verschlüsselten Daten (AES / Ransomware)</p>
    </div>
    """,
    unsafe_allow_html=True,
)

# Tabs
tab1, tab2, tab3, tab4 = st.tabs([
    "📈 Single-File Analyse & Sliding Window",
    "📁 Verzeichnis- & SOC-Massen-Scanner",
    "🧠 Live-Modell-Training & Benchmarking",
    "📚 Methodik & Mathematische Grundlagen"
])


def get_active_classifier():
    if "Random Forest" in model_choice:
        return st.session_state.rf_model
    elif "Logistische" in model_choice:
        return st.session_state.lr_model
    else:
        return st.session_state.heuristic


# =============================================================================
# TAB 1: Single File Sliding Window Analyse
# =============================================================================
with tab1:
    st.markdown("### 🔍 Echtzeit-Dateianalyse mit gleitendem Fenster")
    col_u1, col_u2 = st.columns([3, 1])

    with col_u1:
        uploaded_file = st.file_uploader(
            "Wähle eine beliebige Datei zur fragmentierten Analyse aus:",
            type=None,
            help="Unterstützt Executables, Dokumente, ZIPs, Roh-Dumps oder Testdateien"
        )
    with col_u2:
        st.markdown("<div style='height: 28px;'></div>", unsafe_allow_html=True)
        if st.button("🧪 Synthetische Demo-Datei laden"):
            import zlib
            p1 = ("HSNR Academic Research Plaintext Header Content\n" * 120).encode("utf-8")
            p2 = zlib.compress(("Highly repeated compressed deflate stream block " * 250).encode("utf-8"), level=9)
            p3 = os.urandom(16384)
            st.session_state["demo_bytes"] = p1 + p2 + p3
            st.session_state["demo_name"] = "hsnr_multipart_demo.bin"
            st.success("Demo-Datei generiert!")

    file_bytes = None
    file_name = ""

    if uploaded_file is not None:
        file_bytes = uploaded_file.read()
        file_name = uploaded_file.name
    elif "demo_bytes" in st.session_state:
        file_bytes = st.session_state["demo_bytes"]
        file_name = st.session_state.get("demo_name", "demo_sample.bin")

    if file_bytes:
        file_size_kb = len(file_bytes) / 1024.0
        analyzer = SlidingWindowAnalyzer(block_size=selected_block_size, step_size=step_size)
        classifier = get_active_classifier()

        with st.spinner("Führe multivariate Blockberechnungen & Klassifikation durch..."):
            start_t = time.perf_counter()
            blocks = analyzer.analyze_all(file_bytes)
            classified_results = [classifier.predict(b) for b in blocks]
            duration_ms = (time.perf_counter() - start_t) * 1000

        # Aggregation
        counts = {DataCategory.PLAINTEXT: 0, DataCategory.COMPRESSED: 0, DataCategory.ENCRYPTED: 0}
        for r in classified_results:
            counts[r.predicted_category] += 1

        total_b = max(1, len(classified_results))
        pct_plain = (counts[DataCategory.PLAINTEXT] / total_b) * 100
        pct_comp = (counts[DataCategory.COMPRESSED] / total_b) * 100
        pct_enc = (counts[DataCategory.ENCRYPTED] / total_b) * 100

        # Kennzahlen-Kacheln
        m1, m2, m3, m4, m5 = st.columns(5)
        with m1:
            st.markdown(f"<div class='metric-card'><h3>Dateigröße</h3><p>{file_size_kb:.1f} KB</p></div>", unsafe_allow_html=True)
        with m2:
            st.markdown(f"<div class='metric-card'><h3>Blöcke</h3><p>{total_b}</p></div>", unsafe_allow_html=True)
        with m3:
            st.markdown(f"<div class='metric-card'><h3>Klartext</h3><p style='color:#28a745;'>{pct_plain:.1f}%</p></div>", unsafe_allow_html=True)
        with m4:
            st.markdown(f"<div class='metric-card'><h3>Komprimiert</h3><p style='color:#f59e0b;'>{pct_comp:.1f}%</p></div>", unsafe_allow_html=True)
        with m5:
            st.markdown(f"<div class='metric-card'><h3>Verschlüsselt</h3><p style='color:#dc2626;'>{pct_enc:.1f}%</p></div>", unsafe_allow_html=True)

        if pct_enc > 30.0:
            st.markdown(
                f"<div class='alert-box'>🚨 <b>Ransomware-Warnung:</b> {pct_enc:.1f}% der Datei bestehen aus hochgradig gleichverteilten, unkorrelierten Blöcken mit maximaler Entropie (H &gt; 7.9) und Chi² &le; 310. Dies deutet stark auf kryptografische Verschlüsselung hin!</div>",
                unsafe_allow_html=True
            )

        # ---------------------------------------------------------------------
        # Interaktiver Plotly Linien-Chart
        # ---------------------------------------------------------------------
        st.markdown("#### 📊 Multivariater Profil-Verlauf (Entropie & Chi² über Datei-Offsets)")

        offsets_kb = [r.metrics.offset_start / 1024.0 for r in classified_results]
        entropies = [r.metrics.entropy for r in classified_results]
        chi2_vals = [r.metrics.chi2 for r in classified_results]
        means = [r.metrics.mean_byte for r in classified_results]
        autocorrs = [r.metrics.serial_correlation for r in classified_results]
        categories = [r.class_name for r in classified_results]

        fig = make_subplots(
            rows=2, cols=1,
            shared_xaxes=True,
            vertical_spacing=0.08,
            subplot_titles=("Shannon-Entropie (H) [Soll Verschlüsselung: 7.9 - 8.0]", "Chi-Quadrat-Wert (df=255) [Soll Verschlüsselung: 255 ± 40]"),
            row_heights=[0.55, 0.45]
        )

        # Entropie-Linie
        fig.add_trace(
            go.Scatter(
                x=offsets_kb,
                y=entropies,
                mode="lines+markers",
                name="Entropie (H)",
                line=dict(color=HSNR_PRIMARY, width=2.5),
                marker=dict(size=5, color=[
                    "#28a745" if c == "Klartext" else ("#f59e0b" if c == "Komprimiert" else "#dc2626")
                    for c in categories
                ]),
                customdata=list(zip(categories, [f"{r.confidence*100:.1f}%" for r in classified_results], means, autocorrs)),
                hovertemplate="<b>Offset:</b> %{x:.2f} KB<br><b>Entropie:</b> %{y:.4f} bit/Byte<br><b>Klasse:</b> %{customdata[0]} (%{customdata[1]})<br><b>Mittelwert:</b> %{customdata[2]:.1f}<br><b>Autokorr:</b> %{customdata[3]:.4f}<extra></extra>"
            ),
            row=1, col=1
        )

        # Schwellenwert-Linie für Entropie (7.90)
        fig.add_hline(y=7.90, line_dash="dash", line_color="#dc2626", annotation_text="Kryptografische Entropie-Schwelle (7.90)", row=1, col=1)

        # Chi2-Linie
        fig.add_trace(
            go.Scatter(
                x=offsets_kb,
                y=chi2_vals,
                mode="lines",
                name="Chi-Quadrat (χ²)",
                line=dict(color=HSNR_SECONDARY, width=2),
                hovertemplate="<b>Offset:</b> %{x:.2f} KB<br><b>Chi²:</b> %{y:.1f}<extra></extra>"
            ),
            row=2, col=1
        )

        # Chi2 Schwellenwert
        fig.add_hline(y=310.46, line_dash="dot", line_color="#2563EB", annotation_text="Gleichverteilungs-Grenze (p=0.01: 310.5)", row=2, col=1)

        fig.update_layout(
            height=500,
            template="plotly_white",
            margin=dict(l=40, r=40, t=40, b=30),
            hovermode="x unified",
            legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1)
        )
        fig.update_xaxes(title_text="Dateioffset in Kilobytes (KB)", row=2, col=1)
        st.plotly_chart(fig, use_container_width=True)

        # ---------------------------------------------------------------------
        # Detail-Tabelle der Blöcke
        # ---------------------------------------------------------------------
        st.markdown("#### 📋 Detaillierte Block-Klassifikationen")
        table_rows = [r.to_dict() for r in classified_results]
        df_results = pd.DataFrame(table_rows)

        col_f1, col_f2 = st.columns([3, 1])
        with col_f1:
            st.dataframe(
                df_results[[
                    "block_index", "offset_start", "offset_end", "predicted_class",
                    "confidence", "entropy", "chi2", "mean_byte", "serial_correlation", "is_ransomware_suspect"
                ]],
                use_container_width=True,
                height=300
            )
        with col_f2:
            st.markdown("##### 📥 Export Optionen")
            csv_data = df_results.to_csv(index=False).encode("utf-8")
            st.download_button(
                label="📄 Als CSV herunterladen",
                data=csv_data,
                file_name=f"{file_name}_analysis.csv",
                mime="text/csv"
            )
            json_data = json.dumps({"summary": {"file": file_name, "blocks": len(table_rows)}, "results": table_rows}, indent=2)
            st.download_button(
                label="📦 Als JSON herunterladen",
                data=json_data,
                file_name=f"{file_name}_analysis.json",
                mime="application/json"
            )

    else:
        st.info("💡 Bitte wähle oben eine Datei aus oder klicke auf 'Synthetische Demo-Datei laden', um die Analyse zu starten.")


# =============================================================================
# TAB 2: Verzeichnis- & SOC-Massen-Scanner
# =============================================================================
with tab2:
    st.markdown("### 📁 Batch-Verzeichnis-Scanner für SOC & Incident Response")
    st.write("Ermöglicht die simultane Massen-Triage ganzer Dateibestände zur schnellen Identifikation verschlüsselter Datenträger oder Ransomware-Infektionen.")

    uploaded_batch = st.file_uploader(
        "Dateien für den Massen-Scan hochladen (Mehrfachauswahl möglich):",
        accept_multiple_files=True
    )

    if uploaded_batch:
        batch_summary = []
        progress_bar = st.progress(0)
        clf = get_active_classifier()

        for idx, f in enumerate(uploaded_batch):
            content = f.read()
            analyzer = SlidingWindowAnalyzer(block_size=selected_block_size)
            f_blocks = analyzer.analyze_all(content)
            f_results = [clf.predict(b) for b in f_blocks]

            c_plain = sum(1 for r in f_results if r.predicted_category == DataCategory.PLAINTEXT)
            c_comp = sum(1 for r in f_results if r.predicted_category == DataCategory.COMPRESSED)
            c_enc = sum(1 for r in f_results if r.predicted_category == DataCategory.ENCRYPTED)
            total = max(1, len(f_results))

            avg_entropy = sum(r.metrics.entropy for r in f_results) / total
            enc_pct = (c_enc / total) * 100

            batch_summary.append({
                "Dateiname": f.name,
                "Größe (KB)": round(len(content) / 1024, 2),
                "Blöcke": total,
                "Klartext %": round((c_plain / total) * 100, 1),
                "Komprimiert %": round((c_comp / total) * 100, 1),
                "Verschlüsselt %": round(enc_pct, 1),
                "Ø Entropie": round(avg_entropy, 4),
                "Bedrohung": "🚨 HOCH (Ransomware)" if enc_pct > 40 else ("⚠️ MITTEL" if enc_pct > 10 else "✅ GERING")
            })
            progress_bar.progress((idx + 1) / len(uploaded_batch))

        df_batch = pd.DataFrame(batch_summary)
        st.markdown("#### 📑 Scan-Ergebnisse")
        st.dataframe(df_batch, use_container_width=True)

        col_b1, col_b2 = st.columns(2)
        with col_b1:
            fig_pie = px.pie(
                df_batch,
                names="Bedrohung",
                title="Bedrohungs-Verteilung im Verzeichnis",
                color="Bedrohung",
                color_discrete_map={
                    "🚨 HOCH (Ransomware)": "#dc2626",
                    "⚠️ MITTEL": "#f59e0b",
                    "✅ GERING": "#10b981"
                }
            )
            st.plotly_chart(fig_pie, use_container_width=True)

        with col_b2:
            st.download_button(
                "📥 SOC Triage Bericht als CSV exportieren",
                data=df_batch.to_csv(index=False),
                file_name="soc_batch_report.csv",
                mime="text/csv"
            )


# =============================================================================
# TAB 3: Model Training & Benchmarking
# =============================================================================
with tab3:
    st.markdown("### 🧠 Live-Modelltraining & Hyperparameter-Benchmarking")
    st.write("Generiere dynamische Trainingsdatensätze oder passe Trainingsparameter an, um die Klassifikator-Genauigkeit zu optimieren.")

    col_t1, col_t2 = st.columns([1, 2])

    with col_t1:
        st.markdown("#### 🛠️ Trainingskonfiguration")
        samples_per_class = st.slider("Samples pro Klasse", min_value=50, max_value=500, value=150, step=25)
        train_block_size = st.selectbox("Trainings-Blockgröße", [512, 1024, 2048, 4096], index=2)
        retrain_btn = st.button("🚀 Modell jetzt live trainieren")

    if retrain_btn:
        with st.spinner("Erzeuge synthetische Byte-Korpora und trainiere Random Forest..."):
            eval_res = st.session_state.rf_model.train_on_synthetic_data(
                samples_per_class=samples_per_class,
                block_size=train_block_size
            )
            st.session_state["last_eval"] = eval_res
            st.success("Modell erfolgreich trainiert!")

    with col_t2:
        eval_data = st.session_state.get("last_eval", st.session_state.rf_model.evaluation_metrics)
        if eval_data:
            st.markdown("#### 🎯 Evaluierungsmetriken")
            em1, em2, em3, em4 = st.columns(4)
            em1.metric("Genauigkeit (Accuracy)", f"{eval_data.get('accuracy', 1.0)*100:.1f}%")
            em2.metric("Präzision (Precision)", f"{eval_data.get('precision', 1.0)*100:.1f}%")
            em3.metric("Sensitivität (Recall)", f"{eval_data.get('recall', 1.0)*100:.1f}%")
            em4.metric("F1-Score", f"{eval_data.get('f1_score', 1.0):.4f}")

            # Confusion Matrix Heatmap
            cm = eval_data.get("confusion_matrix", [[30, 0, 0], [0, 30, 0], [0, 0, 30]])
            labels = ["Klartext", "Komprimiert", "Verschlüsselt"]
            fig_cm = px.imshow(
                cm,
                x=labels,
                y=labels,
                text_auto=True,
                labels=dict(x="Vorhergesagte Klasse", y="Wahre Klasse", color="Anzahl"),
                title="Confusion Matrix (Testdatensatz)",
                color_continuous_scale=[[0, "#E2E8F0"], [1, HSNR_PRIMARY]]
            )
            fig_cm.update_layout(height=350, margin=dict(l=20, r=20, t=40, b=20))
            st.plotly_chart(fig_cm, use_container_width=True)

            # Feature Importance Bar Chart
            feat_imp = eval_data.get("feature_importances", {})
            if feat_imp:
                df_imp = pd.DataFrame(list(feat_imp.items()), columns=["Merkmal", "Wichtigkeit"]).sort_values("Wichtigkeit", ascending=True)
                fig_imp = px.bar(
                    df_imp,
                    x="Wichtigkeit",
                    y="Merkmal",
                    orientation="h",
                    title="Feature Importance Ranking (Gini-Impurity)",
                    color="Wichtigkeit",
                    color_continuous_scale=[[0, HSNR_SECONDARY], [1, HSNR_PRIMARY]]
                )
                fig_imp.update_layout(height=350, margin=dict(l=20, r=20, t=40, b=20))
                st.plotly_chart(fig_imp, use_container_width=True)


# =============================================================================
# TAB 4: Mathematische Grundlagen & Methodik
# =============================================================================
with tab4:
    st.markdown("### 📚 Akademische Methodik & Mathematische Definitionen")
    st.markdown(
        r"""
        #### 1. Shannon-Entropie ($H$)
        Die Informationsdichte eines $N$-Byte-Fragments wird nach Claude Shannon (1948) berechnet:
        $$H = -\sum_{i=0}^{255} p_i \log_2(p_i) \quad \text{mit} \quad p_i = \frac{O_i}{N}$$
        - **Klartext:** $H \approx 3.5 - 5.5 \text{ bit/Byte}$
        - **Komprimiert (DEFLATE):** $H \approx 6.8 - 7.85 \text{ bit/Byte}$
        - **Verschlüsselt (AES):** $H \approx 7.90 - 8.00 \text{ bit/Byte}$

        #### 2. Chi-Quadrat-Anpassungstest ($\chi^2$)
        Überprüft die Nullhypothese $H_0$, dass alle 256 Bytewerte gleichverteilt auftreten ($E_i = N / 256$):
        $$\chi^2 = \sum_{i=0}^{255} \frac{(O_i - E_i)^2}{E_i}, \quad df = 255$$
        Bei kryptografischer Pseudozufallsgleichverteilung gilt: $\chi^2 \sim \mathcal{N}(255, 2 \times 255) \approx [210, 300]$.

        #### 3. Serienkorrelation ($r_1$)
        Erfasst lineare Abhängigkeiten zwischen aufeinanderfolgenden Bytes $S_i$ und $S_{i+1}$:
        $$r_1 = \frac{\sum_{i=1}^{N-1} (S_i - \mu)(S_{i+1} - \mu)}{\sum_{i=1}^N (S_i - \mu)^2}$$
        Bei Blockchiffren im CBC/GCM-Modus strebt $r_1 \to 0.0$.
        """
    )
