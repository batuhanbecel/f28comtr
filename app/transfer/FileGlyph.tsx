const KINDS = {
  image: /\.(jpe?g|png|webp|gif|avif|heic|heif|tiff?|bmp|tga|exr|hdr|jp2)$/i,
  raw: /\.(cr2|cr3|crw|nef|nrw|arw|dng|raf|rw2|orf|pef|srw|x3f|3fr|fff|iiq|raw)$/i,
  layers: /\.(psd|psb|xcf|afphoto|procreate|clip|kra|sketch|fig|xd)$/i,
  vector: /\.(ai|eps|svg|cdr|afdesign)$/i,
  layout: /\.(indd|idml|indt|afpub|qxp)$/i,
  video: /\.(mp4|mov|m4v|webm|avi|mkv|mxf|mpe?g|wmv|r3d|braw|prores|prproj|aep|drp|fcpxml)$/i,
  audio: /\.(mp3|wav|aiff?|flac|aac|m4a|ogg|wma)$/i,
  archive: /\.(zip|rar|7z|tar|gz|tgz|bz2|xz|dmg|iso)$/i,
  sheet: /\.(xlsx?|xlsm|csv|tsv|numbers|ods)$/i,
  slides: /\.(pptx?|ppsx?|key|odp)$/i,
  text: /\.(pdf|docx?|txt|rtf|pages|odt|md|srt|vtt)$/i,
  font: /\.(otf|ttf|woff2?|ttc)$/i,
  model: /\.(c4d|blend|obj|fbx|stl|glb|gltf|3ds|max|ma|mb|usdz?|abc|step|stp)$/i,
  code: /\.(html?|css|jsx?|tsx?|json|xml|py|php|cube|look|xmp|lut)$/i,
} as const;
type Kind = keyof typeof KINDS | 'other';

const MIMES: [RegExp, Kind][] = [
  [/^image\//, 'image'],
  [/^video\//, 'video'],
  [/^audio\//, 'audio'],
  [/^font\//, 'font'],
  [/zip|compressed|x-tar/, 'archive'],
  [/^text\/|pdf/, 'text'],
];

/** By extension first: browsers send no type, or a wrong one, for most working files. */
export function fileKind(name: string, mime = ''): Kind {
  const byName = (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((k) => KINDS[k].test(name));
  return byName ?? MIMES.find(([re]) => re.test(mime))?.[1] ?? 'other';
}

/** What is drawn on the sheet, inside x 14–34 and y 20–38 of the 48 px box. */
const MARKS: Record<Kind, string> = {
  image: 'M14.5 22.5h19v14h-19zM14.5 33l5-5 4.5 4.5 3-3 6.5 6M28.5 26.2h.01',
  raw: 'M24 21.5a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM24 21.5l4 6.9M31.6 27h-8M31.6 32l-4-6.9M24 37.5l-4-6.9M16.4 32h8M16.4 27l4 6.9',
  layers: 'M24 20.5l9.5 5-9.5 5-9.5-5zM14.5 29.5l9.5 5 9.5-5M14.5 33.5l9.5 5 9.5-5',
  vector: 'M16.5 35.5c0-8 3-12 7.5-12s7.5 4 7.5 12M14.5 23.5h19M14.5 35.5h4v3h-4zM29.5 35.5h4v3h-4zM22 21.5h4v4h-4z',
  layout: 'M14.5 21.5h19v16h-19zM14.5 26h19M22.5 26v11.5M26 30h4.5M26 33.5h4.5',
  video: 'M14.5 22.5h19v14h-19zM22 26.2v6.6l5.5-3.3z',
  audio: 'M15 28v3M19.5 24.5v10M24 21.5v16M28.5 25.5v8M33 28v3',
  archive: 'M24 5.5v3M24 11.5v3M24 17.5v3M24 23.5v3M21 29.5h6v7h-6zM24 32.8v.9',
  sheet: 'M14.5 21.5h19v16h-19zM14.5 26.8h19M14.5 32.2h19M21 21.5v16',
  slides: 'M14.5 21.5h19v12h-19zM24 33.5v2M20 38l4-2.5 4 2.5M19 30v-2M24 30v-4.5M29 30v-3',
  text: 'M15 22.5h18M15 27.5h18M15 32.5h18M15 37.5h10',
  font: 'M17 37.5l7-16 7 16M19.5 32h9M15 37.5h4M29 37.5h4',
  model: 'M24 20.5l8 4.5v9l-8 4.5-8-4.5v-9zM16 25l8 4.5 8-4.5M24 29.5v9',
  code: 'M20 24l-5.5 5.5L20 35M28 24l5.5 5.5L28 35',
  other: 'M17.5 30h.01M24 30h.01M30.5 30h.01',
};

/** A sheet of paper with a drawing of what the file is; `label` is its extension. */
export function FileGlyph({ name, mime, label }: { name: string; mime?: string; label: string }) {
  const kind = fileKind(name, mime);
  return (
    <span className="tx-glyph" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
        <path className="tx-glyph__sheet" d="M29.5 3.5h-18a3 3 0 0 0-3 3v35a3 3 0 0 0 3 3h25a3 3 0 0 0 3-3v-28zM29.5 3.5v7a3 3 0 0 0 3 3h7" />
        <path d={MARKS[kind]} strokeWidth={kind === 'other' ? 2.5 : undefined} />
      </svg>
      {label ? <span>{label}</span> : null}
    </span>
  );
}
