/** Business identity - set VITE_APP_NAME / VITE_CURRENCY at build time to rebrand without code changes. */
export const APP_NAME = (import.meta.env.VITE_APP_NAME as string | undefined)?.trim() || 'Stock Manager';
export const APP_TAGLINE = 'Purchases, stock, sales and money in one place';
export const CURRENCY = (import.meta.env.VITE_CURRENCY as string | undefined)?.trim() || 'RWF';
