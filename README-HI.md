# FAST PRINT PORTAL - Setup Guide (हिंदी)

यह वेबसाइट **Saif Online Cafe / Fast Print Portal** के लिए तैयार की गई है।

## शामिल फाइलें:
1. `index.html` - मुख्य वेबसाइट इंटरफ़ेस (Login, Registration, Dashboard, Wallet, Admin Panel)
2. `style.css` - डिज़ाइन और मोबाइल लेआउट
3. `app.js` - पोर्टल फंक्शन और डेटाबेस कनेक्शन
4. `config.js` - Supabase URL और API Key सेटिंग्स
5. `supabase/schema.sql` - डेटाबेस टेबल और सुरक्षा नियम

## लाइव करने का तरीका (GitHub Pages + Supabase):
1. **Supabase Setup:**
   - Supabase पर नया प्रोजेक्ट बनाएं।
   - **SQL Editor** खोलें और `supabase/schema.sql` का पूरा कोड पेस्ट करके **Run** करें।
   - Project Settings -> API से `Project URL` और `anon public` key कॉपी करें।
2. **Config Update:**
   - `config.js` में अपना `SUPABASE_URL` और `SUPABASE_ANON_KEY` डालें।
3. **GitHub Upload:**
   - सभी फाइलों (`index.html`, `style.css`, `app.js`, `config.js`) को अपने GitHub रिपॉजिटरी में अपलोड करें।
   - Repository **Settings -> Pages** में जाकर Branch को `main` चुनें और Save करें।
4. **Admin बनें:**
   - लाइव वेबसाइट पर अपना अकाउंट Register करें।
   - Supabase के **Table Editor -> `profiles`** में जाकर अपने अकाउंट का `role` बदलकर `admin` और `status` को `active` कर दें।
