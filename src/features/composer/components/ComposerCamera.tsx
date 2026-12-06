import React, { useLayoutEffect, useState } from "react";
import { Button, Modal } from "antd";
import { useI18n } from "@/shared/i18n";
import styles from "./ComposerCamera.module.css";

interface ComposerCameraProps {
  mobile: boolean;
  onClose: () => void;
  onAddPhoto: (file: File) => boolean;
}

export function ComposerCamera({ mobile, onClose, onAddPhoto }: ComposerCameraProps) {
  const { t } = useI18n();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const media = navigator.mediaDevices;
  const switchFacing = mobile && media.getSupportedConstraints().facingMode;
  const [selection, setSelection] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const closeWhenHidden = () => {
      if (document.hidden) onClose();
    };
    document.addEventListener("visibilitychange", closeWhenHidden);
    return () => document.removeEventListener("visibilitychange", closeWhenHidden);
  }, [onClose]);

  useLayoutEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.url);

    if (!video) return;
    let closed = false;
    let stream: MediaStream | undefined;
    let videoConstraints: MediaTrackConstraints = {};
    if (switchFacing) {
      videoConstraints = { facingMode: selection ? { exact: selection } : { ideal: "environment" } };
    } else if (selection) {
      videoConstraints = { deviceId: { exact: selection } };
    }

    setReady(false);
    setEncoding(false);
    setError("");
    void media.getUserMedia({ audio: false, video: videoConstraints }).then((opened) => {
      if (closed) {
        opened.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = opened;
      video.srcObject = opened;
      void media.enumerateDevices().then((available) => {
        if (!closed) setDevices(available.filter((device) => device.kind === "videoinput" && device.deviceId));
      }).catch(() => {
        if (!closed) setDevices([]);
      });
    }).catch((failure: unknown) => {
      if (closed) return;
      const name = failure instanceof DOMException ? failure.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setError("denied");
      else if (name === "NotFoundError" || name === "OverconstrainedError") setError("missing");
      else setError("unavailable");
    });

    return () => {
      closed = true;
      video.srcObject = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [media, photo, selection, switchFacing, video]);

  const currentTrack = () => (video?.srcObject as MediaStream | null)?.getVideoTracks()[0];

  const takePhoto = () => {
    if (!video?.videoWidth || !video.videoHeight || !video.srcObject || encoding) return;
    const stream = video.srcObject;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2048 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      setError("failed");
      return;
    }
    setError("");
    setEncoding(true);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (video.srcObject !== stream) return;
      setEncoding(false);
      if (!blob) {
        setError("failed");
        return;
      }
      const file = new File([blob], "photo.jpg", { type: "image/jpeg" });
      setPhoto({ file, url: URL.createObjectURL(file) });
    }, "image/jpeg", 0.9);
  };

  const title = t("composer.camera.title");
  const captureFailed = error === "failed";
  return (
    <Modal open centered title={title} onCancel={onClose} maskClosable={false}
      className={styles.dialog} width="min(820px, calc(100vw - 24px))"
      footer={photo ? [
        <Button key="retake" onClick={() => setPhoto(null)}>{t("composer.camera.retake")}</Button>,
        <Button key="use" type="primary" onClick={() => { if (onAddPhoto(photo.file)) onClose(); }}>
          {t("composer.camera.use")}
        </Button>,
      ] : [
        <Button key="cancel" onClick={onClose}>{t("confirmDialog.action.cancel")}</Button>,
        <Button key="capture" type="primary" disabled={!ready || Boolean(error && !captureFailed)}
          loading={encoding} onClick={takePhoto}>{title}</Button>,
      ]}
    >
      <video ref={setVideo} autoPlay muted playsInline aria-label={t("composer.camera.device")}
        hidden={Boolean(photo)}
        className={styles.preview}
        onLoadedData={() => setReady(true)}
      />
      {photo ? (
        <img src={photo.url} alt={title} className={styles.preview} />
      ) : (
        <>
          {error ? <p className={styles.status} role="alert">{t(`composer.camera.${error}`)}</p>
            : !ready && <p className={styles.status} role="status">{t("composer.camera.opening")}</p>}
          {devices.length > 1 && (switchFacing ? (
            <Button disabled={encoding} onClick={() => {
              const facing = currentTrack()?.getSettings().facingMode || selection || "environment";
              setSelection(facing === "user" ? "environment" : "user");
            }}>{t("composer.camera.switch")}</Button>
          ) : (
            <select aria-label={t("composer.camera.device")} disabled={encoding}
              value={selection || currentTrack()?.getSettings().deviceId || devices[0].deviceId}
              onChange={(event) => setSelection(event.target.value)}
              className="tw:mt-2 tw:max-w-full tw:rounded-md tw:border tw:border-line-soft tw:bg-bg-input tw:px-2 tw:py-1"
            >
              {devices.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `${t("composer.camera.device")} ${index + 1}`}
                </option>
              ))}
            </select>
          ))}
        </>
      )}
    </Modal>
  );
}
