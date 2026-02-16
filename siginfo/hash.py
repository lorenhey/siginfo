import hashlib
import json
from pathlib import Path
from siginfo.models import SignalRecordingInfo, ValidationStatus

def verify_hash(info: SignalRecordingInfo) -> None:
    """Verifies the SHA-512 hash if declared in the metadata."""
    if not info.raw_metadata_json:
        return
        
    meta = json.loads(info.raw_metadata_json)
    expected_hash = meta.get("global", {}).get("core:sha512")
    
    if not expected_hash:
        return

    check_idx = next((i for i, c in enumerate(info.integrity.checks) if c.name == "SHA-512 Hash Verification"), None)
    if check_idx is None:
        return
        
    data_path = Path(info.file.path).with_suffix(".sigmf-data")
    if not data_path.exists():
        info.integrity.checks[check_idx].status = ValidationStatus.INVALID
        info.integrity.checks[check_idx].message = "Cannot verify hash; dataset file missing."
        return

    # Compute hash (could take a while for large files)
    sha512 = hashlib.sha512()
    with open(data_path, "rb") as f:
        for chunk in iter(lambda: f.read(4096 * 1024), b""):
            sha512.update(chunk)
            
    actual_hash = sha512.hexdigest()
    
    if actual_hash.lower() == expected_hash.lower():
        info.integrity.checks[check_idx].status = ValidationStatus.VALID
        info.integrity.checks[check_idx].message = f"Hash verified (MATCH: {actual_hash[:8]}...)"
    else:
        info.integrity.checks[check_idx].status = ValidationStatus.INVALID
        info.integrity.checks[check_idx].message = f"Hash MISMATCH! Expected {expected_hash[:8]}..., got {actual_hash[:8]}..."
