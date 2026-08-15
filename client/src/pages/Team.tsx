import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { Users, ShieldCheck, Mail } from "lucide-react";
import { toast } from "sonner";

export default function Team() {
  const members = trpc.team.members.useQuery();
  const invitations = trpc.team.invitations.useQuery();
  const updateRole = trpc.team.updateRole.useMutation({ onSuccess: () => { toast.success("Rôle mis à jour"); members.refetch(); }, onError: error => toast.error(error instanceof TRPCClientError ? error.message : "Une erreur est survenue") });
  const invite = trpc.team.invite.useMutation({ onSuccess: result => { toast.success(`Invitation créée pour ${result.email}`); setEmail(""); invitations.refetch(); }, onError: error => toast.error(error instanceof TRPCClientError ? error.message : "Une erreur est survenue") });
  const [drafts, setDrafts] = useState<Record<number, "admin" | "analyst">>({});
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "analyst">("analyst");
  return <div className="workspace-page space-y-6"><div className="flex items-start justify-between gap-4"><div><p className="eyebrow">Espace de travail</p><h1 className="font-display text-4xl font-semibold">Équipe & permissions</h1><p className="mt-2 text-muted-foreground">Gérez les accès à l’espace marchand et gardez une séparation claire entre décision et analyse.</p></div><Badge variant="outline" className="gap-2"><ShieldCheck className="h-4 w-4" /> Contrôle par rôle</Badge></div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Mail className="h-5 w-5 text-primary" /> Inviter un membre</CardTitle></CardHeader><CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="flex-1 space-y-2"><Label htmlFor="invite-email">Email professionnel</Label><Input id="invite-email" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="analyste@votre-marque.com" /></div><Select value={inviteRole} onValueChange={value => setInviteRole(value as "admin" | "analyst")}><SelectTrigger className="w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="analyst">Analyste</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent></Select><Button disabled={!email || invite.isPending} onClick={() => invite.mutate({ email, role: inviteRole })}>Envoyer l’invitation</Button></CardContent></Card>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-primary" /> Membres de l’espace</CardTitle></CardHeader><CardContent>{members.isLoading ? <p className="text-muted-foreground">Chargement…</p> : members.data?.length ? <div className="divide-y divide-border/60">{members.data.map(member => { const role = drafts[member.id] ?? member.role; return <div key={member.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-medium">{member.name || "Membre Reflow"}</p><p className="text-sm text-muted-foreground">{member.email || "Email non renseigné"}</p></div><div className="flex items-center gap-2"><Select value={role === "admin" || role === "analyst" ? role : "analyst"} onValueChange={value => setDrafts(prev => ({ ...prev, [member.id]: value as "admin" | "analyst" }))}><SelectTrigger className="w-32"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="admin">Admin</SelectItem><SelectItem value="analyst">Analyste</SelectItem></SelectContent></Select><Button size="sm" onClick={() => updateRole.mutate({ memberId: member.id, role: role as "admin" | "analyst" })} disabled={updateRole.isPending}>Enregistrer</Button></div></div>})}</div> : <div className="py-10 text-center text-muted-foreground">Aucun membre rattaché à cet espace marchand.</div>}</CardContent></Card>
    {invitations.data?.length ? <Card><CardHeader><CardTitle>Invitations en attente</CardTitle></CardHeader><CardContent className="space-y-2">{invitations.data.map(item => <div key={item.id} className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-sm"><span>{item.email}</span><Badge variant="secondary">{item.role}</Badge></div>)}</CardContent></Card> : null}
  </div>;
}
