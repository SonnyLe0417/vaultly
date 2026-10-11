const path = require('path');
const dotenv = require('dotenv');

function loadConfig() {
  dotenv.config({ path: path.join(__dirname, '.env.local'), override: false, quiet: true });
  return {
    apiKey: process.env.OPENAI_API_KEY?.trim() || '',
    model: process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna',
    supabaseUrl: process.env.SUPABASE_URL || 'https://tmhqnurgdlanqicfclvq.supabase.co',
    publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_yBiBlVtPnUWGC2Ruyh_Mcg_nk3CORqF',
    supabaseSecret: process.env.SUPABASE_SECRET_KEY?.trim() || '',
    betaUsers: (process.env.BETA_SCAN_USER_IDS || '').split(',').map(id => id.trim()).filter(Boolean),
    scanEnabled: process.env.SCAN_ENABLED === 'true'
  };
}
module.exports = { loadConfig };
