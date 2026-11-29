import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loadGaFacilities, refreshGaFacilities } from '@/lib/ga-facilities';
import { toast } from 'sonner';

export function GaFacilityDirectorySettings() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void loadGaFacilities().then(rows => { if (alive) setCount(rows.length); })
      .catch(() => { if (alive) setError('Directory unavailable. Save the Georgia export target, then refresh.'); });
    return () => { alive = false; };
  }, []);
  const refresh = async (file?: File) => {
    setBusy(true); setError(null);
    try {
      if (file && file.size > 8_000_000) throw Error('Select a Georgia StateDataSet XML smaller than 8 MB.');
      const next = await refreshGaFacilities(file ? await file.text() : undefined);
      setCount(next); toast.success(`Georgia facility directory refreshed · ${next.toLocaleString()} facilities`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Georgia directory could not be refreshed.'); }
    finally { setBusy(false); if (fileInput.current) fileInput.current.value = ''; }
  };
  return <div className="space-y-2 border-t border-border pt-3">
    <h4 className="text-sm font-medium">Georgia facility directory</h4>
    <p className="text-sm text-muted-foreground">{count === null ? 'Directory not loaded' : `${count.toLocaleString()} active facilities`}</p>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={busy} onClick={() => { void refresh(); }}><RefreshCw className={`mr-2 h-4 w-4 ${busy ? 'animate-spin' : ''}`} />{busy ? 'Refreshing…' : 'Refresh bundled state file'}</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}><Upload className="mr-2 h-4 w-4" />Import GA StateDataSet XML</Button>
      <input ref={fileInput} type="file" accept=".xml,application/xml,text/xml" className="hidden" aria-label="Import Georgia state dataset" onChange={e => { const file = e.target.files?.[0]; if (file) void refresh(file); }} />
    </div>
    {error && <p className="text-xs text-destructive">{error}</p>}
  </div>;
}