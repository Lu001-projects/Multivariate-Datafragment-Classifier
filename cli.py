#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
=============================================================================
Hochschule Niederrhein (HSNR) - Fachbereich Wirtschaftsinformatik
Bachelorarbeit: Multivariate Datenfragment-Klassifikation
Modul: cli.py (Professionelles Rich-basiertes Command-Line-Interface)
=============================================================================

Aufruf-Beispiele:
  python cli.py -f sample.bin -b 2048 --model random_forest
  python cli.py --generate-test-file test_sample.bin --size-kb 64
  python cli.py -f sample.bin --export-json results.json --export-csv results.csv
  python cli.py --scan-dir ./data --model logistic_regression
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
import zlib
from pathlib import Path
from typing import List, Optional

from analyzer import ByteFragmentMetrics, FragmentAnalyzer, SlidingWindowAnalyzer
from ml_classifier import (
    DataCategory,
    HeuristicClassifier,
    MLFragmentClassifier,
    get_classifier,
)

# Rich-Import mit robustem Fallback
try:
    from rich import print as rprint
    from rich.box import ROUNDED
    from rich.console import Console
    from rich.panel import Panel
    from rich.progress import (
        BarColumn,
        MofNCompleteColumn,
        Progress,
        SpinnerColumn,
        TextColumn,
        TimeElapsedColumn,
        TimeRemainingColumn,
    )
    from rich.table import Table
    from rich.text import Text
    RICH_AVAILABLE = True
except ImportError:
    RICH_AVAILABLE = False
    Console = None  # type: ignore


def create_synthetic_demo_file(output_path: str, size_kb: int = 64) -> str:
    """
    Erstellt eine realistische Testdatei mit drei distinkten Abschnitten:
    1. Klartext-Abschnitt (Header, Metadaten, Logs)
    2. Komprimierter Abschnitt (ZIP/DEFLATE Payload)
    3. AES-verschlüsselter Abschnitt (Ransomware-Simulation)
    """
    total_bytes = size_kb * 1024
    part_size = total_bytes // 3

    # 1. Klartext
    header = (
        "HSNR CYBERSECURITY LAB - BACHELORARBEIT DATENFRAGMENT-ANALYSE\n"
        "Datum: 2026-08-21 | Hochschule Niederrhein\n"
        "Audit Log Stream: System Normal Execution Status 200 OK\n"
    )
    text_corpus = (header + "A" * 60 + "\n" + "User admin login from 10.0.0.1\n") * 100
    p1 = (text_corpus.encode("utf-8") * ((part_size // len(text_corpus)) + 2))[:part_size]

    # 2. Komprimiert (Zlib)
    comp_raw = ("The Hochschule Niederrhein research in network anomaly detection and cryptography " * 200).encode("utf-8")
    compressed = zlib.compress(comp_raw, level=9)
    p2 = (compressed * ((part_size // len(compressed)) + 2))[:part_size]

    # 3. Verschlüsselt (AES / Random)
    p3 = os.urandom(total_bytes - len(p1) - len(p2))

    full_data = p1 + p2 + p3
    with open(output_path, "wb") as f:
        f.write(full_data)

    return output_path


def parse_block_size(val: str) -> int:
    """Parst Blockgrößenangaben wie 512, 1KB, 2KB, 4KB, 8KB, 1M."""
    val_clean = val.strip().upper()
    if val_clean.endswith("KB") or val_clean.endswith("K"):
        num = float(val_clean.replace("KB", "").replace("K", ""))
        return int(num * 1024)
    elif val_clean.endswith("MB") or val_clean.endswith("M"):
        num = float(val_clean.replace("MB", "").replace("M", ""))
        return int(num * 1024 * 1024)
    elif val_clean.endswith("B"):
        return int(val_clean.replace("B", ""))
    return int(val_clean)


def run_cli_analysis(
    file_path: str,
    block_size: int = 2048,
    step_size: Optional[int] = None,
    model_name: str = "random_forest",
    export_json: Optional[str] = None,
    export_csv: Optional[str] = None,
    max_table_rows: int = 40
) -> None:
    console = Console() if RICH_AVAILABLE else None

    # HSNR Header
    if console:
        header_text = Text()
        header_text.append("HOCHSCHULE NIEDERRHEIN (HSNR)\n", style="bold #0066B3")
        header_text.append("Multivariate Datenfragment-Klassifikation (Bachelorarbeit)\n", style="bold white")
        header_text.append("Klartext (Plain) vs. Komprimiert (ZIP) vs. Verschlüsselt (AES/Ransomware)", style="#3399FF")
        console.print(Panel(header_text, border_style="#003366", box=ROUNDED))
    else:
        print("=" * 70)
        print("HSNR - Multivariate Datenfragment-Klassifikation")
        print("=" * 70)

    if not os.path.exists(file_path):
        if console:
            console.print(f"[bold red]Fehler: Datei '{file_path}' wurde nicht gefunden![/bold red]")
        else:
            print(f"Fehler: Datei '{file_path}' existiert nicht!")
        sys.exit(1)

    file_size = os.path.getsize(file_path)
    if console:
        console.print(f"[cyan]Analysiere:[/cyan] [bold]{file_path}[/bold] ({file_size / 1024:.2f} KB)")
        console.print(f"[cyan]Parameter:[/cyan] Blockgröße = [bold]{block_size} B[/bold], Modell = [bold]{model_name}[/bold]")
        console.print("")

    with open(file_path, "rb") as f:
        file_bytes = f.read()

    window_analyzer = SlidingWindowAnalyzer(block_size=block_size, step_size=step_size)
    classifier = get_classifier(model_name)

    results = []
    category_counts = {
        DataCategory.PLAINTEXT: 0,
        DataCategory.COMPRESSED: 0,
        DataCategory.ENCRYPTED: 0
    }

    start_time = time.perf_counter()

    # Rich Progress Bar
    if console:
        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            BarColumn(complete_style="#0066B3", finished_style="#28a745"),
            MofNCompleteColumn(),
            TimeElapsedColumn(),
            TimeRemainingColumn(),
            console=console
        ) as progress:
            blocks = list(window_analyzer.analyze_bytes(file_bytes))
            task = progress.add_task("[bold #003366]Klassifiziere Datenblöcke...", total=len(blocks))

            for metric in blocks:
                res = classifier.predict(metric)
                results.append(res)
                category_counts[res.predicted_category] += 1
                progress.advance(task)
    else:
        blocks = list(window_analyzer.analyze_bytes(file_bytes))
        for metric in blocks:
            res = classifier.predict(metric)
            results.append(res)
            category_counts[res.predicted_category] += 1

    elapsed = time.perf_counter() - start_time
    throughput_mb = (file_size / (1024 * 1024)) / (elapsed + 1e-6)

    # Ergebnistabelle formatieren
    if console:
        table = Table(
            title=f"Block-Klassifikations-Ergebnisse ({len(results)} Blöcke)",
            box=ROUNDED,
            header_style="bold #003366",
            border_style="#0066B3"
        )
        table.add_column("Block", justify="right", style="cyan", width=6)
        table.add_column("Offset", justify="left", width=16)
        table.add_column("Klassifikation", justify="center", width=22)
        table.add_column("Konfidenz", justify="right", width=10)
        table.add_column("Entropie (H)", justify="right", width=12)
        table.add_column("Chi² (df=255)", justify="right", width=12)
        table.add_column("Mittelwert (μ)", justify="right", width=14)
        table.add_column("Autokorr (r1)", justify="right", width=13)
        table.add_column("Status / Alert", justify="center", width=16)

        display_results = results[:max_table_rows]
        for res in display_results:
            m = res.metrics
            offset_str = f"0x{m.offset_start:06X}-0x{m.offset_end:06X}"

            if res.predicted_category == DataCategory.PLAINTEXT:
                class_styled = f"[bold green]{res.class_name}[/bold green]"
                alert_styled = "[green]Normal (Text)[/green]"
            elif res.predicted_category == DataCategory.COMPRESSED:
                class_styled = f"[bold yellow]{res.class_name}[/bold yellow]"
                alert_styled = "[yellow]Strukturiert[/yellow]"
            else:
                class_styled = f"[bold red]{res.class_name}[/bold red]"
                alert_styled = "[bold white on red] ⚠ RANSOMWARE [/bold white on red]" if res.is_ransomware_suspect else "[red]Verschlüsselt[/red]"

            table.add_row(
                str(m.block_index),
                offset_str,
                class_styled,
                f"{res.confidence * 100:.1f}%",
                f"{m.entropy:.4f}",
                f"{m.chi2:.1f}",
                f"{m.mean_byte:.2f}",
                f"{m.serial_correlation:+.4f}",
                alert_styled
            )

        console.print(table)
        if len(results) > max_table_rows:
            console.print(f"[dim italic]... {len(results) - max_table_rows} weitere Blöcke analysiert (Vollständiger Export via --export-json/--export-csv möglich)[/dim italic]")

        # Zusammenfassungs-Panel
        total_blocks = max(1, len(results))
        pct_plain = (category_counts[DataCategory.PLAINTEXT] / total_blocks) * 100
        pct_comp = (category_counts[DataCategory.COMPRESSED] / total_blocks) * 100
        pct_enc = (category_counts[DataCategory.ENCRYPTED] / total_blocks) * 100

        summary_text = (
            f"[bold]Gesamtgröße:[/bold] {file_size / 1024:.2f} KB | [bold]Blöcke:[/bold] {total_blocks} | [bold]Durchsatz:[/bold] {throughput_mb:.2f} MB/s | [bold]Dauer:[/bold] {elapsed*1000:.1f} ms\n"
            f"[bold green]Klartext:[/bold green] {category_counts[DataCategory.PLAINTEXT]} Blöcke ({pct_plain:.1f}%) | "
            f"[bold yellow]Komprimiert:[/bold yellow] {category_counts[DataCategory.COMPRESSED]} Blöcke ({pct_comp:.1f}%) | "
            f"[bold red]Verschlüsselt/Ransomware:[/bold red] {category_counts[DataCategory.ENCRYPTED]} Blöcke ({pct_enc:.1f}%)\n"
        )

        if pct_enc > 30.0:
            summary_text += "\n[bold white on red] BEFUND: Kritisch hoher Anteil verschlüsselter Datenfragmente erkannt (Möglicher Ransomware-Befall)! [/bold white on red]"
        else:
            summary_text += "\n[bold green] BEFUND: Keine signifikante flächendeckende Verschlüsselungs-Aktivität erkannt. [/bold green]"

        console.print(Panel(summary_text, title="Statistische Gesamtauswertung & Bedrohungs-Score", border_style="#003366", box=ROUNDED))

    else:
        # Fallback Standard Print
        print(f"\nErgebnis: {len(results)} Blöcke analysiert in {elapsed:.3f}s ({throughput_mb:.2f} MB/s)")
        print(f"Klartext: {category_counts[DataCategory.PLAINTEXT]} | Komprimiert: {category_counts[DataCategory.COMPRESSED]} | Verschlüsselt: {category_counts[DataCategory.ENCRYPTED]}")

    # Exporte
    if export_json:
        export_data = {
            "meta": {
                "file_path": file_path,
                "file_size_bytes": file_size,
                "block_size_bytes": block_size,
                "model": model_name,
                "analysis_duration_seconds": round(elapsed, 4),
                "throughput_mb_s": round(throughput_mb, 2)
            },
            "summary": {
                "total_blocks": len(results),
                "plaintext_blocks": category_counts[DataCategory.PLAINTEXT],
                "compressed_blocks": category_counts[DataCategory.COMPRESSED],
                "encrypted_blocks": category_counts[DataCategory.ENCRYPTED],
                "encrypted_percentage": round(pct_enc, 2)
            },
            "blocks": [r.to_dict() for r in results]
        }
        with open(export_json, "w", encoding="utf-8") as f:
            json.dump(export_data, f, indent=2)
        if console:
            console.print(f"[bold green]✓ JSON-Export erfolgreich:[/bold green] {export_json}")

    if export_csv:
        fieldnames = [
            "block_index", "offset_start", "offset_end", "predicted_class",
            "predicted_category_id", "confidence", "prob_plaintext",
            "prob_compressed", "prob_encrypted", "entropy", "chi2",
            "mean_byte", "serial_correlation", "is_ransomware_suspect", "model_name"
        ]
        with open(export_csv, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
            writer.writeheader()
            for r in results:
                writer.writerow(r.to_dict())
        if console:
            console.print(f"[bold green]✓ CSV-Export erfolgreich:[/bold green] {export_csv}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="HSNR Cybersecurity - Multivariate Datenfragment-Klassifikation (Klartext vs. Komprimiert vs. Verschlüsselt)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Beispiel: python cli.py -f sample.bin -b 2KB --model random_forest"
    )

    parser.add_argument("-f", "--file", type=str, help="Pfad zur zu analysierenden Binär- oder Textdatei")
    parser.add_argument("-b", "--block-size", type=str, default="2048", help="Blockgröße (z.B. 512, 1KB, 2KB, 4KB, 8KB, Standard: 2048)")
    parser.add_argument("-s", "--step-size", type=str, default=None, help="Schrittweite für Sliding Window (Standard: gleich Blockgröße)")
    parser.add_argument(
        "-m", "--model",
        type=str,
        default="random_forest",
        choices=["random_forest", "logistic_regression", "heuristic"],
        help="Zu verwendendes Klassifikationsmodell (Standard: random_forest)"
    )
    parser.add_argument("--export-json", type=str, help="Pfad zum Exportieren der Ergebnisse als JSON")
    parser.add_argument("--export-csv", type=str, help="Pfad zum Exportieren der Ergebnisse als CSV")
    parser.add_argument("--generate-test-file", type=str, help="Generiert eine synthetische Testdatei mit Klartext, ZIP & AES")
    parser.add_argument("--size-kb", type=int, default=64, help="Größe der Testdatei in KB (Standard: 64)")
    parser.add_argument("--benchmark", action="store_true", help="Führt einen Modell-Benchmark und Genauigkeitstest durch")

    args = parser.parse_args()

    if args.generate_test_file:
        created = create_synthetic_demo_file(args.generate_test_file, size_kb=args.size_kb)
        print(f"[HSNR Generator] Synthetische Testdatei erfolgreich erstellt: {created} ({args.size_kb} KB)")
        return

    if args.benchmark:
        print("[HSNR Benchmark] Starte Evaluierung aller Modelle...")
        for m_name in ["heuristic", "logistic_regression", "random_forest"]:
            clf = get_classifier(m_name)
            if hasattr(clf, "evaluation_metrics") and clf.evaluation_metrics:
                print(f"Modell '{m_name}': Genauigkeit={clf.evaluation_metrics.get('accuracy', 'N/A')}, F1={clf.evaluation_metrics.get('f1_score', 'N/A')}")
            else:
                print(f"Modell '{m_name}': Regelbasierter Hypothesen-Klassifikator (NIST SP 800-22)")
        return

    if not args.file:
        # Falls keine Datei angegeben wurde, automatisch eine Demo-Datei generieren und analysieren
        demo_file = "demo_sample.bin"
        if not os.path.exists(demo_file):
            create_synthetic_demo_file(demo_file, size_kb=32)
        args.file = demo_file

    b_size = parse_block_size(args.block_size)
    s_size = parse_block_size(args.step_size) if args.step_size else None

    run_cli_analysis(
        file_path=args.file,
        block_size=b_size,
        step_size=s_size,
        model_name=args.model,
        export_json=args.export_json,
        export_csv=args.export_csv
    )


if __name__ == "__main__":
    main()
