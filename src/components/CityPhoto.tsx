"use client";

import { useEffect, useState } from "react";
import { apiJson } from "./api";
import { getCityTheme } from "./city-theme";
import { ModalSheet } from "./StationBadge";

type Credit = {
  author: string;
  license: string;
  licenseUrl: string | null;
  fileUrl: string | null;
};

export function CityPhoto({
  name,
  size = 36,
  credit = false,
}: {
  name: string;
  size?: number;
  credit?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<Credit | null>(null);
  const theme = getCityTheme(name);

  useEffect(() => {
    setFailed(false);
    setOpen(false);
    setInfo(null);
  }, [name]);
  const photo = failed ? (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white"
      style={{ width: size, height: size, background: theme.cssVar }}
      aria-hidden="true"
    >
      {theme.code}
    </span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/city-photo?name=${encodeURIComponent(name)}`}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size, boxShadow: `0 0 0 2px ${theme.cssVar}` }}
    />
  );

  if (!credit || failed) return photo;

  return (
    <>
      <button
        type="button"
        className="shrink-0 rounded-full"
        aria-label={`${name} photo credit`}
        onClick={() => {
          setOpen(true);
          if (info) return;
          void apiJson<{ credit: Credit }>(`/api/city-photo?name=${encodeURIComponent(name)}&credit=1`)
            .then((body) => setInfo(body.credit))
            .catch(() => setInfo(null));
        }}
      >
        {photo}
      </button>
      <ModalSheet open={open} title="Photo" onClose={() => setOpen(false)}>
        {info ? (
          <div className="space-y-1 pb-8 text-sm text-[var(--ink)]">
            <p>{info.author}</p>
            <p>
              {info.licenseUrl ? (
                <a href={info.licenseUrl} target="_blank" rel="noreferrer" className="underline">
                  {info.license}
                </a>
              ) : (
                info.license
              )}
            </p>
            {info.fileUrl ? (
              <p>
                <a href={info.fileUrl} target="_blank" rel="noreferrer" className="underline">
                  Wikimedia Commons
                </a>
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-[var(--ink-muted)]">Credit unavailable</p>
        )}
      </ModalSheet>
    </>
  );
}
