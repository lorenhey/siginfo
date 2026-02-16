import tarfile
import json
from pathlib import Path
from siginfo.models import SignalRecordingInfo, FileInfo, ValidationStatus

def inspect_collection(path: Path) -> SignalRecordingInfo:
    with open(path, 'r', encoding='utf-8') as f:
        meta = json.loads(f.read())
        
    file_info = FileInfo(
        filename=path.name,
        path=str(path.absolute()),
        size_bytes=path.stat().st_size,
        container="SigMF Collection"
    )
    info = SignalRecordingInfo(file=file_info)
    
    collection = meta.get("collection", {})
    info.metadata.description = collection.get("core:description")
    info.metadata.author = collection.get("core:author")
    info.metadata.sigmf_version = collection.get("core:version", "UNKNOWN")
    
    streams = collection.get("core:streams", [])
    info.metadata.extensions.append({"streams_count": len(streams)})
    
    return info

def inspect_archive(path: Path) -> SignalRecordingInfo:
    file_info = FileInfo(
        filename=path.name,
        path=str(path.absolute()),
        size_bytes=path.stat().st_size,
        container="SigMF Archive (.tar)"
    )
    info = SignalRecordingInfo(file=file_info)
    
    if not tarfile.is_tarfile(path):
        from siginfo.models import CheckResult
        info.integrity.checks.append(CheckResult(name="Archive format", status=ValidationStatus.INVALID, message="Not a valid tar archive."))
        return info
        
    members = []
    meta_member = None
    with tarfile.open(path, 'r') as tar:
        for member in tar.getmembers():
            members.append(member.name)
            if member.name.endswith(".sigmf-meta"):
                meta_member = member
                
        if meta_member:
            f = tar.extractfile(meta_member)
            if f:
                meta = json.loads(f.read().decode('utf-8'))
                # We could parse full recording info here, but for now just populate basic fields
                # to show we peeked inside without unpacking data
                info.raw_metadata_json = json.dumps(meta)
                glb = meta.get("global", {})
                info.metadata.sigmf_version = glb.get("core:version", "UNKNOWN")
                dt = glb.get("core:datatype", "UNKNOWN")
                from siginfo.models import ValueSource
                info.encoding.datatype = ValueSource.declared(dt)
                
    info.file.companion_files = members
    return info
