/**
 * Puts text on the clipboard. Where the browser won't (no Clipboard API, an http page, or a refused permission), the
 * same text downloads as a file instead, so a copy never silently does nothing (D-180).
 */
export async function copyOrDownload(text: string, fileName: string, type: string): Promise<'copied' | 'downloaded'> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('No clipboard');
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    return 'downloaded';
  }
}
