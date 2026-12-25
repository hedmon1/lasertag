// Sends a link: the phone's share sheet, or a copy to paste on a laptop.
import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { GAME_NAME } from './brand.ts';

export function LinkButton({ url, text, icon, children, className = '' }: { url: string; text: string; icon: ReactNode; children: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function send() {
    try {
      if (navigator.share) return await navigator.share({ title: GAME_NAME, text, url });
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* dismissed */
    }
  }
  return <button className={`btn ${className}`} onClick={send}>{copied ? <Check /> : icon}{copied ? 'Copied' : children}</button>;
}
