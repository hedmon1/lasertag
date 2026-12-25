// A QR code of a link, for the phone beside you to scan.
import qrcode from 'qrcode-generator';

/** Empty squares around it, which cameras need to find it. */
const QUIET = 3;

export function Qr({ text, label }: { text: string; label: string }) {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const n = code.getModuleCount();
  let dark = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) dark += `M${x} ${y}h1v1h-1z`;
  return (
    <svg className="qr" viewBox={`${-QUIET} ${-QUIET} ${n + QUIET * 2} ${n + QUIET * 2}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-QUIET} y={-QUIET} width="100%" height="100%" fill="#fff" />
      <path d={dark} fill="#05040f" />
    </svg>
  );
}
