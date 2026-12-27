// Sends a link: the phone's share sheet, or a copy to paste on a laptop.
import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { IN_APP, shareLink } from '../native.ts';
import { GAME_NAME } from './brand.ts';

const hasShareSheet = IN_APP || 'share' in navigator;

export function LinkButton({ url, text, icon, children, className = '' }: { url: string; text: string; icon: ReactNode; children: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function send() {
    try {
      if (hasShareSheet) return await shareLink({ title: GAME_NAME, text, url });
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* dismissed */
    }
  }
  return <button className={`btn ${className}`} onClick={send}>{copied ? <Check /> : icon}{copied ? 'Copied' : children}</button>;
}
