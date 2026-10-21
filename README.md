# SigInfo

[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Live%20Workbench-06b6d4?style=flat&logo=github)](https://lorenhey.github.io/siginfo/)
[![Version](https://img.shields.io/badge/version-2.0.0-38bdf8?style=flat&logo=semver)](https://github.com/lorenhey/siginfo/releases/tag/v2.0.0)
[![Python](https://img.shields.io/badge/python-3.9%2B-blue?style=flat&logo=python)](https://python.org)
[![Tests](https://img.shields.io/badge/tests-8%2F8%20passing-10b981?style=flat&logo=pytest)](https://github.com/lorenhey/siginfo)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

> **MediaInfo para grabaciones de Radiofrecuencia (RF), capturas SDR, archivos SigMF y flujos de muestras I/Q.**  
> Workbench interactivo en cliente (HTML5, Canvas 2D, KaTeX, Tailwind CSS) y motor CLI/Python para inspección metrológica de datatypes, cálculo estricto de duración, verificación de alineación de bytes y análisis en cuadratura.

---

## Acceso al Workbench Web Interactivo

Podés acceder directamente a la aplicación web client-side (sin backend, 100% en el navegador) en:
👉 **[https://lorenhey.github.io/siginfo/](https://lorenhey.github.io/siginfo/)**

### Características del Workbench Web (v2.0.0)
- **Inspección Metrológica con Procedencia Estricta:** Distinción inequívoca de valores declarados (`DECLARED`), calculados por geometría matemática (`DERIVED`) y desconocidos (`UNKNOWN`), sin adivinanzas heurísticas.
- **Verificación de Alineación de Bytes:** Detección de bytes huérfanos ($S \pmod{\text{bytes\_per\_sample}} \ne 0$) que provocan corrupción o desfasaje en los canales I/Q.
- **Diagrama de Constelación I/Q (Canvas 2D):** Mapeo polar de muestras ortogonales En Fase ($I$) vs Cuadratura ($Q$), anillos de amplitud unitaria, medición de offset DC en cada canal y desbalance de ganancia en dB.
- **Espectro FFT Calibrado (PSD):** Transformada Rápida de Fourier Radix-2 de 512 bins con ventana de Hann y shift centrado, mostrando la potencia en dBFS a lo largo del span de Nyquist ($[f_c - f_s/2, f_c + f_s/2]$).
- **Geometría de Empaquetado Binario:** Visualizador de la arquitectura de memoria de la muestra unitaria (bits por componente, LSB/MSB y endianness).
- **Terminal Shell Emulada (`siginfo:~$`):** Consola interactiva con comandos `catalog`, `inspect`, `datatype`, `align`, `iq`, `export` y `clear`.
- **Catálogo Benchmark SDR:** 6 grabaciones precargadas representativas de la radiofrecuencia moderna:
  1. *ADS-B Mode-S (1090 MHz, 2 MS/s, `cu8` RTL-SDR).*
  2. *Satélite Meteorológico NOAA-19 APT (137.1 MHz, 1.1025 MS/s, `ci16_le` Airspy).*
  3. *Emisora Comercial FM Estéreo (98.5 MHz, 250 kS/s, `cf32_le` Ettus USRP).*
  4. *Línea de Hidrógeno Neutro 21 cm (1420.4 MHz, 2.4 MS/s, `cf32_le` LimeSDR).*
  5. *Telemetría IoT LoRa 868 MHz (Chirp Spread Spectrum, `ci8` BladeRF).*
  6. *Captura Truncada Desalineada (`cf32_le` con 5 bytes huérfanos de resto).*

---

## Fundamentos Matemáticos y Metrológicos

### 1. Muestreo en Cuadratura y Teorema de Nyquist-Shannon
Para una señal analítica en banda base $x(t) = I(t) + j Q(t)$, el ancho de banda efectivo libre de alias es igual a la tasa de muestreo completa:

$$\text{BW}_{\text{complex}} = f_s, \quad f \in \left[f_c - \frac{f_s}{2}, \, f_c + \frac{f_s}{2}\right]$$

Para señales reales (unidimensionales), el ancho de banda se restringe a:

$$\text{BW}_{\text{real}} = \frac{f_s}{2}, \quad f \in \left[0, \, \frac{f_s}{2}\right]$$

### 2. Muestras Enteras y Duración Temporal
El número total de muestras complejas se deduce rigurosamente a partir del tamaño en bytes del archivo $S$ y el tamaño de la muestra unitaria:

$$N = \left\lfloor \frac{S}{\text{BytesPerSample}} \right\rfloor, \quad T_{\text{dur}} = \frac{N}{f_s}$$

### 3. Criterio de Consistencia Estructural
Una captura digital se considera íntegra si cumple la condición de divisibilidad exacta:

$$\text{Resto} = S \pmod{\text{BytesPerSample}} = 0$$

Si $\text{Resto} > 0$, la captura fue interrumpida o corrompida, dejando bytes huérfanos que provocan la inversión catastrófica de componentes I y Q.

---

## Uso de la CLI en Python

### Instalación
```bash
pip install -e .
```

### Comandos Principales
```bash
# Inspeccionar archivo de metadatos SigMF
siginfo mi_captura.sigmf-meta

# Inspeccionar archivo binario SigMF data con metadata acompañante
siginfo mi_captura.sigmf-data

# Inspeccionar archivo RAW IQ especificando el datatype y tasa de muestreo
siginfo captura.cu8 --datatype cu8 --sample-rate 2.4MS/s
```

### Salida Típica de la CLI
```text
=== SigInfo Inspection Report ===
Container: SigMF
Datatype: cf32_le (complex, float32, 8 bytes/sample, little-endian) [DECLARED]
Sample Rate: 2.400 MS/s [DECLARED]
Center Frequency: 1420.405751 MHz [DECLARED]
Sample Count: 10,000 [DERIVED]
Duration: 4.167 ms [DERIVED]
Integrity: VALID (0 remainder bytes)
```

---

## Ejecución de Tests Automatizados

```bash
pytest tests/ -v
```
Resultado verificado:
```text
tests/test_parser.py::test_parse_datatype PASSED                         [ 12%]
tests/test_parser.py::test_sigmf_cu8_golden PASSED                       [ 25%]
tests/test_parser.py::test_sigmf_cf32_le_golden PASSED                   [ 37%]
tests/test_parser.py::test_sigmf_real_16bit PASSED                       [ 50%]
tests/test_parser.py::test_alignment_error PASSED                        [ 62%]
tests/test_parser.py::test_raw_inspection PASSED                         [ 75%]
tests/test_parser.py::test_nominal_complex_span PASSED                   [ 87%]
tests/test_parser.py::test_nominal_real_span PASSED                      [100%]

============================== 8 passed in 1.44s ==============================
```

---

## Licencia

Distribuido bajo licencia open source [MIT](LICENSE). Desarrollado por **Loren Hey** ([@lorenhey](https://github.com/lorenhey)).
