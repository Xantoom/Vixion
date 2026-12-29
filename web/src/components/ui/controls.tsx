import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { Check, ChevronDown, Eye, EyeOff, Search, X } from 'lucide-react';
import {
	type FocusEventHandler,
	type InputHTMLAttributes,
	type KeyboardEventHandler,
	type ReactElement,
	type ReactNode,
	type Ref,
	useId,
	useState,
} from 'react';
import { cn } from '@/lib/utils';
import { Popover, useClose } from './primitives';

export interface ControlProps {
	id: string;
	'aria-invalid'?: boolean;
	required?: boolean;
}

export function Field({
	label,
	hint,
	error,
	required,
	className,
	children,
}: {
	label?: string;
	hint?: ReactNode;
	error?: ReactNode;
	required?: boolean;
	className?: string;
	children: ((props: ControlProps) => ReactElement) | ReactNode;
}) {
	const id = useId();
	return (
		<div className={cn('flex flex-col gap-1.5', className)}>
			{label ? (
				<label htmlFor={id} className="text-sm font-medium text-foreground">
					{label}
				</label>
			) : null}
			{typeof children === 'function'
				? children({ id, ...(error ? { 'aria-invalid': true } : {}), ...(required ? { required: true } : {}) })
				: children}
			{error ? <p className="text-xs text-destructive">{error}</p> : null}
			{hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
		</div>
	);
}

export function TextField({
	label,
	hint,
	error,
	required,
	className,
	ref,
	...props
}: InputHTMLAttributes<HTMLInputElement> & {
	label?: string;
	hint?: ReactNode;
	error?: ReactNode;
	ref?: Ref<HTMLInputElement>;
}) {
	return (
		<Field label={label} hint={hint} error={error} required={required} className={className}>
			{(control) => (
				<input
					ref={ref}
					{...control}
					{...props}
					className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
				/>
			)}
		</Field>
	);
}

export function PasswordInput({
	label,
	hint,
	error,
	required,
	labels,
	showLabel = 'Show',
	hideLabel = 'Hide',
	className,
	ref,
	...props
}: InputHTMLAttributes<HTMLInputElement> & {
	label?: string;
	hint?: ReactNode;
	error?: ReactNode;
	labels?: { show: string; hide: string };
	showLabel?: string;
	hideLabel?: string;
	ref?: Ref<HTMLInputElement>;
}) {
	const [shown, setShown] = useState(false);
	const showText = labels?.show ?? showLabel;
	const hideText = labels?.hide ?? hideLabel;
	return (
		<Field label={label} hint={hint} error={error} required={required} className={className}>
			{(control) => (
				<div className="relative flex items-center">
					<input
						ref={ref}
						{...control}
						{...props}
						type={shown ? 'text' : 'password'}
						className="h-9 w-full rounded-md border border-input bg-card pr-9 pl-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
					/>
					<button
						type="button"
						aria-label={shown ? hideText : showText}
						onClick={() => {
							setShown((v) => !v);
						}}
						className="absolute right-2 inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
					>
						{shown ? (
							<EyeOff className="size-4" aria-hidden="true" />
						) : (
							<Eye className="size-4" aria-hidden="true" />
						)}
					</button>
				</div>
			)}
		</Field>
	);
}

export function SearchField({
	label,
	placeholder,
	value,
	onChange,
	clearLabel = 'Clear',
	shortcut,
	maxLength,
	autoFocus,
	onBlur,
	onKeyDown,
	className,
	ref,
}: {
	label: string;
	placeholder?: string;
	value: string;
	onChange: (value: string) => void;
	clearLabel?: string;
	shortcut?: string;
	maxLength?: number;
	autoFocus?: boolean;
	onBlur?: FocusEventHandler<HTMLInputElement>;
	onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
	className?: string;
	ref?: Ref<HTMLInputElement>;
}) {
	return (
		<div className={cn('relative flex items-center', className)}>
			<Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" aria-hidden="true" />
			<input
				ref={ref}
				type="search"
				autoFocus={autoFocus}
				maxLength={maxLength}
				aria-label={label}
				placeholder={placeholder ?? label}
				value={value}
				onBlur={onBlur}
				onKeyDown={onKeyDown}
				onChange={(event) => {
					onChange(event.target.value);
				}}
				className="h-9 w-full rounded-md border border-input bg-card pr-8 pl-8.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-search-cancel-button]:hidden"
			/>
			{value !== '' ? (
				<button
					type="button"
					aria-label={clearLabel}
					onClick={() => {
						onChange('');
					}}
					className="absolute right-2 inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
				>
					<X className="size-3.5" aria-hidden="true" />
				</button>
			) : shortcut ? (
				<kbd className="pointer-events-none absolute right-2 hidden rounded border border-border bg-secondary px-1.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
					{shortcut}
				</kbd>
			) : null}
		</div>
	);
}

export function NumberField({
	id,
	label,
	hint,
	error,
	value,
	onChange,
	min,
	max,
	step = 1,
	unit,
	disabled,
	className,
}: {
	id?: string;
	label?: string;
	hint?: ReactNode;
	error?: ReactNode;
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
	step?: number;
	unit?: string;
	disabled?: boolean;
	className?: string;
}) {
	const input = (controlId?: string) => (
		<div className={cn('relative inline-flex items-center', className)}>
			<input
				id={id ?? controlId}
				type="number"
				value={value}
				min={min}
				max={max}
				step={step}
				disabled={disabled}
				onChange={(event) => {
					const n = Number(event.target.value);
					if (Number.isFinite(n)) onChange(n);
				}}
				className={cn(
					'h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground tabular-nums focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
					unit && 'pr-10',
				)}
			/>
			{unit ? (
				<span className="pointer-events-none absolute right-2.5 text-xs text-muted-foreground">{unit}</span>
			) : null}
		</div>
	);
	if (!label) return input();
	return (
		<Field label={label} hint={hint} error={error}>
			{(control) => input(control.id)}
		</Field>
	);
}

export interface Choice<T extends string = string> {
	value: T;
	label: string;
	detail?: string;
	disabled?: boolean;
}

function SelectContent<T extends string>({
	value,
	options,
	onChange,
}: {
	value: T;
	options: readonly Choice<T>[];
	onChange: (value: T) => void;
}) {
	const close = useClose();
	return (
		<div className="flex max-h-64 min-w-44 flex-col overflow-y-auto">
			{options.map((opt) => (
				<button
					key={opt.value}
					type="button"
					disabled={opt.disabled}
					onClick={() => {
						onChange(opt.value);
						close();
					}}
					className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent/15 disabled:opacity-50"
				>
					<span className="inline-flex size-4 shrink-0 items-center justify-center text-accent-text">
						{opt.value === value ? <Check className="size-3.5" aria-hidden="true" /> : null}
					</span>
					<span className="flex-1 truncate">{opt.label}</span>
					{opt.detail ? <span className="text-xs text-muted-foreground">{opt.detail}</span> : null}
				</button>
			))}
		</div>
	);
}

export function Select<T extends string>({
	id,
	label,
	'aria-label': ariaLabel,
	'aria-describedby': ariaDescribedBy,
	value,
	options,
	onChange,
	disabled,
	variant = 'field',
	search,
	className,
}: {
	id?: string;
	label?: string;
	'aria-label'?: string;
	'aria-describedby'?: string;
	value: T;
	options: readonly Choice<T>[];
	onChange: (value: T) => void;
	disabled?: boolean;
	variant?: 'field' | 'ghost';
	search?: { label: string; empty: string };
	className?: string;
}) {
	const chosen = options.find((o) => o.value === value);
	void search;
	return (
		<Popover
			align="end"
			className="p-1"
			trigger={(props) => (
				<button
					{...props}
					id={id}
					type="button"
					disabled={disabled}
					aria-label={ariaLabel ?? label}
					aria-describedby={ariaDescribedBy}
					className={cn(
						'inline-flex h-9 items-center justify-between gap-2 rounded-md px-2.5 text-sm text-foreground hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
						variant === 'field'
							? 'border border-input bg-card'
							: 'border border-transparent bg-transparent',
						className,
					)}
				>
					<span className="truncate">{chosen?.label ?? value}</span>
					<ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				</button>
			)}
		>
			<SelectContent value={value} options={options} onChange={onChange} />
		</Popover>
	);
}

export function Switch({
	label,
	'aria-label': ariaLabel,
	checked,
	disabled = false,
	onChange,
	className,
}: {
	label?: string;
	'aria-label'?: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (checked: boolean) => void;
	className?: string;
}) {
	const id = useId();
	return (
		<div className={cn('inline-flex items-center justify-between gap-3', label && 'w-full', className)}>
			{label ? (
				<label htmlFor={id} className="cursor-pointer text-sm text-foreground">
					{label}
				</label>
			) : null}
			<BaseSwitch.Root
				id={id}
				checked={checked}
				disabled={disabled}
				aria-label={ariaLabel}
				onCheckedChange={onChange}
				className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-input transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 data-[checked]:bg-primary"
			>
				<BaseSwitch.Thumb className="pointer-events-none block size-4 translate-x-0.5 rounded-full bg-card shadow-xs transition-transform data-[checked]:translate-x-4" />
			</BaseSwitch.Root>
		</div>
	);
}
