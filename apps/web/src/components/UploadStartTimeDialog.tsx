import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { localStartValue, startFromFileDuration, startFromFilename } from "../lib/uploadStartTime";

interface StartTime {
  timestamp: number | null;
  value: string;
  pending: boolean;
}

function startTime(timestamp: number | null, pending = false): StartTime {
  return { timestamp, value: timestamp === null ? "" : localStartValue(timestamp), pending };
}

export default function UploadStartTimeDialog({ files, uploading, onConfirm, onCancel }: {
  files: File[];
  uploading: boolean;
  onConfirm: (times: (number | null)[]) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation(["workspace", "common"]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [times, setTimes] = useState(() => files.map((file) => {
    const timestamp = startFromFilename(file.name);
    return startTime(timestamp, timestamp === null);
  }));

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    files.forEach((file, index) => {
      if (startFromFilename(file.name) !== null) return;
      void startFromFileDuration(file, controller.signal).catch(() => null).then((timestamp) => {
        if (controller.signal.aborted) return;
        setTimes((current) => current.map((time, i) =>
          i === index && time.pending ? startTime(timestamp) : time,
        ));
      });
    });
    return () => controller.abort();
  }, [files]);

  const pending = times.some((time) => time.pending);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pending && !uploading) onConfirm(times.map((time) => time.timestamp));
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="upload-start-title"
      aria-describedby="upload-start-help"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto max-h-[calc(100%-2rem)] w-[min(32rem,calc(100%-2rem))] rounded-xl border border-gray-200 bg-white p-0 text-gray-900 shadow-xl backdrop:bg-gray-950/55 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
    >
      <form onSubmit={submit} className="space-y-4 p-5">
        <h2 id="upload-start-title" className="text-lg font-semibold">{t("uploadStartTitle")}</h2>
        <p id="upload-start-help" className="text-sm text-gray-600 dark:text-gray-300">{t("uploadStartHelp")}</p>
        <div className="max-h-[50vh] space-y-3 overflow-y-auto py-1">
          {files.map((file, index) => (
            <label key={index} className="block text-sm">
              <span className="mb-1 block break-all font-medium">{file.name}</span>
              <input
                aria-label={files.length === 1 ? t("uploadStartTime") : `${t("uploadStartTime")} (${file.name})`}
                type="datetime-local"
                min="0001-01-01T00:00"
                max="9999-12-31T23:59:59"
                step="1"
                value={times[index].value}
                onChange={(event) => {
                  const input = event.currentTarget;
                  const value = input.value;
                  const timestamp = value ? new Date(value).getTime() : null;
                  const invalid = timestamp !== null && (!Number.isFinite(timestamp) ||
                    localStartValue(timestamp).slice(0, value.length) !== value);
                  input.setCustomValidity(invalid ? t("uploadStartInvalid") : "");
                  setTimes((current) => current.map((time, i) =>
                    i === index ? { timestamp, value, pending: false } : time,
                  ));
                }}
                className="w-full rounded-md border border-gray-300 bg-transparent px-2 py-1.5 dark:border-gray-600 dark:[color-scheme:dark]"
              />
            </label>
          ))}
        </div>
        {(pending || uploading) && (
          <p role="status" className="text-sm text-gray-600 dark:text-gray-300">
            {t(pending ? "uploadStartReading" : "uploadUploading")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-md border px-3 py-1.5 text-sm dark:border-gray-600">
            {t("common:cancel")}
          </button>
          <button type="submit" disabled={pending || uploading} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
            {t("uploadStartConfirm")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
