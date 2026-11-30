/**
 * SigInfo — Web Inspector Controller
 * Connects local file / example inputs to SigEngine and renders
 * Structured, Plain text, Byte layout, and Raw JSON views.
 */

(function (window) {
  'use strict';

  const E = window.SigEngine;

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Parse numeric inputs optionally carrying SI suffixes (e.g. "2.4M", "2.4 MS/s", "1420MHz", "250k").
   */
  function parseEngineeringNumber(str) {
    if (!str || typeof str !== 'string') return null;
    const cleaned = str.trim().replace(/,/g, '').replace(/(?:S\/s|Hz)$/i, '').trim();
    if (!cleaned) return null;
    const m = cleaned.match(/^([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*([kMG])?$/i);
    if (!m) return null;
    const base = Number(m[1]);
    if (!Number.isFinite(base)) return null;
    const unit = m[2];
    if (!unit) return base;
    if (unit === 'k' || unit === 'K') return base * 1e3;
    if (unit === 'M') return base * 1e6;
    if (unit === 'G' || unit === 'g') return base * 1e9;
    return base;
  }

  function stemOf(filename) {
    return filename.replace(/\.(?:sigmf-meta|sigmf-data|sigmf-collection|sigmf)$/i, '');
  }

  class SigInfoApp {
    constructor() {
      this.report = null;
      this.activeTab = 'structured';
      this.rawContext = null; // { filename, sizeBytes, file }
      this.pendingSigmfMeta = null; // { metaObj, metaFilename } for two-step pairing
      this.copyTimer = null;

      this._initExamples();
      this._bindEvents();
      this._updateCalculator();

      if (window.SigCatalog && window.SigCatalog.length > 0) {
        this.loadExample(window.SigCatalog[0].id);
      }
    }

    _initExamples() {
      const sel = document.getElementById('exampleSelect');
      if (!sel || !window.SigCatalog) return;
      sel.innerHTML = '';

      const customOpt = document.createElement('option');
      customOpt.value = '__local__';
      customOpt.textContent = '— Local file —';
      customOpt.hidden = true;
      sel.appendChild(customOpt);

      window.SigCatalog.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = item.label;
        sel.appendChild(opt);
      });

      sel.addEventListener('change', (e) => {
        if (e.target.value && e.target.value !== '__local__') {
          this.loadExample(e.target.value);
        }
      });
    }

    _bindEvents() {
      // Tabs
      document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
      });

      // File input
      const fileInput = document.getElementById('fileInput');
      if (fileInput) {
        fileInput.addEventListener('change', (e) => {
          if (e.target.files && e.target.files.length > 0) {
            this.handleFiles(Array.from(e.target.files));
            fileInput.value = '';
          }
        });
      }

      // Drag and drop on dropzone + document
      const dropzone = document.getElementById('dropzone');
      if (dropzone) {
        ['dragenter', 'dragover'].forEach(ev => {
          window.addEventListener(ev, (e) => {
            e.preventDefault();
            dropzone.classList.add('drag-active');
          });
        });
        ['dragleave', 'drop'].forEach(ev => {
          window.addEventListener(ev, (e) => {
            if (ev === 'dragleave' && e.relatedTarget !== null) return;
            dropzone.classList.remove('drag-active');
          });
        });
        window.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('drag-active');
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            this.handleFiles(Array.from(e.dataTransfer.files));
          }
        });
      }

      // Raw assumptions live inputs
      ['rawDatatype', 'rawSampleRate', 'rawCenterFreq', 'rawChannels'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('input', () => this._recomputeRaw());
        }
      });

      const btnClearRaw = document.getElementById('btnClearRaw');
      if (btnClearRaw) {
        btnClearRaw.addEventListener('click', () => {
          ['rawDatatype', 'rawSampleRate', 'rawCenterFreq', 'rawChannels'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
          });
          this._recomputeRaw();
        });
      }

      // Copy & Download actions
      const btnCopyText = document.getElementById('btnCopyText');
      if (btnCopyText) {
        btnCopyText.addEventListener('click', () => this.copyCurrentView());
      }

      const btnDownloadMeta = document.getElementById('btnDownloadMeta');
      if (btnDownloadMeta) {
        btnDownloadMeta.addEventListener('click', () => this.downloadJson());
      }

      // Datatype calculator inputs
      ['calcDatatype', 'calcBytes', 'calcChannels'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('input', () => this._updateCalculator());
        }
      });
    }

    switchTab(tabName) {
      this.activeTab = tabName;
      document.querySelectorAll('.tab-btn').forEach(btn => {
        const active = btn.dataset.tab === tabName;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      document.querySelectorAll('.panel').forEach(p => p.classList.add('hidden'));
      const target = document.getElementById(`panel-${tabName}`);
      if (target) target.classList.remove('hidden');

      const btnCopy = document.getElementById('btnCopyText');
      if (btnCopy) {
        btnCopy.textContent = tabName === 'json' ? 'Copy JSON' : 'Copy text';
      }
    }

    loadExample(exampleId) {
      const item = (window.SigCatalog || []).find(x => x.id === exampleId);
      if (!item) return;

      this.pendingSigmfMeta = null;
      this.rawContext = null;

      const sel = document.getElementById('exampleSelect');
      if (sel) sel.value = item.id;

      if (item.kind === 'sigmf') {
        const report = E.inspectSigMF(item.meta, {
          id: item.id,
          title: item.metaFilename,
          metaFilename: item.metaFilename,
          dataFilename: item.dataFilename,
          dataSizeBytes: item.dataSizeBytes
        });
        this._setReport(report);
      } else if (item.kind === 'raw') {
        this.rawContext = {
          id: item.id,
          filename: item.filename,
          sizeBytes: item.sizeBytes,
          file: null
        };
        this._populateRawInputs(item.assumptions || {});
        this._recomputeRaw();
      } else if (item.kind === 'collection') {
        const report = E.inspectCollection(item.collectionObj, {
          id: item.id,
          title: item.filename,
          filename: item.filename,
          sizeBytes: item.sizeBytes
        });
        this._setReport(report);
      }
    }

    async handleFiles(files) {
      const sel = document.getElementById('exampleSelect');
      if (sel) sel.value = '__local__';

      try {
        // 1. Check for .sigmf tar archive
        const archiveFile = files.find(f => f.name.toLowerCase().endsWith('.sigmf'));
        if (archiveFile) {
          this.pendingSigmfMeta = null;
          this.rawContext = null;
          const report = await E.inspectTarArchive(archiveFile);
          this._setReport(report);
          return;
        }

        // 2. Check for .sigmf-collection
        const collFile = files.find(f => f.name.toLowerCase().endsWith('.sigmf-collection'));
        if (collFile) {
          this.pendingSigmfMeta = null;
          this.rawContext = null;
          const obj = JSON.parse(await collFile.text());
          const report = E.inspectCollection(obj, {
            title: collFile.name,
            filename: collFile.name,
            sizeBytes: collFile.size
          });
          this._setReport(report);
          return;
        }

        // 3. Check for .sigmf-meta (optionally paired with a data file)
        const metaFile = files.find(f => f.name.toLowerCase().endsWith('.sigmf-meta'));
        if (metaFile) {
          this.rawContext = null;
          const obj = JSON.parse(await metaFile.text());
          const declaredDs = obj && obj.global && obj.global['core:dataset'];
          const expectedData = declaredDs || (stemOf(metaFile.name) + '.sigmf-data');

          let dataFile = files.find(f => f !== metaFile && f.name === expectedData);
          if (!dataFile) {
            dataFile = files.find(f => f !== metaFile && f.name.toLowerCase().endsWith('.sigmf-data'));
          }

          this.pendingSigmfMeta = { metaObj: obj, metaFilename: metaFile.name };

          const report = E.inspectSigMF(obj, {
            title: metaFile.name,
            metaFilename: metaFile.name,
            dataFilename: dataFile ? dataFile.name : (declaredDs || null),
            dataSizeBytes: dataFile ? dataFile.size : null,
            dataFile: dataFile || null
          });
          this._setReport(report);
          return;
        }

        // 4. Generic .json (detect SigMF metadata vs collection)
        const jsonFile = files.find(f => f.name.toLowerCase().endsWith('.json'));
        if (jsonFile && files.length === 1) {
          this.rawContext = null;
          const obj = JSON.parse(await jsonFile.text());
          if (obj && obj.collection) {
            this.pendingSigmfMeta = null;
            this._setReport(E.inspectCollection(obj, {
              title: jsonFile.name,
              filename: jsonFile.name,
              sizeBytes: jsonFile.size
            }));
          } else {
            this.pendingSigmfMeta = { metaObj: obj, metaFilename: jsonFile.name };
            this._setReport(E.inspectSigMF(obj, {
              title: jsonFile.name,
              metaFilename: jsonFile.name,
              dataSizeBytes: null
            }));
          }
          return;
        }

        // 5. Standalone .sigmf-data — pair with pending meta if loaded!
        const dataOnlyFile = files.find(f => f.name.toLowerCase().endsWith('.sigmf-data'));
        if (dataOnlyFile) {
          if (this.pendingSigmfMeta) {
            const p = this.pendingSigmfMeta;
            const declaredDs = p.metaObj && p.metaObj.global && p.metaObj.global['core:dataset'];
            const matchesStem = stemOf(p.metaFilename).toLowerCase() === stemOf(dataOnlyFile.name).toLowerCase();
            const matchesDeclared = declaredDs && declaredDs === dataOnlyFile.name;
            if (matchesStem || matchesDeclared) {
              this.rawContext = null;
              const report = E.inspectSigMF(p.metaObj, {
                title: p.metaFilename,
                metaFilename: p.metaFilename,
                dataFilename: dataOnlyFile.name,
                dataSizeBytes: dataOnlyFile.size,
                dataFile: dataOnlyFile
              });
              this._setReport(report);
              return;
            }
          }
          // Unpaired .sigmf-data: inspect honestly as raw binary with note
          this.pendingSigmfMeta = null;
          this.rawContext = {
            filename: dataOnlyFile.name,
            sizeBytes: dataOnlyFile.size,
            file: dataOnlyFile
          };
          this._populateRawInputs({});
          this._recomputeRaw();
          return;
        }

        // 6. Any raw binary file
        const rawFile = files[0];
        this.pendingSigmfMeta = null;
        this.rawContext = {
          filename: rawFile.name,
          sizeBytes: rawFile.size,
          file: rawFile
        };
        this._populateRawInputs({});
        this._recomputeRaw();
      } catch (err) {
        this._showError(`Could not parse file: ${err.message}`);
      }
    }

    _populateRawInputs(a) {
      const setVal = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = v || '';
      };
      setVal('rawDatatype', a.datatype);
      setVal('rawSampleRate', a.sampleRate);
      setVal('rawCenterFreq', a.centerFreq);
      setVal('rawChannels', a.numChannels);
    }

    _recomputeRaw() {
      if (!this.rawContext) return;
      const dt = (document.getElementById('rawDatatype').value || '').trim();
      const sr = parseEngineeringNumber(document.getElementById('rawSampleRate').value);
      const fc = parseEngineeringNumber(document.getElementById('rawCenterFreq').value);
      const chRaw = (document.getElementById('rawChannels').value || '').trim();
      const ch = chRaw ? parseInt(chRaw, 10) : null;

      const report = E.inspectRaw({
        id: this.rawContext.id,
        filename: this.rawContext.filename,
        sizeBytes: this.rawContext.sizeBytes,
        file: this.rawContext.file,
        datatype: dt,
        sampleRate: sr,
        centerFreq: fc,
        numChannels: ch
      });
      this._setReport(report);
    }

    _showError(message) {
      const statusEl = document.getElementById('statusLine');
      if (statusEl) {
        statusEl.className = 'status-line status-invalid';
        statusEl.textContent = message;
      }
    }

    _setReport(report) {
      this.report = report;

      // Toggle raw assumptions bar
      const rawBar = document.getElementById('rawControls');
      if (rawBar) {
        rawBar.classList.toggle('hidden', report.kind !== 'raw');
      }

      // Header title & paired file
      const titleEl = document.getElementById('reportTitle');
      const pairedEl = document.getElementById('reportPaired');
      if (titleEl) titleEl.textContent = report.title;
      if (pairedEl) {
        if (report.kind === 'sigmf' && report.file.metaFilename && report.file.dataFilename && report.file.dataFilename !== report.title) {
          pairedEl.textContent = report.file.dataSizeBytes !== null
            ? `Paired dataset: ${report.file.dataFilename}`
            : `Expected dataset: ${report.file.dataFilename} (not loaded)`;
        } else if (report.kind === 'raw') {
          pairedEl.textContent = 'No metadata file';
        } else {
          pairedEl.textContent = '';
        }
      }

      // Status strip
      const statusEl = document.getElementById('statusLine');
      if (statusEl) {
        const cls = report.overallStatus === 'ok'
          ? 'status-ok'
          : (report.overallStatus === 'invalid' ? 'status-invalid' : 'status-warning');
        const prefix = report.overallStatus === 'ok'
          ? 'OK'
          : (report.overallStatus === 'invalid' ? 'STRUCTURAL ERROR' : 'NOTE');
        statusEl.className = `status-line ${cls}`;
        statusEl.textContent = `${prefix} — ${report.overallSummary}`;
      }

      // Download JSON button state
      const btnDl = document.getElementById('btnDownloadMeta');
      if (btnDl) {
        if (report.rawJson) {
          btnDl.disabled = false;
          btnDl.textContent = report.kind === 'collection' ? 'Download .sigmf-collection' : 'Download .sigmf-meta';
        } else {
          btnDl.disabled = true;
          btnDl.textContent = 'Download .sigmf-meta';
        }
      }

      // Render all views
      this._renderStructured(report);
      this._renderPlainText(report);
      this._renderByteLayout(report);
      this._renderRawJson(report);

      // Sync scratchpad with active recording datatype/size if known
      if (report.kind !== 'collection' && report.encoding && report.encoding.parsed) {
        const cDt = document.getElementById('calcDatatype');
        const cBytes = document.getElementById('calcBytes');
        const cCh = document.getElementById('calcChannels');
        if (cDt) cDt.value = report.encoding.parsed.raw;
        if (cBytes && report.file.usableBytes !== null) cBytes.value = String(report.file.usableBytes);
        if (cCh && report.encoding.channels.value) cCh.value = String(report.encoding.channels.value);
        this._updateCalculator();
      }
    }

    _rowHtml(label, valueText, provObj, opts) {
      const o = opts || {};
      const isUnknown = !valueText || valueText === 'UNKNOWN';
      const prov = provObj ? provObj.provenance : (isUnknown ? 'unknown' : 'declared');
      const detail = (provObj && provObj.detail) ? provObj.detail : '';
      const valClass = isUnknown ? 'kv-val val-unknown' : (o.mono ? 'kv-val val-mono' : 'kv-val');
      const provClass = prov === 'user-supplied' ? 'kv-prov prov-user' : (prov === 'unknown' ? 'kv-prov prov-unknown' : 'kv-prov');
      const inlineNote = (o.showNote && detail && !isUnknown) ? `<span class="kv-note">(${esc(detail)})</span>` : '';

      return `
        <tr>
          <td class="kv-key">${esc(label)}</td>
          <td class="${valClass}">${esc(isUnknown ? 'UNKNOWN' : valueText)}${inlineNote}</td>
          <td class="${provClass}" title="${esc(detail)}">${esc(prov)}</td>
        </tr>
      `;
    }

    _renderStructured(report) {
      const container = document.getElementById('structuredOutput');
      if (!container) return;

      const sections = [];

      if (report.kind === 'collection') {
        const c = report.collection;
        sections.push(`
          <div class="sheet-group">
            <h3>Collection</h3>
            <table class="kv-table">
              ${this._rowHtml('Format / container', report.file.container, { provenance: 'derived', detail: 'Detected from .sigmf-collection JSON' })}
              ${this._rowHtml('Collection file', report.file.metaFilename, { provenance: 'declared', detail: '' }, { mono: true })}
              ${this._rowHtml('File size', E.formatBytes(report.file.dataSizeBytes), { provenance: 'declared', detail: 'File.size' }, { mono: true })}
              ${this._rowHtml('SigMF version', c.version.value, c.version, { mono: true })}
              ${this._rowHtml('Author', c.author.value, c.author)}
              ${this._rowHtml('Description', c.description.value, c.description)}
              ${c.doi.value ? this._rowHtml('Collection DOI', c.doi.value, c.doi, { mono: true }) : ''}
              ${this._rowHtml('Recording count', String(c.streams.length), { provenance: 'derived', detail: 'core:streams length' }, { mono: true })}
            </table>
          </div>
        `);

        const streamRows = c.streams.length === 0
          ? '<tr><td colspan="3" class="kv-val val-unknown">No streams declared in core:streams.</td></tr>'
          : c.streams.map(s => `
              <tr>
                <td class="kv-val val-mono">${s.index}</td>
                <td class="kv-val val-mono">${esc(s.name)}</td>
                <td class="kv-val val-mono">${s.hash ? esc(s.hash) : '<span class="val-unknown">UNKNOWN</span>'}</td>
              </tr>
            `).join('');

        sections.push(`
          <div class="sheet-group">
            <h3>Referenced streams (${c.streams.length})</h3>
            <table class="kv-table">
              <thead><tr><th style="width:45px;">#</th><th>Stream name</th><th>Declared SHA-512</th></tr></thead>
              <tbody>${streamRows}</tbody>
            </table>
          </div>
        `);
      } else {
        // General
        const f = report.file;
        let generalRows = '';
        generalRows += this._rowHtml('Format / container', f.container, { provenance: 'derived', detail: '' });
        if (f.dataFilename) {
          generalRows += this._rowHtml(
            f.declaredNonConformingDataset ? 'Dataset (non-conforming)' : 'Dataset file',
            f.dataFilename,
            { provenance: 'declared', detail: f.declaredNonConformingDataset ? 'global.core:dataset' : 'Paired dataset' },
            { mono: true }
          );
        }
        if (f.metaFilename) {
          generalRows += this._rowHtml('Metadata file', f.metaFilename, { provenance: 'declared', detail: '' }, { mono: true });
        }
        generalRows += this._rowHtml(
          'Dataset size',
          f.dataSizeBytes !== null ? E.formatBytes(f.dataSizeBytes) : 'UNKNOWN',
          f.dataSizeBytes !== null ? { provenance: 'declared', detail: 'Byte size from filesystem / archive header' } : { provenance: 'unknown', detail: 'No dataset file loaded' },
          { mono: true }
        );
        if (f.totalHeaderBytes > 0 || f.trailingBytes > 0) {
          generalRows += this._rowHtml(
            'Usable sample bytes',
            E.formatBytes(f.usableBytes),
            { provenance: 'derived', detail: `Excludes ${f.totalHeaderBytes} B capture headers + ${f.trailingBytes} B trailing` },
            { mono: true, showNote: true }
          );
        }
        if (f.sampleOffset !== null) {
          generalRows += this._rowHtml('Sample index offset', E.formatInt(f.sampleOffset), { provenance: 'declared', detail: 'global.core:offset' }, { mono: true });
        }
        if (report.kind === 'sigmf') {
          generalRows += this._rowHtml('SigMF version', report.metadata.sigmfVersion.value, report.metadata.sigmfVersion, { mono: true });
        }

        sections.push(`
          <div class="sheet-group">
            <h3>General</h3>
            <table class="kv-table">${generalRows}</table>
          </div>
        `);

        // Encoding
        const enc = report.encoding;
        let encRows = '';
        encRows += this._rowHtml('SigMF datatype', enc.datatype.value, enc.datatype, { mono: true });
        encRows += this._rowHtml('Sample representation', enc.sampleType.value, enc.sampleType);
        encRows += this._rowHtml('Component width', enc.componentWidth.value, enc.componentWidth, { mono: true });
        encRows += this._rowHtml('Sample width', enc.sampleWidth.value, enc.sampleWidth, { mono: true });
        if (enc.frameWidth) {
          encRows += this._rowHtml('Frame width (all ch)', enc.frameWidth.value, enc.frameWidth, { mono: true });
        }
        encRows += this._rowHtml('Component order', enc.componentOrder.value, enc.componentOrder, { mono: true });
        encRows += this._rowHtml('Endianness', enc.endianness.value, enc.endianness, { mono: true });
        const chVal = enc.channels.value !== null
          ? (enc.channels.value > 1 ? `${enc.channels.value} interleaved channels` : '1')
          : 'UNKNOWN';
        encRows += this._rowHtml('Channels', chVal, enc.channels, { mono: true });

        sections.push(`
          <div class="sheet-group">
            <h3>Encoding</h3>
            <table class="kv-table">${encRows}</table>
          </div>
        `);

        // Sampling
        const s = report.sampling;
        const isComplex = enc.parsed ? enc.parsed.isComplex : null;
        let sampRows = '';
        sampRows += this._rowHtml('Sample rate', E.formatSampleRate(s.sampleRate.value), s.sampleRate, { mono: true });
        sampRows += this._rowHtml(
          isComplex === true ? 'Complex samples' : (isComplex === false ? 'Real samples' : 'Samples'),
          E.formatInt(s.sampleCount.value),
          s.sampleCount,
          { mono: true, showNote: true }
        );
        if (isComplex === true && s.scalarCount.value !== null) {
          sampRows += this._rowHtml('Scalar components', E.formatInt(s.scalarCount.value), s.scalarCount, { mono: true });
        }
        sampRows += this._rowHtml('Duration', E.formatDuration(s.duration.value), s.duration, { mono: true });

        sections.push(`
          <div class="sheet-group">
            <h3>Sampling</h3>
            <table class="kv-table">${sampRows}</table>
          </div>
        `);

        // RF / Frequency
        const rf = report.rf;
        let rfRows = '';
        const cfText = (rf.centerFrequencies.value && rf.centerFrequencies.value.length > 0)
          ? rf.centerFrequencies.value.map(E.formatFrequency).join(' → ')
          : 'UNKNOWN';
        rfRows += this._rowHtml('Center frequency', cfText, rf.centerFrequencies, { mono: true });
        if (rf.retunes.value !== null && rf.retunes.value > 0) {
          rfRows += this._rowHtml('Frequency retunes', String(rf.retunes.value), rf.retunes, { mono: true });
        }
        if (isComplex === false) {
          rfRows += this._rowHtml('Nyquist limit (fs / 2)', E.formatSpan(s.nyquist.value), s.nyquist, { mono: true });
        } else {
          rfRows += this._rowHtml('Nominal baseband span', E.formatSpan(rf.nominalSpan.value), rf.nominalSpan, { mono: true });
          rfRows += this._rowHtml('Nominal frequency interval', rf.frequencyInterval.value, rf.frequencyInterval, { mono: true });
        }

        sections.push(`
          <div class="sheet-group">
            <h3>RF / Frequency</h3>
            <table class="kv-table">${rfRows}</table>
          </div>
        `);

        // Time & Metadata
        const m = report.metadata;
        let metaRows = '';
        metaRows += this._rowHtml('Capture start (UTC)', report.time.start.value, report.time.start, { mono: true });
        if (report.kind === 'sigmf') {
          metaRows += this._rowHtml('Hardware', m.hardware.value, m.hardware);
          metaRows += this._rowHtml('Recorder', m.recorder.value, m.recorder);
          metaRows += this._rowHtml('Author', m.author.value, m.author);
          metaRows += this._rowHtml('Description', m.description.value, m.description);
          if (m.license.value) metaRows += this._rowHtml('License', m.license.value, m.license, { mono: true });
          if (m.geolocation.value) metaRows += this._rowHtml('Geolocation', m.geolocation.value, m.geolocation, { mono: true });
          if (m.extensions && m.extensions.length > 0) {
            const extStr = m.extensions.map(e => `${e.name || '?'} ${e.version || ''}${e.optional ? ' (optional)' : ''}`).join(', ');
            metaRows += this._rowHtml('SigMF extensions', extStr, { provenance: 'declared', detail: 'global.core:extensions' }, { mono: true });
          }
        }

        sections.push(`
          <div class="sheet-group">
            <h3>Time &amp; metadata</h3>
            <table class="kv-table">${metaRows}</table>
          </div>
        `);

        // Captures table
        if (report.captures && report.captures.length > 0) {
          const capRows = report.captures.map(c => `
            <tr>
              <td class="kv-val val-mono">${c.index}</td>
              <td class="kv-val val-mono">${E.formatInt(c.sampleStart)}</td>
              <td class="kv-val val-mono">${c.frequency !== null ? esc(E.formatFrequency(c.frequency)) : '<span class="val-unknown">UNKNOWN</span>'}</td>
              <td class="kv-val val-mono">${c.datetime ? esc(c.datetime) : '<span class="val-unknown">UNKNOWN</span>'}</td>
              ${report.file.totalHeaderBytes > 0 ? `<td class="kv-val val-mono">${c.headerBytes} B</td>` : ''}
            </tr>
          `).join('');
          sections.push(`
            <div class="sheet-group">
              <h3>Capture segments (${report.captures.length})</h3>
              <table class="kv-table">
                <thead>
                  <tr>
                    <th style="width:40px;">#</th>
                    <th>sample_start</th>
                    <th>frequency</th>
                    <th>datetime</th>
                    ${report.file.totalHeaderBytes > 0 ? '<th>header_bytes</th>' : ''}
                  </tr>
                </thead>
                <tbody>${capRows}</tbody>
              </table>
            </div>
          `);
        }

        // Annotations table
        if (report.annotations && report.annotations.length > 0) {
          const annRows = report.annotations.map(a => {
            const fRange = (a.freqLower !== null && a.freqUpper !== null)
              ? `${E.formatFrequency(a.freqLower)} – ${E.formatFrequency(a.freqUpper)}`
              : '—';
            const textParts = [a.label, a.comment].filter(Boolean).join(' — ');
            return `
              <tr>
                <td class="kv-val val-mono">${a.sampleStart !== null ? E.formatInt(a.sampleStart) : '—'}</td>
                <td class="kv-val val-mono">${a.sampleCount !== null ? E.formatInt(a.sampleCount) : '—'}</td>
                <td class="kv-val val-mono">${esc(fRange)}</td>
                <td class="kv-val">${textParts ? esc(textParts) : '—'}</td>
              </tr>
            `;
          }).join('');
          sections.push(`
            <div class="sheet-group">
              <h3>Annotations (${report.annotations.length})</h3>
              <table class="kv-table">
                <thead>
                  <tr>
                    <th>sample_start</th>
                    <th>sample_count</th>
                    <th>freq edges</th>
                    <th>label / comment</th>
                  </tr>
                </thead>
                <tbody>${annRows}</tbody>
              </table>
            </div>
          `);
        }

        // Archive members
        if (report.file.archiveMembers && report.file.archiveMembers.length > 0) {
          const memRows = report.file.archiveMembers.map(m => `
            <tr>
              <td class="kv-val val-mono">${esc(m.name)}</td>
              <td class="kv-val val-mono">${esc(E.formatBytes(m.size))}</td>
            </tr>
          `).join('');
          sections.push(`
            <div class="sheet-group">
              <h3>Archive members (${report.file.archiveMembers.length})</h3>
              <table class="kv-table">
                <thead><tr><th>Member path</th><th>Size</th></tr></thead>
                <tbody>${memRows}</tbody>
              </table>
            </div>
          `);
        }
      }

      // Structural Integrity checks
      const canVerifyHash = Boolean(report.file && report.file.localDataFile && report.file.declaredSha512);
      const checkRows = report.checks.map(c => {
        const statusLabel = c.status.toUpperCase().replace('-', ' ');
        const tagClass = `check-tag check-${c.status}`;
        const hashBtn = (c.name === 'SHA-512 hash' && canVerifyHash && c.status === 'not-checked')
          ? ` <button type="button" id="btnVerifyHash" class="btn btn-small" style="margin-left:8px;">Verify SHA-512</button>`
          : '';
        return `
          <tr>
            <td class="kv-key">${esc(c.name)}</td>
            <td style="width:110px;"><span class="${tagClass}">${esc(statusLabel)}</span></td>
            <td class="kv-val">${esc(c.message)}${hashBtn}</td>
          </tr>
        `;
      }).join('');

      sections.push(`
        <div class="sheet-group">
          <h3>Structural integrity</h3>
          <table class="kv-table">
            <tbody>${checkRows}</tbody>
          </table>
        </div>
      `);

      container.innerHTML = sections.join('');

      const btnVerify = document.getElementById('btnVerifyHash');
      if (btnVerify) {
        btnVerify.addEventListener('click', () => this.verifyLocalHash(btnVerify));
      }
    }

    async verifyLocalHash(buttonEl) {
      if (!this.report || !this.report.file.localDataFile || !this.report.file.declaredSha512) return;
      const blob = this.report.file.localDataFile;
      if (blob.size > 512 * 1024 * 1024) {
        const ok = window.confirm(
          `This dataset is ${E.formatBytes(blob.size)}. Browser SHA-512 verification loads the file into memory. Continue?`
        );
        if (!ok) return;
      }

      buttonEl.disabled = true;
      buttonEl.textContent = 'Hashing…';

      try {
        const actual = await E.computeSha512(blob);
        const expected = this.report.file.declaredSha512.toLowerCase();
        const chk = this.report.checks.find(c => c.name === 'SHA-512 hash');
        if (chk) {
          if (actual === expected) {
            chk.status = 'ok';
            chk.message = `SHA-512 verified (match: ${actual.slice(0, 16)}…).`;
          } else {
            chk.status = 'invalid';
            chk.message = `SHA-512 MISMATCH — expected ${expected.slice(0, 16)}…, computed ${actual.slice(0, 16)}….`;
            this.report.overallStatus = 'invalid';
            this.report.overallSummary = chk.message;
          }
        }
        this._setReport(this.report);
      } catch (err) {
        buttonEl.disabled = false;
        buttonEl.textContent = 'Verify SHA-512';
        this._showError(`Hash verification failed: ${err.message}`);
      }
    }

    _renderPlainText(report) {
      const pre = document.getElementById('plainTextOutput');
      if (pre) pre.textContent = E.formatPlainText(report);
    }

    _renderByteDiagramHtml(parsed, numChannels) {
      if (!parsed) {
        return '<p class="kv-val val-unknown">Datatype is UNKNOWN or invalid — byte layout cannot be drawn.</p>';
      }
      if (!parsed.bytesPerComponent) {
        return `<p class="byte-summary"><strong>${esc(parsed.raw)}</strong> uses ${parsed.componentBitWidth}-bit components (not byte-aligned per component).</p>`;
      }

      const bpc = parsed.bytesPerComponent;
      const isLE = parsed.endianness === 'little endian';
      const isBE = parsed.endianness === 'big endian';
      const ch = numChannels || 1;
      const bytesPerFrame = parsed.bytesPerChannelSample * ch;

      const bitLabel = (bIndex) => {
        if (bpc === 1) return 'bits 7..0';
        if (isLE) {
          const lo = bIndex * 8;
          const hi = lo + 7;
          const tag = bIndex === 0 ? ' (LSB)' : (bIndex === bpc - 1 ? ' (MSB)' : '');
          return `bits ${hi}..${lo}${tag}`;
        }
        if (isBE) {
          const hi = (bpc - bIndex) * 8 - 1;
          const lo = hi - 7;
          const tag = bIndex === 0 ? ' (MSB)' : (bIndex === bpc - 1 ? ' (LSB)' : '');
          return `bits ${hi}..${lo}${tag}`;
        }
        return `byte ${bIndex} (endianness unknown)`;
      };

      let headers = '';
      let cells = '';
      let offset = 0;

      const appendComponent = (compLabel, cssClass) => {
        for (let b = 0; b < bpc; b++) {
          headers += `<th>+${offset}</th>`;
          cells += `
            <td class="${cssClass}">
              <strong>${esc(compLabel)}${bpc > 1 ? `[${b}]` : ''}</strong>
              <span class="byte-bit-sub">${esc(bitLabel(b))}</span>
            </td>
          `;
          offset++;
        }
      };

      const renderChannels = Math.min(ch, 4);
      for (let cIdx = 0; cIdx < renderChannels; cIdx++) {
        const chPrefix = ch > 1 ? `ch${cIdx} ` : '';
        if (parsed.isComplex) {
          appendComponent(`${chPrefix}I`, 'byte-cell-i');
          appendComponent(`${chPrefix}Q`, 'byte-cell-q');
        } else {
          appendComponent(`${chPrefix}R`, 'byte-cell-r');
        }
      }

      const truncatedNote = ch > renderChannels
        ? `<p class="stream-example">Showing first ${renderChannels} of ${ch} interleaved channels (${bytesPerFrame} bytes/frame total).</p>`
        : '';

      const streamOrder = parsed.isComplex
        ? (ch === 1 ? 'I0 Q0 I1 Q1 I2 Q2 …' : 'ch0_I0 ch0_Q0 ch1_I0 ch1_Q0 … (interleaved per sample frame)')
        : (ch === 1 ? 'R0 R1 R2 R3 …' : 'ch0_R0 ch1_R0 … ch0_R1 ch1_R1 …');

      return `
        <p class="byte-summary">
          <code>${esc(parsed.raw)}</code> — ${esc(parsed.fullDescription)},
          <strong>${parsed.bitsPerChannelSample} bits (${parsed.bytesPerChannelSample} bytes)</strong> per ${parsed.isComplex ? 'complex ' : ''}sample${ch > 1 ? ` × ${ch} ch = ${bytesPerFrame} bytes/frame` : ''},
          endianness: <code>${esc(parsed.endianness || 'UNKNOWN')}</code>.
        </p>
        <div class="byte-strip-wrap">
          <table class="byte-strip">
            <thead><tr>${headers}</tr></thead>
            <tbody><tr>${cells}</tr></tbody>
          </table>
        </div>
        ${truncatedNote}
        <p class="stream-example">Stream order: <code>${esc(streamOrder)}</code></p>
      `;
    }

    _renderByteLayout(report) {
      const container = document.getElementById('byteLayoutOutput');
      if (!container) return;
      if (report.kind === 'collection') {
        container.innerHTML = '<p class="kv-val val-unknown">SigMF Collections reference separate recording files and do not define a single binary sample layout.</p>';
        return;
      }
      const ch = (report.encoding.channels && report.encoding.channels.value) || 1;
      container.innerHTML = this._renderByteDiagramHtml(report.encoding.parsed, ch);
    }

    _updateCalculator() {
      const out = document.getElementById('calcOutput');
      if (!out) return;

      const dtStr = (document.getElementById('calcDatatype').value || '').trim();
      const bytesStr = (document.getElementById('calcBytes').value || '').trim().replace(/,/g, '');
      const ch = Math.max(1, parseInt(document.getElementById('calcChannels').value, 10) || 1);

      if (!dtStr) {
        out.innerHTML = '<p class="kv-val val-unknown">Enter a SigMF datatype above.</p>';
        return;
      }

      const parsed = E.parseDatatype(dtStr);
      if (!parsed) {
        out.innerHTML = `<div class="status-line status-invalid">Invalid SigMF datatype syntax: <code>${esc(dtStr)}</code>. Expected <code>(c|r)(i|u|f)&lt;bits&gt;[_le|_be]</code>.</div>`;
        return;
      }

      let html = this._renderByteDiagramHtml(parsed, ch);
      if (parsed.warnings.length > 0) {
        html += `<div class="status-line status-warning" style="margin-top:8px;">${esc(parsed.warnings.join(' '))}</div>`;
      }

      if (bytesStr && /^\d+$/.test(bytesStr) && parsed.bytesPerChannelSample) {
        const totalBytes = Number(bytesStr);
        const frameBytes = parsed.bytesPerChannelSample * ch;
        const samples = Math.floor(totalBytes / frameBytes);
        const rem = totalBytes % frameBytes;
        const alignClass = rem === 0 ? 'status-ok' : 'status-invalid';
        const alignMsg = rem === 0
          ? `Aligned: ${E.formatInt(samples)} complete ${parsed.isComplex ? 'complex ' : ''}sample${samples === 1 ? '' : 's'} (${frameBytes} B/frame, 0 trailing bytes).`
          : `Misaligned: ${E.formatInt(samples)} complete sample${samples === 1 ? '' : 's'} + ${rem} trailing byte${rem === 1 ? '' : 's'} (${E.formatInt(totalBytes)} mod ${frameBytes} = ${rem}).`;
        html += `<div class="status-line ${alignClass}" style="margin-top:8px;">${esc(alignMsg)}</div>`;
      }

      out.innerHTML = html;
    }

    _renderRawJson(report) {
      const pre = document.getElementById('rawJsonOutput');
      if (!pre) return;
      if (report.rawJson) {
        pre.textContent = JSON.stringify(report.rawJson, null, 2);
      } else {
        pre.textContent = '// Raw binary files do not contain embedded SigMF JSON metadata.';
      }
    }

    async copyCurrentView() {
      if (!this.report) return;
      const text = (this.activeTab === 'json' && this.report.rawJson)
        ? JSON.stringify(this.report.rawJson, null, 2)
        : E.formatPlainText(this.report);

      try {
        await navigator.clipboard.writeText(text);
        const fb = document.getElementById('copyFeedback');
        if (fb) {
          fb.textContent = 'Copied.';
          clearTimeout(this.copyTimer);
          this.copyTimer = setTimeout(() => { fb.textContent = ''; }, 1800);
        }
      } catch (err) {
        window.prompt('Copy report text:', text);
      }
    }

    downloadJson() {
      if (!this.report || !this.report.rawJson) return;
      const jsonStr = JSON.stringify(this.report.rawJson, null, 2) + '\n';
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = this.report.file.metaFilename
        || (this.report.kind === 'collection' ? 'collection.sigmf-collection' : 'recording.sigmf-meta');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.siginfoApp = new SigInfoApp();
  });
})(window);
