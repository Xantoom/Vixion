import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The server (cargo run) answers the API; the browser fetches the video from its port directly.
const backend = process.env.VIXION_BACKEND ?? 'http://127.0.0.1:6280';

export default defineConfig({
	define: { __VIXION_VERSION__: JSON.stringify(version) },
	plugins: [react({ compiler: true }), tailwindcss()],
	resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
	server: {
		proxy: {
			'/api': { target: backend, changeOrigin: false },
		},
	},
	build: {
		target: 'es2023',
		sourcemap: false,
		reportCompressedSize: false,
		chunkSizeWarningLimit: 900,
		// Fonts stay files: the CSP's font-src is 'self', which a data: URL isn't.
		assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
		rollupOptions: {
			output: {
				// Long-lived chunks: the libraries change less often than the app.
				manualChunks(id) {
					if (id.includes('node_modules/mediabunny')) return 'mediabunny';
					if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
					if (id.includes('node_modules/@tanstack')) return 'tanstack';
					return undefined;
				},
			},
		},
	},
});
