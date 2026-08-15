import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { toast } from "sonner";

const defaults = { name: "Règle Reflow standard", lowThreshold: 34, reviewThreshold: 70, customerHistoryWeight: 35, frequencyWeight: 25, valueWeight: 15, crossAccountWeight: 15, temporalWeight: 10 };
export default function FraudRules() {
  const query = trpc.rules.fraud.useQuery();
  const save = trpc.rules.updateFraud.useMutation({ onSuccess: () => { toast.success("Règles IA enregistrées"); query.refetch(); }, onError: error => toast.error(error instanceof TRPCClientError ? error.message : "Une erreur est survenue") });
  const [form, setForm] = useState(defaults);
  useEffect(() => { if (query.data) setForm({ name: query.data.name, lowThreshold: query.data.lowThreshold, reviewThreshold: query.data.reviewThreshold, customerHistoryWeight: query.data.customerHistoryWeight, frequencyWeight: query.data.frequencyWeight, valueWeight: query.data.valueWeight, crossAccountWeight: query.data.crossAccountWeight, temporalWeight: query.data.temporalWeight }); }, [query.data]);
  const set = (key: keyof typeof form, value: string) => setForm(prev => ({ ...prev, [key]: key === "name" ? value : Number(value) }));
  const total = form.customerHistoryWeight + form.frequencyWeight + form.valueWeight + form.crossAccountWeight + form.temporalWeight;
  const invalidThresholds = form.lowThreshold >= form.reviewThreshold;
  const saveDisabled = save.isPending || total !== 100 || invalidThresholds;
  return <div className="workspace-page space-y-6"><div><p className="eyebrow">Moteur de règles</p><h1 className="font-display text-4xl font-semibold">Règles de fraude IA</h1><p className="mt-2 text-muted-foreground">Ajustez les seuils et pondérations. Chaque recommandation reste soumise à une revue humaine.</p></div><Card><CardHeader><CardTitle>Configuration active</CardTitle></CardHeader><CardContent className="grid gap-5 md:grid-cols-2">{([['name','Nom de la règle'],['lowThreshold','Seuil faible'],['reviewThreshold','Seuil de revue'],['customerHistoryWeight','Historique client (%)'],['frequencyWeight','Fréquence (%)'],['valueWeight','Valeur (%)'],['crossAccountWeight','Cross-compte (%)'],['temporalWeight','Temporalité (%)']] as const).map(([key,label]) => <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label><Input id={key} value={form[key]} onChange={event => set(key, event.target.value)} type={key === 'name' ? 'text' : 'number'} min={0} max={100} /></div>)}<div className="md:col-span-2 space-y-2 border-t pt-4"><div className="flex items-center justify-between gap-4"><p className={total === 100 ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>Pondérations : {total}% {total === 100 ? '— cohérent' : '— doit être égal à 100%'}</p><Button onClick={() => save.mutate(form)} disabled={saveDisabled}>{save.isPending ? "Enregistrement…" : "Enregistrer les règles"}</Button></div>{invalidThresholds && <p className="text-sm text-destructive">Le seuil de revue doit être strictement supérieur au seuil faible.</p>}</div></CardContent></Card></div>;
}
