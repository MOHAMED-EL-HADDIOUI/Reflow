import { useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, CheckCircle2, PlugZap, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { toast } from "sonner";

export default function Integrations() {
  const [platform, setPlatform] = useState<"shopify" | "woocommerce" | "csv">("shopify");
  const [shopDomain, setShopDomain] = useState("");
  const [configured, setConfigured] = useState(false);
  const status = trpc.integration.status.useQuery();
  const configure = trpc.integration.configure.useMutation({
    onSuccess: () => { setConfigured(true); void status.refetch(); toast.success("Configuration enregistrée. Aucun secret n’est exposé côté client."); },
    onError: error => toast.error(error instanceof TRPCClientError ? error.message : "Une erreur est survenue"),
  });
  const connection = status.data;

  return <div className="workspace-page"><header className="workspace-header"><div><Link href="/app" className="back-link"><ArrowLeft size={15} /> Retour au dashboard</Link><p className="eyebrow text-primary mt-5">Configuration · intégrations</p><h1 className="page-title">Connecter votre commerce</h1><p className="page-subtitle">Préparez la réception des retours et le calcul automatique des recommandations Reflow.</p></div></header><div className="grid gap-5 lg:grid-cols-[1fr_0.8fr]"><Card><CardHeader><CardTitle><PlugZap size={18} className="inline mr-2 text-primary" />Source de retours</CardTitle></CardHeader><CardContent className="space-y-5"><label className="field-label">Plateforme<select className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2" value={platform} onChange={event => setPlatform(event.target.value as typeof platform)}><option value="shopify">Shopify</option><option value="woocommerce">WooCommerce</option><option value="csv">CSV / ERP interne</option></select></label><label className="field-label">Domaine ou identifiant de boutique<Input className="mt-2" value={shopDomain} onChange={event => setShopDomain(event.target.value)} placeholder="ma-boutique.myshopify.com" /></label><Button className="primary-button" disabled={configure.isPending || shopDomain.length < 3} onClick={() => configure.mutate({ platform, shopDomain })}>{configure.isPending ? "Configuration…" : "Enregistrer la connexion"}</Button>{configured && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"><div className="flex items-center gap-2 font-semibold"><CheckCircle2 size={17} /> Configuration enregistrée</div><p className="mt-2 text-sm">Un secret webhook a été généré côté serveur — il n’est jamais exposé ici. Configurez-le dans votre connecteur, puis envoyez un premier événement signé : l’état passera en « Connexion active » après cette première réception vérifiée.</p></div>}</CardContent></Card><Card><CardHeader><CardTitle>État de synchronisation</CardTitle></CardHeader><CardContent>{status.isLoading ? <p className="text-sm text-muted-foreground">Vérification de la connexion…</p> : <div className="space-y-4"><div className="flex items-center gap-3"><span className={`status-dot ${connection?.connectionStatus === "connected" ? "status-dot-success" : "status-dot-warning"}`} /><div><p className="font-semibold">{connection?.connectionStatus === "connected" ? "Connexion active" : "Connexion à configurer"}</p><p className="text-sm text-muted-foreground">{connection?.shopDomain ?? "Aucune boutique enregistrée"}</p></div></div><div className="rounded-xl bg-muted/50 p-3 text-sm"><p className="font-medium">Canal : {connection?.ecommercePlatform ?? "—"}</p><p className="mt-1 text-muted-foreground">Les événements signés sont dédupliqués avant analyse et persistés dans l’espace marchand.</p><p className="mt-1 text-muted-foreground">Dernière réception vérifiée : {connection?.lastIngestedAt ? new Date(connection.lastIngestedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "aucune à ce jour"}</p></div><Button variant="outline" onClick={() => void status.refetch()}><RefreshCw size={15} className="mr-2" /> Actualiser l’état</Button></div>}</CardContent></Card></div></div>;
}
