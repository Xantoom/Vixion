import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import { Popover as BasePopover } from '@base-ui/react/popover';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Toast } from '@base-ui/react/toast';
import { cva } from 'class-variance-authority';
import { Check, Languages, Loader2, X } from 'lucide-react';
import {
	type ButtonHTMLAttributes,
	createContext,
	type FormEventHandler,
	type KeyboardEventHandler,
	type ReactElement,
	type ReactNode,
	type Ref,
	useCallback,
	useContext,
	useId,
	useRef,
	useState,
} from 'react';
import { type BrandName, brand } from 'xantoom-design/brand';
import { type FlagCode, flag } from 'xantoom-design/flags';
import { cn } from '@/lib/utils';

export type { FlagCode };

export function Flag({ code, className }: { code: FlagCode; className?: string }) {
	const svg = flag(code, className ? { className } : undefined);
	return (
		<span
			className="inline-flex shrink-0 items-center"
			// oxlint-disable-next-line react/no-danger -- trusted SVG bundled from xantoom-design/flags
			dangerouslySetInnerHTML={{ __html: svg }}
		/>
	);
}

const CloseContext = createContext<(() => void) | undefined>(undefined);

export function useClose(): () => void {
	const close = useContext(CloseContext);
	return close ?? (() => {});
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export const buttonVariants = cva(
	'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
	{
		variants: {
			variant: {
				primary: 'bg-primary text-primary-foreground shadow-xs hover:opacity-90',
				secondary: 'border border-border bg-secondary text-secondary-foreground hover:bg-accent/15',
				ghost: 'text-muted-foreground hover:bg-accent/15 hover:text-foreground aria-pressed:bg-accent/15 aria-pressed:text-accent-text',
				danger: 'bg-destructive text-destructive-foreground hover:opacity-90',
			},
			size: {
				sm: 'h-8 px-2.5 text-xs [&_svg]:size-3.5',
				md: 'h-9 px-3.5 text-sm [&_svg]:size-4',
				lg: 'h-10 px-5 text-sm [&_svg]:size-4',
			},
		},
		defaultVariants: { variant: 'secondary', size: 'md' },
	},
);

export function buttonProps({
	variant = 'secondary',
	size = 'md',
	className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}): { className: string } {
	return { className: cn(buttonVariants({ variant, size }), className) };
}

export function Button({
	variant = 'secondary',
	size = 'md',
	busy = false,
	disabled,
	className,
	children,
	type = 'button',
	onClick,
	ref,
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
	variant?: ButtonVariant;
	size?: ButtonSize;
	busy?: boolean;
	ref?: Ref<HTMLButtonElement>;
}) {
	return (
		<button
			ref={ref}
			type={type}
			disabled={disabled}
			aria-disabled={busy || undefined}
			onClick={busy ? undefined : onClick}
			className={cn(buttonVariants({ variant, size }), 'relative', className)}
			{...props}
		>
			{busy ? (
				<>
					<span className="invisible inline-flex items-center gap-2">{children}</span>
					<Loader2 className="absolute size-4 animate-spin" aria-hidden="true" />
				</>
			) : (
				children
			)}
		</button>
	);
}

export function IconButton({
	label,
	tooltip,
	variant = 'ghost',
	size = 'md',
	busy = false,
	disabled,
	className,
	children,
	type = 'button',
	ref,
	...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
	label: string;
	tooltip?: string | false;
	variant?: ButtonVariant;
	size?: ButtonSize;
	busy?: boolean;
	ref?: Ref<HTMLButtonElement>;
}) {
	const tip = tooltip === false ? undefined : (tooltip ?? label);
	const box = size === 'sm' ? 'size-8' : size === 'lg' ? 'size-10' : 'size-9';
	return (
		<button
			ref={ref}
			type={type}
			disabled={disabled}
			aria-disabled={busy || undefined}
			aria-label={label}
			title={tip}
			className={cn(buttonVariants({ variant, size }), box, 'p-0', className)}
			{...props}
		>
			{busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : children}
		</button>
	);
}

export interface DialogProps {
	open: boolean;
	onClose: () => void;
	title?: ReactNode;
	description?: ReactNode;
	icon?: ReactNode;
	actions?: ReactNode;
	closeLabel?: string;
	variant?: 'default' | 'alert' | 'sheet';
	size?: 'sm' | 'md' | 'lg';
	tone?: string;
	closedby?: string;
	'aria-busy'?: boolean;
	className?: string;
	children?: ReactNode;
	onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
	onSubmitCapture?: FormEventHandler<HTMLDivElement>;
}

export function Dialog({
	open,
	onClose,
	title,
	description,
	icon,
	actions,
	closeLabel,
	variant = 'default',
	size = 'md',
	closedby,
	'aria-busy': ariaBusy,
	className,
	children,
	onKeyDown,
	onSubmitCapture,
}: DialogProps) {
	return (
		<BaseDialog.Root
			open={open}
			onOpenChange={(next) => {
				if (!next && closedby !== 'none') onClose();
			}}
		>
			<BaseDialog.Portal>
				<BaseDialog.Backdrop className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
				<BaseDialog.Popup
					aria-busy={ariaBusy}
					onKeyDown={onKeyDown}
					onSubmitCapture={onSubmitCapture}
					className={cn(
						'fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-xl border border-border bg-card p-6 text-card-foreground shadow-lg outline-none transition-transform duration-150 data-[ending-style]:scale-95 data-[starting-style]:scale-95',
						(variant === 'alert' || size === 'sm') && 'w-[min(26rem,calc(100vw-2rem))]',
						size === 'lg' && 'w-[min(42rem,calc(100vw-2rem))]',
						className,
					)}
				>
					<CloseContext value={onClose}>
						{title || closeLabel ? (
							<div className="flex items-start justify-between gap-3">
								<div className="flex items-center gap-2.5">
									{icon ? <span className="shrink-0 text-accent-text">{icon}</span> : null}
									{title ? (
										<BaseDialog.Title className="text-base font-semibold tracking-tight text-foreground">
											{title}
										</BaseDialog.Title>
									) : null}
								</div>
								{closeLabel ? (
									<BaseDialog.Close
										aria-label={closeLabel}
										className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/15 hover:text-foreground"
									>
										<X className="size-4" aria-hidden="true" />
									</BaseDialog.Close>
								) : null}
							</div>
						) : null}
						{description ? (
							<BaseDialog.Description className="text-sm leading-relaxed text-muted-foreground">
								{description}
							</BaseDialog.Description>
						) : null}
						{children}
						{actions ? <div className="mt-2 flex flex-wrap justify-end gap-2">{actions}</div> : null}
					</CloseContext>
				</BaseDialog.Popup>
			</BaseDialog.Portal>
		</BaseDialog.Root>
	);
}

export interface ConfirmOptions {
	title: string;
	description?: ReactNode;
	icon?: ReactNode;
	confirm: string;
	cancel: string;
	tone?: 'default' | 'danger';
}

export function useConfirm(): [ReactNode, (options: ConfirmOptions) => Promise<boolean>] {
	const [options, setOptions] = useState<ConfirmOptions | null>(null);
	const resolver = useRef<((value: boolean) => void) | null>(null);

	const ask = useCallback(async (next: ConfirmOptions) => {
		setOptions(next);
		return new Promise<boolean>((resolve) => {
			resolver.current = resolve;
		});
	}, []);

	const finish = useCallback((value: boolean) => {
		resolver.current?.(value);
		resolver.current = null;
		setOptions(null);
	}, []);

	const dialog = (
		<AlertDialog.Root
			open={options !== null}
			onOpenChange={(open) => {
				if (!open) finish(false);
			}}
		>
			<AlertDialog.Portal>
				<AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
				<AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 text-card-foreground shadow-lg">
					<AlertDialog.Title className="text-base font-semibold tracking-tight text-foreground">
						{options?.title}
					</AlertDialog.Title>
					{options?.description ? (
						<AlertDialog.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">
							{options.description}
						</AlertDialog.Description>
					) : null}
					<div className="mt-6 flex justify-end gap-2">
						<AlertDialog.Close
							onClick={() => {
								finish(false);
							}}
							className={buttonVariants({ variant: 'secondary' })}
						>
							{options?.cancel}
						</AlertDialog.Close>
						<button
							type="button"
							onClick={() => {
								finish(true);
							}}
							className={buttonVariants({ variant: options?.tone === 'danger' ? 'danger' : 'primary' })}
						>
							{options?.confirm}
						</button>
					</div>
				</AlertDialog.Popup>
			</AlertDialog.Portal>
		</AlertDialog.Root>
	);

	return [dialog, ask];
}

export type MenuTriggerProps = Record<string, unknown>;

export function Menu({
	label,
	trigger,
	children,
	className,
	align = 'start',
	side = 'bottom',
}: {
	label?: string;
	rows?: number;
	align?: 'start' | 'center' | 'end';
	side?: 'top' | 'bottom' | 'left' | 'right';
	className?: string;
	trigger: (props: MenuTriggerProps) => ReactElement;
	children: ReactNode;
}) {
	return (
		<BaseMenu.Root>
			<BaseMenu.Trigger render={(props) => trigger({ ...props })} />
			<BaseMenu.Portal>
				<BaseMenu.Positioner side={side} align={align} sideOffset={6} className="z-50 outline-none">
					<BaseMenu.Popup
						aria-label={label}
						className={cn(
							'max-h-80 min-w-44 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none transition-transform duration-100 data-[ending-style]:scale-95 data-[starting-style]:scale-[0.98]',
							className,
						)}
					>
						{children}
					</BaseMenu.Popup>
				</BaseMenu.Positioner>
			</BaseMenu.Portal>
		</BaseMenu.Root>
	);
}

export function MenuItem({
	icon,
	description,
	detail,
	checked,
	disabled,
	tone,
	onSelect,
	href,
	items,
	children,
	className,
}: {
	icon?: ReactNode;
	description?: string;
	detail?: string;
	checked?: boolean;
	disabled?: boolean;
	tone?: 'default' | 'danger';
	onSelect?: () => void;
	href?: string;
	items?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	const inner = (
		<>
			{checked !== undefined ? (
				<span
					className="inline-flex size-4 shrink-0 items-center justify-center text-accent-text"
					aria-hidden="true"
				>
					{checked ? <Check className="size-3.5" /> : null}
				</span>
			) : null}
			{icon ? <span className="inline-flex shrink-0 items-center text-muted-foreground">{icon}</span> : null}
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="truncate">{children}</span>
				{description ? <span className="truncate text-xs text-muted-foreground">{description}</span> : null}
			</span>
			{detail ? <span className="ml-2 shrink-0 text-xs text-muted-foreground">{detail}</span> : null}
		</>
	);
	const cls = cn(
		'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent/15',
		tone === 'danger' ? 'text-destructive' : 'text-foreground',
		className,
	);
	if (items) {
		return (
			<BaseMenu.SubmenuRoot>
				<BaseMenu.SubmenuTrigger className={cls}>{inner}</BaseMenu.SubmenuTrigger>
				<BaseMenu.Portal>
					<BaseMenu.Positioner sideOffset={4} className="z-50 outline-none">
						<BaseMenu.Popup className="max-h-80 min-w-44 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none">
							{items}
						</BaseMenu.Popup>
					</BaseMenu.Positioner>
				</BaseMenu.Portal>
			</BaseMenu.SubmenuRoot>
		);
	}
	if (href) {
		return (
			<BaseMenu.Item disabled={disabled} className={cls} render={<a href={href} />}>
				{inner}
			</BaseMenu.Item>
		);
	}
	return (
		<BaseMenu.Item disabled={disabled} onClick={onSelect} className={cls}>
			{inner}
		</BaseMenu.Item>
	);
}

export function MenuSeparator({ className }: { className?: string }) {
	return <BaseMenu.Separator className={cn('my-1 h-px bg-border', className)} />;
}

export function Popover({
	label,
	trigger,
	children,
	className,
	align = 'center',
	side = 'bottom',
	open: controlledOpen,
	onOpenChange,
}: {
	label?: string;
	trigger: (props: MenuTriggerProps) => ReactElement;
	children: ReactNode;
	className?: string;
	align?: 'start' | 'center' | 'end';
	side?: 'top' | 'bottom' | 'left' | 'right';
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	const [internalOpen, setInternalOpen] = useState(false);
	const isOpen = controlledOpen ?? internalOpen;
	const setOpen = (next: boolean) => {
		setInternalOpen(next);
		onOpenChange?.(next);
	};
	return (
		<BasePopover.Root open={isOpen} onOpenChange={setOpen}>
			<BasePopover.Trigger render={(props) => trigger({ ...props })} />
			<BasePopover.Portal>
				<BasePopover.Positioner side={side} align={align} sideOffset={6} className="z-50 outline-none">
					<BasePopover.Popup
						aria-label={label}
						className={cn(
							'rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg outline-none transition-transform duration-100 data-[ending-style]:scale-95 data-[starting-style]:scale-[0.98]',
							className,
						)}
					>
						<CloseContext
							value={() => {
								setOpen(false);
							}}
						>
							{children}
						</CloseContext>
					</BasePopover.Popup>
				</BasePopover.Positioner>
			</BasePopover.Portal>
		</BasePopover.Root>
	);
}

export interface Tab {
	readonly id: string;
	readonly label: ReactNode;
	readonly panel: ReactNode;
}

export function Tabs({
	label,
	tabs,
	value,
	onChange,
	className,
}: {
	label: string;
	tabs: readonly Tab[];
	value?: string;
	onChange?: (id: string) => void;
	className?: string;
}) {
	const first = tabs[0]?.id;
	if (first === undefined) return null;
	return (
		<BaseTabs.Root
			value={value}
			defaultValue={value === undefined ? first : undefined}
			onValueChange={(next) => {
				if (typeof next === 'string') onChange?.(next);
			}}
			className={cn('flex flex-col gap-4', className)}
		>
			<BaseTabs.List
				aria-label={label}
				className="flex items-center gap-1 overflow-x-auto border-b border-border pb-px"
			>
				{tabs.map((tab) => (
					<BaseTabs.Tab
						key={tab.id}
						value={tab.id}
						className="relative -mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[active]:border-primary data-[active]:text-foreground"
					>
						{tab.label}
					</BaseTabs.Tab>
				))}
			</BaseTabs.List>
			{tabs.map((tab) => (
				<BaseTabs.Panel key={tab.id} value={tab.id} className="outline-none">
					{tab.panel}
				</BaseTabs.Panel>
			))}
		</BaseTabs.Root>
	);
}

export interface ToastAction {
	label: string;
	onSelect: () => void;
}

export interface ToastOptions {
	tone?: 'default' | 'success' | 'danger' | 'warning' | 'info';
	timeout?: number;
	closeLabel?: string;
	action?: ToastAction;
}

const toastManager = Toast.createToastManager();

export function toast(title: string, options: ToastOptions = {}): { dismiss: () => void } {
	const id = toastManager.add({
		title,
		type: options.tone ?? 'default',
		timeout: options.timeout ?? 4000,
		data: { closeLabel: options.closeLabel, action: options.action },
	});
	return {
		dismiss: () => {
			toastManager.close(id);
		},
	};
}

function ToastList({ defaultCloseLabel }: { defaultCloseLabel: string }) {
	const { toasts } = Toast.useToastManager();
	return (
		<Toast.Portal>
			<Toast.Viewport className="fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 outline-none">
				{toasts.map((item) => (
					<Toast.Root
						key={item.id}
						toast={item}
						className="flex items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm text-foreground shadow-md"
					>
						<Toast.Title className="flex-1 font-medium">{item.title}</Toast.Title>
						<Toast.Close
							aria-label={defaultCloseLabel}
							className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent/15 hover:text-foreground"
						>
							<X className="size-3.5" aria-hidden="true" />
						</Toast.Close>
					</Toast.Root>
				))}
			</Toast.Viewport>
		</Toast.Portal>
	);
}

export function Toaster({ label = 'Notifications', closeLabel = 'Close' }: { label?: string; closeLabel?: string }) {
	return (
		<Toast.Provider toastManager={toastManager}>
			<div aria-label={label}>
				<ToastList defaultCloseLabel={closeLabel} />
			</div>
		</Toast.Provider>
	);
}

export function StatusPage({
	as: Tag = 'div',
	code,
	title,
	text,
	icon,
	children,
}: {
	as?: 'div' | 'main' | 'section';
	code?: string;
	title?: string;
	text?: string;
	icon?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<Tag className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
			{icon ? <span className="text-muted-foreground">{icon}</span> : null}
			{code ? <p className="font-mono text-sm font-medium text-muted-foreground">{code}</p> : null}
			{title ? <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1> : null}
			{text ? <p className="max-w-md text-sm text-muted-foreground">{text}</p> : null}
			{children ? <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{children}</div> : null}
		</Tag>
	);
}

export function ErrorPage({
	as = 'div',
	title,
	text,
	retryLabel,
	onRetry,
	children,
}: {
	as?: 'div' | 'main' | 'section';
	title: string;
	text: string;
	retryLabel: string;
	onRetry: () => void;
	children?: ReactNode;
}) {
	return (
		<StatusPage as={as} title={title} text={text}>
			<Button variant="primary" onClick={onRetry}>
				{retryLabel}
			</Button>
			{children}
		</StatusPage>
	);
}

export function Brand({
	name,
	size = 24,
	label,
	className,
}: {
	name: BrandName;
	size?: number;
	label?: string;
	className?: string;
}) {
	const id = useId().replaceAll(':', '');
	const svg = brand(name, label === undefined ? { size, id } : { size, label, id });
	return (
		<span
			className={cn('inline-flex shrink-0 items-center justify-center', className)}
			// oxlint-disable-next-line react/no-danger -- trusted SVG bundled from xantoom-design/brand
			dangerouslySetInnerHTML={{ __html: svg }}
		/>
	);
}

export function Avatar({
	name,
	src,
	size = 'md',
	decorative = false,
	className,
}: {
	name: string;
	src?: string | null;
	size?: number | string;
	decorative?: boolean;
	className?: string;
}) {
	const preset =
		size === 'xs'
			? 'size-5 text-[10px]'
			: size === 'sm'
				? 'size-6 text-xs'
				: size === 'lg'
					? 'size-10 text-base'
					: size === 'xl'
						? 'size-14 text-lg'
						: size === 'md'
							? 'size-8 text-xs'
							: '';
	const style = preset === '' ? { width: size, height: size } : undefined;
	const sizeCls = preset;
	if (src) {
		return (
			<img
				src={src}
				alt={decorative ? '' : name}
				aria-hidden={decorative || undefined}
				style={style}
				className={cn('shrink-0 rounded-full object-cover', sizeCls, className)}
			/>
		);
	}
	return (
		<span
			aria-hidden={decorative || undefined}
			aria-label={decorative ? undefined : name}
			style={style}
			className={cn(
				'inline-flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-semibold text-accent-text uppercase',
				sizeCls,
				className,
			)}
		>
			{name.slice(0, 1)}
		</span>
	);
}

export function Spinner({
	size = 'md',
	label,
	className,
}: {
	size?: 'sm' | 'md' | 'lg';
	label?: string;
	className?: string;
}) {
	const s = size === 'sm' ? 'size-4' : size === 'lg' ? 'size-6' : 'size-5';
	return (
		<Loader2
			aria-label={label}
			aria-hidden={!label}
			className={cn('animate-spin text-muted-foreground', s, className)}
		/>
	);
}

export function SystemIcon({ size, className }: { size?: number; className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			width={size}
			height={size}
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinejoin="round"
			aria-hidden="true"
			className={cn(size === undefined && 'size-4', className)}
		>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" />
		</svg>
	);
}

export function LanguagesIcon({ size, className }: { size?: number; className?: string }) {
	return <Languages size={size} aria-hidden="true" className={cn(size === undefined && 'size-4', className)} />;
}

export function ThemeCycle({
	value,
	labels,
	icons,
	onChange,
	className,
}: {
	value?: 'system' | 'light' | 'dark';
	labels: Record<'system' | 'light' | 'dark', string>;
	icons: Record<'system' | 'light' | 'dark', ReactNode>;
	onChange?: (next: 'system' | 'light' | 'dark') => void;
	className?: string;
}) {
	const mode = value ?? 'system';
	const order: readonly ('system' | 'light' | 'dark')[] = ['system', 'light', 'dark'];
	const next = order[(order.indexOf(mode) + 1) % order.length] ?? 'system';
	return (
		<IconButton
			label={labels[mode]}
			onClick={() => {
				onChange?.(next);
			}}
			className={className}
		>
			{icons[mode]}
		</IconButton>
	);
}

export function LanguageMenu<T extends string>({
	label,
	value,
	languages,
	onChange,
}: {
	label: string;
	value: T;
	languages: { code: T; name: string; flag: FlagCode }[];
	onChange: (code: T) => void;
}) {
	return (
		<Menu
			label={label}
			align="end"
			trigger={(props) => (
				<IconButton {...props} label={label}>
					<Languages className="size-4" aria-hidden="true" />
				</IconButton>
			)}
		>
			{languages.map((lang) => (
				<MenuItem
					key={lang.code}
					checked={lang.code === value}
					icon={
						<span
							className="inline-flex size-4 items-center"
							// oxlint-disable-next-line react/no-danger -- trusted SVG bundled from xantoom-design/flags
							dangerouslySetInnerHTML={{ __html: flag(lang.flag) }}
						/>
					}
					onSelect={() => {
						if (lang.code !== value) onChange(lang.code);
					}}
				>
					{lang.name}
				</MenuItem>
			))}
		</Menu>
	);
}

export function Settings({
	title,
	level = 2,
	children,
	className,
}: {
	title?: ReactNode;
	level?: 2 | 3 | 4;
	children: ReactNode;
	className?: string;
}) {
	const Heading = `h${level}` as const;
	return (
		<section className={cn('flex flex-col gap-2.5', className)}>
			{title ? <Heading className="text-sm font-semibold text-foreground">{title}</Heading> : null}
			<ul className="divide-y divide-border rounded-xl border border-border bg-card">{children}</ul>
		</section>
	);
}

export function SettingRow({
	label,
	description,
	hint,
	children,
	className,
}: {
	label: ReactNode;
	description?: ReactNode;
	hint?: ReactNode;
	children: ReactNode | ((control: { id: string; 'aria-describedby'?: string }) => ReactElement);
	className?: string;
}) {
	const id = useId();
	const sub = description ?? hint;
	return (
		<li className={cn('flex flex-wrap items-center justify-between gap-4 px-4 py-3.5', className)}>
			<div className="min-w-0 flex-1">
				<label htmlFor={id} className="text-sm font-medium text-foreground">
					{label}
				</label>
				{sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
			</div>
			<div className="shrink-0">{typeof children === 'function' ? children({ id }) : children}</div>
		</li>
	);
}
