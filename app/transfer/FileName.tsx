/** A file name on one line; when it is too long the middle goes, never the extension. */
export function FileName({ name }: { name: string }) {
  const ext = /\.[A-Za-z0-9]{1,5}$/.exec(name)?.[0] ?? '';
  return (
    <span className="tx-name" title={name}>
      <span>{ext ? name.slice(0, -ext.length) : name}</span>
      {ext}
    </span>
  );
}
