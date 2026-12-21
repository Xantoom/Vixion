import { type InvalidEvent, useLayoutEffect, useRef, useState } from 'react';

/** Keep native form submission and focus behavior, with a persistent explanation beside the field. */
export function useInputCheck(message: string | undefined) {
	const ref = useRef<HTMLInputElement>(null);
	const [checked, setChecked] = useState(false);
	useLayoutEffect(() => {
		ref.current?.setCustomValidity(message ?? '');
	}, [message]);
	const check = () => {
		setChecked(true);
	};
	const onInvalid = (event: InvalidEvent<HTMLInputElement>) => {
		if (!message) return;
		event.preventDefault();
		check();
		const field = event.currentTarget;
		if (field.form?.querySelector(':invalid') === field) field.focus();
	};
	return { input: { ref, onInvalid, onBlur: check }, error: checked ? message : undefined };
}
