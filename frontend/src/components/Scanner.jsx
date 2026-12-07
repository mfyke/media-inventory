import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

const hints = new Map([
  [DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
  ]],
]);

/** Live camera barcode scanner. Calls onDetect(code) once per successful scan. */
export default function Scanner({ onDetect }) {
  const videoRef = useRef(null);
  const [active, setActive] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let controls = null;
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 80 });

    reader
      .decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        videoRef.current,
        (result, _err, ctrl) => {
          if (result && !cancelled) {
            cancelled = true;
            ctrl.stop();
            navigator.vibrate?.(80);
            onDetect(result.getText());
          }
        }
      )
      .then((c) => {
        controls = c;
        if (cancelled) c.stop();
      })
      .catch((e) => {
        setError(
          e?.name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in your browser settings."
            : window.isSecureContext
              ? `Couldn't start the camera: ${e?.message || e}`
              : "The camera needs HTTPS. Open the deployed (https://) site, or use localhost."
        );
        setActive(false);
      });

    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [active, onDetect]);

  return (
    <div className="scanner">
      {active ? (
        <div className="video-wrap">
          <video ref={videoRef} muted playsInline />
          <div className="aim" />
          <button className="ghost small corner" onClick={() => setActive(false)}>Stop</button>
        </div>
      ) : (
        <button className="primary big" onClick={() => { setError(null); setActive(true); }}>
          📷 Start camera
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
