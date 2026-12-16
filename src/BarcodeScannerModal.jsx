import { useEffect, useId, useRef, useState } from 'react';
import { Camera, QrCode, Upload, X } from 'lucide-react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODABAR,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
];

export default function BarcodeScannerModal({ open, onClose, onDetected, title = 'Scan Barcode Barang' }) {
  const uniqueId = useId().replace(/:/g, '');
  const readerId = `barcode-reader-${uniqueId}`;
  const scannerRef = useRef(null);
  const fileInputRef = useRef(null);
  const detectedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [photoError, setPhotoError] = useState('');

  useEffect(() => {
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onDetected, onClose]);

  useEffect(() => {
    if (!open) return undefined;

    detectedRef.current = false;
    setManualCode('');
    setCameraError('');
    setPhotoError('');
    setScanning(false);

    let cancelled = false;
    const scanner = new Html5Qrcode(readerId, {
      formatsToSupport: SUPPORTED_FORMATS,
      verbose: false,
    });
    scannerRef.current = scanner;

    const handleSuccess = (decodedText) => {
      if (cancelled || detectedRef.current) return;
      const code = String(decodedText || '').trim();
      if (!code) return;
      detectedRef.current = true;
      Promise.resolve(scanner.isScanning ? scanner.stop() : null)
        .catch(() => {})
        .finally(() => {
          onDetectedRef.current(code);
          onCloseRef.current();
        });
    };

    const config = {
      fps: 10,
      qrbox: { width: 260, height: 150 },
      aspectRatio: 4 / 3,
      disableFlip: false,
    };

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Browser tidak mengizinkan akses kamera (pastikan situs dibuka lewat HTTPS atau localhost).');
        return;
      }

      try {
        await scanner.start({ facingMode: 'environment' }, config, handleSuccess, () => {});
        if (!cancelled) setScanning(true);
      } catch {
        // Fallback untuk webcam laptop yang tidak mendukung constraint facingMode: environment
        try {
          const cameras = await Html5Qrcode.getCameras();
          if (!cameras?.length) {
            if (!cancelled) setCameraError('Kamera tidak ditemukan pada perangkat ini.');
            return;
          }
          if (cancelled) return;
          await scanner.start(cameras[0].id, config, handleSuccess, () => {});
          if (!cancelled) setScanning(true);
        } catch (err) {
          if (!cancelled) {
            const msg = String(err?.message || err || '');
            if (/NotAllowedError|Permission/i.test(msg)) {
              setCameraError('Izin kamera ditolak. Izinkan akses kamera di browser atau gunakan scanner USB / input manual.');
            } else {
              setCameraError('Kamera tidak dapat dibuka. Kamu tetap bisa scan dari foto atau ketik barcode di bawah.');
            }
          }
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      setScanning(false);
      const activeScanner = scannerRef.current;
      scannerRef.current = null;
      if (activeScanner) {
        Promise.resolve(activeScanner.isScanning ? activeScanner.stop() : null)
          .catch(() => {})
          .finally(() => {
            try {
              activeScanner.clear();
            } catch {
              // Abaikan error pembersihan DOM.
            }
          });
      }
    };
  }, [open, readerId]);

  if (!open) return null;

  async function handlePhotoUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const activeScanner = scannerRef.current;
      if (activeScanner?.isScanning) {
        await activeScanner.stop().catch(() => {});
      }
      const fileScanner = activeScanner || new Html5Qrcode(readerId, { formatsToSupport: SUPPORTED_FORMATS, verbose: false });
      const decodedText = await fileScanner.scanFile(file, false);
      const code = String(decodedText || '').trim();
      if (code) {
        onDetected(code);
        onClose();
      } else {
        setPhotoError('Barcode tidak terbaca dari foto. Coba foto lebih dekat dan jelas.');
      }
    } catch {
      setPhotoError('Barcode tidak ditemukan di foto tersebut. Pastikan garis barcode tajam dan tidak buram.');
    }
  }

  function submitManual(event) {
    event.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetected(cleaned);
    onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="detail-modal barcode-modal">
        <div className="modal-header">
          <div>
            <span className="eyebrow">SCANNER BARCODE</span>
            <h2>{title}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>

        <div className={`barcode-camera-box ${cameraError ? 'barcode-camera-hidden' : ''}`}>
          <div id={readerId} className="barcode-reader-host" />
          {!cameraError && (
            <span className="barcode-status">
              <Camera size={14} /> {scanning ? 'Arahkan kamera ke barcode kemasan...' : 'Menyiapkan kamera...'}
            </span>
          )}
        </div>

        {cameraError && (
          <div className="barcode-fallback-note">
            <QrCode size={18} />
            <div>
              <strong>Kamera tidak aktif</strong>
              <p>{cameraError}</p>
            </div>
          </div>
        )}

        <div className="barcode-photo-bar">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handlePhotoUpload}
          />
          <button
            type="button"
            className="button button-outline"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> Scan dari Foto Barcode
          </button>
          {photoError && <small className="barcode-photo-error">{photoError}</small>}
        </div>

        <form className="barcode-manual-form" onSubmit={submitManual}>
          <label className="form-field">
            <span>Input Barcode (Scanner USB / Ketik Manual)</span>
            <input
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Arahkan scanner USB atau ketik angka barcode lalu tekan Enter"
            />
          </label>
          <div className="modal-actions">
            <button type="button" className="button button-outline" onClick={onClose}>Batal</button>
            <button type="submit" className="button button-primary" disabled={!manualCode.trim()}>Gunakan Kode</button>
          </div>
        </form>
      </div>
    </div>
  );
}
