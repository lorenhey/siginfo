/**
 * SigInfo - Interactive Terminal Emulator
 * Emulates the 'siginfo' command-line interface in the web browser.
 */

(function (window) {
  'use strict';

  class SigCLI {
    constructor(outputId, inputId, app) {
      this.outputEl = document.getElementById(outputId);
      this.inputEl = document.getElementById(inputId);
      this.app = app;
      this.history = [];
      this.historyIndex = -1;

      this._init();
    }

    _init() {
      if (!this.inputEl) return;

      this.inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const cmd = this.inputEl.value.trim();
          if (cmd) {
            this.history.push(cmd);
            this.historyIndex = this.history.length;
            this.execute(cmd);
          }
          this.inputEl.value = '';
        } else if (e.key === 'ArrowUp') {
          if (this.historyIndex > 0) {
            this.historyIndex--;
            this.inputEl.value = this.history[this.historyIndex];
          }
          e.preventDefault();
        } else if (e.key === 'ArrowDown') {
          if (this.historyIndex < this.history.length - 1) {
            this.historyIndex++;
            this.inputEl.value = this.history[this.historyIndex];
          } else {
            this.historyIndex = this.history.length;
            this.inputEl.value = '';
          }
          e.preventDefault();
        }
      });

      this.println('SigInfo v2.0.0 — MediaInfo for RF Recordings & Digital Signals');
      this.println('Escriba "help" para ver la lista de comandos disponibles.\n');
    }

    println(text, className = '') {
      if (!this.outputEl) return;
      const div = document.createElement('div');
      div.className = `cli-line ${className}`;
      div.textContent = text;
      this.outputEl.appendChild(div);
      this.outputEl.scrollTop = this.outputEl.scrollHeight;
    }

    clear() {
      if (this.outputEl) this.outputEl.innerHTML = '';
    }

    execute(cmdStr) {
      this.println(`siginfo:~$ ${cmdStr}`, 'cli-prompt-line');
      const parts = cmdStr.trim().split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const args = parts.slice(1);

      switch (cmd) {
        case 'help':
          this.println('Comandos disponibles en SigInfo CLI:');
          this.println('  help                           Muestra esta ayuda');
          this.println('  catalog                        Lista las grabaciones de RF del catálogo');
          this.println('  inspect [id]                   Inspecciona metadatos y geometría de la grabación');
          this.println('  datatype <tipo>                Parsea un tipo SigMF (ej: datatype cf32_le)');
          this.println('  align <bytes> <tipo>           Verifica alineación de bytes (ej: align 1005 cf32_le)');
          this.println('  iq                             Calcula estadísticas y offset DC de muestras I/Q');
          this.println('  export                         Descarga la metadata en formato SigMF JSON');
          this.println('  clear                          Limpia la terminal');
          break;

        case 'catalog':
          this.println('Catálogo de Grabaciones SDR Benchmark:');
          window.SigCatalog.forEach((rec, idx) => {
            this.println(`  [${idx + 1}] ID: ${rec.id}`);
            this.println(`      Nombre: ${rec.name}`);
            this.println(`      Tipo: ${rec.sigmfMeta.global['core:datatype']} | Frec: ${(rec.sigmfMeta.captures[0]['core:frequency']/1e6).toFixed(3)} MHz | Rate: ${(rec.sigmfMeta.global['core:sample_rate']/1e6).toFixed(3)} MS/s`);
          });
          break;

        case 'inspect':
          if (args[0]) {
            const found = window.SigCatalog.find(c => c.id.toLowerCase() === args[0].toLowerCase());
            if (found) {
              this.app.loadRecording(found);
              this.println(`Cargada e inspeccionada grabación: ${found.name}`, 'cli-success');
            } else {
              this.println(`Error: Grabación "${args[0]}" no encontrada. Use "catalog" para ver opciones.`, 'cli-error');
              return;
            }
          }

          if (this.app.currentRecording) {
            const r = this.app.currentRecording;
            const meta = r.sigmfMeta.global;
            const cap = r.sigmfMeta.captures[0] || {};
            const dt = this.app.engine.parseDatatype(meta['core:datatype']);

            this.println(`\n=== INFORME DE METADATOS SIGINFO ===`);
            this.println(`Archivo: ${r.filename}`);
            this.println(`Formato de muestra: ${dt.raw} (${dt.isComplex ? 'Complejo I/Q' : 'Real'}, ${dt.bytesPerSample} bytes/muestra)`);
            this.println(`Tasa de muestreo (fs): ${(meta['core:sample_rate']/1e6).toFixed(3)} MS/s [DECLARED]`);
            this.println(`Frecuencia central (fc): ${(cap['core:frequency']/1e6).toFixed(3)} MHz [DECLARED]`);
            this.println(`Muestras totales: ${r.samplingMetrics.sampleCount} [DERIVED]`);
            this.println(`Duración temporal: ${(r.samplingMetrics.durationSec * 1000).toFixed(3)} ms [DERIVED]`);
            this.println(`Ancho de banda Nyquist: ${(r.samplingMetrics.nominalBandwidthHz / 1e6).toFixed(3)} MHz [DERIVED]`);
            this.println(`Integridad de alineación: ${r.alignment.status} (Resto: ${r.alignment.remainderBytes} B)`);
          } else {
            this.println('No hay grabación activa. Use "catalog" y "inspect <id>".', 'cli-warning');
          }
          break;

        case 'datatype':
          if (!args[0]) {
            this.println('Uso: datatype <tipo_sigmf> (ej: datatype cu8 o datatype cf32_le)', 'cli-error');
            return;
          }
          const parsed = this.app.engine.parseDatatype(args[0]);
          if (parsed) {
            this.println(`Geometría para tipo "${parsed.raw}":`);
            this.println(`  Naturaleza: ${parsed.isComplex ? 'Complejo I/Q (Entrelazado)' : 'Escalar Real'}`);
            this.println(`  Representación: ${parsed.isFloat ? 'Punto flotante IEEE-754' : (parsed.isSigned ? 'Entero con signo' : 'Entero sin signo')}`);
            this.println(`  Ancho de componente: ${parsed.componentBitWidth} bits (${parsed.bytesPerSample / parsed.componentsPerSample} B)`);
            this.println(`  Tamaño total de muestra: ${parsed.bytesPerSample} Bytes`);
            this.println(`  Endianness: ${parsed.endianness}`);
          } else {
            this.println(`Error: "${args[0]}" no es una sintaxis válida de tipo SigMF (<c|r><i|u|f><width>[_le|_be]).`, 'cli-error');
          }
          break;

        case 'align':
          if (!args[0] || !args[1]) {
            this.println('Uso: align <tamanio_bytes> <tipo_sigmf> (ej: align 1005 cf32_le)', 'cli-error');
            return;
          }
          const bytes = parseInt(args[0], 10);
          const dtInfo = this.app.engine.parseDatatype(args[1]);
          if (!dtInfo) {
            this.println(`Tipo "${args[1]}" no válido.`, 'cli-error');
            return;
          }
          const alignRes = this.app.engine.checkAlignment(bytes, dtInfo.bytesPerSample);
          this.println(`Verificación de Alineación para ${bytes} B en formato ${dtInfo.raw}:`);
          this.println(`  Resultado: ${alignRes.status}`);
          this.println(`  Muestras enteras: ${alignRes.sampleCount}`);
          this.println(`  Bytes sobrantes (huérfanos): ${alignRes.remainderBytes} B`);
          this.println(`  Detalle: ${alignRes.message}`, alignRes.status === 'VALID' ? 'cli-success' : 'cli-warning');
          break;

        case 'iq':
          if (!this.app.currentStats) {
            this.println('No hay datos I/Q decodificados actualmente.', 'cli-warning');
            return;
          }
          const s = this.app.currentStats;
          this.println(`Estadísticas de Muestras I/Q:`);
          this.println(`  Potencia total: ${s.powerDbfs.toFixed(2)} dBFS`);
          this.println(`  DC Offset I: ${s.dcI.toFixed(4)} | DC Offset Q: ${s.dcQ.toFixed(4)}`);
          this.println(`  RMS Componente I: ${s.rmsI.toFixed(4)} | RMS Componente Q: ${s.rmsQ.toFixed(4)}`);
          this.println(`  Desbalance de Amplitud: ${s.ampImbalanceDb.toFixed(3)} dB`);
          break;

        case 'export':
          this.app.exportSigMF();
          this.println('Metadata SigMF exportada para descarga.', 'cli-success');
          break;

        case 'clear':
          this.clear();
          break;

        default:
          this.println(`Comando desconocido: "${cmd}". Escriba "help" para ver comandos disponibles.`, 'cli-error');
          break;
      }
    }
  }

  window.SigCLI = SigCLI;
})(window);
