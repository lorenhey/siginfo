/**
 * SigInfo - Main Application Controller
 * Manages state, UI bindings, preset catalog loading,
 * sample decoding, and visual plot updates.
 */

(function (window) {
  'use strict';

  class SigApp {
    constructor() {
      this.engine = new window.SigInfoEngine();
      this.plotter = new window.SigPlotter();
      this.cli = null;

      this.currentRecording = null;
      this.currentDecoded = null;
      this.currentStats = null;
      this.currentPSD = null;

      this.init();
    }

    init() {
      // 1. Initialize CLI
      this.cli = new window.SigCLI('cliOutput', 'cliInput', this);

      // 2. Populate Catalog Dropdown
      this._initCatalogSelect();

      // 3. Bind UI Events
      this._bindEvents();

      // 4. Load Initial Recording (ADS-B Mode-S)
      if (window.SigCatalog && window.SigCatalog.length > 0) {
        this.loadRecording(window.SigCatalog[0]);
      }

      // 5. Typeset KaTeX formulas
      this.renderMath();
    }

    _initCatalogSelect() {
      const select = document.getElementById('catalogSelect');
      if (!select || !window.SigCatalog) return;

      select.innerHTML = '';
      window.SigCatalog.forEach(rec => {
        const opt = document.createElement('option');
        opt.value = rec.id;
        opt.textContent = `${rec.name} [${rec.sigmfMeta.global['core:datatype']}]`;
        select.appendChild(opt);
      });

      select.addEventListener('change', (e) => {
        const found = window.SigCatalog.find(c => c.id === e.target.value);
        if (found) this.loadRecording(found);
      });
    }

    _bindEvents() {
      // Tab Navigation
      const tabBtns = document.querySelectorAll('.nav-tab-btn');
      tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          tabBtns.forEach(b => {
            b.classList.remove('active-tab');
            b.classList.add('inactive-tab');
          });
          document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));

          btn.classList.add('active-tab');
          btn.classList.remove('inactive-tab');

          const targetId = `tab-${btn.dataset.tab}`;
          const targetEl = document.getElementById(targetId);
          if (targetEl) {
            targetEl.classList.remove('hidden');
            if (btn.dataset.tab === 'inspect' || btn.dataset.tab === 'signal') {
              this._renderCurrentPlots();
            }
          }
        });
      });

      // Export Buttons
      const btnExportMeta = document.getElementById('btnExportMeta');
      if (btnExportMeta) {
        btnExportMeta.addEventListener('click', () => this.exportSigMF());
      }

      const btnExportCSV = document.getElementById('btnExportCSV');
      if (btnExportCSV) {
        btnExportCSV.addEventListener('click', () => this.exportCSV());
      }

      // File Drag & Drop
      const dropzone = document.getElementById('fileDropzone');
      const fileInput = document.getElementById('fileInput');
      if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => {
          if (e.target.files.length > 0) this.handleFileUpload(e.target.files[0]);
        });

        dropzone.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('border-cyan-500');
        });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('border-cyan-500'));
        dropzone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('border-cyan-500');
          if (e.dataTransfer.files.length > 0) this.handleFileUpload(e.dataTransfer.files[0]);
        });
      }

      // Window resize re-renders plots
      window.addEventListener('resize', () => {
        this._renderCurrentPlots();
      });
    }

    loadRecording(rec) {
      this.currentRecording = rec;

      const meta = rec.sigmfMeta.global;
      const cap = rec.sigmfMeta.captures[0] || {};
      const datatype = meta['core:datatype'];
      const dtInfo = this.engine.parseDatatype(datatype);

      // Alignment check
      const fileSizeBytes = rec.buffer.byteLength;
      const alignment = this.engine.checkAlignment(fileSizeBytes, dtInfo ? dtInfo.bytesPerSample : 1);
      rec.alignment = alignment;

      // Derived sampling metrics
      const sampleRateHz = meta['core:sample_rate'];
      const centerFreqHz = cap['core:frequency'] || 0;
      const metrics = this.engine.calculateSamplingMetrics(alignment.sampleCount, sampleRateHz, dtInfo.isComplex, centerFreqHz);
      rec.samplingMetrics = {
        sampleCount: alignment.sampleCount,
        ...metrics
      };

      // Decode I/Q samples
      const decoded = this.engine.decodeSamples(rec.buffer, dtInfo, 2048);
      this.currentDecoded = decoded;

      // Compute I/Q stats
      const stats = this.engine.computeIQStats(decoded.iData, decoded.qData);
      this.currentStats = stats;

      // Compute FFT PSD
      const psd = this.engine.computeComplexFFT(decoded.iData, decoded.qData, 512);
      this.currentPSD = psd;

      // Update UI Header & Information Cards
      this._updateUI(rec, dtInfo, alignment, metrics, stats);

      // Render Plots
      this._renderCurrentPlots();
    }

    _updateUI(rec, dtInfo, alignment, metrics, stats) {
      // Sync Catalog Select
      const select = document.getElementById('catalogSelect');
      if (select) select.value = rec.id;

      // Title & Description
      const titleEl = document.getElementById('recTitle');
      if (titleEl) titleEl.textContent = rec.name;
      const descEl = document.getElementById('recDesc');
      if (descEl) descEl.textContent = rec.sigmfMeta.global['core:description'] || '';

      // Alignment Status Badge
      const alignBadge = document.getElementById('alignBadge');
      if (alignBadge) {
        if (alignment.status === 'VALID') {
          alignBadge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-950/80 text-emerald-400 border border-emerald-800';
          alignBadge.textContent = 'ESTRUCTURA ÍNTEGRA';
        } else {
          alignBadge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-rose-950/80 text-rose-400 border border-rose-800';
          alignBadge.textContent = `DESALINEACIÓN (+${alignment.remainderBytes} B)`;
        }
      }

      // Quick Metric Cards
      const elDatatype = document.getElementById('metricDatatype');
      if (elDatatype) elDatatype.textContent = dtInfo.raw;

      const elSampleRate = document.getElementById('metricSampleRate');
      if (elSampleRate) elSampleRate.textContent = `${(rec.sigmfMeta.global['core:sample_rate'] / 1e6).toFixed(3)} MS/s`;

      const elCenterFreq = document.getElementById('metricCenterFreq');
      const fc = rec.sigmfMeta.captures[0] ? rec.sigmfMeta.captures[0]['core:frequency'] : 0;
      if (elCenterFreq) elCenterFreq.textContent = `${(fc / 1e6).toFixed(3)} MHz`;

      const elSampleCount = document.getElementById('metricSampleCount');
      if (elSampleCount) elSampleCount.textContent = alignment.sampleCount.toLocaleString();

      const elDuration = document.getElementById('metricDuration');
      if (elDuration) {
        const ms = (metrics.durationSec * 1000).toFixed(2);
        elDuration.textContent = `${ms} ms`;
      }

      const elBandwidth = document.getElementById('metricBandwidth');
      if (elBandwidth) {
        elBandwidth.textContent = `${(metrics.nominalBandwidthHz / 1e6).toFixed(3)} MHz`;
      }

      // Render Metadata Table with Provenance Tags
      this._renderMetadataTable(rec, dtInfo, alignment, metrics, stats);

      // Render JSON Previews
      const jsonPre = document.getElementById('metaJsonPreview');
      if (jsonPre) {
        jsonPre.textContent = JSON.stringify(rec.sigmfMeta, null, 2);
      }
    }

    _renderMetadataTable(rec, dtInfo, alignment, metrics, stats) {
      const tbody = document.getElementById('metadataTableBody');
      if (!tbody) return;

      const cap = rec.sigmfMeta.captures[0] || {};
      const global = rec.sigmfMeta.global;

      const rows = [
        { key: 'Archivo de datos', val: rec.filename, prov: 'DECLARED', detail: 'Nombre del archivo físico' },
        { key: 'Tamaño en disco', val: `${rec.buffer.byteLength.toLocaleString()} Bytes`, prov: 'DECLARED', detail: 'Medido en sistema de archivos' },
        { key: 'Formato de muestra (datatype)', val: dtInfo.raw, prov: 'DECLARED', detail: 'core:datatype en SigMF' },
        { key: 'Naturaleza de señal', val: dtInfo.isComplex ? 'Complejo I/Q (Entrelazado)' : 'Escalar Real', prov: 'DERIVED', detail: 'Deducido del prefijo c/r' },
        { key: 'Tipo de dato interno', val: dtInfo.isFloat ? 'Flotante IEEE-754' : (dtInfo.isSigned ? 'Entero con signo' : 'Entero sin signo'), prov: 'DERIVED', detail: 'Deducido del tipo i/u/f' },
        { key: 'Ancho de componente', val: `${dtInfo.componentBitWidth} bits (${dtInfo.bytesPerSample / dtInfo.componentsPerSample} B)`, prov: 'DERIVED', detail: 'Deducido del número de bits' },
        { key: 'Tamaño por muestra', val: `${dtInfo.bytesPerSample} Bytes`, prov: 'DERIVED', detail: `${dtInfo.componentsPerSample} componentes × ${dtInfo.componentBitWidth / 8} B` },
        { key: 'Endianness', val: dtInfo.endianness, prov: 'DERIVED', detail: 'Sufijo le/be o estándar' },
        { key: 'Muestras enteras', val: alignment.sampleCount.toLocaleString(), prov: 'DERIVED', detail: 'Tamaño de archivo / bytes por muestra' },
        { key: 'Resto de alineación', val: `${alignment.remainderBytes} Bytes`, prov: 'DERIVED', detail: alignment.remainderBytes === 0 ? 'Sin bytes huérfanos' : 'Bytes no leíbles al final' },
        { key: 'Tasa de muestreo (fs)', val: `${(global['core:sample_rate'] / 1e6).toFixed(4)} MS/s`, prov: 'DECLARED', detail: 'core:sample_rate en SigMF' },
        { key: 'Frecuencia central (fc)', val: `${(cap['core:frequency'] / 1e6).toFixed(4)} MHz`, prov: 'DECLARED', detail: 'core:frequency en SigMF' },
        { key: 'Ancho de banda Nyquist', val: `${(metrics.nominalBandwidthHz / 1e6).toFixed(4)} MHz`, prov: 'DERIVED', detail: dtInfo.isComplex ? 'Igual a fs para señales complejas' : 'fs / 2 para señales reales' },
        { key: 'Rango espectral cubierto', val: `${(metrics.freqMinHz / 1e6).toFixed(3)} MHz a ${(metrics.freqMaxHz / 1e6).toFixed(3)} MHz`, prov: 'DERIVED', detail: '[fc - fs/2, fc + fs/2]' },
        { key: 'Duración de la captura', val: `${(metrics.durationSec * 1000).toFixed(4)} ms`, prov: 'DERIVED', detail: 'Muestras / tasa de muestreo' },
        { key: 'Offset DC en canal I', val: stats.dcI.toFixed(4), prov: 'DERIVED', detail: 'Media aritmética normalizada' },
        { key: 'Offset DC en canal Q', val: stats.dcQ.toFixed(4), prov: 'DERIVED', detail: 'Media aritmética normalizada' },
        { key: 'Potencia media RMS', val: `${stats.powerDbfs.toFixed(2)} dBFS`, prov: 'DERIVED', detail: '20 * log10(RMS / Escala completa)' }
      ];

      tbody.innerHTML = '';
      rows.forEach(r => {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-slate-800/80 hover:bg-slate-900/60 transition';
        const badgeColor = r.prov === 'DECLARED' ? 'bg-cyan-950 text-cyan-300 border-cyan-800' : 'bg-sky-950 text-sky-300 border-sky-800';

        tr.innerHTML = `
          <td class="py-2.5 px-4 font-medium text-slate-300 text-xs">${r.key}</td>
          <td class="py-2.5 px-4 font-mono font-semibold text-white text-xs">${r.val}</td>
          <td class="py-2.5 px-4">
            <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${badgeColor}">${r.prov}</span>
          </td>
          <td class="py-2.5 px-4 text-xs text-slate-400">${r.detail}</td>
        `;
        tbody.appendChild(tr);
      });
    }

    _renderCurrentPlots() {
      if (!this.currentRecording) return;

      const dtInfo = this.engine.parseDatatype(this.currentRecording.sigmfMeta.global['core:datatype']);

      // 1. Constellation Diagram
      const constCanvas = document.getElementById('constellationCanvas');
      if (constCanvas && this.currentDecoded) {
        this.plotter.renderConstellation(constCanvas, this.currentDecoded.iData, this.currentDecoded.qData, this.currentStats);
      }

      // 2. Spectrum FFT PSD
      const specCanvas = document.getElementById('spectrumCanvas');
      if (specCanvas && this.currentPSD) {
        const fc = this.currentRecording.sigmfMeta.captures[0] ? this.currentRecording.sigmfMeta.captures[0]['core:frequency'] : 0;
        const fs = this.currentRecording.sigmfMeta.global['core:sample_rate'];
        this.plotter.renderSpectrum(specCanvas, this.currentPSD.psdDb, fc, fs);
      }

      // 3. Byte Packing Representation
      const byteContainer = document.getElementById('bytePackingContainer');
      if (byteContainer && dtInfo) {
        this.plotter.renderBytePacking(byteContainer, dtInfo);
      }
    }

    exportSigMF() {
      if (!this.currentRecording) return;
      const jsonStr = JSON.stringify(this.currentRecording.sigmfMeta, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.currentRecording.id}.sigmf-meta`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    exportCSV() {
      if (!this.currentDecoded) return;
      const { iData, qData } = this.currentDecoded;
      let csv = 'sample_index,i_normalized,q_normalized\n';
      for (let i = 0; i < iData.length; i++) {
        csv += `${i},${iData[i].toFixed(6)},${qData[i].toFixed(6)}\n`;
      }
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.currentRecording.id}_samples.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    handleFileUpload(file) {
      const reader = new FileReader();
      const fileName = file.name.toLowerCase();

      if (fileName.endsWith('.sigmf-meta') || fileName.endsWith('.json')) {
        reader.onload = (e) => {
          try {
            const meta = JSON.parse(e.target.result);
            const datatype = (meta.global && meta.global['core:datatype']) || 'cf32_le';
            const sampleRate = (meta.global && meta.global['core:sample_rate']) || 1000000;
            const customRec = {
              id: 'custom-file',
              name: file.name,
              filename: file.name.replace('.sigmf-meta', '.sigmf-data'),
              sigmfMeta: meta,
              buffer: new ArrayBuffer(2048 * (datatype.startsWith('c') ? 2 : 1) * 4) // Placeholder until data file
            };
            this.loadRecording(customRec);
          } catch (err) {
            alert('Error al parsear metadata SigMF JSON: ' + err.message);
          }
        };
        reader.readAsText(file);
      } else {
        // Binary data file
        reader.onload = (e) => {
          const buffer = e.target.result;
          const customRec = {
            id: 'custom-binary',
            name: file.name,
            filename: file.name,
            sigmfMeta: {
              global: {
                "core:datatype": "cu8",
                "core:sample_rate": 2000000,
                "core:description": "Archivo binario subido por el usuario.",
                "core:author": "Usuario Local"
              },
              captures: [{ "core:frequency": 100000000, "core:datetime": new Date().toISOString() }],
              annotations: []
            },
            buffer: buffer
          };
          this.loadRecording(customRec);
        };
        reader.readAsArrayBuffer(file);
      }
    }

    renderMath() {
      if (window.renderMathInElement) {
        window.renderMathInElement(document.body, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          throwOnError: false
        });
      }
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.app = new SigApp();
  });

  window.SigApp = SigApp;
})(window);
