import { useEffect, useState } from 'react';
import { ChevronsUpDown, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { loadGaFacilities, type GaDirectoryFacility } from '@/lib/ga-facilities';
import schematron from '@/lib/nemsis/states/ga/GA_EMSDataSet.sch.xml?raw';
import { gaSchematronDestinationCodes } from '@/lib/nemsis/ga/destination-rule';
const acceptedCodes = gaSchematronDestinationCodes(schematron);

export function GaDestinationPicker({ value, onChange, disabled, companyId }: {
  value: string; onChange: (code: string) => void; disabled: boolean; companyId: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<GaDirectoryFacility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    setRows([]); setLoading(true); setError(false); setOpen(false); setQuery('');
    void loadGaFacilities(companyId).then(data => { if (alive) setRows(data); })
      .catch(() => { if (alive) setError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [companyId, retry]);
  const selected = rows.find(f => f.code === value);
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = rows.filter(f => tokens.every(token => `${f.name} ${f.code} ${f.address ?? ''} ${f.zip ?? ''} ${f.state_fips ?? ''}`.toLowerCase().includes(token)));
  const invalid = !loading && !error && !!value && !selected;
  return <div className="space-y-2">
    <Label htmlFor="ga-destination">Georgia destination (eDisposition.02)</Label>
    <div className="flex items-start gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button id="ga-destination" type="button" variant="outline" role="combobox" aria-expanded={open} aria-invalid={invalid}
            disabled={disabled || loading || error} className={`h-auto min-h-10 w-full justify-between whitespace-normal text-left ${invalid ? 'border-destructive focus-visible:ring-destructive' : ''}`}>
            <span>{loading ? 'Loading Georgia facilities…' : selected ? `${selected.name} · ${selected.code}` : value ? `Unlisted destination · ${value}` : 'Select destination facility'}</span>
            {loading ? <Loader2 className="ml-2 h-4 w-4 shrink-0 animate-spin" /> : <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0">
          <Command shouldFilter={false} label="Search Georgia facilities">
            <CommandInput aria-label="Search Georgia facilities" placeholder="Search name, code, address or ZIP…" value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>No matching facilities</CommandEmpty>
              {matches.slice(0, 50).map(f => <CommandItem key={f.code} value={f.code} onSelect={() => { onChange(f.code); setOpen(false); setQuery(''); }} className="flex flex-col items-start gap-1">
                <span className="whitespace-normal">{f.name} · {f.code}</span>
                <span className="text-xs text-muted-foreground whitespace-normal">{[f.address, f.zip, f.state_fips ? `State FIPS ${f.state_fips}` : null].filter(Boolean).join(' · ')}</span>
                {!acceptedCodes.has(f.code) && <span className="text-xs text-destructive">State-listed; bundled Georgia destination rule rejects this code</span>}
              </CommandItem>)}
            </CommandList>
            {matches.length > 50 && <p className="border-t px-3 py-2 text-xs text-muted-foreground">{matches.length} matches · First 50 shown</p>}
          </Command>
        </PopoverContent>
      </Popover>
      {!!value && !disabled && <Button type="button" variant="ghost" size="icon" aria-label="Clear Georgia destination" title="Clear Georgia destination" onClick={() => onChange('')}><X className="h-4 w-4" /></Button>}
    </div>
    {selected && <p className="text-xs text-muted-foreground">{[selected.address, selected.zip].filter(Boolean).join(' · ')}</p>}
    {selected && !acceptedCodes.has(selected.code) && <p className="text-xs text-destructive">eDisposition.02: This state-listed facility is missing from the bundled Georgia destination rule. Finalization remains blocked.</p>}
    {invalid && <p className="text-xs text-destructive">Select a facility from the current Georgia directory.</p>}
    {error && <div className="flex flex-wrap items-center gap-2"><p className="text-xs text-destructive">Georgia facilities could not be loaded. Your saved destination has not changed.</p><Button type="button" size="sm" variant="outline" onClick={() => setRetry(n => n + 1)}>Retry</Button></div>}
  </div>;
}