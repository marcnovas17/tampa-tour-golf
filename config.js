// Supabase connection for the Tampa Tour site.
// These two values are meant to be public: they only allow what the database's security rules allow.
// Never put the "service_role" key here.
window.TT_CONFIG = {
  supabaseUrl: "https://zsdgfyuwvnmosbvpbnuv.supabase.co",    // e.g. https://abcdefghijklmnop.supabase.co
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpzZGdmeXV3dm5tb3NidnBibnV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyODQ1MjAsImV4cCI6MjExMzg2MDUyMH0.LR63q4btuNQF9vq1tJsc5qWigzouOiJZLdrNlaFU0wE",  // the "anon" / "public" key from Supabase > Project Settings > API
};
