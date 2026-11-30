/**
 * SigInfo — Core Inspection Engine (client-side)
 * Pure metadata, datatype geometry, and structural consistency inspection.
 * Performs no signal processing, FFT, demodulation, or heuristic guessing.
 */

(function (window) {
  'use strict';

  const TESTED_SIGMF_MAX = [1, 2, 99]; // Tested through SigMF 1.2.x
  const DATATYPE_RE = /^(c|r)(i|u|f)(\d+)(?:_(le|be))?$/;
  const CORE_INT_WIDTHS = new Set([8, 16, 32]);
  const CORE_FLOAT_WIDTHS = new Set([32, 64]);

  function field(value, provenance, detail) {
    return {
      value: value === undefined ? null : value,
      provenance: provenance || 'unknown',
      detail: detail || ''
    };
  }

  function unknownField(detail) {
    return field(null, 'unknown', detail || '');
  }

  function formatInt(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return 'UNKNOWN';
    return Math.trunc(n).toLocaleString('en-US');
  }

  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'UNKNOWN';
    if (bytes === 0) return '0 B';

    const siUnits = ['B', 'kB', 'MB', 'GB', 'TB'];
    const iecUnits = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

    if (bytes < 1000) {
      return `${formatInt(bytes)} B`;
    }

    let siIdx = Math.min(siUnits.length - 1, Math.floor(Math.log10(bytes) / 3));
    let siVal = bytes / Math.pow(1000, siIdx);

    let iecIdx = Math.min(iecUnits.length - 1, Math.floor(Math.log2(bytes) / 10));
    let iecVal = bytes / Math.pow(1024, iecIdx);

    return `${siVal.toFixed(2)} ${siUnits[siIdx]} (${iecVal.toFixed(2)} ${iecUnits[iecIdx]}, ${formatInt(bytes)} B)`;
  }

  function formatSampleRate(hz) {
    if (hz === null || hz === undefined || !Number.isFinite(hz) || hz <= 0) return 'UNKNOWN';
    if (hz >= 1e9) return `${(hz / 1e9).toFixed(6).replace(/\.?0+$/, '')} GS/s (${formatInt(hz)} S/s)`;
    if (hz >= 1e6) return `${(hz / 1e6).toFixed(3)} MS/s (${formatInt(hz)} S/s)`;
    if (hz >= 1e3) return `${(hz / 1e3).toFixed(3)} kS/s (${formatInt(hz)} S/s)`;
    return `${hz} S/s`;
  }

  function formatFrequency(hz) {
    if (hz === null || hz === undefined || !Number.isFinite(hz)) return 'UNKNOWN';
    const abs = Math.abs(hz);
    if (abs >= 3e9) {
      const ghz = hz / 1e9;
      const str = ghz.toFixed(6).replace(/0+$/, '');
      const parts = str.split('.');
      const dec = (parts[1] || '').padEnd(3, '0');
      return `${parts[0]}.${dec} GHz`;
    }
    if (abs >= 1e6) {
      const mhz = hz / 1e6;
      const str = mhz.toFixed(6).replace(/0+$/, '');
      const parts = str.split('.');
      const dec = (parts[1] || '').padEnd(3, '0');
      return `${parts[0]}.${dec} MHz`;
    }
    if (abs >= 1e3) return `${(hz / 1e3).toFixed(3)} kHz`;
    return `${hz.toFixed(3)} Hz`;
  }

  function formatSpan(hz) {
    if (hz === null || hz === undefined || !Number.isFinite(hz)) return 'UNKNOWN';
    const abs = Math.abs(hz);
    if (abs >= 1e9) return `${(hz / 1e9).toFixed(3)} GHz`;
    if (abs >= 1e6) return `${(hz / 1e6).toFixed(3)} MHz`;
    if (abs >= 1e3) return `${(hz / 1e3).toFixed(3)} kHz`;
    return `${hz.toFixed(3)} Hz`;
  }

  function formatDuration(sec) {
    if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return 'UNKNOWN';
    if (sec === 0) return '0.000 s';
    if (sec < 1e-3) return `${(sec * 1e6).toFixed(3)} µs`;
    if (sec < 1) return `${(sec * 1e3).toFixed(3)} ms`;
    if (sec < 60) return `${sec.toFixed(3)} s`;

    const hours = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const rem = sec % 60;
    const remStr = rem.toFixed(3).padStart(6, '0');
    if (hours > 0) {
      return `${hours} h ${String(mins).padStart(2, '0')} min ${remStr} s`;
    }
    return `${mins} min ${remStr} s`;
  }

  function parseSemver(versionStr) {
    if (!versionStr || typeof versionStr !== 'string') return null;
    const m = versionStr.trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
    if (!m) return null;
    return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3] || '0', 10)];
  }

  function compareSemver(a, b) {
    for (let i = 0; i < 3; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
  }

  /**
   * Parse a SigMF datatype string per the SigMF Core grammar:
   *   (c|r)(i|u|f)<bit_width>[_(le|be)]
   */
  function parseDatatype(rawStr) {
    if (!rawStr || typeof rawStr !== 'string') return null;
    const trimmed = rawStr.trim();
    const lowered = trimmed.toLowerCase();
    const m = lowered.match(DATATYPE_RE);
    if (!m) return null;

    const warnings = [];
    if (trimmed !== lowered) {
      warnings.push(`SigMF datatypes are lowercase; "${trimmed}" normalized to "${lowered}".`);
    }

    const isComplex = m[1] === 'c';
    const typeCode = m[2];
    const bitWidth = parseInt(m[3], 10);
    const endianCode = m[4] || null;

    const isFloat = typeCode === 'f';
    const isSigned = typeCode === 'i' || typeCode === 'f';

    let isCoreStandard = true;
    if (isFloat && !CORE_FLOAT_WIDTHS.has(bitWidth)) {
      isCoreStandard = false;
      warnings.push(`Floating-point width ${bitWidth}-bit is outside SigMF Core (32 or 64).`);
    } else if (!isFloat && !CORE_INT_WIDTHS.has(bitWidth)) {
      isCoreStandard = false;
      warnings.push(`Integer width ${bitWidth}-bit is outside SigMF Core (8, 16, or 32).`);
    }

    let endianness = null;
    if (bitWidth === 8) {
      endianness = 'not applicable';
      if (endianCode) {
        isCoreStandard = false;
        warnings.push(`8-bit datatype "${lowered}" should not specify an endianness suffix (_${endianCode}).`);
      }
    } else if (bitWidth > 8) {
      if (endianCode === 'le') {
        endianness = 'little endian';
      } else if (endianCode === 'be') {
        endianness = 'big endian';
      } else {
        endianness = null;
        isCoreStandard = false;
        warnings.push(`Multi-byte datatype "${lowered}" omits required _le or _be endianness suffix.`);
      }
    }

    const componentsPerChannel = isComplex ? 2 : 1;
    const bitsPerChannelSample = bitWidth * componentsPerChannel;
    const byteAlignedComponent = (bitWidth % 8) === 0;
    const bytesPerComponent = byteAlignedComponent ? bitWidth / 8 : null;
    const bytesPerChannelSample = (bitsPerChannelSample % 8) === 0 ? bitsPerChannelSample / 8 : null;

    const numericLabel = isFloat
      ? 'IEEE-754 floating-point'
      : (isSigned ? 'signed integer' : 'unsigned integer');
    const domainLabel = isComplex ? 'complex' : 'real-valued';
    const fullDescription = `${domainLabel} ${numericLabel}, ${bitWidth}-bit per component`;

    return {
      raw: trimmed,
      canonical: lowered,
      isComplex,
      isFloat,
      isSigned,
      componentBitWidth: bitWidth,
      componentsPerChannel,
      bitsPerChannelSample,
      bytesPerComponent,
      bytesPerChannelSample,
      endianness,
      componentOrder: isComplex ? 'I, Q (interleaved)' : 'Real (scalar)',
      numericLabel,
      fullDescription,
      isCoreStandard,
      warnings
    };
  }

  /**
   * Inspect a SigMF Recording from parsed metadata JSON and optional dataset file size.
   */
  function inspectSigMF(metaObj, options) {
    const opts = options || {};
    const glb = (metaObj && typeof metaObj.global === 'object' && metaObj.global) ? metaObj.global : {};
    const rawCaptures = Array.isArray(metaObj && metaObj.captures) ? metaObj.captures : [];
    const rawAnnotations = Array.isArray(metaObj && metaObj.annotations) ? metaObj.annotations : [];

    const checks = [];

    // Version check
    const rawVersion = glb['core:version'];
    const sigmfVersion = rawVersion
      ? field(String(rawVersion), 'declared', 'global.core:version')
      : unknownField('global.core:version not present');

    let versionSupport = 'tested';
    if (rawVersion) {
      const parsedVer = parseSemver(String(rawVersion));
      if (!parsedVer) {
        versionSupport = 'unknown';
        checks.push({
          name: 'SigMF version',
          status: 'warning',
          message: `Unrecognized version string "${rawVersion}".`
        });
      } else if (compareSemver(parsedVer, TESTED_SIGMF_MAX) > 0) {
        versionSupport = 'newer';
        checks.push({
          name: 'SigMF version',
          status: 'warning',
          message: `Declares SigMF ${rawVersion}, newer than tested spec 1.2.x. Interpreting known core fields only.`
        });
      } else {
        checks.push({
          name: 'SigMF version',
          status: 'ok',
          message: `SigMF ${rawVersion} (within tested 1.0.x–1.2.x specification range).`
        });
      }
    }

    // Datatype
    const rawDt = glb['core:datatype'];
    const parsedDt = rawDt ? parseDatatype(String(rawDt)) : null;

    if (!rawDt) {
      checks.push({
        name: 'Datatype',
        status: 'invalid',
        message: 'Required field global.core:datatype is missing.'
      });
    } else if (!parsedDt) {
      checks.push({
        name: 'Datatype',
        status: 'invalid',
        message: `Unrecognized SigMF datatype "${rawDt}".`
      });
    } else if (parsedDt.warnings.length > 0) {
      parsedDt.warnings.forEach(w => {
        checks.push({ name: 'Datatype', status: 'warning', message: w });
      });
    }

    // Channels
    let channelsField;
    let numChannels = 1;
    if (glb['core:num_channels'] !== undefined && glb['core:num_channels'] !== null) {
      const nCh = Number(glb['core:num_channels']);
      if (Number.isInteger(nCh) && nCh >= 1) {
        numChannels = nCh;
        channelsField = field(nCh, 'declared', 'global.core:num_channels');
      } else {
        channelsField = field(glb['core:num_channels'], 'declared', 'invalid core:num_channels');
        checks.push({
          name: 'Channels',
          status: 'invalid',
          message: `Invalid core:num_channels value: ${glb['core:num_channels']}.`
        });
      }
    } else {
      channelsField = field(1, 'default', 'SigMF Core default when core:num_channels is omitted');
    }

    if (parsedDt && parsedDt.isComplex && numChannels > 1) {
      checks.push({
        name: 'Multi-channel complex IQ',
        status: 'note',
        message: `File declares ${numChannels} interleaved complex channels. Note: SigMF recommends Collections for independent multi-stream recordings.`
      });
    }

    // Bytes per sample frame (across all channels)
    const bytesPerChannelSample = parsedDt ? parsedDt.bytesPerChannelSample : null;
    const bytesPerFrame = bytesPerChannelSample !== null ? bytesPerChannelSample * numChannels : null;
    const bitsPerFrame = parsedDt ? parsedDt.bitsPerChannelSample * numChannels : null;

    // Metadata-only & non-conforming dataset flags
    const isMetadataOnly = glb['core:metadata_only'] === true;
    const declaredDataset = glb['core:dataset'] ? String(glb['core:dataset']) : null;
    const trailingBytes = Number.isInteger(glb['core:trailing_bytes']) && glb['core:trailing_bytes'] >= 0
      ? glb['core:trailing_bytes']
      : 0;
    const sampleOffset = Number.isInteger(glb['core:offset']) && glb['core:offset'] >= 0
      ? glb['core:offset']
      : null;

    // Captures
    const captures = rawCaptures.map((c, idx) => ({
      index: idx,
      sampleStart: (c && typeof c['core:sample_start'] === 'number') ? c['core:sample_start'] : 0,
      frequency: (c && typeof c['core:frequency'] === 'number') ? c['core:frequency'] : null,
      datetime: (c && typeof c['core:datetime'] === 'string') ? c['core:datetime'] : null,
      headerBytes: (c && typeof c['core:header_bytes'] === 'number' && c['core:header_bytes'] > 0) ? c['core:header_bytes'] : 0,
      globalIndex: (c && typeof c['core:global_index'] === 'number') ? c['core:global_index'] : null
    }));

    const totalHeaderBytes = captures.reduce((acc, c) => acc + c.headerBytes, 0);

    // Annotations
    const annotations = rawAnnotations.map((a, idx) => ({
      index: idx,
      sampleStart: (a && typeof a['core:sample_start'] === 'number') ? a['core:sample_start'] : null,
      sampleCount: (a && typeof a['core:sample_count'] === 'number') ? a['core:sample_count'] : null,
      freqLower: (a && typeof a['core:freq_lower_edge'] === 'number') ? a['core:freq_lower_edge'] : null,
      freqUpper: (a && typeof a['core:freq_upper_edge'] === 'number') ? a['core:freq_upper_edge'] : null,
      label: (a && (a['core:label'] || a['core:description'])) ? String(a['core:label'] || a['core:description']) : null,
      comment: (a && a['core:comment']) ? String(a['core:comment']) : null
    }));

    // Dataset size & alignment
    const hasDataSize = typeof opts.dataSizeBytes === 'number' && Number.isFinite(opts.dataSizeBytes) && opts.dataSizeBytes >= 0;
    let usableBytes = null;
    let sampleCountField = unknownField('Dataset file not loaded');
    let scalarCountField = unknownField('Dataset file not loaded');
    let remainderBytes = null;

    if (isMetadataOnly) {
      checks.push({
        name: 'Dataset',
        status: 'note',
        message: 'Marked core:metadata_only = true; no sample dataset is expected.'
      });
      sampleCountField = unknownField('Metadata-only recording');
      scalarCountField = unknownField('Metadata-only recording');
    } else if (!hasDataSize) {
      checks.push({
        name: 'Dataset pairing',
        status: 'note',
        message: 'Metadata loaded without paired .sigmf-data file; sample count, duration, and alignment cannot be derived.'
      });
    } else {
      checks.push({
        name: 'Dataset pairing',
        status: 'ok',
        message: `Paired dataset size: ${formatInt(opts.dataSizeBytes)} bytes.`
      });

      usableBytes = opts.dataSizeBytes - totalHeaderBytes - trailingBytes;
      if (usableBytes < 0) {
        checks.push({
          name: 'Byte accounting',
          status: 'invalid',
          message: `Declared header/trailing bytes (${formatInt(totalHeaderBytes + trailingBytes)} B) exceed dataset size (${formatInt(opts.dataSizeBytes)} B).`
        });
      } else if (bytesPerFrame && bytesPerFrame > 0) {
        const count = Math.floor(usableBytes / bytesPerFrame);
        remainderBytes = usableBytes % bytesPerFrame;

        const basis = (totalHeaderBytes > 0 || trailingBytes > 0)
          ? `(${formatInt(opts.dataSizeBytes)} − ${formatInt(totalHeaderBytes + trailingBytes)} non-sample B) / ${bytesPerFrame} B`
          : `${formatInt(usableBytes)} B / ${bytesPerFrame} B per sample`;

        sampleCountField = field(count, 'derived', basis);
        scalarCountField = field(
          count * parsedDt.componentsPerChannel * numChannels,
          'derived',
          `${formatInt(count)} × ${parsedDt.componentsPerChannel * numChannels} scalar values`
        );

        if (remainderBytes === 0) {
          checks.push({
            name: 'Sample alignment',
            status: 'ok',
            message: `Dataset size is an exact integer multiple of ${bytesPerFrame} bytes/sample (0 trailing bytes).`
          });
        } else {
          checks.push({
            name: 'Sample alignment',
            status: 'invalid',
            message: `Dataset ends with an incomplete sample: ${remainderBytes} trailing byte${remainderBytes === 1 ? '' : 's'} (${formatInt(usableBytes)} mod ${bytesPerFrame} = ${remainderBytes}).`
          });
        }
      }
    }

    // Sample rate & duration
    const hasSampleRate = typeof glb['core:sample_rate'] === 'number' && glb['core:sample_rate'] > 0;
    const sampleRateField = hasSampleRate
      ? field(glb['core:sample_rate'], 'declared', 'global.core:sample_rate')
      : unknownField('global.core:sample_rate not declared');

    let durationField;
    if (hasSampleRate && sampleCountField.value !== null) {
      durationField = field(
        sampleCountField.value / glb['core:sample_rate'],
        'derived',
        'sample_count / sample_rate'
      );
    } else if (!hasSampleRate) {
      durationField = unknownField('Cannot derive without sample_rate');
    } else {
      durationField = unknownField('Cannot derive without dataset size');
    }

    // RF / Frequency
    const captureFreqs = captures.map(c => c.frequency).filter(f => f !== null);
    const uniqueFreqs = Array.from(new Set(captureFreqs));
    let centerFreqField;
    let retunesField;
    if (captureFreqs.length > 0) {
      centerFreqField = field(uniqueFreqs, 'declared', 'captures[].core:frequency');
      retunesField = field(Math.max(0, uniqueFreqs.length - 1), 'derived', `${captures.length} capture segment(s)`);
    } else {
      centerFreqField = unknownField('No core:frequency in captures');
      retunesField = unknownField('No capture frequencies declared');
    }

    let nominalSpanField = unknownField();
    let frequencyIntervalField = unknownField();
    let nyquistField = unknownField();

    if (hasSampleRate && parsedDt) {
      const fs = glb['core:sample_rate'];
      if (parsedDt.isComplex) {
        nominalSpanField = field(fs, 'derived', 'Complex baseband span equals sample_rate (fs)');
        if (uniqueFreqs.length === 1) {
          const fc = uniqueFreqs[0];
          frequencyIntervalField = field(
            `${formatFrequency(fc - fs / 2)} – ${formatFrequency(fc + fs / 2)}`,
            'derived',
            'fc ± fs/2 (nominal sampled span)'
          );
        } else if (uniqueFreqs.length > 1) {
          frequencyIntervalField = field(
            `Varies across ${uniqueFreqs.length} center frequencies (see Captures)`,
            'derived',
            'Multiple capture frequencies'
          );
        } else {
          frequencyIntervalField = unknownField('Center frequency not declared');
        }
      } else {
        nyquistField = field(fs / 2, 'derived', 'Real-valued Nyquist limit (fs / 2)');
        nominalSpanField = field(fs / 2, 'derived', 'Real-valued baseband [0, fs/2]');
      }
    }

    // Time
    const sortedCaps = captures.slice().sort((a, b) => a.sampleStart - b.sampleStart);
    const firstDtCap = sortedCaps.find(c => c.datetime);
    const startTimeField = firstDtCap
      ? field(firstDtCap.datetime, 'declared', `captures[${firstDtCap.index}].core:datetime`)
      : unknownField('No core:datetime in captures');

    // SHA-512
    const declaredSha512 = glb['core:sha512'] ? String(glb['core:sha512']) : null;
    if (declaredSha512) {
      checks.push({
        name: 'SHA-512 hash',
        status: 'not-checked',
        message: `Declared (${declaredSha512.slice(0, 16)}…); not verified on open.`
      });
    }

    // Overall status
    const hasInvalid = checks.some(c => c.status === 'invalid');
    const hasWarning = checks.some(c => c.status === 'warning');
    let overallStatus = 'ok';
    let overallSummary = 'Metadata and dataset structurally consistent';
    if (hasInvalid) {
      overallStatus = 'invalid';
      const firstErr = checks.find(c => c.status === 'invalid');
      overallSummary = firstErr ? firstErr.message : 'Structural inconsistency detected';
    } else if (hasWarning) {
      overallStatus = 'warning';
      const firstWarn = checks.find(c => c.status === 'warning');
      overallSummary = firstWarn ? firstWarn.message : 'Parsed with structural warnings';
    } else if (!hasDataSize && !isMetadataOnly) {
      overallStatus = 'note';
      overallSummary = 'Metadata valid — pair .sigmf-data to verify size and alignment';
    } else if (isMetadataOnly) {
      overallStatus = 'note';
      overallSummary = 'Metadata-only SigMF recording';
    }

    // Extensions
    const extensions = Array.isArray(glb['core:extensions']) ? glb['core:extensions'] : [];

    // Geolocation
    const geolocation = glb['core:geolocation'] || null;

    return {
      kind: 'sigmf',
      id: opts.id || null,
      title: opts.title || opts.metaFilename || opts.dataFilename || 'SigMF Recording',
      overallStatus,
      overallSummary,
      file: {
        container: opts.container || 'SigMF Recording',
        metaFilename: opts.metaFilename || null,
        dataFilename: opts.dataFilename || declaredDataset || null,
        declaredNonConformingDataset: declaredDataset,
        dataSizeBytes: hasDataSize ? opts.dataSizeBytes : null,
        usableBytes,
        totalHeaderBytes,
        trailingBytes,
        sampleOffset,
        isMetadataOnly,
        archiveMembers: opts.archiveMembers || null,
        localDataFile: opts.dataFile || null,
        declaredSha512
      },
      encoding: {
        datatype: rawDt ? field(String(rawDt), 'declared', 'global.core:datatype') : unknownField(),
        parsed: parsedDt,
        sampleType: parsedDt ? field(parsedDt.fullDescription, 'derived', 'From SigMF datatype') : unknownField(),
        isComplex: parsedDt ? field(parsedDt.isComplex, 'derived', 'Prefix c = complex, r = real') : unknownField(),
        componentWidth: parsedDt ? field(`${parsedDt.componentBitWidth} bits`, 'derived', 'Component bit width') : unknownField(),
        sampleWidth: (parsedDt && bytesPerChannelSample !== null)
          ? field(`${parsedDt.bitsPerChannelSample} bits (${bytesPerChannelSample} bytes/${parsedDt.isComplex ? 'complex ' : ''}sample)`, 'derived', `${parsedDt.componentsPerChannel} × ${parsedDt.componentBitWidth} bits`)
          : unknownField(),
        frameWidth: (parsedDt && bytesPerFrame !== null && numChannels > 1)
          ? field(`${bitsPerFrame} bits (${bytesPerFrame} bytes/frame across ${numChannels} ch)`, 'derived', `${bytesPerChannelSample} B × ${numChannels} channels`)
          : null,
        componentOrder: parsedDt ? field(parsedDt.componentOrder, 'derived', 'SigMF Core layout') : unknownField(),
        endianness: parsedDt
          ? (parsedDt.endianness ? field(parsedDt.endianness, 'derived', parsedDt.componentBitWidth === 8 ? 'Single-byte component' : 'Datatype suffix') : unknownField('Omitted in multi-byte datatype'))
          : unknownField(),
        channels: channelsField
      },
      sampling: {
        sampleRate: sampleRateField,
        sampleCount: sampleCountField,
        scalarCount: scalarCountField,
        duration: durationField,
        nyquist: nyquistField
      },
      rf: {
        centerFrequencies: centerFreqField,
        retunes: retunesField,
        nominalSpan: nominalSpanField,
        frequencyInterval: frequencyIntervalField
      },
      time: {
        start: startTimeField
      },
      captures,
      annotations,
      metadata: {
        sigmfVersion,
        versionSupport,
        description: glb['core:description'] ? field(String(glb['core:description']), 'declared', 'global.core:description') : unknownField(),
        author: glb['core:author'] ? field(String(glb['core:author']), 'declared', 'global.core:author') : unknownField(),
        hardware: glb['core:hw'] ? field(String(glb['core:hw']), 'declared', 'global.core:hw') : unknownField(),
        recorder: glb['core:recorder'] ? field(String(glb['core:recorder']), 'declared', 'global.core:recorder') : unknownField(),
        license: glb['core:license'] ? field(String(glb['core:license']), 'declared', 'global.core:license') : unknownField(),
        geolocation: geolocation ? field(JSON.stringify(geolocation), 'declared', 'global.core:geolocation') : unknownField(),
        extensions
      },
      checks,
      rawJson: metaObj
    };
  }

  /**
   * Inspect a raw binary file with explicit (optional) user assumptions.
   * Never guesses datatype or sample rate from filename or byte contents.
   */
  function inspectRaw(options) {
    const opts = options || {};
    const sizeBytes = typeof opts.sizeBytes === 'number' ? opts.sizeBytes : null;
    const filename = opts.filename || 'unknown.raw';

    const checks = [];
    const extMatch = filename.toLowerCase().match(/\.((?:c|r)(?:i|u|f)\d+(?:_(?:le|be))?)$/);

    const rawDt = opts.datatype ? String(opts.datatype).trim() : '';
    const parsedDt = rawDt ? parseDatatype(rawDt) : null;

    if (!rawDt) {
      checks.push({
        name: 'Raw binary assumptions',
        status: 'note',
        message: extMatch
          ? `No metadata file present. Filename ends in .${extMatch[1]}, but SigInfo does not assume format from filenames — enter datatype above if known.`
          : 'No metadata file present. Supply datatype and sample rate above to derive sample count and duration.'
      });
    } else if (!parsedDt) {
      checks.push({
        name: 'Datatype',
        status: 'invalid',
        message: `Unrecognized SigMF datatype "${rawDt}". Examples: cu8, ci16_le, cf32_le, ri16_le.`
      });
    } else if (parsedDt.warnings.length > 0) {
      parsedDt.warnings.forEach(w => checks.push({ name: 'Datatype', status: 'warning', message: w }));
    }

    const numChannels = (opts.numChannels && Number.isInteger(Number(opts.numChannels)) && Number(opts.numChannels) >= 1)
      ? Number(opts.numChannels)
      : 1;
    const channelsField = opts.numChannels
      ? field(numChannels, 'user-supplied', 'Entered by user')
      : field(1, 'default', 'Assumed single channel unless specified');

    const bytesPerChannelSample = parsedDt ? parsedDt.bytesPerChannelSample : null;
    const bytesPerFrame = bytesPerChannelSample !== null ? bytesPerChannelSample * numChannels : null;

    let sampleCountField = unknownField('Requires datatype');
    let scalarCountField = unknownField('Requires datatype');

    if (sizeBytes !== null && bytesPerFrame && bytesPerFrame > 0) {
      const count = Math.floor(sizeBytes / bytesPerFrame);
      const rem = sizeBytes % bytesPerFrame;
      sampleCountField = field(count, 'derived', `${formatInt(sizeBytes)} B / ${bytesPerFrame} B per sample`);
      scalarCountField = field(count * parsedDt.componentsPerChannel * numChannels, 'derived', 'From sample count and components');

      if (rem === 0) {
        checks.push({
          name: 'Sample alignment',
          status: 'ok',
          message: `File size is an exact integer multiple of ${bytesPerFrame} bytes/sample (0 trailing bytes).`
        });
      } else {
        checks.push({
          name: 'Sample alignment',
          status: 'invalid',
          message: `File ends with ${rem} trailing byte${rem === 1 ? '' : 's'} (${formatInt(sizeBytes)} mod ${bytesPerFrame} = ${rem}). Either truncated or datatype assumption is incorrect.`
        });
      }
    }

    const srVal = (opts.sampleRate !== undefined && opts.sampleRate !== null && opts.sampleRate !== '' && Number(opts.sampleRate) > 0)
      ? Number(opts.sampleRate)
      : null;
    const sampleRateField = srVal !== null
      ? field(srVal, 'user-supplied', 'Entered by user')
      : unknownField('Not supplied');

    const durationField = (srVal !== null && sampleCountField.value !== null)
      ? field(sampleCountField.value / srVal, 'derived', 'sample_count / sample_rate')
      : unknownField('Requires datatype and sample rate');

    const fcVal = (opts.centerFreq !== undefined && opts.centerFreq !== null && opts.centerFreq !== '' && Number.isFinite(Number(opts.centerFreq)))
      ? Number(opts.centerFreq)
      : null;
    const centerFreqField = fcVal !== null
      ? field([fcVal], 'user-supplied', 'Entered by user')
      : unknownField('Not supplied');

    let nominalSpanField = unknownField();
    let frequencyIntervalField = unknownField();
    let nyquistField = unknownField();

    if (srVal !== null && parsedDt) {
      if (parsedDt.isComplex) {
        nominalSpanField = field(srVal, 'derived', 'Complex baseband span (fs)');
        if (fcVal !== null) {
          frequencyIntervalField = field(
            `${formatFrequency(fcVal - srVal / 2)} – ${formatFrequency(fcVal + srVal / 2)}`,
            'derived',
            'fc ± fs/2'
          );
        }
      } else {
        nyquistField = field(srVal / 2, 'derived', 'Real-valued Nyquist limit (fs / 2)');
        nominalSpanField = field(srVal / 2, 'derived', 'Real baseband [0, fs/2]');
      }
    }

    const hasInvalid = checks.some(c => c.status === 'invalid');
    const hasWarning = checks.some(c => c.status === 'warning');
    let overallStatus = 'note';
    let overallSummary = 'Raw binary file — metadata unknown unless supplied';
    if (hasInvalid) {
      overallStatus = 'invalid';
      overallSummary = checks.find(c => c.status === 'invalid').message;
    } else if (hasWarning) {
      overallStatus = 'warning';
      overallSummary = checks.find(c => c.status === 'warning').message;
    } else if (parsedDt) {
      overallStatus = 'ok';
      overallSummary = 'Raw binary structurally aligned with user-supplied assumptions';
    }

    return {
      kind: 'raw',
      id: opts.id || null,
      title: opts.title || filename,
      overallStatus,
      overallSummary,
      rawAssumptions: {
        datatype: rawDt,
        sampleRate: srVal !== null ? String(srVal) : '',
        centerFreq: fcVal !== null ? String(fcVal) : '',
        numChannels: opts.numChannels ? String(opts.numChannels) : ''
      },
      file: {
        container: 'Raw Binary (no container metadata)',
        metaFilename: null,
        dataFilename: filename,
        declaredNonConformingDataset: null,
        dataSizeBytes: sizeBytes,
        usableBytes: sizeBytes,
        totalHeaderBytes: 0,
        trailingBytes: 0,
        sampleOffset: null,
        isMetadataOnly: false,
        archiveMembers: null,
        localDataFile: opts.file || null,
        declaredSha512: null
      },
      encoding: {
        datatype: rawDt ? field(rawDt, 'user-supplied', 'Entered by user') : unknownField('Not supplied'),
        parsed: parsedDt,
        sampleType: parsedDt ? field(parsedDt.fullDescription, 'derived', 'From user-supplied datatype') : unknownField(),
        isComplex: parsedDt ? field(parsedDt.isComplex, 'derived', 'From user-supplied datatype') : unknownField(),
        componentWidth: parsedDt ? field(`${parsedDt.componentBitWidth} bits`, 'derived', '') : unknownField(),
        sampleWidth: (parsedDt && bytesPerChannelSample !== null)
          ? field(`${parsedDt.bitsPerChannelSample} bits (${bytesPerChannelSample} bytes/${parsedDt.isComplex ? 'complex ' : ''}sample)`, 'derived', '')
          : unknownField(),
        frameWidth: (parsedDt && bytesPerFrame !== null && numChannels > 1)
          ? field(`${parsedDt.bitsPerChannelSample * numChannels} bits (${bytesPerFrame} bytes/frame across ${numChannels} ch)`, 'derived', '')
          : null,
        componentOrder: parsedDt ? field(parsedDt.componentOrder, 'derived', '') : unknownField(),
        endianness: parsedDt
          ? (parsedDt.endianness ? field(parsedDt.endianness, 'derived', '') : unknownField('Omitted in multi-byte datatype'))
          : unknownField(),
        channels: channelsField
      },
      sampling: {
        sampleRate: sampleRateField,
        sampleCount: sampleCountField,
        scalarCount: scalarCountField,
        duration: durationField,
        nyquist: nyquistField
      },
      rf: {
        centerFrequencies: centerFreqField,
        retunes: unknownField(),
        nominalSpan: nominalSpanField,
        frequencyInterval: frequencyIntervalField
      },
      time: {
        start: unknownField('Not stored in raw binary')
      },
      captures: [],
      annotations: [],
      metadata: {
        sigmfVersion: unknownField('Not a SigMF recording'),
        versionSupport: 'none',
        description: opts.description ? field(opts.description, 'user-supplied', 'Example note') : unknownField(),
        author: unknownField(),
        hardware: unknownField(),
        recorder: unknownField(),
        license: unknownField(),
        geolocation: unknownField(),
        extensions: []
      },
      checks,
      rawJson: null
    };
  }

  /**
   * Inspect a SigMF Collection (.sigmf-collection).
   * Preserves collection semantics (does NOT conflate with a multichannel dataset).
   */
  function inspectCollection(collObj, options) {
    const opts = options || {};
    const col = (collObj && typeof collObj.collection === 'object' && collObj.collection) ? collObj.collection : {};
    const streams = Array.isArray(col['core:streams']) ? col['core:streams'] : [];
    const extensions = Array.isArray(col['core:extensions']) ? col['core:extensions'] : [];
    const checks = [];

    const rawVersion = col['core:version'];
    if (rawVersion) {
      const parsedVer = parseSemver(String(rawVersion));
      if (parsedVer && compareSemver(parsedVer, TESTED_SIGMF_MAX) > 0) {
        checks.push({
          name: 'SigMF version',
          status: 'warning',
          message: `Collection declares SigMF ${rawVersion}, newer than tested spec 1.2.x.`
        });
      } else {
        checks.push({
          name: 'SigMF version',
          status: 'ok',
          message: `SigMF Collection ${rawVersion}.`
        });
      }
    }

    checks.push({
      name: 'Collection semantics',
      status: 'note',
      message: `Contains ${streams.length} recording stream reference(s). Collections reference separate recordings rather than interleaving channels into one binary file.`
    });

    return {
      kind: 'collection',
      id: opts.id || null,
      title: opts.title || opts.filename || 'SigMF Collection',
      overallStatus: checks.some(c => c.status === 'warning') ? 'warning' : 'ok',
      overallSummary: `SigMF Collection referencing ${streams.length} recording stream${streams.length === 1 ? '' : 's'}`,
      file: {
        container: 'SigMF Collection (.sigmf-collection)',
        metaFilename: opts.filename || null,
        dataFilename: null,
        dataSizeBytes: typeof opts.sizeBytes === 'number' ? opts.sizeBytes : null,
        localDataFile: null
      },
      collection: {
        version: rawVersion ? field(String(rawVersion), 'declared', 'collection.core:version') : unknownField(),
        description: col['core:description'] ? field(String(col['core:description']), 'declared', 'collection.core:description') : unknownField(),
        author: col['core:author'] ? field(String(col['core:author']), 'declared', 'collection.core:author') : unknownField(),
        doi: col['core:collection_doi'] ? field(String(col['core:collection_doi']), 'declared', 'collection.core:collection_doi') : unknownField(),
        streams: streams.map((s, idx) => ({
          index: idx,
          name: s && s.name ? String(s.name) : 'UNKNOWN',
          hash: s && s.hash ? String(s.hash) : null
        })),
        extensions
      },
      checks,
      rawJson: collObj
    };
  }

  /**
   * Read POSIX / ustar tar headers from a .sigmf archive without extracting large datasets.
   */
  async function inspectTarArchive(file) {
    const members = [];
    const decoder = new TextDecoder('utf-8');
    let pos = 0;
    const fileSize = file.size;

    while (pos + 512 <= fileSize) {
      const headerBuf = await file.slice(pos, pos + 512).arrayBuffer();
      const bytes = new Uint8Array(headerBuf);

      // End of archive: two consecutive 512-byte zero blocks (first all-zero block stops)
      let allZero = true;
      for (let i = 0; i < 512; i++) {
        if (bytes[i] !== 0) { allZero = false; break; }
      }
      if (allZero) break;

      const nameRaw = decoder.decode(bytes.subarray(0, 100)).replace(/\0.*$/, '');
      const sizeRaw = decoder.decode(bytes.subarray(124, 136)).replace(/\0.*$/, '').trim();
      const typeFlag = String.fromCharCode(bytes[156]);
      const prefixRaw = decoder.decode(bytes.subarray(345, 500)).replace(/\0.*$/, '');
      const fullName = prefixRaw ? `${prefixRaw}/${nameRaw}` : nameRaw;

      const entrySize = sizeRaw ? parseInt(sizeRaw, 8) : 0;
      if (!Number.isFinite(entrySize) || entrySize < 0) {
        throw new Error('Malformed tar header in .sigmf archive.');
      }

      const dataStart = pos + 512;
      if (typeFlag === '0' || typeFlag === '\0' || typeFlag === '') {
        members.push({ name: fullName, size: entrySize, offset: dataStart });
      }

      const paddedSize = Math.ceil(entrySize / 512) * 512;
      pos = dataStart + paddedSize;
    }

    const metaMember = members.find(m => m.name.toLowerCase().endsWith('.sigmf-meta'));
    const collMember = members.find(m => m.name.toLowerCase().endsWith('.sigmf-collection'));

    if (metaMember) {
      const metaText = await file.slice(metaMember.offset, metaMember.offset + metaMember.size).text();
      const metaObj = JSON.parse(metaText);
      const expectedDataName = metaMember.name.replace(/\.sigmf-meta$/i, '.sigmf-data');
      const dataMember = members.find(m => m.name === expectedDataName)
        || members.find(m => m.name.toLowerCase().endsWith('.sigmf-data'));

      return inspectSigMF(metaObj, {
        title: file.name,
        container: 'SigMF Archive (.sigmf / tar)',
        metaFilename: metaMember.name,
        dataFilename: dataMember ? dataMember.name : null,
        dataSizeBytes: dataMember ? dataMember.size : null,
        archiveMembers: members.map(m => ({ name: m.name, size: m.size })),
        dataFile: dataMember ? file.slice(dataMember.offset, dataMember.offset + dataMember.size) : null
      });
    }

    if (collMember) {
      const collText = await file.slice(collMember.offset, collMember.offset + collMember.size).text();
      const collObj = JSON.parse(collText);
      return inspectCollection(collObj, {
        title: file.name,
        filename: collMember.name,
        sizeBytes: file.size
      });
    }

    throw new Error('Archive does not contain a .sigmf-meta or .sigmf-collection entry.');
  }

  /**
   * Compute SHA-512 of a Blob/File using Web Crypto API (on explicit user request).
   */
  async function computeSha512(blob) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Web Crypto API is unavailable in this browser context (requires HTTPS or localhost).');
    }
    const buf = await blob.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-512', buf);
    return Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  /**
   * Generate a clean MediaInfo-style plain-text report.
   */
  function formatPlainText(report) {
    const pad = (label) => (label + ' '.repeat(Math.max(1, 28 - label.length))) + ': ';
    const provTag = (f) => {
      if (!f || f.value === null || f.value === undefined) return '';
      if (f.provenance === 'declared') return '';
      return `  [${f.provenance}]`;
    };
    const lines = [];

    if (report.kind === 'collection') {
      lines.push('General');
      lines.push(pad('Format / container') + report.file.container);
      if (report.file.metaFilename) lines.push(pad('Collection file') + report.file.metaFilename);
      if (report.file.dataSizeBytes !== null) lines.push(pad('File size') + formatBytes(report.file.dataSizeBytes));
      lines.push(pad('SigMF version') + (report.collection.version.value || 'UNKNOWN'));
      lines.push(pad('Author') + (report.collection.author.value || 'UNKNOWN'));
      lines.push(pad('Description') + (report.collection.description.value || 'UNKNOWN'));
      lines.push(pad('Streams') + report.collection.streams.length);
      lines.push('');
      lines.push('Streams');
      if (report.collection.streams.length === 0) {
        lines.push('  (none declared)');
      } else {
        report.collection.streams.forEach((s, i) => {
          lines.push(`  [${i}] ${s.name}${s.hash ? '  sha512=' + s.hash.slice(0, 16) + '...' : ''}`);
        });
      }
      return lines.join('\n');
    }

    lines.push('General');
    lines.push(pad('Format / container') + report.file.container);
    if (report.file.dataFilename) lines.push(pad('Dataset') + report.file.dataFilename);
    if (report.file.metaFilename) lines.push(pad('Metadata') + report.file.metaFilename);
    lines.push(pad('File size') + (report.file.dataSizeBytes !== null ? formatBytes(report.file.dataSizeBytes) : 'UNKNOWN'));
    if (report.metadata.sigmfVersion.value) {
      lines.push(pad('SigMF version') + report.metadata.sigmfVersion.value);
    }
    lines.push('');

    lines.push('Encoding');
    lines.push(pad('SigMF datatype') + (report.encoding.datatype.value || 'UNKNOWN') + provTag(report.encoding.datatype));
    lines.push(pad('Sample type') + (report.encoding.sampleType.value || 'UNKNOWN') + provTag(report.encoding.sampleType));
    lines.push(pad('Component width') + (report.encoding.componentWidth.value || 'UNKNOWN'));
    lines.push(pad('Sample width') + (report.encoding.sampleWidth.value || 'UNKNOWN'));
    if (report.encoding.frameWidth) {
      lines.push(pad('Frame width (all ch)') + report.encoding.frameWidth.value);
    }
    lines.push(pad('Component order') + (report.encoding.componentOrder.value || 'UNKNOWN'));
    lines.push(pad('Endianness') + (report.encoding.endianness.value || 'UNKNOWN'));
    lines.push(pad('Channels') + (report.encoding.channels.value !== null ? String(report.encoding.channels.value) : 'UNKNOWN') + provTag(report.encoding.channels));
    lines.push('');

    lines.push('Sampling');
    lines.push(pad('Sample rate') + formatSampleRate(report.sampling.sampleRate.value) + provTag(report.sampling.sampleRate));
    const sampleLabel = (report.encoding.parsed && report.encoding.parsed.isComplex) ? 'Complex samples' : 'Samples';
    lines.push(pad(sampleLabel) + formatInt(report.sampling.sampleCount.value) + provTag(report.sampling.sampleCount));
    if (report.sampling.scalarCount.value !== null && report.encoding.parsed && report.encoding.parsed.isComplex) {
      lines.push(pad('Scalar components') + formatInt(report.sampling.scalarCount.value) + provTag(report.sampling.scalarCount));
    }
    lines.push(pad('Duration') + formatDuration(report.sampling.duration.value) + provTag(report.sampling.duration));
    lines.push('');

    lines.push('RF / Frequency');
    if (report.rf.centerFrequencies.value && report.rf.centerFrequencies.value.length > 0) {
      lines.push(pad('Center frequency') + report.rf.centerFrequencies.value.map(formatFrequency).join(', ') + provTag(report.rf.centerFrequencies));
    } else {
      lines.push(pad('Center frequency') + 'UNKNOWN');
    }
    if (report.encoding.parsed && !report.encoding.parsed.isComplex) {
      lines.push(pad('Nyquist limit (fs/2)') + formatSpan(report.sampling.nyquist.value));
    } else {
      lines.push(pad('Nominal baseband span') + formatSpan(report.rf.nominalSpan.value));
      lines.push(pad('Nominal freq interval') + (report.rf.frequencyInterval.value || 'UNKNOWN'));
    }
    lines.push('');

    lines.push('Time & Structure');
    lines.push(pad('Start time') + (report.time.start.value || 'UNKNOWN'));
    lines.push(pad('Capture segments') + String(report.captures.length));
    lines.push(pad('Annotations') + String(report.annotations.length));
    if (report.metadata.hardware.value) lines.push(pad('Hardware') + report.metadata.hardware.value);
    if (report.metadata.recorder.value) lines.push(pad('Recorder') + report.metadata.recorder.value);
    if (report.metadata.author.value) lines.push(pad('Author') + report.metadata.author.value);
    lines.push('');

    lines.push('Integrity');
    report.checks.forEach(c => {
      lines.push(pad(c.name) + `[${c.status.toUpperCase()}] ${c.message}`);
    });

    return lines.join('\n');
  }

  window.SigEngine = {
    TESTED_SIGMF_MAX,
    parseDatatype,
    inspectSigMF,
    inspectRaw,
    inspectCollection,
    inspectTarArchive,
    computeSha512,
    formatPlainText,
    formatInt,
    formatBytes,
    formatSampleRate,
    formatFrequency,
    formatSpan,
    formatDuration
  };
})(window);
