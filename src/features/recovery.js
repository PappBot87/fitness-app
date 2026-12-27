import { appHeader } from '../ui/parts.js';
export default function setup(ctx) { ctx.addView('health', () => `${appHeader()}<div class="in"><h1>Recovery</h1>${ctx.slot('health')}</div>`); ctx.addActions({ 'health.sync': () => ctx.go('health') }); }
