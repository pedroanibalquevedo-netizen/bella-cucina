// Configuración pública de Supabase para BELLA CUCINA.
const supabaseClient = window.supabase.createClient(
 'https://wavkibaxzcwbvnxbxiat.supabase.co',
 'sb_publishable_P_0vUrikmr-CtwuvfVkJiw_5RB72w2V',
 { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.localStorage } }
);
