// Supabase connection for the Tampa Tour site.
// These two values are meant to be public: they only allow what the database's security rules allow.
// Never put the "service_role" key here.
window.TT_CONFIG = {
  supabaseUrl: "https://zsdgfyuwvnmosbvpbnuv.supabase.co",    // e.g. https://abcdefghijklmnop.supabase.co
  supabaseAnonKey: ""   // the "anon" / "public" key from Supabase > Project Settings > API
};
