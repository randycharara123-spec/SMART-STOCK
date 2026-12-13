function setupProductBarcodeScanner(form, search = false, onScan = null) {
  const panel = form.querySelector(search ? "#searchBarcodeScanner" : "#barcodeScanner");
  const video = form.querySelector(search ? "#searchBarcodeVideo" : "#barcodeVideo");
  const status = form.querySelector(search ? "#searchBarcodeStatus" : "#barcodeStatus");
  const barcode = form.querySelector(search ? "#productSearch" : "#productBarcode");
  const backdrop = form.closest("#modalBackdrop");
  let stream;
  let timer;
  let observer;
  let generation = 0;

  function stop(hide = true) {
    generation += 1;
    clearTimeout(timer);
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    if (observer) observer.disconnect();
    observer = null;
    if (hide) panel.classList.add("hidden");
  }

  form.querySelector(search ? "#stopSearchBarcodeScanner" : "#stopBarcodeScanner").addEventListener("click", () => stop());
  form.querySelector(search ? "#scanSearchBarcode" : "#scanProductBarcode").addEventListener("click", async () => {
    stop();
    panel.classList.remove("hidden");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      status.textContent = "Camera access requires HTTPS or localhost and a supported browser. Enter the barcode manually.";
      return;
    }
    if (!("BarcodeDetector" in window) && !window.ZXing) {
      status.textContent = "The barcode decoder could not be loaded. Enter the barcode manually.";
      return;
    }
    const current = generation;
    observer = new MutationObserver(() => {
      if (!form.isConnected || (backdrop && backdrop.classList.contains("hidden"))) stop();
    });
    observer.observe(backdrop || document.body, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    status.textContent = "Opening camera...";
    try {
      const detector = "BarcodeDetector" in window ? new BarcodeDetector() : null;
      const reader = detector ? null : new ZXing.BrowserMultiFormatReader();
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      if (current !== generation) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = camera;
      video.srcObject = stream;
      await video.play();
      if (current !== generation) return;
      status.textContent = "Point the camera at a barcode.";
      const scan = async () => {
        try {
          let codes;
          if (detector) {
            codes = await detector.detect(video);
          } else {
            try {
              codes = [{ rawValue: reader.decode(video).getText() }];
            } catch (error) {
              if (!(error instanceof ZXing.NotFoundException || error instanceof ZXing.ChecksumException ||
                    error instanceof ZXing.FormatException)) throw error;
              codes = [];
            }
          }
          if (current !== generation) return;
          const value = codes.find((code) => typeof code.rawValue === "string" && code.rawValue.trim());
          if (value) {
            barcode.value = value.rawValue.trim();
            barcode.dispatchEvent(new Event("input", { bubbles: true }));
            stop();
            if (onScan) onScan(barcode.value);
            barcode.focus();
            return;
          }
          timer = setTimeout(scan, 150);
        } catch (error) {
          if (current !== generation) return;
          console.error("Could not scan barcode.", error);
          stop(false);
          status.textContent = "Scanning failed. Check your camera and try again, or enter the barcode manually.";
        }
      };
      scan();
    } catch (error) {
      if (current !== generation) return;
      console.error("Could not start barcode scanner.", error);
      stop(false);
      status.textContent = error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access or enter the barcode manually."
        : "Could not start the camera. Check camera access or enter the barcode manually.";
    }
  });
}
