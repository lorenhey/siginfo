/**
 * SigInfo - Core Engine (v2.0.0)
 * Mathematical metrology, SigMF datatype parsing, byte geometry,
 * I/Q sample extraction, constellation metrics, and FFT computation.
 */

(function (window) {
  'use strict';

  const DATATYPE_REGEX = /^(c|r)(i|u|f)(\d+)(?:_(le|be))?$/;

  class SigInfoEngine {
    constructor() {
      this.version = "2.0.0";
    }

    /**
     * Parses a SigMF datatype string (e.g., 'cu8', 'ci16_le', 'cf32_le', 'ri16_be').
     */
    parseDatatype(datatypeStr) {
      if (!datatypeStr) return null;
      const match = datatypeStr.trim().toLowerCase().match(DATATYPE_REGEX);
      if (!match) return null;

      const isComplex = match[1] === 'c';
      const typeCode = match[2];
      const isSigned = typeCode === 'i' || typeCode === 'f';
      const isFloat = typeCode === 'f';
      const bitWidth = parseInt(match[3], 10);
      const endianRaw = match[4];

      let endianness = 'not applicable';
      if (bitWidth > 8) {
        endianness = endianRaw === 'be' ? 'big endian' : 'little endian';
      }

      const componentsPerSample = isComplex ? 2 : 1;
      const bitsPerSample = bitWidth * componentsPerSample;
      if (bitsPerSample % 8 !== 0) return null;

      const bytesPerSample = bitsPerSample / 8;

      return {
        raw: datatypeStr,
        isComplex,
        isSigned,
        isFloat,
        componentBitWidth: bitWidth,
        componentsPerSample,
        bytesPerSample,
        endianness,
        iqOrder: isComplex ? 'I, Q (interleaved)' : 'Real',
        interleaved: isComplex
      };
    }

    /**
     * Inspects file size and checks byte alignment against sample size.
     */
    checkAlignment(fileSizeBytes, bytesPerSample) {
      if (!bytesPerSample || bytesPerSample <= 0) {
        return {
          status: 'INVALID',
          sampleCount: 0,
          remainderBytes: 0,
          message: 'Bytes per sample inválido.'
        };
      }

      const remainder = fileSizeBytes % bytesPerSample;
      const sampleCount = Math.floor(fileSizeBytes / bytesPerSample);

      if (remainder === 0) {
        return {
          status: 'VALID',
          sampleCount,
          remainderBytes: 0,
          message: `Alineación perfecta: ${sampleCount} muestras exactas (${bytesPerSample} bytes/muestra).`
        };
      } else {
        return {
          status: 'INVALID',
          sampleCount,
          remainderBytes: remainder,
          message: `Desalineación detectada: sobran ${remainder} bytes (resto de ${fileSizeBytes} B mod ${bytesPerSample}). Archivo posiblemente truncado o corrupto.`
        };
      }
    }

    /**
     * Calculates derived duration and Nyquist bandwidth span.
     */
    calculateSamplingMetrics(sampleCount, sampleRateHz, isComplex, centerFreqHz = 0) {
      const hasRate = sampleRateHz && sampleRateHz > 0;
      const durationSec = hasRate ? sampleCount / sampleRateHz : null;

      let nominalBandwidthHz = null;
      let freqMinHz = null;
      let freqMaxHz = null;

      if (hasRate) {
        if (isComplex) {
          // Complex IQ: Bandwidth = sample rate, span [-fs/2, +fs/2] around fc
          nominalBandwidthHz = sampleRateHz;
          freqMinHz = centerFreqHz - sampleRateHz / 2.0;
          freqMaxHz = centerFreqHz + sampleRateHz / 2.0;
        } else {
          // Real: Bandwidth = sample rate / 2, span [0, fs/2]
          nominalBandwidthHz = sampleRateHz / 2.0;
          freqMinHz = 0;
          freqMaxHz = sampleRateHz / 2.0;
        }
      }

      return {
        durationSec,
        nominalBandwidthHz,
        freqMinHz,
        freqMaxHz
      };
    }

    /**
     * Extracts normalized Float32 arrays for I and Q components from raw buffer.
     * Samples are normalized to [-1.0, +1.0] for analysis and plotting.
     */
    decodeSamples(buffer, datatypeInfo, maxSamples = 2048) {
      if (!buffer || !datatypeInfo) return { iData: new Float32Array(0), qData: new Float32Array(0) };

      const bytes = new Uint8Array(buffer);
      const isComplex = datatypeInfo.isComplex;
      const bitWidth = datatypeInfo.componentBitWidth;
      const isFloat = datatypeInfo.isFloat;
      const isSigned = datatypeInfo.isSigned;
      const isLittleEndian = datatypeInfo.endianness !== 'big endian';
      const bytesPerSample = datatypeInfo.bytesPerSample;

      const totalSamples = Math.floor(bytes.length / bytesPerSample);
      const n = Math.min(totalSamples, maxSamples);

      const iData = new Float32Array(n);
      const qData = new Float32Array(n);
      const view = new DataView(buffer);

      let offset = 0;
      for (let s = 0; s < n; s++) {
        if (bitWidth === 8) {
          if (isSigned) {
            iData[s] = view.getInt8(offset) / 128.0;
            offset += 1;
            if (isComplex) {
              qData[s] = view.getInt8(offset) / 128.0;
              offset += 1;
            }
          } else {
            // Unsigned 8-bit (e.g. RTL-SDR cu8, midpoint 127.5)
            iData[s] = (view.getUint8(offset) - 127.5) / 127.5;
            offset += 1;
            if (isComplex) {
              qData[s] = (view.getUint8(offset) - 127.5) / 127.5;
              offset += 1;
            }
          }
        } else if (bitWidth === 16) {
          if (isSigned) {
            iData[s] = view.getInt16(offset, isLittleEndian) / 32768.0;
            offset += 2;
            if (isComplex) {
              qData[s] = view.getInt16(offset, isLittleEndian) / 32768.0;
              offset += 2;
            }
          } else {
            iData[s] = (view.getUint16(offset, isLittleEndian) - 32767.5) / 32767.5;
            offset += 2;
            if (isComplex) {
              qData[s] = (view.getUint16(offset, isLittleEndian) - 32767.5) / 32767.5;
              offset += 2;
            }
          }
        } else if (bitWidth === 32) {
          if (isFloat) {
            iData[s] = view.getFloat32(offset, isLittleEndian);
            offset += 4;
            if (isComplex) {
              qData[s] = view.getFloat32(offset, isLittleEndian);
              offset += 4;
            }
          } else if (isSigned) {
            iData[s] = view.getInt32(offset, isLittleEndian) / 2147483648.0;
            offset += 4;
            if (isComplex) {
              qData[s] = view.getInt32(offset, isLittleEndian) / 2147483648.0;
              offset += 4;
            }
          }
        }
      }

      return { iData, qData };
    }

    /**
     * Computes statistics on decoded I/Q samples: DC offset, RMS power, Peak power, I/Q imbalance.
     */
    computeIQStats(iData, qData) {
      const n = iData.length;
      if (n === 0) return { dcI: 0, dcQ: 0, rmsI: 0, rmsQ: 0, powerDbfs: -100, ampImbalanceDb: 0 };

      let sumI = 0, sumQ = 0;
      let sumSqI = 0, sumSqQ = 0;
      let maxAbs = 0;

      for (let i = 0; i < n; i++) {
        const vi = iData[i];
        const vq = qData[i];
        sumI += vi;
        sumQ += vq;
        sumSqI += vi * vi;
        sumSqQ += vq * vq;
        const mag = Math.sqrt(vi * vi + vq * vq);
        if (mag > maxAbs) maxAbs = mag;
      }

      const meanI = sumI / n;
      const meanQ = sumQ / n;
      const rmsI = Math.sqrt(sumSqI / n);
      const rmsQ = Math.sqrt(sumSqQ / n);
      const totalRms = Math.sqrt((sumSqI + sumSqQ) / n);
      const powerDbfs = totalRms > 1e-9 ? 20.0 * Math.log10(totalRms) : -120.0;

      const ampImbalanceDb = (rmsI > 1e-9 && rmsQ > 1e-9) ? 20.0 * Math.log10(rmsI / rmsQ) : 0.0;

      return {
        dcI: meanI,
        dcQ: meanQ,
        rmsI,
        rmsQ,
        totalRms,
        maxAbs,
        powerDbfs,
        ampImbalanceDb
      };
    }

    /**
     * Fast Fourier Transform (FFT) for Radix-2 Complex Input.
     * Computes Power Spectral Density (PSD) in dBFS.
     */
    computeComplexFFT(iData, qData, fftSize = 512) {
      const n = Math.min(fftSize, Math.pow(2, Math.floor(Math.log2(iData.length))));
      if (n < 64) return { psdDb: new Float32Array(0), n: 0 };

      const re = new Float32Array(n);
      const im = new Float32Array(n);

      // Apply Hann Window to reduce spectral leakage
      for (let i = 0; i < n; i++) {
        const w = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / (n - 1)));
        re[i] = iData[i] * w;
        im[i] = qData[i] * w;
      }

      // Bit-reversal permutation
      let j = 0;
      for (let i = 0; i < n - 1; i++) {
        if (i < j) {
          const tr = re[i]; re[i] = re[j]; re[j] = tr;
          const ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
        let k = n >> 1;
        while (k <= j) {
          j -= k;
          k >>= 1;
        }
        j += k;
      }

      // Cooley-Tukey Radix-2 FFT
      for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1;
        const angle = (-2.0 * Math.PI) / len;
        const wStepR = Math.cos(angle);
        const wStepI = Math.sin(angle);

        for (let i = 0; i < n; i += len) {
          let wr = 1.0;
          let wi = 0.0;
          for (let k = 0; k < half; k++) {
            const uR = re[i + k];
            const uI = im[i + k];
            const vR = re[i + k + half] * wr - im[i + k + half] * wi;
            const vI = re[i + k + half] * wi + im[i + k + half] * wr;

            re[i + k] = uR + vR;
            im[i + k] = uI + vI;
            re[i + k + half] = uR - vR;
            im[i + k + half] = uI - vI;

            const nextWr = wr * wStepR - wi * wStepI;
            wi = wr * wStepI + wi * wStepR;
            wr = nextWr;
          }
        }
      }

      // Compute PSD with FFT-shift (negative frequencies first, DC center, positive right)
      const psdDb = new Float32Array(n);
      const halfN = n >> 1;

      for (let i = 0; i < n; i++) {
        // Shift zero frequency to center
        const shiftedIdx = (i + halfN) % n;
        const magSq = (re[shiftedIdx] * re[shiftedIdx] + im[shiftedIdx] * im[shiftedIdx]) / (n * n);
        const db = magSq > 1e-12 ? 10.0 * Math.log10(magSq) : -120.0;
        psdDb[i] = Math.max(-120.0, db);
      }

      return { psdDb, n };
    }
  }

  window.SigInfoEngine = SigInfoEngine;
})(window);
