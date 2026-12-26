/* Take a photo with the web camera, or upload one, and hand the file to `onPhoto`. */
import { useEffect, useRef, useState } from "react";
import { Modal } from "./ui";

function Camera({ onPhoto, onClose }) {
  const video = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let stream;
    let closed = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("The browser only allows the camera over https. Upload a photo instead.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .then((opened) => {
        stream = opened;
        if (closed) return stop();
        video.current.srcObject = opened;
      })
      .catch(() => setError("The camera could not be opened. Allow camera access, or upload a photo instead."));
    return () => {
      closed = true;
      stop();
    };
  }, []);

  const take = () => {
    const canvas = document.createElement("canvas");
    canvas.width = video.current.videoWidth;
    canvas.height = video.current.videoHeight;
    canvas.getContext("2d").drawImage(video.current, 0, 0);
    canvas.toBlob(
      (blob) => {
        onClose();
        onPhoto(new File([blob], "camera.jpg", { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.92,
    );
  };

  return (
    <Modal title="Take a photo" onClose={onClose}>
      {error ? <p>{error}</p> : <video ref={video} autoPlay playsInline muted onLoadedData={() => setReady(true)} />}
      <div className="row">
        <button type="button" className="primary" disabled={!ready} onClick={take}>
          Capture
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

export function PhotoButtons({ label, busy, onPhoto }) {
  const [open, setOpen] = useState(false);
  const file = useRef(null);
  return (
    <div className="photo">
      <span>{label}</span>
      <button type="button" disabled={busy} onClick={() => setOpen(true)}>
        📷 Camera
      </button>
      <button type="button" disabled={busy} onClick={() => file.current.click()}>
        Upload
      </button>
      <input
        ref={file}
        type="file"
        hidden
        aria-label={`${label} file`}
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const [picked] = event.target.files;
          event.target.value = ""; // so the same picture can be chosen again
          if (picked) onPhoto(picked);
        }}
      />
      {busy && <span className="muted">Reading…</span>}
      {open && <Camera onPhoto={onPhoto} onClose={() => setOpen(false)} />}
    </div>
  );
}
