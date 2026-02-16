import pytest
from pathlib import Path
import json

from siginfo.datatype import parse_datatype
from siginfo.parser import inspect_sigmf, inspect_raw
from siginfo.models import Endianness, ValidationStatus

def test_parse_datatype():
    # cu8
    cu8 = parse_datatype("cu8")
    assert cu8.is_complex.value is True
    assert cu8.is_signed.value is False
    assert cu8.component_bit_width.value == 8
    assert cu8.bytes_per_sample.value == 2
    assert cu8.endianness.value == Endianness.NOT_APPLICABLE
    
    # cf32_le
    cf32 = parse_datatype("cf32_le")
    assert cf32.is_complex.value is True
    assert cf32.is_float.value is True
    assert cf32.bytes_per_sample.value == 8
    assert cf32.endianness.value == Endianness.LITTLE
    
    # cf64_be
    cf64 = parse_datatype("cf64_be")
    assert cf64.bytes_per_sample.value == 16
    assert cf64.endianness.value == Endianness.BIG
    
    # ri16_le (real 16-bit)
    ri16 = parse_datatype("ri16_le")
    assert ri16.is_complex.value is False
    assert ri16.is_signed.value is True
    assert ri16.bytes_per_sample.value == 2
    assert ri16.endianness.value == Endianness.LITTLE

def test_sigmf_cu8_golden(tmp_path: Path):
    meta = tmp_path / "test.sigmf-meta"
    data = tmp_path / "test.sigmf-data"
    
    meta.write_text(json.dumps({
        "global": {
            "core:datatype": "cu8",
            "core:sample_rate": 2.4e6
        }
    }))
    
    # 1000 bytes => 500 complex samples
    data.write_bytes(b'\x00' * 1000)
    
    info = inspect_sigmf(meta)
    assert info.sampling.sample_count.value == 500
    # perfect alignment
    assert all(c.status == ValidationStatus.VALID for c in info.integrity.checks)

def test_sigmf_cf32_le_golden(tmp_path: Path):
    meta = tmp_path / "test.sigmf-meta"
    data = tmp_path / "test.sigmf-data"
    
    meta.write_text(json.dumps({
        "global": {
            "core:datatype": "cf32_le"
        }
    }))
    
    # 8000 bytes => 1000 complex samples
    data.write_bytes(b'\x00' * 8000)
    info = inspect_sigmf(meta)
    assert info.sampling.sample_count.value == 1000

def test_sigmf_real_16bit(tmp_path: Path):
    meta = tmp_path / "test.sigmf-meta"
    data = tmp_path / "test.sigmf-data"
    
    meta.write_text(json.dumps({
        "global": {
            "core:datatype": "ri16_le",
            "core:sample_rate": 1000
        }
    }))
    
    # 2000 bytes => 1000 real samples
    data.write_bytes(b'\x00' * 2000)
    info = inspect_sigmf(meta)
    assert info.sampling.sample_count.value == 1000
    assert info.sampling.duration_seconds.value == 1.0

def test_alignment_error(tmp_path: Path):
    meta = tmp_path / "test.sigmf-meta"
    data = tmp_path / "test.sigmf-data"
    
    meta.write_text(json.dumps({
        "global": {
            "core:datatype": "cf32_le"
        }
    }))
    
    # 8 bytes / sample. 1003 bytes => error 3 bytes remainder.
    data.write_bytes(b'\x00' * 1003)
    info = inspect_sigmf(meta)
    
    alignment_check = next(c for c in info.integrity.checks if c.name == "Dataset alignment")
    assert alignment_check.status == ValidationStatus.INVALID
    assert "remainder: 3" in alignment_check.message.lower()

def test_raw_inspection(tmp_path: Path):
    data = tmp_path / "mystery.cu8"
    data.write_bytes(b'\x00' * 1000) # 500 samples for cu8
    
    info = inspect_raw(data, datatype="cu8", sample_rate=100)
    assert info.sampling.sample_count.value == 500
    assert info.sampling.duration_seconds.value == 5.0
    assert info.rf.center_frequencies.value is None
    assert info.rf.center_frequencies.provenance.value == "UNKNOWN"

def test_nominal_complex_span(tmp_path: Path):
    data = tmp_path / "mystery.cu8"
    data.write_bytes(b'\x00' * 1000)
    
    info = inspect_raw(data, datatype="cu8", sample_rate=2e6, center_freq=100e6)
    assert info.rf.nominal_sampled_span.value == 2e6
    assert info.rf.absolute_nominal_span.value == "99.000–101.000 MHz"
    assert info.sampling.nyquist_information.value is None

def test_nominal_real_span(tmp_path: Path):
    data = tmp_path / "mystery.ru8"
    data.write_bytes(b'\x00' * 1000)
    
    info = inspect_raw(data, datatype="ru8", sample_rate=2e6)
    assert info.rf.absolute_nominal_span.value is None
    assert info.sampling.nyquist_information.value == "1.000 MHz"
