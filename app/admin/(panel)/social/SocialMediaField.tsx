'use client';

import { upload } from '@vercel/blob/client';
import { useEffect, useId, useRef, useState } from 'react';

import Image from '@/components/Image';
import { assetUrl, imageFromAsset, randomKey } from '@/lib/admin/image';
import {
  VIDEO_MIME_TYPES,
  VIDEO_PATH_PREFIX,
  isVideo,
  mediaLimits,
  videoProblems,
  type SocialKind,
  type SocialMedia,
  type SocialVideo,
} from '@/lib/admin/social.shared';

import { Button } from '../../_ui/Button';
import { Icon } from '../../_ui/Icon';
import { MediaPickerDialog } from '../../_ui/MediaPickerDialog';
import { useToast } from '../../_ui/Toast';
import { rejectReason, uploadImageFile } from '../../_ui/upload';

const TILE_SIZES = '(max-width: 767px) 50vw, 200px';

interface Pending {
  id: string;
  name: string;
  progress: number;
}

/** Duration and size of a local video file, read by the browser (undefined when it cannot tell). */
function readVideoMeta(file: File): Promise<{ duration?: number; width?: number; height?: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const done = (meta: { duration?: number; width?: number; height?: number }) => {
      URL.revokeObjectURL(url);
      resolve(meta);
    };
    const timer = window.setTimeout(() => done({}), 8000);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done({
        ...(Number.isFinite(video.duration) ? { duration: Math.round(video.duration * 10) / 10 } : {}),
        ...(video.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : {}),
      });
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      done({});
    };
    video.src = url;
  });
}

function safeName(name: string): string {
  const ext = /\.mov$/i.test(name) ? 'mov' : 'mp4';
  const base = name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'video';
  return `${VIDEO_PATH_PREFIX}${base}.${ext}`;
}

const fmtDuration = (s?: number) => (typeof s === 'number' ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');

/**
 * Photos and videos of a post, in order. Photos come from the media library or
 * an upload (→ Sanity), videos go straight from the browser to Vercel Blob.
 */
export function SocialMediaField({
  kind,
  value,
  onChange,
  disabled,
}: {
  kind: SocialKind;
  value: SocialMedia[];
  onChange: (next: SocialMedia[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const toast = useToast();
  const limits = mediaLimits(kind);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const room = limits.max - value.length - pending.length;
  const commit = (next: SocialMedia[]) => {
    valueRef.current = next;
    onChange(next);
  };
  const add = (item: SocialMedia) => commit([...valueRef.current, item].slice(0, limits.max));
  const track = (name: string) => {
    const p = { id: randomKey(), name, progress: 0 };
    setPending((list) => [...list, p]);
    return {
      progress: (f: number) => setPending((list) => list.map((x) => (x.id === p.id ? { ...x, progress: f } : x))),
      done: () => setPending((list) => list.filter((x) => x.id !== p.id)),
    };
  };

  const uploadImages = async (files: File[]) => {
    for (const file of files.slice(0, Math.max(0, room))) {
      const reason = rejectReason(file);
      if (reason) {
        toast.error(reason);
        continue;
      }
      const t = track(file.name);
      try {
        const asset = await uploadImageFile(file, t.progress);
        add(imageFromAsset(asset.assetId));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Görsel yüklenemedi.');
      } finally {
        t.done();
      }
    }
  };

  const uploadVideo = async (file: File) => {
    if (!(VIDEO_MIME_TYPES as readonly string[]).includes(file.type)) {
      toast.error(`${file.name}: yalnızca MP4 ya da MOV yüklenebilir.`);
      return;
    }
    const meta = await readVideoMeta(file);
    const draft: SocialVideo = {
      _type: 'socialVideo',
      _key: randomKey(),
      url: '',
      filename: file.name.slice(0, 200),
      size: file.size,
      mimeType: file.type,
      ...meta,
    };
    const problems = videoProblems(draft, kind);
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    const t = track(file.name);
    try {
      const blob = await upload(safeName(file.name), file, {
        access: 'public',
        handleUploadUrl: '/admin/api/social-upload',
        contentType: file.type,
        multipart: file.size > 20 * 1024 * 1024,
        onUploadProgress: (e) => t.progress(e.percentage / 100),
      });
      add({ ...draft, url: blob.url });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Video yüklenemedi.');
    } finally {
      t.done();
    }
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.length) return;
    const next = [...value];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    commit(next);
  };

  const label =
    kind === 'carousel'
      ? `Görseller ve videolar (${limits.min}–${limits.max})`
      : kind === 'reel'
        ? 'Video'
        : kind === 'story'
          ? 'Görsel ya da video'
          : 'Görsel';

  return (
    <div className="a-field">
      <div className="a-field__row">
        <span className="a-label" id={`${id}-label`}>
          {label}
        </span>
        <span className="a-count a-mono">
          {value.length}/{limits.max}
        </span>
      </div>
      {!disabled && room > 0 ? (
        <div className="soc-row">
          {limits.images ? (
            <>
              <Button variant="secondary" onClick={() => imageInput.current?.click()}>
                Görsel yükle
              </Button>
              <Button variant="secondary" onClick={() => setPickerOpen(true)}>
                Kütüphaneden seç
              </Button>
            </>
          ) : null}
          {limits.videos ? (
            <Button variant="secondary" onClick={() => videoInput.current?.click()}>
              Video yükle
            </Button>
          ) : null}
          <input
            ref={imageInput}
            type="file"
            accept="image/*"
            multiple={limits.max > 1}
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void uploadImages(files);
            }}
          />
          <input
            ref={videoInput}
            type="file"
            accept="video/mp4,video/quicktime"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void uploadVideo(file);
            }}
          />
        </div>
      ) : null}
      <p className="a-hint">
        {limits.videos
          ? kind === 'story'
            ? 'Video: MP4/MOV, 3–60 sn, en fazla 100 MB. Dikey (9:16) önerilir.'
            : 'Video: MP4/MOV (H.264), 3 sn – 15 dk, en fazla 300 MB. Dikey (9:16) önerilir.'
          : 'Görseller JPEG’e çevrilip Instagram oranına kırpılır.'}
        {kind === 'carousel' ? ' Tüm kareler ilk öğenin oranına kırpılır.' : ''}
      </p>
      {value.length || pending.length ? (
        <ol className="a-imagegrid soc-mediagrid" aria-labelledby={`${id}-label`}>
          {value.map((item, i) => {
            const n = i + 1;
            const url = isVideo(item) ? item.url : assetUrl(item.asset._ref);
            return (
              <li key={item._key} className="a-tile">
                <div className="a-tile__media">
                  {isVideo(item) ? (
                    <video src={item.url} muted playsInline preload="metadata" className="soc-video" aria-label={item.filename} />
                  ) : url ? (
                    <Image src={url} alt={item.alt || `Görsel ${n}`} fill sizes={TILE_SIZES} className="a-contain" />
                  ) : null}
                  <span className="a-tile__index a-mono">{String(n).padStart(2, '0')}</span>
                  {isVideo(item) ? <span className="a-tile__cover">Video {fmtDuration(item.duration)}</span> : null}
                </div>
                {!disabled ? (
                  <div className="a-tile__bar">
                    {limits.max > 1 ? (
                      <>
                        <button type="button" className="a-iconbtn" aria-label={`${n}. öğeyi sola taşı`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                          <Icon name="left" size={16} />
                        </button>
                        <button
                          type="button"
                          className="a-iconbtn"
                          aria-label={`${n}. öğeyi sağa taşı`}
                          disabled={i === value.length - 1}
                          onClick={() => move(i, i + 1)}
                        >
                          <Icon name="right" size={16} />
                        </button>
                      </>
                    ) : null}
                    <span className="a-mono a-tile__msg">{isVideo(item) ? item.filename : ''}</span>
                    <button
                      type="button"
                      className="a-iconbtn a-iconbtn--danger"
                      aria-label={`${n}. öğeyi kaldır`}
                      onClick={() => commit(value.filter((x) => x._key !== item._key))}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
          {pending.map((p) => (
            <li key={p.id} className="a-tile is-pending">
              <div className="a-tile__media" />
              <div className="a-tile__bar">
                <span className="a-mono a-tile__msg">{Math.round(p.progress * 100)}%</span>
                <span
                  className="a-progress"
                  role="progressbar"
                  aria-label={`${p.name} yükleniyor`}
                  aria-valuenow={Math.round(p.progress * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <span style={{ transform: `scaleX(${p.progress})` }} />
                </span>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <MediaPickerDialog
        open={pickerOpen}
        max={Math.max(1, room)}
        onClose={() => setPickerOpen(false)}
        onPick={(images) => {
          setPickerOpen(false);
          commit([...valueRef.current, ...images].slice(0, limits.max));
        }}
      />
    </div>
  );
}
