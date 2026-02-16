import typer
from pathlib import Path
from typing import Optional
from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from siginfo.parser import inspect_sigmf, inspect_raw
from siginfo.models import SignalRecordingInfo, ValidationStatus

app = typer.Typer(help="MediaInfo for RF recordings.")
console = Console()

def print_info_rich(info: SignalRecordingInfo):
    """Prints a beautiful summary of the recording."""
    
    # Header
    console.print(f"\n[bold cyan]SigInfo[/bold cyan]\n")
    
    console.print(f"File: [bold]{info.file.filename}[/bold]")
    console.print(f"Format: {info.file.container}")
    if info.metadata.sigmf_version.value:
        console.print(f"SigMF: {info.metadata.sigmf_version.value}")
    console.print(f"Size: {info.file.size_bytes / (1024**3):.2f} GB")
    console.print("")

    # Encoding
    console.print("[bold yellow]Encoding[/bold yellow]")
    enc = info.encoding
    console.print(f"Datatype: {enc.datatype.value} ({enc.datatype.provenance.value})")
    if enc.bytes_per_sample.value:
        cpx_str = "complex" if enc.is_complex.value else "real"
        console.print(f"{enc.bytes_per_sample.value} bytes/{cpx_str} sample")
    if enc.channels.value:
        console.print(f"{enc.channels.value} channels")
    console.print("")

    # Sampling
    console.print("[bold yellow]Sampling[/bold yellow]")
    samp = info.sampling
    if samp.sample_rate.value:
        console.print(f"{samp.sample_rate.value / 1e6:.3f} MS/s ({samp.sample_rate.provenance.value})")
    else:
        console.print("Sample rate: UNKNOWN")
        
    if samp.sample_count.value:
        console.print(f"{samp.sample_count.value:,} samples")
    else:
        console.print("Samples: UNKNOWN")
        
    if samp.duration_seconds.value:
        h = int(samp.duration_seconds.value // 3600)
        m = int((samp.duration_seconds.value % 3600) // 60)
        s = samp.duration_seconds.value % 60
        console.print(f"Duration: {h:02d}:{m:02d}:{s:06.3f}")
    else:
        console.print("Duration: UNKNOWN")
    console.print("")

    # RF
    console.print("[bold yellow]RF[/bold yellow]")
    rf = info.rf
    if rf.center_frequencies.value:
        freqs = [f"{f / 1e6:.3f} MHz" for f in rf.center_frequencies.value]
        console.print(f"Center frequency: {', '.join(freqs)} ({rf.center_frequencies.provenance.value})")
    else:
        console.print("Center frequency: UNKNOWN")
        
    if rf.absolute_nominal_span.value:
        console.print(f"Nominal sampled span: {rf.absolute_nominal_span.value}")
    elif samp.nyquist_information.value:
        console.print(f"Nyquist frequency: {samp.nyquist_information.value}")
    console.print("")
    
    # Time
    console.print("[bold yellow]Time[/bold yellow]")
    time = info.time
    if time.start.value:
        console.print(f"Start: {time.start.value}")
    else:
        console.print("Start: UNKNOWN")
    console.print("")
    
    # Integrity
    if info.integrity.checks:
        console.print("[bold yellow]Integrity[/bold yellow]")
        for check in info.integrity.checks:
            color = "green" if check.status == ValidationStatus.VALID else "red"
            console.print(f"[{color}]{check.name}: {check.status.value}[/{color}]")
            if check.message:
                console.print(f"  {check.message}")
        console.print("")


@app.command()
def inspect(
    path: Path = typer.Argument(..., help="Path to recording (.sigmf-meta, .sigmf-data, or raw file)"),
    datatype: Optional[str] = typer.Option(None, help="Raw datatype assumption (e.g. cu8)"),
    sample_rate: Optional[float] = typer.Option(None, help="Raw sample rate in Hz"),
    center_frequency: Optional[float] = typer.Option(None, help="Raw center frequency in Hz"),
    json_output: bool = typer.Option(False, "--json", help="Output JSON instead of summary"),
    do_verify_hash: bool = typer.Option(False, "--verify-hash", help="Verify SHA-512 hash if present")
):
    if not path.exists():
        console.print(f"[red]Error: File not found: {path}[/red]")
        raise typer.Exit(code=1)
        
    if path.is_dir():
        console.print(f"[bold cyan]SigInfo Batch Inspection[/bold cyan]: {path}\n")
        table = Table(show_header=True, header_style="bold magenta")
        table.add_column("Filename")
        table.add_column("Format")
        table.add_column("Datatype")
        table.add_column("Sample Rate")
        table.add_column("Duration")
        table.add_column("Size")
        table.add_column("Status")
        
        for child in sorted(path.iterdir()):
            if child.is_file() and child.suffix in [".sigmf-meta", ".sigmf-data", ".cu8", ".raw", ".bin", ".dat"]:
                if child.suffix == ".sigmf-data" and child.with_suffix(".sigmf-meta").exists():
                    continue # will be processed via meta
                    
                row_name = child.name
                try:
                    if child.suffix == ".sigmf-meta":
                        info = inspect_sigmf(child)
                    else:
                        if not datatype or not sample_rate:
                            # skip raw if no info
                            table.add_row(row_name, "Raw", "UNKNOWN", "UNKNOWN", "UNKNOWN", f"{child.stat().st_size / (1024**3):.2f} GB", "[yellow]Needs args[/yellow]")
                            continue
                        info = inspect_raw(child, datatype, sample_rate, center_frequency)
                        
                    enc = info.encoding.datatype.value or "UNKNOWN"
                    sr = f"{info.sampling.sample_rate.value / 1e6:.3f} MS/s" if info.sampling.sample_rate.value else "UNKNOWN"
                    dur = f"{info.sampling.duration_seconds.value:.2f} s" if info.sampling.duration_seconds.value else "UNKNOWN"
                    size = f"{info.file.size_bytes / (1024**3):.2f} GB"
                    
                    status = "[green]OK[/green]"
                    for chk in info.integrity.checks:
                        if chk.status != ValidationStatus.VALID:
                            status = "[red]ERROR[/red]"
                            break
                            
                    table.add_row(row_name, info.file.container, enc, sr, dur, size, status)
                except Exception as e:
                    table.add_row(row_name, "ERROR", "-", "-", "-", "-", f"[red]{e}[/red]")
                    
        console.print(table)
        return

    is_sigmf = path.suffix in [".sigmf-meta", ".sigmf-data"]
    is_collection = path.suffix == ".sigmf-collection"
    is_archive = path.suffix == ".sigmf"
    
    try:
        if is_sigmf:
            meta_path = path.with_suffix(".sigmf-meta")
            if not meta_path.exists():
                console.print(f"[red]Error: SigMF metadata not found at {meta_path}[/red]")
                raise typer.Exit(code=2)
            info = inspect_sigmf(meta_path)
            if do_verify_hash:
                from siginfo.hash import verify_hash
                verify_hash(info)
        elif is_collection:
            from siginfo.archive import inspect_collection
            info = inspect_collection(path)
        elif is_archive:
            from siginfo.archive import inspect_archive
            info = inspect_archive(path)
        else:
            if not datatype or not sample_rate:
                console.print("[yellow]Raw recording requires --datatype and --sample-rate.[/yellow]")
                raise typer.Exit(code=1)
            info = inspect_raw(path, datatype, sample_rate, center_frequency)
            
        if json_output:
            print(info.model_dump_json(indent=2))
        else:
            print_info_rich(info)
            
    except Exception as e:
        import traceback
        console.print(f"[red]Inspection failed: {e}[/red]")
        console.print(traceback.format_exc())
        raise typer.Exit(code=2)


@app.command()
def demo():
    """Generates synthetic fixtures to demonstrate SigInfo."""
    console.print("Generating demo fixtures...")
    demo_dir = Path("demo_fixtures")
    demo_dir.mkdir(exist_ok=True)
    
    # 1. SigMF cu8
    cu8_meta = demo_dir / "demo1.sigmf-meta"
    cu8_data = demo_dir / "demo1.sigmf-data"
    
    meta1 = {
        "global": {
            "core:datatype": "cu8",
            "core:sample_rate": 2400000,
            "core:version": "1.0.0"
        },
        "captures": [
            {
                "core:sample_start": 0,
                "core:frequency": 1420000000
            }
        ],
        "annotations": []
    }
    import json
    with open(cu8_meta, "w") as f:
        json.dump(meta1, f, indent=2)
    with open(cu8_data, "wb") as f:
        f.write(b'\x00' * 4800000) # 2.4M samples (1 second at 2 bytes/sample)
        
    console.print(f"Created {cu8_meta.name} and {cu8_data.name} (SigMF cu8, 1 second)")

    # 2. Raw cu8
    raw_cu8 = demo_dir / "mystery.cu8"
    with open(raw_cu8, "wb") as f:
        f.write(b'\x00' * 9600000) # 4.8M samples (2 seconds at 2.4MS/s)
    console.print(f"Created {raw_cu8.name} (Raw cu8, 2 seconds)")
    
    console.print("\nRun demo examples with:")
    console.print("  siginfo inspect demo_fixtures/demo1.sigmf-meta")
    console.print("  siginfo inspect demo_fixtures/mystery.cu8 --datatype cu8 --sample-rate 2400000")


if __name__ == "__main__":
    app()
