import re
from typing import Optional, Tuple
from siginfo.models import EncodingInfo, Endianness, ValueSource

# SigMF datatypes regex
# format: <type><width>[_<endianness>]
# type: c (complex), r (real)
# subtype: i (signed int), u (unsigned int), f (float)
# width: 8, 16, 32, 64
# endianness: le, be

DATATYPE_REGEX = re.compile(r'^(c|r)(i|u|f)(\d+)(?:_(le|be))?$')

def parse_datatype(datatype_str: str) -> Optional[EncodingInfo]:
    """
    Parses a SigMF datatype string (e.g. 'cu8', 'cf32_le') and returns an EncodingInfo object
    with the exact geometry.
    """
    match = DATATYPE_REGEX.match(datatype_str)
    if not match:
        return None
        
    is_complex = (match.group(1) == 'c')
    is_signed = (match.group(2) in ['i', 'f'])
    is_float = (match.group(2) == 'f')
    component_width_bits = int(match.group(3))
    
    endian_str = match.group(4)
    if endian_str == 'le':
        endianness = Endianness.LITTLE
    elif endian_str == 'be':
        endianness = Endianness.BIG
    else:
        # If width is 8, endianness is technically not applicable even if omitted,
        # but the standard omits it. For >8 bit, if omitted it's technically invalid or defaulted,
        # but we'll mark as NOT_APPLICABLE if it's 8-bit, else UNKNOWN.
        if component_width_bits == 8:
            endianness = Endianness.NOT_APPLICABLE
        else:
            endianness = None
            
    components_per_sample = 2 if is_complex else 1
    bits_per_sample = component_width_bits * components_per_sample
    
    if bits_per_sample % 8 != 0:
        # Invalid width for byte boundary
        return None
        
    bytes_per_sample = bits_per_sample // 8
    
    encoding = EncodingInfo()
    encoding.datatype = ValueSource.declared(datatype_str, "SigMF datatype")
    encoding.is_complex = ValueSource.derived(is_complex, "Parsed from datatype prefix")
    encoding.is_signed = ValueSource.derived(is_signed, "Parsed from datatype type")
    encoding.is_float = ValueSource.derived(is_float, "Parsed from datatype type")
    encoding.component_bit_width = ValueSource.derived(component_width_bits, "Parsed from datatype width")
    encoding.bytes_per_sample = ValueSource.derived(bytes_per_sample, f"{components_per_sample} components of {component_width_bits} bits")
    
    if endianness is not None:
        encoding.endianness = ValueSource.derived(endianness, "Parsed from datatype suffix or width")
        
    if is_complex:
        encoding.iq_order = ValueSource.defaulted("I, Q", "SigMF Core convention")
        encoding.interleaved = ValueSource.defaulted(True, "SigMF Core convention")
    else:
        encoding.iq_order = ValueSource.unknown()
        encoding.interleaved = ValueSource.unknown()
        
    # By default, SigMF has 1 channel unless specified otherwise in extensions, but core doesn't define it deeply.
    # Actually, core:num_channels might exist in newer versions. We'll set defaulted 1 later if missing.
    
    return encoding

def update_encoding_from_raw_assumptions(encoding: EncodingInfo, datatype: str) -> None:
    """Updates encoding info based on user-supplied raw assumptions."""
    parsed = parse_datatype(datatype)
    if parsed:
        encoding.datatype = ValueSource.user_supplied(datatype)
        encoding.is_complex = ValueSource.derived(parsed.is_complex.value)
        encoding.is_signed = ValueSource.derived(parsed.is_signed.value)
        encoding.is_float = ValueSource.derived(parsed.is_float.value)
        encoding.component_bit_width = ValueSource.derived(parsed.component_bit_width.value)
        encoding.bytes_per_sample = ValueSource.derived(parsed.bytes_per_sample.value)
        if parsed.endianness.value is not None:
            encoding.endianness = ValueSource.derived(parsed.endianness.value)
        
        if parsed.is_complex.value:
            encoding.iq_order = ValueSource.defaulted("I, Q", "Conventional RAW")
            encoding.interleaved = ValueSource.defaulted(True, "Conventional RAW")
