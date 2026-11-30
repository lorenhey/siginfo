/**
 * SigInfo — Example Fixtures
 * Realistic metadata and byte-size test cases covering common SigMF structures,
 * edge cases (missing fields, truncated datasets, real-valued samples, future spec versions),
 * raw binary files, and SigMF Collections.
 */

(function (window) {
  'use strict';

  const EXAMPLES = [
    {
      id: 'hi-21cm-cu8',
      label: 'observation_hi_21cm (cu8, 17.28 GB)',
      kind: 'sigmf',
      metaFilename: 'observation_hi_21cm.sigmf-meta',
      dataFilename: 'observation_hi_21cm.sigmf-data',
      dataSizeBytes: 17280000000, // 8,640,000,000 complex samples * 2 B = 1 h @ 2.4 MS/s
      meta: {
        global: {
          'core:datatype': 'cu8',
          'core:sample_rate': 2400000,
          'core:version': '1.2.0',
          'core:num_channels': 1,
          'core:description': 'Drift-scan recording near the 21 cm neutral hydrogen line.',
          'core:hw': 'RTL-SDR Blog v4 (R828D) + LNA',
          'core:recorder': 'rtl_sdr 0.6.0',
          'core:license': 'https://creativecommons.org/publicdomain/zero/1.0/',
          'core:sha512': '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08d41d8cd98f00b204e9800998ecf8427e0123456789abcdef0123456789abcdef'
        },
        captures: [
          {
            'core:sample_start': 0,
            'core:frequency': 1420000000,
            'core:datetime': '2026-09-13T01:32:14.250Z'
          }
        ],
        annotations: [
          {
            'core:sample_start': 0,
            'core:sample_count': 240000000,
            'core:label': 'Calibration load (cold sky)',
            'core:comment': 'First 100 s reference window'
          },
          {
            'core:sample_start': 2880000000,
            'core:sample_count': 1440000000,
            'core:freq_lower_edge': 1420200000,
            'core:freq_upper_edge': 1420600000,
            'core:label': 'Galactic plane transit'
          },
          {
            'core:sample_start': 7200000000,
            'core:sample_count': 48000000,
            'core:label': 'Local interference spike',
            'core:comment': 'Flagged during post-capture log check'
          }
        ]
      }
    },
    {
      id: 'adsb-cf32',
      label: 'adsb_1090mhz (cf32_le, 8 B/sample)',
      kind: 'sigmf',
      metaFilename: 'adsb_1090mhz.sigmf-meta',
      dataFilename: 'adsb_1090mhz.sigmf-data',
      dataSizeBytes: 32000000, // 4,000,000 complex float32 samples = 2.0 s @ 2 MS/s
      meta: {
        global: {
          'core:datatype': 'cf32_le',
          'core:sample_rate': 2000000,
          'core:version': '1.2.5',
          'core:description': 'Short 1090 MHz Mode-S / ADS-B IQ capture stored as interleaved IEEE-754 float32.',
          'core:hw': 'USRP B200mini',
          'core:recorder': 'GNU Radio 3.10.9'
        },
        captures: [
          {
            'core:sample_start': 0,
            'core:frequency': 1090000000,
            'core:datetime': '2026-10-04T18:11:02.000Z'
          }
        ],
        annotations: [
          {
            'core:sample_start': 142800,
            'core:sample_count': 240,
            'core:label': 'DF17 squitter burst'
          }
        ]
      }
    },
    {
      id: 'noaa-retune-ci16',
      label: 'vhf_retune_segments (ci16_le, 2 captures)',
      kind: 'sigmf',
      metaFilename: 'vhf_retune_segments.sigmf-meta',
      dataFilename: 'vhf_retune_segments.sigmf-data',
      dataSizeBytes: 176400000, // 44,100,000 samples * 4 B = 40.0 s @ 1.1025 MS/s
      meta: {
        global: {
          'core:datatype': 'ci16_le',
          'core:sample_rate': 1102500,
          'core:version': '1.2.0',
          'core:description': 'VHF weather band capture with a mid-recording LO retune between two APT frequencies.',
          'core:hw': 'Airspy HF+ Discovery',
          'core:recorder': 'airspyhf_rx'
        },
        captures: [
          {
            'core:sample_start': 0,
            'core:frequency': 137100000,
            'core:datetime': '2026-10-12T13:45:00.000Z'
          },
          {
            'core:sample_start': 22050000,
            'core:frequency': 137912500,
            'core:datetime': '2026-10-12T13:45:20.000Z'
          }
        ],
        annotations: []
      }
    },
    {
      id: 'adc-real-ri16',
      label: 'if_adc_real (ri16_le, real-valued)',
      kind: 'sigmf',
      metaFilename: 'if_adc_real.sigmf-meta',
      dataFilename: 'if_adc_real.sigmf-data',
      dataSizeBytes: 200000000, // 100,000,000 real 16-bit samples = 10.0 s @ 10 MS/s
      meta: {
        global: {
          'core:datatype': 'ri16_le',
          'core:sample_rate': 10000000,
          'core:version': '1.2.0',
          'core:description': 'Direct-sampled real IF ADC output (not I/Q). Nyquist bandwidth is fs / 2.',
          'core:hw': '16-bit ADC evaluation board',
          'core:recorder': 'custom dma_dump'
        },
        captures: [
          {
            'core:sample_start': 0,
            'core:datetime': '2026-08-19T09:05:11.500Z'
          }
        ],
        annotations: []
      }
    },
    {
      id: 'truncated-cf32',
      label: 'interrupted_transfer (cf32_le, 5 B remainder)',
      kind: 'sigmf',
      metaFilename: 'interrupted_transfer.sigmf-meta',
      dataFilename: 'interrupted_transfer.sigmf-data',
      dataSizeBytes: 4101, // 512 * 8 + 5 trailing bytes
      meta: {
        global: {
          'core:datatype': 'cf32_le',
          'core:sample_rate': 1000000,
          'core:version': '1.0.0',
          'core:description': 'Aborted USB transfer leaving an incomplete 8-byte complex sample at EOF.',
          'core:hw': 'HackRF One',
          'core:recorder': 'hackrf_transfer'
        },
        captures: [
          {
            'core:sample_start': 0,
            'core:frequency': 433920000,
            'core:datetime': '2026-10-21T15:20:00Z'
          }
        ],
        annotations: []
      }
    },
    {
      id: 'missing-fields',
      label: 'partial_metadata (missing rate & freq)',
      kind: 'sigmf',
      metaFilename: 'partial_metadata.sigmf-meta',
      dataFilename: 'partial_metadata.sigmf-data',
      dataSizeBytes: 4800000, // 2,400,000 cu8 samples; duration must remain UNKNOWN
      meta: {
        global: {
          'core:datatype': 'cu8',
          'core:version': '1.0.0',
          'core:description': 'Minimal valid SigMF metadata without sample_rate, frequency, or start time.'
        },
        captures: [
          {
            'core:sample_start': 0
          }
        ],
        annotations: []
      }
    },
    {
      id: 'future-spec',
      label: 'future_spec_v1_4 (SigMF 1.4.0 warning)',
      kind: 'sigmf',
      metaFilename: 'future_spec_v1_4.sigmf-meta',
      dataFilename: 'future_spec_v1_4.sigmf-data',
      dataSizeBytes: 16000000, // 1,000,000 cf64_be samples (16 B each)
      meta: {
        global: {
          'core:datatype': 'cf64_be',
          'core:sample_rate': 500000,
          'core:version': '1.4.0',
          'core:description': 'Test fixture declaring a SigMF version newer than 1.2.x.'
        },
        captures: [
          {
            'core:sample_start': 0,
            'core:frequency': 915000000
          }
        ],
        annotations: []
      }
    },
    {
      id: 'raw-cu8',
      label: 'mystery_capture.cu8 (raw binary)',
      kind: 'raw',
      filename: 'mystery_capture.cu8',
      sizeBytes: 9600000, // 4,800,000 cu8 samples = 2 s @ 2.4 MS/s if supplied
      assumptions: {
        datatype: '',
        sampleRate: '',
        centerFreq: '',
        numChannels: ''
      }
    },
    {
      id: 'collection-array',
      label: 'dual_rx_array (SigMF Collection)',
      kind: 'collection',
      filename: 'dual_rx_array.sigmf-collection',
      sizeBytes: 642,
      collectionObj: {
        collection: {
          'core:version': '1.2.0',
          'core:description': 'Two phase-coherent receiver streams recorded into separate SigMF files.',
          'core:author': 'RF Lab',
          'core:streams': [
            {
              name: 'rx_north_ch0',
              hash: 'a3e4c9f8b2d10744e69a1204c33f90b211a8d4f0c5e27b901122334455667788'
            },
            {
              name: 'rx_south_ch1',
              hash: 'f018b7e3c9a45512d77b8810a22e41c900f3c6a8d1b59e449988776655443322'
            }
          ]
        }
      }
    }
  ];

  window.SigCatalog = EXAMPLES;
})(window);
