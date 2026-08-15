import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { startLogin } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { BarChart3, Bell, ChevronDown, CircleHelp, FileText, Layers3, LayoutDashboard, LogIn, Settings2, ShieldCheck, Sparkles } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "./ui/button";
import { useIsMobile } from "@/hooks/useMobile";
import { CSSProperties } from "react";
import { toast } from "sonner";

const menuItems = [
  { icon: LayoutDashboard, label: "Vue d’ensemble", path: "/app" },
  { icon: FileText, label: "Retours", path: "/app/returns" },
  { icon: ShieldCheck, label: "Fraude & risque", path: "/app/rules" },
  { icon: BarChart3, label: "Métriques pilote", path: "/app/report" },
  { icon: ShieldCheck, label: "Audit & conformité", path: "/app/audit" },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <SidebarProvider style={{ "--sidebar-width": "238px" } as CSSProperties}><DashboardLayoutContent>{children}</DashboardLayoutContent></SidebarProvider>;
}

function DashboardLayoutContent({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [location, setLocation] = useLocation();
  const { state } = useSidebar();
  const isMobile = useIsMobile();
  return <><Sidebar collapsible="icon" className="reflow-sidebar"><SidebarHeader className="reflow-sidebar-header"><div className="sidebar-brand"><span className="brand-mark"><Layers3 size={16} /></span><span className="sidebar-brand-text">reflow</span></div></SidebarHeader><SidebarContent><div className="sidebar-section-label">ESPACE MARCHAND</div><SidebarMenu>{menuItems.map(item => <SidebarMenuItem key={item.label}><SidebarMenuButton isActive={location === item.path} onClick={() => setLocation(item.path)} tooltip={item.label} className="reflow-nav-item"><item.icon size={16} /><span>{item.label}</span>{item.label === "Retours" && <span className="nav-count">12</span>}</SidebarMenuButton></SidebarMenuItem>)}</SidebarMenu><div className="sidebar-section-label sidebar-second">CONFIGURATION</div><SidebarMenu><SidebarMenuItem><SidebarMenuButton tooltip="Règles IA" onClick={() => setLocation("/app/rules")} className="reflow-nav-item"><Sparkles size={16} /><span>Règles IA</span></SidebarMenuButton></SidebarMenuItem><SidebarMenuItem><SidebarMenuButton tooltip="Réglages" onClick={() => setLocation("/app/integrations")} className="reflow-nav-item"><Settings2 size={16} /><span>Réglages</span></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarContent><SidebarFooter><div className="sidebar-footer-links"><button onClick={() => toast.info("Les notifications seront disponibles après activation du monitoring marchand.")}><Bell size={15} /> Notifications <span className="notification-dot" /></button><button onClick={() => toast.info("Le centre d’aide arrive dans la prochaine version.")}><CircleHelp size={15} /> Centre d’aide</button></div><div className="sidebar-user">{user ? <><Avatar className="h-8 w-8"><AvatarFallback className="sidebar-avatar">{user.name?.slice(0, 2).toUpperCase() ?? "AN"}</AvatarFallback></Avatar><div className="sidebar-user-copy"><strong>{user.name ?? "Atelier North"}</strong><span>Administrateur</span></div><ChevronDown size={14} className="ml-auto text-muted-foreground" /></> : <><Avatar className="h-8 w-8"><AvatarFallback className="sidebar-avatar">AN</AvatarFallback></Avatar><div className="sidebar-user-copy"><strong>Atelier North</strong><span>Mode démo</span></div><button className="login-mini" onClick={() => startLogin()} aria-label="Se connecter"><LogIn size={14} /></button></>}</div></SidebarFooter></Sidebar><SidebarInset><div className="workspace-mobile-bar">{isMobile && <SidebarTrigger size="icon" />}{state === "collapsed" && !isMobile ? <span className="brand"><span className="brand-mark"><Layers3 size={14} /></span></span> : null}</div><main>{children}</main></SidebarInset></>;
}
