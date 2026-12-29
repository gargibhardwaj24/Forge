/** Accounts are on when both values are set. Without them Forge runs in one browser, with sample projects. */
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const hasAccounts = Boolean(SUPABASE_URL && SUPABASE_KEY);
