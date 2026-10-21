/**
 * SigInfo - Benchmark Catalog of SDR & RF Captures
 * Preconfigured SigMF recordings across common SDR datatypes (cu8, ci8, ci16_le, cf32_le).
 */

(function (window) {
  'use strict';

  function generateSampleBuffer(config) {
    const { datatype, nSamples, signalType, remainderBytes = 0 } = config;
    const isComplex = datatype.startsWith('c');
    const isFloat = datatype.includes('f');
    const bitWidth = parseInt(datatype.match(/\d+/)[0], 10);
    const bytesPerComponent = bitWidth / 8;
    const bytesPerSample = (isComplex ? 2 : 1) * bytesPerComponent;

    const totalBytes = nSamples * bytesPerSample + remainderBytes;
    const buffer = new ArrayBuffer(totalBytes);
    const view = new DataView(buffer);

    let offset = 0;
    for (let s = 0; s < nSamples; s++) {
      const t = s / nSamples;
      let iVal = 0.0;
      let qVal = 0.0;

      // Base noise
      const u1 = Math.max(1e-12, Math.random());
      const u2 = Math.random();
      const noise = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2) * 0.08;

      if (signalType === 'adsb') {
        // PPM pulsed signal bursts
        const burst = (s % 200 < 30) ? 0.75 : 0.0;
        const phase = 2.0 * Math.PI * 0.1 * s;
        iVal = (burst + noise) * Math.cos(phase);
        qVal = (burst + noise) * Math.sin(phase);
      } else if (signalType === 'apt') {
        // FM carrier with 2.4 kHz AM video subcarrier
        const fSub = 2.0 * Math.PI * (2400 / 1102500) * s;
        const subcarrier = 0.5 + 0.35 * Math.sin(fSub);
        const modFreq = 0.05 * Math.sin(2.0 * Math.PI * 0.002 * s);
        iVal = subcarrier * Math.cos(modFreq) + noise;
        qVal = subcarrier * Math.sin(modFreq) + noise;
      } else if (signalType === 'fm') {
        // Wideband FM stereo broadcast
        const phase = 2.0 * Math.PI * 0.15 * s + 0.8 * Math.sin(2.0 * Math.PI * 0.01 * s);
        iVal = 0.65 * Math.cos(phase) + noise * 0.5;
        qVal = 0.65 * Math.sin(phase) + noise * 0.5;
      } else if (signalType === 'h-line') {
        // 21cm Hydrogen Line: Broad Gaussian peak on thermal noise
        const freqOffset = (s - nSamples / 2) / (nSamples / 8);
        const line = 0.55 * Math.exp(-0.5 * freqOffset * freqOffset);
        iVal = (noise * 0.2 + line) * Math.cos(2.0 * Math.PI * 0.05 * s);
        qVal = (noise * 0.2 + line) * Math.sin(2.0 * Math.PI * 0.05 * s);
      } else if (signalType === 'lora') {
        // Chirp Spread Spectrum: linear frequency sweep
        const chirpRate = 0.25;
        const phase = 2.0 * Math.PI * ((s % 400) / 400.0) * chirpRate * s;
        iVal = 0.7 * Math.cos(phase) + noise;
        qVal = 0.7 * Math.sin(phase) + noise;
      } else {
        // Generic noise
        iVal = noise;
        qVal = noise;
      }

      // Clamp to [-1.0, +1.0]
      iVal = Math.max(-1.0, Math.min(1.0, iVal));
      qVal = Math.max(-1.0, Math.min(1.0, qVal));

      // Pack into DataView
      if (bitWidth === 8) {
        if (datatype.includes('u')) {
          view.setUint8(offset, Math.floor(iVal * 127.5 + 127.5));
          offset += 1;
          if (isComplex) {
            view.setUint8(offset, Math.floor(qVal * 127.5 + 127.5));
            offset += 1;
          }
        } else {
          view.setInt8(offset, Math.floor(iVal * 127.0));
          offset += 1;
          if (isComplex) {
            view.setInt8(offset, Math.floor(qVal * 127.0));
            offset += 1;
          }
        }
      } else if (bitWidth === 16) {
        view.setInt16(offset, Math.floor(iVal * 32767.0), true);
        offset += 2;
        if (isComplex) {
          view.setInt16(offset, Math.floor(qVal * 32767.0), true);
          offset += 2;
        }
      } else if (bitWidth === 32) {
        if (isFloat) {
          view.setFloat32(offset, iVal, true);
          offset += 4;
          if (isComplex) {
            view.setFloat32(offset, qVal, true);
            offset += 4;
          }
        } else {
          view.setInt32(offset, Math.floor(iVal * 2147483647.0), true);
          offset += 4;
          if (isComplex) {
            view.setInt32(offset, Math.floor(qVal * 2147483647.0), true);
            offset += 4;
          }
        }
      }
    }

    // Add orphan remainder bytes if requested
    for (let r = 0; r < remainderBytes; r++) {
      view.setUint8(offset + r, 0xAA);
    }

    return buffer;
  }

  const CATALOG = [
    {
      id: 'adsb-1090-cu8',
      name: 'ADS-B Mode-S Transponder (1090 MHz)',
      receiver: 'RTL-SDR v4 (R828D)',
      filename: 'flight_transponder_adsb.sigmf-data',
      sigmfMeta: {
        global: {
          "core:datatype": "cu8",
          "core:sample_rate": 2000000,
          "core:version": "1.0.0",
          "core:description": "Trama de posicionamiento aeronáutico ADS-B Mode-S en 1090 MHz transmitida por aeronaves comerciales.",
          "core:recorder": "RTL-SDR Blog v4 via rtl_sdr",
          "core:author": "Observatorio Loren Hey",
          "core:hw": "RTL2832U + R828D"
        },
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 1090000000,
            "core:datetime": "2026-10-21T12:00:00Z"
          }
        ],
        annotations: [
          {
            "core:sample_start": 120,
            "core:sample_count": 224,
            "core:label": "Mode-S DF17 Extended Squitter",
            "core:comment": "Mensaje de posición en el aire (ICAO 24-bit 0x4840D3)"
          }
        ]
      },
      buffer: generateSampleBuffer({ datatype: 'cu8', nSamples: 4096, signalType: 'adsb' })
    },

    {
      id: 'noaa-137-ci16',
      name: 'NOAA-19 APT Weather Satellite (137.1 MHz)',
      receiver: 'Airspy HF+ Discovery',
      filename: 'noaa19_pass_apt.sigmf-data',
      sigmfMeta: {
        global: {
          "core:datatype": "ci16_le",
          "core:sample_rate": 1102500,
          "core:version": "1.0.0",
          "core:description": "Pasaje orbital del satélite meteorológico polar NOAA-19 transmitiendo imágenes en formato APT sobre portadora FM.",
          "core:recorder": "Airspy HF+ / SDR# v1.0",
          "core:author": "Estación Terrena La Plata"
        },
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 137100000,
            "core:datetime": "2026-10-21T13:45:00Z"
          }
        ],
        annotations: [
          {
            "core:sample_start": 500,
            "core:sample_count": 1024,
            "core:label": "Sync Train A",
            "core:comment": "Tren de sincronismo de línea de imagen infrarroja (Canal B)"
          }
        ]
      },
      buffer: generateSampleBuffer({ datatype: 'ci16_le', nSamples: 2048, signalType: 'apt' })
    },

    {
      id: 'fm-broadcast-cf32',
      name: 'Emisora FM Comercial Estéreo (98.5 MHz)',
      receiver: 'Ettus USRP B200',
      filename: 'fm_stereo_broadcast.sigmf-data',
      sigmfMeta: {
        global: {
          "core:datatype": "cf32_le",
          "core:sample_rate": 250000,
          "core:version": "1.0.0",
          "core:description": "Emisión comercial FM estéreo de alta fidelidad con tono piloto de 19 kHz y subportadora estéreo DSB-SC en 38 kHz.",
          "core:recorder": "Ettus Research USRP B200 / GNU Radio 3.10",
          "core:author": "Laboratorio de Telecomunicaciones"
        },
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 98500000,
            "core:datetime": "2026-10-21T14:15:30Z"
          }
        ],
        annotations: []
      },
      buffer: generateSampleBuffer({ datatype: 'cf32_le', nSamples: 2048, signalType: 'fm' })
    },

    {
      id: 'h-line-21cm-cf32',
      name: 'Línea de Hidrógeno Neutro 21 cm (1420.4 MHz)',
      receiver: 'LimeSDR USB / Dish 3m',
      filename: 'radioastro_hi_21cm.sigmf-data',
      sigmfMeta: {
        global: {
          "core:datatype": "cf32_le",
          "core:sample_rate": 2400000,
          "core:version": "1.0.0",
          "core:description": "Espectro de radiotelescopio en el plano galáctico (l=42°, b=0°). Emisión térmica interestelar del hiperfino del hidrógeno neutro (21 cm).",
          "core:recorder": "LimeSDR USB / Radio-Telescope Workbench",
          "core:author": "Observatorio Radioastronómico"
        },
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 1420405751,
            "core:datetime": "2026-10-21T14:30:00Z"
          }
        ],
        annotations: [
          {
            "core:sample_start": 256,
            "core:sample_count": 512,
            "core:label": "H I Galactic Peak",
            "core:comment": "Emisión del brazo espiral de Perseo (v_LSR = +12 km/s)"
          }
        ]
      },
      buffer: generateSampleBuffer({ datatype: 'cf32_le', nSamples: 2048, signalType: 'h-line' })
    },

    {
      id: 'lora-868-ci8',
      name: 'Transmisión IoT LoRa 868 MHz (CSS Chirp)',
      receiver: 'BladeRF 2.0 Micro',
      filename: 'lora_eu868_telemetry.sigmf-data',
      sigmfMeta: {
        global: {
          "core:datatype": "ci8",
          "core:sample_rate": 1000000,
          "core:version": "1.0.0",
          "core:description": "Paquete de telemetría de sensor industrial transmitiendo en modulación Chirp Spread Spectrum (LoRa SF7, BW 125 kHz) en banda libre ISM 868 MHz.",
          "core:recorder": "BladeRF xA4 / Osmocom",
          "core:author": "Red Industrial de Sensores"
        },
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 868100000,
            "core:datetime": "2026-10-21T15:00:00Z"
          }
        ],
        annotations: [
          {
            "core:sample_start": 0,
            "core:sample_count": 800,
            "core:label": "LoRa Preamble",
            "core:comment": "8 upchirps de preámbulo para sincronización de símbolo"
          }
        ]
      },
      buffer: generateSampleBuffer({ datatype: 'ci8', nSamples: 2048, signalType: 'lora' })
    },

    {
      id: 'corrupt-misaligned-cf32',
      name: 'Captura Truncada con Desalineación (Remainder 5 B)',
      receiver: 'HackRF One (Corrupted Bus Transfer)',
      filename: 'corrupted_interrupted.sigmf-data',
      sigmfMeta: {
        global: {
          "core:datatype": "cf32_le",
          "core:sample_rate": 1000000,
          "core:version": "1.0.0",
          "core:description": "Grabación interrumpida abruptamente por desconexión de bus USB. Para cf32_le (8 bytes/muestra), el tamaño de archivo contiene 5 bytes huérfanos que impiden una lectura de muestras entera.",
          "core:recorder": "HackRF One / hackrf_transfer",
          "core:author": "Test Fixture de Integridad"
        },
        captures: [
          {
            "core:sample_start": 0,
            "core:frequency": 433920000,
            "core:datetime": "2026-10-21T15:20:00Z"
          }
        ],
        annotations: []
      },
      buffer: generateSampleBuffer({ datatype: 'cf32_le', nSamples: 512, signalType: 'noise', remainderBytes: 5 })
    }
  ];

  window.SigCatalog = CATALOG;
})(window);
