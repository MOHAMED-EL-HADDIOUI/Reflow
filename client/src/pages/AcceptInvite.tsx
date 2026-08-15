import { useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { Layers3, UserPlus } from "lucide-react";
import { toast } from "sonner";

export default function AcceptInvite() {
  const [match, params] = useRoute("/invite/:token");
  const [, setLocation] = useLocation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const acceptInvite = trpc.team.acceptInvite.useMutation({
    onSuccess: result => {
      toast.success(`Bienvenue dans l’équipe ${result.merchantName}.`);
      setLocation("/app");
    },
    onError: error => setErrorMessage(error instanceof TRPCClientError ? error.message : "Une erreur est survenue"),
  });
  if (!match || !params?.token) {
    return <div className="invite-page"><Card className="invite-card"><CardContent className="p-8 text-center"><span className="brand"><span className="brand-mark"><Layers3 size={18} /></span><span>reflow</span></span><h1 className="mt-6 text-2xl font-semibold">Invitation invalide</h1><p className="mt-2 text-muted-foreground">Le lien d’invitation n’est pas valide.</p><Link href="/" className="mt-6 inline-block text-sm font-semibold text-primary hover:underline">Retour à l’accueil</Link></CardContent></Card></div>;
  }
  return <div className="invite-page"><Card className="invite-card"><CardContent className="p-8"><div className="flex justify-center"><span className="brand"><span className="brand-mark"><Layers3 size={18} /></span><span>reflow</span></span></div><h1 className="mt-6 text-center text-2xl font-semibold">Invitation à rejoindre une équipe</h1><p className="mt-2 text-center text-muted-foreground">Vous avez été invité à rejoindre un espace marchand sur Reflow. Acceptez pour y accéder avec votre compte.</p>{errorMessage && <p className="mt-4 rounded-lg bg-destructive/10 px-4 py-3 text-center text-sm text-destructive" role="alert">{errorMessage}</p>}<Button className="primary-button mt-6 w-full" disabled={acceptInvite.isPending} onClick={() => acceptInvite.mutate({ token: params.token })}><UserPlus size={16} /> {acceptInvite.isPending ? "Connexion à l’équipe…" : "Rejoindre l’équipe"}</Button><p className="mt-4 text-center"><Link href="/" className="text-sm font-semibold text-primary hover:underline">Retour à l’accueil</Link></p></CardContent></Card></div>;
}
