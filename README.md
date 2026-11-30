# SigInfo

**MediaInfo for recorded RF signals and SigMF files.**

Open a SigMF recording, archive, collection, or raw IQ binary and immediately see how the samples are encoded, how many samples it contains, how long it lasts, what RF and time metadata are present, and whether the files are structurally consistent.

SigInfo describes the recording; it does not analyze or classify the signal inside it.

- **Web inspector (local-only, no backend):** [lorenhey.github.io/siginfo](https://lorenhey.github.io/siginfo/)

## What SigInfo does

- Inspects **SigMF recordings** (`.sigmf-meta` + `.sigmf-data`), **SigMF archives** (`.sigmf` tar files without extracting full datasets), **SigMF collections** (`.sigmf-collection`), and **raw binary IQ files**.
- Parses SigMF Core datatypes (`cu8`, `ci8`, `ci16_le`, `cf32_le`, `cf64_be`, `ri16_le`, etc.) and derives exact component widths, sample byte sizes, interleaving order, and endianness.
- Computes sample counts, scalar component counts, durations, and byte alignment (`usable_bytes mod bytes_per_frame == 0`) using integer byte accounting from file size without reading gigabytes of sample data into RAM.
- Tracks field provenance (`declared`, `derived`, `user-supplied`, `default`, `unknown`) and reports missing fields explicitly as `UNKNOWN`.
- Verifies declared `core:sha512` digests only when explicitly requested.

## What SigInfo does not do

- No FFT, spectrum preview, waterfall, demodulation, or signal classification.
- No AI/ML inference.
- No guessing missing datatypes, sample rates, or frequencies from filenames or sample bytes.

## Web inspector

The static web inspector (`index.html`, `css/style.css`, `js/`) runs entirely client-side with zero external dependencies or frameworks:

- **Structured view** grouped into General, Encoding, Sampling, RF / Frequency, Time & Metadata, Captures, Annotations, and Structural Integrity.
- **Plain text view** formatted like `mediainfo` output, ready to copy into notes or bug reports.
- **Byte layout view** with bit/byte endianness diagrams and a standalone datatype & alignment calculator.
- **Raw JSON view** and `.sigmf-meta` / `.sigmf-collection` download.
- Drag-and-drop or file-picker support for paired `.sigmf-meta` + `.sigmf-data`, `.sigmf` tar archives (header-only scan), `.sigmf-collection`, and raw binaries with optional user-supplied assumptions.

## CLI & Python usage

### Installation

```bash
git clone https://github.com/lorenhey/siginfo.git
cd siginfo
pip install -e .
```

### Commands

```bash
# Inspect a SigMF recording (accepts .sigmf-meta or .sigmf-data)
siginfo inspect observation.sigmf-meta

# Inspect a raw IQ file with explicit user-supplied assumptions
siginfo inspect capture.cu8 --datatype cu8 --sample-rate 2400000

# Verify SHA-512 hash on demand
siginfo inspect observation.sigmf-meta --verify-hash

# Batch inspect a directory, or emit structured JSON
siginfo inspect ./captures/
siginfo inspect observation.sigmf-meta --json

# Launch the PySide6 desktop viewer
siginfo-gui
```

## Tests

```bash
pytest tests/ -v
```

## License

All original source code, documentation, test fixtures, and static web assets in this repository are dedicated to the public domain under **[CC0 1.0 Universal (CC0-1.0)](LICENSE)** ([creativecommons.org/publicdomain/zero/1.0](https://creativecommons.org/publicdomain/zero/1.0/)). To the extent possible under law, all copyright and related or neighboring rights to this work are waived worldwide.

The static web inspector (`index.html`, `css/`, `js/`) has zero third-party dependencies. External Python libraries installed separately via `pip` (`pydantic`, `typer`, `rich`, `PySide6`, and `pytest` for tests) remain under their own licenses.
