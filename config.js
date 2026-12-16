// Kandu – Supabase-forbindelse.
// Holdes i sin egen fil, så HTML/JS kan udskiftes uden at miste nøglerne.
// Nøglen er den offentlige "publishable" (sb_publishable_...) eller den gamle "anon"-nøgle.
// Find den i Supabase: Project Settings -> API Keys.
window.KANDU_CONFIG = {
  supabaseUrl: 'https://qmdqzdatlanyhewjwpzc.supabase.co',
  supabaseKey: 'sb_publishable_NHtkIMzpXk02rZA31usaPQ_mmHoAa0q',
  // Offentlig VAPID-nøgle til push-beskeder (fra: npx web-push generate-vapid-keys).
  // Lad den stå tom, hvis du ikke bruger beskeder endnu.
  vapidPublicKey: '',
};
