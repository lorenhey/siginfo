import sys
from pathlib import Path
from PySide6.QtWidgets import (
    QApplication, QMainWindow, QWidget, QVBoxLayout, QHBoxLayout, 
    QLabel, QPushButton, QFileDialog, QTabWidget, QTextEdit, 
    QFormLayout, QGroupBox, QSplitter, QMessageBox, QInputDialog, QTreeWidget, QTreeWidgetItem
)
from PySide6.QtCore import Qt, QSize
from PySide6.QtGui import QFont, QIcon

from siginfo.parser import inspect_sigmf, inspect_raw
from siginfo.models import SignalRecordingInfo, ValidationStatus
from siginfo.cli import print_info_rich

class SigInfoWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("SigInfo")
        self.setMinimumSize(800, 600)
        self.setAcceptDrops(True)
        self.current_info = None
        self._init_ui()
        
    def _init_ui(self):
        main_widget = QWidget()
        self.setCentralWidget(main_widget)
        main_layout = QVBoxLayout(main_widget)
        
        # Toolbar / Header
        header_layout = QHBoxLayout()
        open_btn = QPushButton("Open File...")
        open_btn.clicked.connect(self.open_file_dialog)
        copy_btn = QPushButton("Copy Summary")
        copy_btn.clicked.connect(self.copy_summary)
        self.verify_btn = QPushButton("Verify Hash")
        self.verify_btn.clicked.connect(self.verify_hash)
        self.verify_btn.setEnabled(False)
        
        header_layout.addWidget(open_btn)
        header_layout.addWidget(copy_btn)
        header_layout.addWidget(self.verify_btn)
        header_layout.addStretch()
        
        main_layout.addLayout(header_layout)
        
        self.tabs = QTabWidget()
        main_layout.addWidget(self.tabs)
        
        # Basic View
        self.basic_view = QWidget()
        self.basic_layout = QVBoxLayout(self.basic_view)
        self.basic_label = QLabel("Drag and drop a .sigmf-meta, .sigmf-data, or raw file here.")
        self.basic_label.setAlignment(Qt.AlignCenter)
        font = QFont()
        font.setPointSize(14)
        self.basic_label.setFont(font)
        self.basic_layout.addWidget(self.basic_label)
        self.tabs.addTab(self.basic_view, "Basic")
        
        # Detailed View
        self.detailed_view = QTreeWidget()
        self.detailed_view.setHeaderLabels(["Property", "Value", "Source"])
        self.detailed_view.setColumnWidth(0, 250)
        self.detailed_view.setColumnWidth(1, 300)
        self.tabs.addTab(self.detailed_view, "Detailed")
        
        # JSON View
        self.json_view = QTextEdit()
        self.json_view.setReadOnly(True)
        self.json_view.setFontFamily("Consolas")
        self.tabs.addTab(self.json_view, "Raw JSON")

    def dragEnterEvent(self, event):
        if event.mimeData().hasUrls():
            event.acceptProposedAction()

    def dropEvent(self, event):
        urls = event.mimeData().urls()
        if urls:
            path = Path(urls[0].toLocalFile())
            self.load_file(path)
            
    def open_file_dialog(self):
        file_path, _ = QFileDialog.getOpenFileName(self, "Open Recording", "", "SigMF/Raw (*.sigmf-meta *.sigmf-data *.cu8 *.bin *.dat);;All Files (*.*)")
        if file_path:
            self.load_file(Path(file_path))

    def load_file(self, path: Path):
        try:
            is_sigmf = path.suffix in [".sigmf-meta", ".sigmf-data"]
            is_collection = path.suffix == ".sigmf-collection"
            is_archive = path.suffix == ".sigmf"
            
            if is_sigmf:
                meta_path = path.with_suffix(".sigmf-meta")
                if not meta_path.exists():
                    QMessageBox.critical(self, "Error", f"SigMF metadata not found at {meta_path}")
                    return
                self.current_info = inspect_sigmf(meta_path)
            elif is_collection:
                from siginfo.archive import inspect_collection
                self.current_info = inspect_collection(path)
            elif is_archive:
                from siginfo.archive import inspect_archive
                self.current_info = inspect_archive(path)
            else:
                datatype, ok = QInputDialog.getText(self, "Raw Input", "Datatype (e.g. cu8, cf32_le):")
                if not ok or not datatype:
                    return
                sr_str, ok = QInputDialog.getText(self, "Raw Input", "Sample rate in Hz (e.g. 2400000):")
                if not ok or not sr_str:
                    return
                try:
                    sr = float(sr_str)
                except ValueError:
                    QMessageBox.critical(self, "Error", "Invalid sample rate")
                    return
                    
                self.current_info = inspect_raw(path, datatype, sr)
                
            self.update_ui()
        except Exception as e:
            QMessageBox.critical(self, "Error", f"Failed to load file: {e}")

    def update_ui(self):
        if not self.current_info:
            return
            
        info = self.current_info
        
        # Build Basic View text
        basic_html = f"<h2>{info.file.filename}</h2>"
        basic_html += f"<b>Format:</b> {info.file.container}<br>"
        if info.metadata.sigmf_version.value:
            basic_html += f"<b>SigMF Version:</b> {info.metadata.sigmf_version.value}<br>"
        basic_html += f"<b>Size:</b> {info.file.size_bytes / (1024**3):.2f} GB<br><br>"
        
        basic_html += "<h3>Encoding</h3>"
        cpx_str = "complex" if info.encoding.is_complex.value else "real"
        bps = info.encoding.bytes_per_sample.value or "UNKNOWN"
        basic_html += f"{info.encoding.datatype.value} · {bps} bytes/{cpx_str} sample"
        if info.encoding.channels.value:
            basic_html += f" · {info.encoding.channels.value} channel(s)"
        basic_html += "<br><br>"
        
        basic_html += "<h3>Sampling</h3>"
        sr = info.sampling.sample_rate.value
        sc = info.sampling.sample_count.value
        dur = info.sampling.duration_seconds.value
        
        sr_str = f"{sr/1e6:.3f} MS/s" if sr else "UNKNOWN"
        sc_str = f"{sc:,} samples" if sc else "UNKNOWN"
        if dur:
            h = int(dur // 3600)
            m = int((dur % 3600) // 60)
            s = dur % 60
            dur_str = f"{h:02d} h {m:02d} min {s:06.3f} s"
        else:
            dur_str = "UNKNOWN"
            
        basic_html += f"{sr_str} · {sc_str} · {dur_str}<br><br>"
        
        basic_html += "<h3>RF</h3>"
        cf = info.rf.center_frequencies.value
        cf_str = f"{cf[0]/1e6:.3f} MHz" if cf else "UNKNOWN"
        span_str = info.rf.absolute_nominal_span.value or "UNKNOWN"
        basic_html += f"Center frequency: {cf_str}<br>Nominal span: {span_str}<br><br>"
        
        basic_html += "<h3>Integrity</h3>"
        if not info.integrity.checks:
            basic_html += "NOT CHECKED"
        else:
            for check in info.integrity.checks:
                color = "green" if check.status == ValidationStatus.VALID else "red"
                basic_html += f"<span style='color:{color}'>{check.name}: {check.status.value}</span><br>"
        
        self.basic_label.setText(basic_html)
        self.basic_label.setAlignment(Qt.AlignTop | Qt.AlignLeft)
        self.basic_label.setTextFormat(Qt.RichText)
        
        # Build Detailed View
        self.detailed_view.clear()
        self._add_tree_group("File", info.file.model_dump())
        self._add_tree_group("Encoding", info.encoding.model_dump())
        self._add_tree_group("Sampling", info.sampling.model_dump())
        self._add_tree_group("RF", info.rf.model_dump())
        self._add_tree_group("Time", info.time.model_dump())
        self._add_tree_group("Metadata", info.metadata.model_dump())
        self._add_tree_group("Integrity", info.integrity.model_dump())
        
        self.verify_btn.setEnabled(
            any(c.name == "SHA-512 Hash Verification" and c.status == ValidationStatus.NOT_CHECKED for c in info.integrity.checks)
        )
        
        self.detailed_view.expandAll()
        
        # Build JSON View
        if info.raw_metadata_json:
            self.json_view.setPlainText(info.raw_metadata_json)
        else:
            self.json_view.setPlainText(info.model_dump_json(indent=2))

    def verify_hash(self):
        if not self.current_info:
            return
        from siginfo.hash import verify_hash
        verify_hash(self.current_info)
        self.update_ui()

    def _add_tree_group(self, name: str, data: dict):
        group = QTreeWidgetItem(self.detailed_view, [name, "", ""])
        font = group.font(0)
        font.setBold(True)
        group.setFont(0, font)
        
        for k, v in data.items():
            if isinstance(v, dict) and 'value' in v and 'provenance' in v:
                val_str = str(v['value']) if v['value'] is not None else "UNKNOWN"
                prov_str = v['provenance']
                item = QTreeWidgetItem(group, [k, val_str, prov_str])
            elif isinstance(v, list) and v and isinstance(v[0], dict) and 'status' in v[0]: # Integrity checks
                check_group = QTreeWidgetItem(group, [k, f"{len(v)} checks", ""])
                for check in v:
                    QTreeWidgetItem(check_group, [check['name'], check['status'], check.get('message', '')])
            else:
                QTreeWidgetItem(group, [k, str(v), ""])

    def copy_summary(self):
        if not self.current_info:
            return
        
        import io
        from rich.console import Console
        c = Console(file=io.StringIO(), force_terminal=False)
        
        info = self.current_info
        
        text = f"SigInfo\n\nFile: {info.file.filename}\nFormat: {info.file.container}\n"
        if info.metadata.sigmf_version.value:
            text += f"SigMF: {info.metadata.sigmf_version.value}\n"
            
        enc = info.encoding
        cpx = "complex" if enc.is_complex.value else "real"
        bps = enc.bytes_per_sample.value or "UNKNOWN"
        text += f"\nEncoding\n{enc.datatype.value} ({enc.datatype.provenance.value})\n{bps} bytes/{cpx} sample\n"
        
        samp = info.sampling
        sr = samp.sample_rate.value
        sr_str = f"{sr/1e6:.3f} MS/s" if sr else "UNKNOWN"
        sc = samp.sample_count.value
        sc_str = f"{sc:,} samples" if sc else "UNKNOWN"
        dur = samp.duration_seconds.value
        if dur:
            text += f"\nSampling\n{sr_str}\n{sc_str}\nDuration {dur:.3f} s\n"
        else:
            text += f"\nSampling\n{sr_str}\n{sc_str}\nDuration UNKNOWN\n"
            
        QApplication.clipboard().setText(text)
        QMessageBox.information(self, "Copied", "Summary copied to clipboard.")

def main():
    app = QApplication(sys.argv)
    window = SigInfoWindow()
    window.show()
    sys.exit(app.exec())

if __name__ == "__main__":
    main()
