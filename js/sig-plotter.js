/**
 * SigInfo - Visual Plotter (Canvas 2D & SVG)
 * High-DPI I/Q Constellation scatter, calibrated PSD Spectrum FFT,
 * and Byte Packing Geometry Visualizer.
 */

(function (window) {
  'use strict';

  class SigPlotter {
    constructor() {
      this.cursor = null;
      this.lastSpectrumData = null;
    }

    _setupHiDPI(canvas) {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const displayW = Math.max(300, Math.floor(rect.width));
      const displayH = Math.max(200, Math.floor(rect.height));

      if (canvas.width !== displayW * dpr || canvas.height !== displayH * dpr) {
        canvas.width = displayW * dpr;
        canvas.height = displayH * dpr;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { ctx, width: displayW, height: displayH };
    }

    /**
     * Renders I/Q Constellation scatter diagram with unit circle and DC offset.
     */
    renderConstellation(canvas, iData, qData, stats) {
      if (!canvas) return;
      const { ctx, width, height } = this._setupHiDPI(canvas);

      // Background
      ctx.fillStyle = '#080d1a';
      ctx.fillRect(0, 0, width, height);

      const cx = width / 2.0;
      const cy = height / 2.0;
      const radius = Math.min(cx, cy) - 30.0;

      // Draw Grid Circles (0.25, 0.5, 0.75, 1.0)
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
      ctx.lineWidth = 1;
      const rings = [0.25, 0.5, 0.75, 1.0];
      rings.forEach(r => {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * r, 0, 2.0 * Math.PI);
        ctx.stroke();
      });

      // Draw Axes
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.6)';
      ctx.beginPath();
      ctx.moveTo(cx - radius * 1.1, cy); ctx.lineTo(cx + radius * 1.1, cy);
      ctx.moveTo(cx, cy - radius * 1.1); ctx.lineTo(cx, cy + radius * 1.1);
      ctx.stroke();

      // Axis Labels
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'right';
      ctx.fillText('+I (En Fase)', cx + radius * 1.08, cy - 6);
      ctx.textAlign = 'center';
      ctx.fillText('+Q (Cuadratura)', cx, cy - radius * 1.05);

      // Draw Scatter Points
      const n = Math.min(iData.length, 1024);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.65)'; // Sky blue glowing dots

      for (let s = 0; s < n; s++) {
        const px = cx + iData[s] * radius;
        const py = cy - qData[s] * radius; // Invert Y for Cartesian Q
        ctx.fillRect(px - 1.2, py - 1.2, 2.4, 2.4);
      }

      // Draw DC Offset Marker (Red Cross)
      if (stats) {
        const dcX = cx + stats.dcI * radius;
        const dcY = cy - stats.dcQ * radius;

        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(dcX - 6, dcY); ctx.lineTo(dcX + 6, dcY);
        ctx.moveTo(dcX, dcY - 6); ctx.lineTo(dcX, dcY + 6);
        ctx.stroke();

        ctx.fillStyle = '#f87171';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`DC (${stats.dcI.toFixed(3)}, ${stats.dcQ.toFixed(3)})`, dcX + 8, dcY - 4);
      }

      // Inset Stats Badge
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.7)';
      ctx.fillRect(10, 10, 170, 55);
      ctx.strokeRect(10, 10, 170, 55);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`Potencia: ${stats ? stats.powerDbfs.toFixed(1) : '--'} dBFS`, 18, 26);
      ctx.fillText(`RMS I/Q: ${stats ? stats.totalRms.toFixed(3) : '--'}`, 18, 42);
      ctx.fillText(`Desbalance: ${stats ? stats.ampImbalanceDb.toFixed(2) : '--'} dB`, 18, 56);
    }

    /**
     * Renders Calibrated Power Spectral Density (PSD) FFT Spectrum.
     */
    renderSpectrum(canvas, psdDb, centerFreqHz, sampleRateHz) {
      if (!canvas || !psdDb || psdDb.length === 0) return;
      this.lastSpectrumData = { psdDb, centerFreqHz, sampleRateHz };
      const { ctx, width, height } = this._setupHiDPI(canvas);

      // Background
      ctx.fillStyle = '#080d1a';
      ctx.fillRect(0, 0, width, height);

      const padLeft = 60;
      const padRight = 30;
      const padTop = 30;
      const padBottom = 45;

      const pLeft = padLeft;
      const pRight = width - padRight;
      const pTop = padTop;
      const pBottom = height - padBottom;
      const pW = pRight - pLeft;
      const pH = pBottom - pTop;

      const n = psdDb.length;
      const fcMhz = centerFreqHz / 1e6;
      const spanMhz = sampleRateHz / 1e6;
      const fMinMhz = fcMhz - spanMhz / 2.0;
      const fMaxMhz = fcMhz + spanMhz / 2.0;

      const dbMin = -110.0;
      const dbMax = 0.0;

      const scaleX = (idx) => pLeft + (idx / (n - 1)) * pW;
      const scaleY = (db) => pBottom - ((db - dbMin) / (dbMax - dbMin)) * pH;

      // 1. Grid Lines
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.4)';
      ctx.lineWidth = 1;
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#94a3b8';

      // Y Ticks (-100 to 0 dBFS)
      const dbSteps = [-100, -80, -60, -40, -20, 0];
      dbSteps.forEach(db => {
        const py = scaleY(db);
        ctx.beginPath();
        ctx.moveTo(pLeft, py); ctx.lineTo(pRight, py);
        ctx.stroke();

        ctx.textAlign = 'right';
        ctx.fillText(`${db} dBFS`, pLeft - 8, py + 3);
      });

      // X Ticks (Frequency in MHz)
      const numXTicks = 6;
      for (let i = 0; i <= numXTicks; i++) {
        const frac = i / numXTicks;
        const px = pLeft + frac * pW;
        const fVal = fMinMhz + frac * spanMhz;

        ctx.beginPath();
        ctx.moveTo(px, pTop); ctx.lineTo(px, pBottom);
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillText(`${fVal.toFixed(2)}`, px, pBottom + 16);
      }

      // X Axis Label
      ctx.textAlign = 'center';
      ctx.font = '11px sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`Frecuencia de Radiofrecuencia (MHz) — Ancho de Banda Nyquist: ${spanMhz.toFixed(3)} MHz`, pLeft + pW / 2, pBottom + 35);

      // 2. Draw Center Frequency (LO) Line
      const loX = scaleX(n / 2.0);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(loX, pTop); ctx.lineTo(loX, pBottom);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#fbbf24';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`$f_c$ (${fcMhz.toFixed(3)} MHz)`, loX, pTop - 8);

      // 3. Draw Spectrum Path with Gradient Fill
      const grad = ctx.createLinearGradient(0, pTop, 0, pBottom);
      grad.addColorStop(0, 'rgba(6, 182, 212, 0.35)');
      grad.addColorStop(1, 'rgba(6, 182, 212, 0.0)');

      ctx.beginPath();
      ctx.moveTo(scaleX(0), scaleY(psdDb[0]));
      for (let i = 1; i < n; i++) {
        ctx.lineTo(scaleX(i), scaleY(psdDb[i]));
      }

      // Stroke Spectrum Line
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Fill Area
      ctx.lineTo(scaleX(n - 1), pBottom);
      ctx.lineTo(scaleX(0), pBottom);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    /**
     * Renders Visual Diagram of Byte Packing and Endianness Geometry.
     */
    renderBytePacking(container, datatypeInfo) {
      if (!container || !datatypeInfo) return;

      const isComplex = datatypeInfo.isComplex;
      const bitWidth = datatypeInfo.componentBitWidth;
      const bytesPerComp = bitWidth / 8;
      const isFloat = datatypeInfo.isFloat;
      const isSigned = datatypeInfo.isSigned;
      const endianness = datatypeInfo.endianness;

      let html = `
        <div class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-1 rounded bg-cyan-950/80 border border-cyan-800 text-cyan-300 font-mono text-xs font-bold">
              ${datatypeInfo.raw.toUpperCase()}
            </span>
            <span class="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-300 text-xs">
              ${isComplex ? 'Complejo (I / Q Entrelazado)' : 'Real (1 componente)'}
            </span>
            <span class="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-300 text-xs">
              ${isFloat ? 'Flotante IEEE-754' : (isSigned ? 'Entero con signo (Two\'s Complement)' : 'Entero sin signo')}
            </span>
            <span class="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-300 text-xs">
              ${endianness}
            </span>
          </div>

          <!-- Byte Map Representation -->
          <div class="border border-slate-800 bg-slate-950/60 rounded-lg p-4">
            <div class="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Geometría de Muestra Unitaria (${datatypeInfo.bytesPerSample} Bytes por Muestra)
            </div>
            <div class="flex flex-wrap gap-2">
      `;

      // Render In-Phase (I) Bytes
      for (let b = 0; b < bytesPerComp; b++) {
        const byteLabel = bytesPerComp === 1 ? 'I (8 bits)' : `I [Byte ${b}]`;
        html += `
          <div class="flex-1 min-w-[90px] border border-cyan-500/40 bg-cyan-950/20 rounded p-2.5 text-center">
            <div class="text-[11px] font-mono text-cyan-400 font-bold">${byteLabel}</div>
            <div class="text-[10px] text-slate-400 mt-1">${b === 0 && bytesPerComp > 1 && endianness.includes('little') ? 'LSB' : (b === bytesPerComp - 1 && bytesPerComp > 1 && endianness.includes('little') ? 'MSB' : 'Bits ' + (b * 8) + '..' + ((b + 1) * 8 - 1))}</div>
          </div>
        `;
      }

      // Render Quadrature (Q) Bytes if complex
      if (isComplex) {
        for (let b = 0; b < bytesPerComp; b++) {
          const byteLabel = bytesPerComp === 1 ? 'Q (8 bits)' : `Q [Byte ${b}]`;
          html += `
            <div class="flex-1 min-w-[90px] border border-blue-500/40 bg-blue-950/20 rounded p-2.5 text-center">
              <div class="text-[11px] font-mono text-blue-400 font-bold">${byteLabel}</div>
              <div class="text-[10px] text-slate-400 mt-1">${b === 0 && bytesPerComp > 1 && endianness.includes('little') ? 'LSB' : (b === bytesPerComp - 1 && bytesPerComp > 1 && endianness.includes('little') ? 'MSB' : 'Bits ' + (b * 8) + '..' + ((b + 1) * 8 - 1))}</div>
            </div>
          `;
        }
      }

      html += `
            </div>
          </div>
        </div>
      `;

      container.innerHTML = html;
    }
  }

  window.SigPlotter = SigPlotter;
})(window);
