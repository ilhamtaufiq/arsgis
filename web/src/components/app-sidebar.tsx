import { useQuery } from '@tanstack/react-query'
import { Droplets, FileText, Gauge, Scale, Map as MapIcon, LayoutDashboard, LogIn, Network, ShieldCheck, Upload, Users, Wrench, type LucideIcon } from 'lucide-react'
import { fetchMe, ROLE_LABEL } from '../api'
import { itemAktif, menuUntukUser, type IdMenu } from '../shell/menu'
import { Tautan, usePathname } from '../shell/navigasi'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'

const IKON: Record<IdMenu, LucideIcon> = {
  peta: MapIcon,
  dashboard: LayoutDashboard,
  kpspam: Droplets,
  neraca: Scale,
  interop: Network,
  keluaran: FileText,
  simulasi: Gauge,
  pelanggan: Users,
  om: Wrench,
  impor: Upload,
  admin: ShieldCheck,
}

/** Sidebar navigasi arsgis, dipakai di semua halaman yang memakai shell. Item mengikuti peran pengguna. */
export function AppSidebar() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const path = usePathname()
  const aktif = itemAktif(path)
  const menu = menuUntukUser(me.data ?? null)
  const { setOpenMobile, isMobile } = useSidebar()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <img src="/favicon.svg" alt="" aria-hidden="true" className="size-9 shrink-0 rounded-[8px]" />
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <p className="text-base leading-tight font-semibold tracking-tight">arsgis</p>
            <p className="text-xs leading-snug text-muted-foreground">arumanis Geographic Information System</p>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Menu</SidebarGroupLabel>
          <SidebarGroupContent>
            {me.isPending ? null : menu.length === 0 ? (
              <Tautan href="/masuk" className="flex min-h-11 items-center gap-2 rounded-[6px] px-2 py-1.5 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                <LogIn className="size-4" aria-hidden="true" />
                <span>Masuk untuk membuka menu</span>
              </Tautan>
            ) : (
              <SidebarMenu>
                {menu.map((item) => {
                  const Ikon = IKON[item.id]
                  return (
                    <SidebarMenuItem key={item.id}>
                      <SidebarMenuButton
                        className="min-h-11 rounded-[6px] data-[active=true]:bg-sidebar-primary data-[active=true]:font-semibold data-[active=true]:text-sidebar-primary-foreground data-[active=true]:hover:bg-sidebar-primary data-[active=true]:hover:text-sidebar-primary-foreground"
                        asChild
                        isActive={aktif === item.id}
                        tooltip={item.keterangan ? `${item.judul} — ${item.keterangan}` : item.judul}
                        onClick={() => { if (isMobile) setOpenMobile(false) }}
                      >
                        <Tautan href={item.href} title={item.keterangan} aria-current={aktif === item.id ? 'page' : undefined}>
                          <Ikon aria-hidden="true" />
                          <span>{item.judul}</span>
                        </Tautan>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      {me.data && (
        <SidebarFooter className="border-t border-sidebar-border">
          <div className="flex items-center gap-2.5 px-2 py-1">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-sidebar-accent text-sm font-semibold text-sidebar-accent-foreground"
            >
              {me.data.username.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <p className="truncate text-sm font-medium">{me.data.username}</p>
              <p className="truncate text-xs text-muted-foreground">{ROLE_LABEL[me.data.role]}</p>
            </div>
          </div>
        </SidebarFooter>
      )}
      <SidebarRail />
    </Sidebar>
  )
}
