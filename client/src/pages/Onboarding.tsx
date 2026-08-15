import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { TRPCClientError } from "@trpc/client";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { ArrowRight, Check, Circle, Layers3, Sparkles, Store } from "lucide-react";

const steps = ["Votre activité", "Vos priorités", "Votre espace"];

export default function Onboarding() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const complete = trpc.onboarding.complete.useMutation();
  const [step, setStep] = useState(0);
  const [storeName, setStoreName] = useState("");
  const [industry, setIndustry] = useState("Mode & accessoires");
  const [priority, setPriority] = useState("Récupérer plus de valeur");
  const next = () => { if (step < 2) { setStep(step + 1); return; } if (user) { complete.mutate({ storeName: storeName || "Votre boutique", industry }, { onSuccess: () => { toast.success("Votre espace marchand est prêt."); setLocation("/app"); }, onError: error => toast.error(error instanceof TRPCClientError ? error.message : "Une erreur est survenue") }); } else { setLocation("/"); } };
  return <div className="onboarding-page"><aside className="onboarding-aside"><Link href="/" className="brand brand-light"><span className="brand-mark"><Layers3 size={18} /></span><span>reflow</span></Link><div className="onboarding-quote"><p>« Les retours ne sont pas une fuite. Ils sont un nouveau flux de valeur. »</p><span>— Reflow, pour les équipes qui avancent</span></div><div className="onboarding-aside-footer"><Sparkles size={15} /> Configuration en moins de 3 minutes</div></aside><main className="onboarding-main"><div className="onboarding-progress">{steps.map((label, index) => <div className={`progress-step ${index <= step ? "active" : ""}`} key={label}><span>{index < step ? <Check size={12} /> : index + 1}</span>{label}</div>)}</div><div className="onboarding-form">{step === 0 && <><p className="eyebrow text-primary">Bienvenue dans Reflow</p><h1 className="onboarding-title">Commençons par votre activité.</h1><p className="page-subtitle">Ces informations nous permettent de calibrer les recommandations de triage et de récupération.</p><label className="form-label">Nom de votre boutique<Input value={storeName} onChange={e => setStoreName(e.target.value)} placeholder="Ex. Atelier North" className="mt-2" /></label><label className="form-label mt-5">Secteur<select value={industry} onChange={e => setIndustry(e.target.value)} className="onboarding-select mt-2"><option>Mode & accessoires</option><option>Maison & décoration</option><option>Beauté & bien-être</option><option>Électronique</option><option>Autre</option></select></label></>}{step === 1 && <><p className="eyebrow text-primary">Une dernière question</p><h1 className="onboarding-title">Quel est votre enjeu principal ?</h1><p className="page-subtitle">Reflow adaptera les signaux et les priorités de votre dashboard.</p><div className="priority-grid" role="radiogroup" aria-label="Quel est votre enjeu principal ?">{["Récupérer plus de valeur", "Réduire la fraude", "Améliorer l’expérience client", "Comprendre mes retours"].map(item => <button key={item} type="button" role="radio" aria-checked={priority === item} onClick={() => setPriority(item)} className={`priority-option ${priority === item ? "selected" : ""}`}><span className="priority-radio" aria-hidden="true">{priority === item && <span />}</span><span>{item}</span><ArrowRight size={15} /></button>)}</div></>}{step === 2 && <><p className="eyebrow text-primary">Votre espace est prêt</p><h1 className="onboarding-title">Bienvenue, {storeName || "marchand"}.</h1><p className="page-subtitle">Nous avons configuré votre espace avec la priorité « {priority} » et les règles de revue humaine recommandées.</p><div className="setup-summary"><div><Store size={18} /><span>Boutique</span><strong>{storeName || "Votre boutique"}</strong></div><div><Sparkles size={18} /><span>Priorité</span><strong>{priority}</strong></div><div><Circle size={18} /><span>Rôle initial</span><strong>Admin</strong></div></div></>}<Button className="primary-button w-full mt-8" onClick={next}>{step === 2 ? "Accéder à mon espace" : "Continuer"}<ArrowRight size={16} /></Button><p className="onboarding-note">Vous pourrez modifier ces paramètres à tout moment dans les réglages.</p></div></main></div>;
}
