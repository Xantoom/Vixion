import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router';
import { BarChart3, ScrollText, Settings, Users } from 'lucide-react';
import { type ReactNode, Suspense } from 'react';
import { useT } from '@/i18n';
import type { Me, Permission } from '@/lib/api';
import { useMe } from '@/lib/session';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { NotFound } from './NotFound';

export type AdminPath = '/admin/stats' | '/admin/logs' | '/admin/users' | '/admin/settings';

const PAGES: { to: AdminPath; permission: Permission; icon: ReactNode }[] = [
	{ to: '/admin/stats', permission: 'stats.view', icon: <BarChart3 size={18} /> },
	{ to: '/admin/logs', permission: 'logs.view', icon: <ScrollText size={18} /> },
	{ to: '/admin/users', permission: 'users.manage', icon: <Users size={18} /> },
	{ to: '/admin/settings', permission: 'settings.manage', icon: <Settings size={18} /> },
];

function allowed(me: Me) {
	return PAGES.filter(
		(page) =>
			me.admin ||
			me.permissions.includes(page.permission) ||
			(page.to === '/admin/users' &&
				(me.permissions.includes('sessions.manage') || me.permissions.includes('audit.view'))),
	);
}

/** Where the administration button leads: the first section this person may open. */
export function firstAdminPage(me: Me): AdminPath | null {
	return allowed(me)[0]?.to ?? null;
}

export function adminLabels(nav: ReturnType<typeof useT>['nav']): Record<AdminPath, string> {
	return {
		'/admin/stats': nav.stats,
		'/admin/logs': nav.logs,
		'/admin/users': nav.users,
		'/admin/settings': nav.settings,
	};
}

/** Administration pages share a sidebar that turns into a row on narrow screens. */
export function AdminLayout() {
	const t = useT();
	const me = useMe();
	const path = useRouterState({ select: (state) => state.location.pathname });
	const pages = allowed(me);

	const labels = adminLabels(t.nav);
	const current = pages.find((page) => path.startsWith(page.to));
	usePageTitle(current ? labels[current.to] : t.nav.admin);
	if (pages.length === 0) return <NotFound forbidden />;
	return (
		<div
			data-admin
			className="mx-auto grid max-w-[120rem] grid-cols-[minmax(0,1fr)] gap-x-10 px-2 min-[22rem]:px-4 pt-3 pb-16 sm:px-6 sm:pt-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:pt-10"
		>
			<nav
				aria-label={t.nav.admin}
				className="mb-4 sm:mb-6 lg:[@media(height>=24rem)]:sticky lg:top-24 lg:self-start"
			>
				<p className="mb-3 px-3 text-md font-bold max-lg:hidden">{t.nav.admin}</p>
				<ul className="flex gap-1 lg:flex-col">
					{pages.map((page) => (
						<li key={page.to} className="min-w-0 max-sm:flex-1">
							<Link
								to={page.to}
								aria-current={path.startsWith(page.to) ? 'page' : undefined}
								aria-label={labels[page.to]}
								data-tip={labels[page.to]}
								className="x-navlink max-sm:flex-col max-sm:gap-1 max-sm:px-0 max-sm:py-2 max-sm:text-xs max-sm:text-center"
							>
								{page.icon}
								<span className="max-w-full [overflow-wrap:anywhere]">{labels[page.to]}</span>
							</Link>
						</li>
					))}
				</ul>
			</nav>
			<div className="@container min-w-0">
				{current ? <h1 className="mb-6 page-title">{labels[current.to]}</h1> : null}
				<Suspense fallback={<PageLoading />}>
					<Outlet />
				</Suspense>
			</div>
		</div>
	);
}

/** `/admin` alone opens the first section this person may see. */
export function AdminIndex() {
	const page = firstAdminPage(useMe());
	return page ? <Navigate to={page} replace /> : null;
}
