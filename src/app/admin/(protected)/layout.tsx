import Link from "next/link";
import { LogoutButton } from "@/components/admin/actions";
import { requireAdminPage } from "@/server/admin/auth";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdminPage();
  return (
    <div className="min-h-dvh bg-paper">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
            <span className="font-serif text-lg">Admin</span>
            <Link href="/admin/orders" className="hover:text-accent">
              Orders
            </Link>
            <Link href="/admin/artworks" className="hover:text-accent">
              Artworks
            </Link>
            <Link href="/admin/promo-codes" className="hover:text-accent">
              Promo codes
            </Link>
            <Link href="/admin/affiliates" className="hover:text-accent">
              Affiliates
            </Link>
            <Link href="/admin/gift-cards" className="hover:text-accent">
              Gift cards
            </Link>
          </nav>
          <div className="flex items-center gap-4">
            <span className="hidden text-xs text-muted sm:inline">{admin.email}</span>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
