import { createClient } from "@supabase/supabase-js";

const supabaseUrl = "https://xhjilyjruwpdiwchpvob.supabase.co";
const supabaseAnonKey = "sb_publishable_goUG07r1o21oVlJnmYG5_w_n1cwO-ch";

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
