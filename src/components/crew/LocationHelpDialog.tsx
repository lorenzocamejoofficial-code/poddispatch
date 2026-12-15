import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * Guided steps for turning location back on. Once a browser has been told to
 * block location for a site it will not show its Allow prompt again, so the
 * only way forward is the device's own settings.
 */
export function LocationHelpDialog({
  open,
  onOpenChange,
  onCheckAgain,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCheckAgain: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Turn on location for this tablet</DialogTitle>
          <DialogDescription>
            Location was blocked for this site, so the Allow prompt can't appear again on its own. Follow the steps for your device, then tap Check again.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <div>
            <p className="font-semibold text-foreground">iPad or iPhone (Safari)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Tap the page menu at the left of the address bar, then Website Settings.</li>
              <li>Set Location to Allow.</li>
              <li>If it still fails: Settings → Privacy &amp; Security → Location Services → turn on, and set Safari Websites to While Using.</li>
            </ol>
          </div>
          <div>
            <p className="font-semibold text-foreground">Android tablet or Chrome</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Tap the icon at the left of the address bar.</li>
              <li>Tap Permissions, then Location, then Allow.</li>
            </ol>
          </div>
          <div>
            <p className="font-semibold text-foreground">Opened from the home screen icon</p>
            <p className="mt-1 text-muted-foreground">Open the device Settings, find this app (or the browser it was added from), and set Location to Allow.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          <Button onClick={onCheckAgain}>Check again</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
