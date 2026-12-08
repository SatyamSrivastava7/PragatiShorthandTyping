import { useEffect, useState } from "react";
import { FolderPlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { highCourtApi, type HighCourtFolder } from "@/lib/highCourt";

export function HighCourtFolderSelector({
  selectedFolderId,
  onFolderSelect,
  onFolderCreated,
  label = "High Court Folder",
  required = false,
}: {
  selectedFolderId: number | null;
  onFolderSelect: (folderId: number) => void | Promise<void>;
  onFolderCreated?: (folder: HighCourtFolder) => void;
  label?: string;
  required?: boolean;
}) {
  const { toast } = useToast();
  const [folders, setFolders] = useState<HighCourtFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");

  useEffect(() => {
    highCourtApi.getFolders()
      .then(setFolders)
      .catch((error) => toast({
        variant: "destructive",
        title: "Could not load High Court folders",
        description: error instanceof Error ? error.message : "Please try again.",
      }))
      .finally(() => setLoading(false));
  }, []);

  const createFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const folder = await highCourtApi.createFolder(name);
      setFolders((current) => [...current, folder].sort((a, b) => a.name.localeCompare(b.name)));
      onFolderCreated?.(folder);
      await onFolderSelect(folder.id);
      setNewFolderName("");
      setDialogOpen(false);
      toast({ title: "Folder created", description: `“${folder.name}” is ready to use.` });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Could not create folder",
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor="high-court-test-folder" className="text-sm font-medium">
        {label}{required && <span className="ml-1 text-destructive">*</span>}
      </Label>
      <div className="flex gap-2">
        <Select
          value={selectedFolderId ? String(selectedFolderId) : undefined}
          onValueChange={(value) => void onFolderSelect(Number(value))}
          disabled={loading}
        >
          <SelectTrigger id="high-court-test-folder" aria-required={required} className="flex-1 bg-white">
            <SelectValue placeholder="Select a folder..." />
          </SelectTrigger>
          <SelectContent>
            {folders.map((folder) => (
              <SelectItem key={folder.id} value={String(folder.id)}>{folder.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="sm" disabled={loading} className="whitespace-nowrap">
              <FolderPlus className="mr-2 h-4 w-4" /> New Folder
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Create High Court Folder</DialogTitle></DialogHeader>
            <form onSubmit={createFolder} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="high-court-new-folder-name">Folder Name</Label>
                <Input
                  id="high-court-new-folder-name"
                  value={newFolderName}
                  onChange={(event) => setNewFolderName(event.target.value)}
                  placeholder="e.g. Patna High Court"
                  disabled={creating}
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={creating}>Cancel</Button>
                <Button type="submit" disabled={creating || !newFolderName.trim()} className="bg-amber-600 hover:bg-amber-700">
                  {creating ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating…</> : "Create Folder"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
      {loading && <p className="text-xs text-muted-foreground">Loading folders…</p>}
      {required && !loading && !selectedFolderId && (
        <p className="text-xs text-amber-700">Select or create a test folder before publishing papers.</p>
      )}
    </div>
  );
}
