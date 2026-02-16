# SigInfo

`SigInfo` is MediaInfo for recorded RF signals. Open a SigMF or raw-IQ recording and immediately see how the samples are encoded, how many there are, how long the recording lasts, what sampling and RF metadata are known, and whether the files are structurally consistent.

It describes the recording; it does not analyze or identify the signal inside it.

## Quick Start

```bash
siginfo observation.sigmf-data
```

```bash
siginfo capture.cu8 \
  --datatype cu8 \
  --sample-rate 2.4MS/s
```

## What SigInfo Does
- Inspects SigMF recordings, parsing metadata, datatypes, sizes, multiple captures, annotations, and extensions.
- Derives the exact complex/real sample counts and duration.
- Reports structural consistency.
- Inspects Raw IQ files.
- Tells you what is known, what is derived, and what is UNKNOWN.

## What SigInfo Does Not Do
- Does NOT perform signal processing.
- No FFT, no waterfall, no demodulation, no classification.
- No AI or machine learning.
- No guessing missing metadata based on byte contents.
