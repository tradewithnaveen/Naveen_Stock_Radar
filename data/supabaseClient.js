require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let supabase = null;

if (supabaseUrl && supabaseKey && !supabaseUrl.includes('your-supabase-url')) {
  try {
    supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false }
    });
    console.log('[Supabase] ✅ Connected to Supabase Cloud Database:', supabaseUrl);
  } catch (err) {
    console.warn('[Supabase] Could not initialize client:', err.message);
  }
} else {
  console.log('[Storage] Running in Local Storage mode (Set SUPABASE_URL & SUPABASE_ANON_KEY in .env for Cloud DB)');
}

module.exports = supabase;
