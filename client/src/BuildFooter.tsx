import { useEffect, useState } from 'react';

/** What /api/version answers (see server/src/buildinfo.ts). */
export interface BuildInfo {
  sha: string | null;
  builtAt: string | null;
  repo: string | null;
  startedAt: string;
  profile: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** "2026. 12. 01. 19:40" in the reader's time zone (the same look in every browser language). */
export const formatBuildTime = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getFullYear()}. ${pad(d.getMonth() + 1)}. ${pad(d.getDate())}. ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** The line of the footer: "Build: 2026. 12. 01. 19:40 · 0957e09", or for a server that is no image build, that and when it started. */
export function buildLabel(info: BuildInfo): { text: string; title: string; href: string | null } {
  if (!info.sha && !info.builtAt)
    return { text: `Fejlesztői példány · elindult: ${formatBuildTime(info.startedAt)}`, title: 'Ez a szerver nem egy kiadott image-ből fut.', href: null };
  const short = info.sha?.slice(0, 7);
  const text = `Build: ${info.builtAt ? formatBuildTime(info.builtAt) : 'ismeretlen idő'}${short ? ` · ${short}` : ''}`;
  const title = [
    info.sha ? `Commit: ${info.sha}` : '',
    info.builtAt ? `Build: ${info.builtAt}` : '',
    `A szerver elindult: ${info.startedAt}`,
    `Profil: ${info.profile}`,
  ]
    .filter(Boolean)
    .join('\n');
  return { text, title, href: info.sha && info.repo ? `https://github.com/${info.repo}/commit/${info.sha}` : null };
}

let cached: Promise<BuildInfo | null> | null = null;
const load = (): Promise<BuildInfo | null> =>
  (cached ??= fetch('/api/version')
    .then((r) => (r.ok ? (r.json() as Promise<BuildInfo>) : null))
    .catch(() => null));

/** The footer of the pages: which build runs (read once, kept for the session). Nothing is shown while it is unknown. */
export function BuildFooter() {
  const [info, setInfo] = useState<BuildInfo | null>(null);
  useEffect(() => {
    let live = true;
    void load().then((i) => live && setInfo(i));
    return () => {
      live = false;
    };
  }, []);
  if (!info) return null;
  const label = buildLabel(info);
  return (
    <footer className="build-footer" title={label.title}>
      {label.href ? (
        <a href={label.href} target="_blank" rel="noreferrer noopener">
          {label.text}
        </a>
      ) : (
        label.text
      )}
    </footer>
  );
}
