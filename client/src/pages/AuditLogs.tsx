import { useState } from "react";
import { Download, ShieldCheck, Trash2 } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function AuditLogs() {
  const { user } = useAuth();
  const [retentionDays, setRetentionDays] = useState("365");
  const [notice, setNotice] = useState<string | null>(null);
  const exportQuery = trpc.audit.exportCsv.useQuery(undefined, { enabled: user?.role === "admin" });
  const purgeMutation = trpc.audit.purge.useMutation({
    onSuccess: result => setNotice(`${result.deleted} journal${result.deleted > 1 ? "aux" : ""} supprimé${result.deleted > 1 ? "s" : ""}.`),
    onError: error => setNotice(error instanceof TRPCClientError ? error.message : "Une erreur est survenue"),
  });

  if (user?.role !== "admin") {
    return <div className="container py-10"><Card><CardContent className="p-8"><ShieldCheck className="mb-4 text-primary" /><h1 className="text-2xl font-semibold">Accès administrateur requis</h1><p className="mt-2 text-muted-foreground">Les journaux d’audit contiennent des événements opérationnels réservés aux administrateurs du marchand.</p></CardContent></Card></div>;
  }

  const downloadExport = () => {
    if (!exportQuery.data) return;
    const blob = new Blob([exportQuery.data.content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = exportQuery.data.filename;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <div className="container py-8 space-y-6">
    <div><p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Conformité</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Journaux d’audit</h1><p className="mt-2 max-w-2xl text-muted-foreground">Exportez les événements de votre espace marchand et appliquez une durée de conservation explicite.</p></div>
    <div className="grid gap-4 md:grid-cols-2">
      <Card><CardHeader><CardTitle>Export CSV</CardTitle></CardHeader><CardContent className="space-y-4"><p className="text-sm text-muted-foreground">{exportQuery.isLoading ? "Préparation de l’export…" : `${exportQuery.data?.count ?? 0} événement(s) disponible(s).`}</p><Button onClick={downloadExport} disabled={!exportQuery.data || exportQuery.isLoading}><Download className="mr-2 h-4 w-4" />Télécharger l’export</Button></CardContent></Card>
      <Card><CardHeader><CardTitle>Rétention</CardTitle></CardHeader><CardContent className="space-y-4"><p className="text-sm text-muted-foreground">Les journaux antérieurs à cette durée seront définitivement supprimés.</p><div className="flex gap-2"><Input type="number" min={30} max={3650} value={retentionDays} onChange={event => setRetentionDays(event.target.value)} aria-label="Durée de rétention en jours" /><AlertDialog><AlertDialogTrigger asChild><Button variant="destructive" disabled={purgeMutation.isPending}><Trash2 className="mr-2 h-4 w-4" />Appliquer</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Purger les journaux</AlertDialogTitle><AlertDialogDescription>Les journaux antérieurs à {retentionDays} jour(s) seront définitivement supprimés. Cette action est irréversible.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Annuler</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={purgeMutation.isPending} onClick={() => purgeMutation.mutate({ retentionDays: Number(retentionDays) })}>{purgeMutation.isPending ? "Purge en cours…" : "Purger"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div>{notice && <p className="text-sm text-muted-foreground" role="status">{notice}</p>}</CardContent></Card>
    </div>
  </div>;
}
