from enum import Enum
from typing import Any, Dict, List, Optional, TypeVar, Generic
from pydantic import BaseModel, Field

T = TypeVar('T')

class Provenance(str, Enum):
    DECLARED = "DECLARED"
    DERIVED = "DERIVED"
    USER_SUPPLIED = "USER_SUPPLIED"
    DEFAULTED = "DEFAULTED"
    UNKNOWN = "UNKNOWN"

class ValueSource(BaseModel, Generic[T]):
    value: Optional[T]
    provenance: Provenance
    source_detail: Optional[str] = None

    @classmethod
    def unknown(cls) -> "ValueSource[T]":
        return cls(value=None, provenance=Provenance.UNKNOWN)
    
    @classmethod
    def declared(cls, value: T, detail: str = "") -> "ValueSource[T]":
        return cls(value=value, provenance=Provenance.DECLARED, source_detail=detail)
    
    @classmethod
    def derived(cls, value: T, detail: str = "") -> "ValueSource[T]":
        return cls(value=value, provenance=Provenance.DERIVED, source_detail=detail)
    
    @classmethod
    def user_supplied(cls, value: T, detail: str = "") -> "ValueSource[T]":
        return cls(value=value, provenance=Provenance.USER_SUPPLIED, source_detail=detail)
    
    @classmethod
    def defaulted(cls, value: T, detail: str = "") -> "ValueSource[T]":
        return cls(value=value, provenance=Provenance.DEFAULTED, source_detail=detail)


class ValidationStatus(str, Enum):
    VALID = "VALID"
    VALID_WITH_WARNINGS = "VALID WITH WARNINGS"
    INVALID = "INVALID"
    NOT_FULLY_VALIDATED = "NOT FULLY VALIDATED"
    NOT_CHECKED = "NOT CHECKED"
    UNKNOWN = "UNKNOWN"


class CheckResult(BaseModel):
    name: str
    status: ValidationStatus
    message: Optional[str] = None


class FileInfo(BaseModel):
    filename: str
    path: str
    size_bytes: int
    modified_date: Optional[str] = None
    container: str = "UNKNOWN"
    companion_files: List[str] = Field(default_factory=list)


class Endianness(str, Enum):
    LITTLE = "little endian"
    BIG = "big endian"
    NOT_APPLICABLE = "not applicable"


class EncodingInfo(BaseModel):
    datatype: ValueSource[str] = Field(default_factory=ValueSource.unknown)
    is_complex: ValueSource[bool] = Field(default_factory=ValueSource.unknown)
    is_signed: ValueSource[bool] = Field(default_factory=ValueSource.unknown)
    is_float: ValueSource[bool] = Field(default_factory=ValueSource.unknown)
    component_bit_width: ValueSource[int] = Field(default_factory=ValueSource.unknown)
    bytes_per_sample: ValueSource[int] = Field(default_factory=ValueSource.unknown)
    endianness: ValueSource[Endianness] = Field(default_factory=ValueSource.unknown)
    iq_order: ValueSource[str] = Field(default_factory=ValueSource.unknown)
    channels: ValueSource[int] = Field(default_factory=ValueSource.unknown)
    interleaved: ValueSource[bool] = Field(default_factory=ValueSource.unknown)


class SamplingInfo(BaseModel):
    sample_rate: ValueSource[float] = Field(default_factory=ValueSource.unknown)
    sample_count: ValueSource[int] = Field(default_factory=ValueSource.unknown)
    duration_seconds: ValueSource[float] = Field(default_factory=ValueSource.unknown)
    nyquist_information: ValueSource[str] = Field(default_factory=ValueSource.unknown)


class RFInfo(BaseModel):
    center_frequencies: ValueSource[List[float]] = Field(default_factory=ValueSource.unknown)
    nominal_sampled_span: ValueSource[float] = Field(default_factory=ValueSource.unknown)
    absolute_nominal_span: ValueSource[str] = Field(default_factory=ValueSource.unknown)
    retunes: ValueSource[int] = Field(default_factory=ValueSource.unknown)


class TimeInfo(BaseModel):
    start: ValueSource[str] = Field(default_factory=ValueSource.unknown)
    end: ValueSource[str] = Field(default_factory=ValueSource.unknown)
    time_gaps: ValueSource[bool] = Field(default_factory=ValueSource.unknown)


class CaptureSegment(BaseModel):
    index: int
    sample_start: int
    sample_count: Optional[int] = None
    datetime: Optional[str] = None
    frequency: Optional[float] = None
    duration_seconds: Optional[float] = None
    geolocation: Optional[Dict[str, Any]] = None


class Annotation(BaseModel):
    sample_start: int
    sample_count: Optional[int] = None
    label: Optional[str] = None
    comment: Optional[str] = None
    generator: Optional[str] = None
    uuid: Optional[str] = None
    extension_metadata: Dict[str, Any] = Field(default_factory=dict)


class MetadataInfo(BaseModel):
    sigmf_version: ValueSource[str] = Field(default_factory=ValueSource.unknown)
    author: Optional[str] = None
    description: Optional[str] = None
    hardware: Optional[str] = None
    recorder: Optional[str] = None
    license: Optional[str] = None
    extensions: List[Dict[str, Any]] = Field(default_factory=list)


class IntegrityInfo(BaseModel):
    checks: List[CheckResult] = Field(default_factory=list)


class SignalRecordingInfo(BaseModel):
    file: FileInfo
    encoding: EncodingInfo
    sampling: SamplingInfo
    rf: RFInfo
    time: TimeInfo
    captures: List[CaptureSegment] = Field(default_factory=list)
    annotations: List[Annotation] = Field(default_factory=list)
    metadata: MetadataInfo
    integrity: IntegrityInfo
    raw_metadata_json: Optional[str] = None
