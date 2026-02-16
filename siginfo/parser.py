import os
import json
from pathlib import Path
from typing import Dict, Any, Optional

from siginfo.models import (
    SignalRecordingInfo, FileInfo, EncodingInfo, SamplingInfo,
    RFInfo, TimeInfo, CaptureSegment, Annotation, MetadataInfo,
    IntegrityInfo, ValueSource, CheckResult, ValidationStatus
)
from siginfo.datatype import parse_datatype, update_encoding_from_raw_assumptions

def inspect_sigmf(metadata_path: Path) -> SignalRecordingInfo:
    """Inspects a SigMF recording given the path to the metadata file."""
    with open(metadata_path, 'r', encoding='utf-8') as f:
        raw_json = f.read()
        meta = json.loads(raw_json)

    # File Info
    data_path = metadata_path.with_suffix(".sigmf-data")
    companion = [data_path.name] if data_path.exists() else []
    
    file_info = FileInfo(
        filename=metadata_path.name,
        path=str(metadata_path.absolute()),
        size_bytes=metadata_path.stat().st_size,
        modified_date=None,  # skip for now
        container="SigMF Recording",
        companion_files=companion
    )

    info = SignalRecordingInfo(
        file=file_info,
        encoding=EncodingInfo(),
        sampling=SamplingInfo(),
        rf=RFInfo(),
        time=TimeInfo(),
        metadata=MetadataInfo(),
        integrity=IntegrityInfo(),
        raw_metadata_json=raw_json
    )

    _parse_global(info, meta.get("global", {}))
    _parse_captures(info, meta.get("captures", []))
    _parse_annotations(info, meta.get("annotations", []))
    
    _derive_sampling_and_rf(info, data_path)
    _check_integrity(info, data_path)

    return info

def inspect_raw(data_path: Path, datatype: str, sample_rate: float, center_freq: Optional[float] = None) -> SignalRecordingInfo:
    """Inspects a raw IQ file with user-provided assumptions."""
    file_info = FileInfo(
        filename=data_path.name,
        path=str(data_path.absolute()),
        size_bytes=data_path.stat().st_size,
        container="Raw Binary"
    )
    
    info = SignalRecordingInfo(
        file=file_info,
        encoding=EncodingInfo(),
        sampling=SamplingInfo(),
        rf=RFInfo(),
        time=TimeInfo(),
        metadata=MetadataInfo(),
        integrity=IntegrityInfo()
    )

    update_encoding_from_raw_assumptions(info.encoding, datatype)
    
    info.sampling.sample_rate = ValueSource.user_supplied(sample_rate)
    
    if center_freq is not None:
        info.rf.center_frequencies = ValueSource.user_supplied([center_freq])
        
    _derive_sampling_and_rf(info, data_path)
    
    return info

def _parse_global(info: SignalRecordingInfo, glb: Dict[str, Any]) -> None:
    if "core:datatype" in glb:
        dt = glb["core:datatype"]
        parsed = parse_datatype(dt)
        if parsed:
            info.encoding = parsed
        else:
            info.encoding.datatype = ValueSource.declared(dt)
            
    if "core:sample_rate" in glb:
        info.sampling.sample_rate = ValueSource.declared(glb["core:sample_rate"])
        
    if "core:version" in glb:
        info.metadata.sigmf_version = ValueSource.declared(glb["core:version"])
        
    info.metadata.author = glb.get("core:author")
    info.metadata.description = glb.get("core:description")
    info.metadata.hardware = glb.get("core:hw")
    info.metadata.recorder = glb.get("core:recorder")
    info.metadata.license = glb.get("core:license")
    
def _parse_captures(info: SignalRecordingInfo, captures: list) -> None:
    for idx, cap in enumerate(captures):
        freq = cap.get("core:frequency")
        dt = cap.get("core:datetime")
        sample_start = cap.get("core:sample_start", 0)
        
        info.captures.append(CaptureSegment(
            index=idx,
            sample_start=sample_start,
            datetime=dt,
            frequency=freq
        ))
        
    if info.captures:
        first_cap = min(info.captures, key=lambda c: c.sample_start)
        if first_cap.datetime:
            info.time.start = ValueSource.declared(first_cap.datetime)
            
        freqs = [c.frequency for c in info.captures if c.frequency is not None]
        if freqs:
            info.rf.center_frequencies = ValueSource.declared(freqs)
            
            # check retunes
            unique_freqs = set(freqs)
            retunes = len(unique_freqs) - 1
            if retunes > 0:
                info.rf.retunes = ValueSource.derived(retunes)

def _parse_annotations(info: SignalRecordingInfo, annotations: list) -> None:
    for ann in annotations:
        info.annotations.append(Annotation(
            sample_start=ann.get("core:sample_start", 0),
            sample_count=ann.get("core:sample_count"),
            label=ann.get("core:label"),
            comment=ann.get("core:comment"),
            generator=ann.get("core:generator"),
            uuid=ann.get("core:uuid")
        ))

def _derive_sampling_and_rf(info: SignalRecordingInfo, data_path: Path) -> None:
    # Sample Count
    bps = info.encoding.bytes_per_sample.value
    if bps and data_path.exists():
        size = data_path.stat().st_size
        
        # Exact integer arithmetic
        sample_count = size // bps
        info.sampling.sample_count = ValueSource.derived(sample_count, "Derived from dataset size and bytes/sample")
        
        # Duration
        sr = info.sampling.sample_rate.value
        if sr and sr > 0:
            duration = sample_count / sr
            info.sampling.duration_seconds = ValueSource.derived(duration, "sample_count / sample_rate")
            
    # RF Nominal Span
    sr = info.sampling.sample_rate.value
    is_complex = info.encoding.is_complex.value
    
    if sr:
        if is_complex:
            info.rf.nominal_sampled_span = ValueSource.derived(sr, "Equivalent to sample rate for complex IQ")
            freqs = info.rf.center_frequencies.value
            if freqs and len(freqs) == 1:
                fc = freqs[0]
                lower = fc - (sr / 2)
                upper = fc + (sr / 2)
                info.rf.absolute_nominal_span = ValueSource.derived(f"{lower/1e6:.3f}–{upper/1e6:.3f} MHz", "fc ± Fs/2")
        else:
            info.sampling.nyquist_information = ValueSource.derived(f"{sr/2/1e6:.3f} MHz", "Fs / 2")

def _check_integrity(info: SignalRecordingInfo, data_path: Path) -> None:
    if not data_path.exists():
        info.integrity.checks.append(CheckResult(
            name="Dataset file existence",
            status=ValidationStatus.INVALID,
            message="Dataset file not found."
        ))
        return
        
    info.integrity.checks.append(CheckResult(
        name="Dataset file existence",
        status=ValidationStatus.VALID,
        message="Dataset file found."
    ))
    
    bps = info.encoding.bytes_per_sample.value
    if bps:
        size = data_path.stat().st_size
        remainder = size % bps
        if remainder != 0:
            info.integrity.checks.append(CheckResult(
                name="Dataset alignment",
                status=ValidationStatus.INVALID,
                message=f"Dataset size is not an integer multiple of the {bps}-byte sample size. Remainder: {remainder} bytes."
            ))
        else:
            info.integrity.checks.append(CheckResult(
                name="Dataset alignment",
                status=ValidationStatus.VALID,
                message=f"Dataset size is perfectly aligned with {bps}-byte samples."
            ))
            
    # Check if SHA512 is declared
    meta = json.loads(info.raw_metadata_json) if info.raw_metadata_json else {}
    if "core:sha512" in meta.get("global", {}):
        info.integrity.checks.append(CheckResult(
            name="SHA-512 Hash Verification",
            status=ValidationStatus.NOT_CHECKED,
            message="Hash declared but not verified."
        ))

