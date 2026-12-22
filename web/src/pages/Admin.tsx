import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router';
import { BarChart3, Bell, ChevronLeft, ChevronRight, ScrollText, Server, Users } from 'lucide-react';
import { type ReactNode, Suspense } from 'react';
import { useT } from '@/i18n';
import type { Me, Permission } from '@/lib/api';
import { useMe } from '@/lib/session';
import { usePageTitle } from '@/ui/pageNavigation';
import { PageLoading } from '@/ui/Spinner';
import { NotFound } from './NotFound';

type SectionPath = '/admin/alerts' | '/admin/users' | '/admin/server' | '/admin/stats' | '/admin/logs';
export type AdminPath = '/admin/settings' | SectionPath;

const SECTIONS: { to: SectionPath; permissions: Permission[]; icon: ReactNode }[] = [
	{ to: '/admin/alerts', permissions: ['settings.manage'], icon: <Bell /> },
	{ to: '/admin/users', permissions: ['users.manage', 'sessions.manage', 'audit.view'], icon: <Users /> },
	{ to: '/admin/server', permissions: ['settings.manage'], icon: <Server /> },
	{ to: '/admin/stats', permissions: ['stats.view'], icon: <BarChart3 /> },
	{ to: '/admin/logs', permissions: ['logs.view'], icon: <ScrollText /> },
];

function allowed(me: Me) {
	return SECTIONS.filter(
		(section) => me.admin || section.permissions.some((permission) => me.permissions.includes(permission)),
	);
}

/** Where the settings button leads: all of them, or the only section this person may open. */
export function firstAdminPage(me: Me): AdminPath | null {
	const sections = allowed(me);
	return sections.length > 1 ? '/admin/settings' : (sections[0]?.to ?? null);
}

function useLabels(): Record<AdminPath, string> {
	const t = useT();
	return {
		'/admin/settings': t.nav.settings,
		'/admin/alerts': t.settings.alerts,
		'/admin/users': t.nav.users,
		'/admin/server': t.settings.serverPage,
		'/admin/stats': t.nav.stats,
		'/admin/logs': t.nav.logs,
	};
}

/** Below the settings themselves: the pages one opens now and then, each on its own. */
export function MoreSettings({ alerts }: { alerts: number }) {
	const t = useT();
	const labels = useLabels();
	return (
		<nav aria-labelledby="more-settings" className="more-settings">
			<h2 id="more-settings">{t.settings.more}</h2>
			<ul>
				{allowed(useMe()).map(({ to, icon }) => (
					<li key={to}>
						<Link to={to} viewTransition>
							{icon}
							<span>{labels[to]}</span>
							{to === '/admin/logs' && alerts > 0 ? (
								<span className="text-warning">{t.logs.alertCount(alerts)}</span>
							) : null}
							<ChevronRight />
						</Link>
					</li>
				))}
			</ul>
		</nav>
	);
}

/** Tables and charts take the page's width; what is read and set line by line keeps a column's. */
const WIDE: ReadonlySet<string> = new Set<AdminPath>(['/admin/stats', '/admin/logs', '/admin/users']);

export function AdminLayout() {
	const t = useT();
	const me = useMe();
	const path = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/, '') });
	const labels = useLabels();
	const home = firstAdminPage(me);
	const title = path in labels ? labels[path as AdminPath] : t.nav.settings;
	usePageTitle(title);
	if (!home) return <NotFound forbidden />;
	return (
		<div className="page-edges">
			<div className="settings-page" data-wide={WIDE.has(path) ? '' : undefined}>
				<header>
					{home === '/admin/settings' && path !== home ? (
						<Link to="/admin/settings" className="way-back" viewTransition>
							<ChevronLeft />
							{t.nav.settings}
						</Link>
					) : null}
					<h1 className="page-title">{title}</h1>
				</header>
				<div className="@container min-w-0">
					<Suspense fallback={<PageLoading />}>
						<Outlet />
					</Suspense>
				</div>
			</div>
		</div>
	);
}

/** `/admin` alone opens the settings, or the only section this person may see. */
export function AdminIndex() {
	const page = firstAdminPage(useMe());
	return page ? <Navigate to={page} replace /> : null;
}
