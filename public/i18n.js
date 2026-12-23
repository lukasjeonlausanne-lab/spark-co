/* Spark & Co: page language (32 languages).
   Language = the person's own choice, else the country Cloudflare sees them in
   (cookie spark_country, set by worker.js), else the browser language, else English.
   Only the chosen language's file (/lang/<code>.json) is downloaded. Page scripts
   wait for SparkI18n.ready, so text never flashes in the wrong language. */
(() => {
  'use strict';
  // code: [native name, speech locale, Google font families for this script (sans, serif)]
  const LANGS = {
    en: ['English', 'en-US'], ko: ['한국어', 'ko-KR', 'Noto Sans KR', 'Noto Serif KR'],
    ja: ['日本語', 'ja-JP', 'Noto Sans JP', 'Noto Serif JP'], 'zh-CN': ['简体中文', 'zh-CN', 'Noto Sans SC', 'Noto Serif SC'],
    'zh-TW': ['繁體中文', 'zh-TW', 'Noto Sans TC', 'Noto Serif TC'], es: ['Español', 'es-ES'], fr: ['Français', 'fr-FR'],
    de: ['Deutsch', 'de-DE'], pt: ['Português', 'pt-BR'], it: ['Italiano', 'it-IT'], nl: ['Nederlands', 'nl-NL'],
    ru: ['Русский', 'ru-RU'], ar: ['العربية', 'ar-SA', 'Noto Sans Arabic', 'Noto Naskh Arabic'],
    hi: ['हिन्दी', 'hi-IN', 'Noto Sans Devanagari', 'Noto Serif Devanagari'], bn: ['বাংলা', 'bn-BD', 'Noto Sans Bengali', 'Noto Serif Bengali'],
    id: ['Bahasa Indonesia', 'id-ID'], ms: ['Bahasa Melayu', 'ms-MY'], vi: ['Tiếng Việt', 'vi-VN'],
    th: ['ไทย', 'th-TH', 'Noto Sans Thai', 'Noto Serif Thai'], tr: ['Türkçe', 'tr-TR'], pl: ['Polski', 'pl-PL'],
    uk: ['Українська', 'uk-UA'], sv: ['Svenska', 'sv-SE'], nb: ['Norsk', 'nb-NO'], da: ['Dansk', 'da-DK'], fi: ['Suomi', 'fi-FI'],
    el: ['Ελληνικά', 'el-GR', '', 'Noto Serif'], cs: ['Čeština', 'cs-CZ'], hu: ['Magyar', 'hu-HU'], ro: ['Română', 'ro-RO'],
    he: ['עברית', 'he-IL', 'Noto Sans Hebrew', 'Noto Serif Hebrew'], fa: ['فارسی', 'fa-IR', 'Noto Sans Arabic', 'Noto Naskh Arabic'],
  };
  // Country → languages spoken there (first = default; the browser language wins if it is in the list).
  const BY_COUNTRY = {};
  const add = (langs, countries) => countries.split(' ').forEach((c) => { BY_COUNTRY[c] = langs; });
  add(['ko'], 'KR'); add(['ja'], 'JP'); add(['zh-CN'], 'CN'); add(['zh-TW'], 'TW HK MO');
  add(['es'], 'ES MX AR CO CL PE VE EC GT CU BO DO HN PY SV NI CR PA UY PR GQ');
  add(['fr'], 'FR MC SN CI CM ML BF NE TG BJ GA CG CD MG HT GN TD'); add(['de'], 'DE AT LI');
  add(['de', 'fr', 'it'], 'CH'); add(['nl', 'fr', 'de'], 'BE'); add(['fr', 'de'], 'LU'); add(['en', 'fr'], 'CA');
  add(['pt'], 'BR PT AO MZ CV GW ST TL'); add(['it'], 'IT SM VA'); add(['nl'], 'NL SR');
  add(['ru'], 'RU BY KZ KG'); add(['uk'], 'UA');
  add(['ar'], 'SA AE EG IQ JO KW LB LY MA OM QA SY TN YE BH DZ SD PS MR');
  add(['hi', 'en', 'bn'], 'IN'); add(['bn'], 'BD'); add(['id'], 'ID'); add(['ms', 'en', 'zh-CN'], 'MY');
  add(['ms'], 'BN'); add(['en', 'zh-CN', 'ms'], 'SG'); add(['vi'], 'VN'); add(['th'], 'TH'); add(['tr'], 'TR');
  add(['pl'], 'PL'); add(['sv'], 'SE'); add(['nb'], 'NO'); add(['da'], 'DK'); add(['fi', 'sv'], 'FI');
  add(['el'], 'GR'); add(['el', 'tr'], 'CY'); add(['cs'], 'CZ'); add(['hu'], 'HU'); add(['ro'], 'RO MD');
  add(['he', 'ar'], 'IL'); add(['fa'], 'IR AF');
  const RTL = new Set(['ar', 'he', 'fa']);
  const NOLATIN = new Set(['ko', 'ja', 'zh-CN', 'zh-TW', 'th', 'hi', 'bn', 'ar', 'he', 'fa']);
  const NOSPACE = new Set(['ja', 'zh-CN', 'zh-TW', 'th']);

  const IDS = {"Spark & Co home":"spark_co_home","Open Spark":"open_spark","Privacy":"privacy","Terms":"terms","Read-only":"read_only","Start my day":"start_my_day","Good morning.":"good_morning","Main":"main","Footer":"footer","Skip to content":"skip_to_content","Language":"language","Spark & Co · Your day, in one breath":"spark_co_your_day","What it does":"what_it_does","How it works":"how_it_works","A personal assistant by Spark & Co":"a_personal_assistant_by","Your day,":"your_day","in one breath.":"in_one_breath","Spark reads your email, calendar and messages, and tells you what matters. Out loud, in seconds.":"spark_reads_your_email","Example of a Spark summary":"example_of_a_spark","Three things today. The contract comes first.":"three_things_today_the","Sign the supplier contract":"sign_the_supplier_contract","Email · from Mina":"email_from_mina","BY 5 PM":"by_5_pm","Budget review":"budget_review","Meeting · Room 4B":"meeting_room_4b","TODAY":"c_today","Reply about Thursday":"reply_about_thursday","Message · from Daniel":"message_from_daniel","An example summary with made-up names.":"an_example_summary_with","Works with":"works_with","Microsoft 365 Calendar":"microsoft_365_calendar","Google Calendar":"google_calendar","Less inbox.":"less_inbox","More day.":"more_day","What matters":"what_matters","The few things that need you today, ranked. Newsletters and noise stay out of the way.":"the_few_things_that","The day, in order":"the_day_in_order","Every meeting, with time and place, so nothing catches you off guard.":"every_meeting_with_time","Just ask":"just_ask","“What did Mina send?” “Am I free at three?” Type it or say it, and Spark answers.":"what_did_mina_send","Three steps.":"three_steps","No setup.":"no_setup","Connect":"connect","Sign in with Microsoft 365 or Google. Spark asks for read-only access, nothing more.":"sign_in_with_microsoft","Press the spark":"press_the_spark","Spark reads the last day of mail and messages and today’s calendar.":"spark_reads_the_last","Listen":"listen","Your day, summed up on one page and read aloud. Ask follow-up questions any time.":"your_day_summed_up","Private":"private","by design.":"by_design","No database":"no_database","Spark can’t send, change or delete anything.":"spark_cant_send_change","Your sign-in stays encrypted in your own browser.":"your_sign_in_stays","Yours to end":"yours_to_end","Disconnect an account any time, and Spark’s access goes with it.":"disconnect_an_account_any","Read the privacy policy":"read_the_privacy_policy","Start":"start","your day.":"your_day2","Works in your browser. Nothing to install.":"works_in_your_browser","Spark · Your assistant · Spark & Co":"spark_your_assistant_spark","Menu":"menu","Close":"close","Home":"home","Assistant":"assistant","Today":"today","Schedule":"schedule","Ask":"ask","Accounts":"accounts","About":"about","Settings":"settings","Private · Read-only":"private_read_only","About Spark & Co":"about_spark_co","Your day should begin with":"your_day_should_begin","clarity,":"clarity","not clutter.":"not_clutter","Who we are":"who_we_are","Spark & Co builds calm, private tools for people with full inboxes and fuller days.":"spark_co_builds_calm","What we make":"what_we_make","Spark, a personal AI assistant. It reads your mail, calendars and work chats, then tells you what matters in thirty seconds.":"spark_a_personal_ai","Our promise":"our_promise","Read-only access. Nothing stored on our servers. Your accounts stay yours, and only you see them.":"read_only_access_nothing","Start my day (S)":"start_my_day_s","Your personal assistant":"your_personal_assistant","Connect your accounts below, then press the spark.":"connect_your_accounts_below","Press the spark. Your assistant will read your day.":"press_the_spark_your","Scroll":"scroll","Today in numbers":"today_in_numbers","Emails":"emails","Events":"events","Messages":"messages","What":"what","matters.":"matters","The day,":"the_day","in order.":"in_order","Earlier":"earlier","Later":"later","Today's events":"todays_events","Correspondence":"correspondence","Email":"email","Chat":"chat","Concierge":"concierge","At your":"at_your","service.":"service","Ask Spark anything":"ask_spark_anything","Speak":"speak","Send":"send","Connected accounts":"connected_accounts","Sign in with your work or school Microsoft account, or your Google account":"sign_in_with_your","© 2026 Spark & Co · Private · Read-only":"2026_spark_co_private","Close settings":"close_settings","Preferences":"preferences","You":"you","Name":"name","Used in your greeting":"used_in_your_greeting","Add name":"add_name","Voice":"voice","Voices come from your device":"voices_come_from_your","Automatic":"automatic","Speed":"speed","Slow":"slow","Normal":"normal","Fast":"fast","Read aloud":"read_aloud","Speak each update automatically":"speak_each_update_automatically","Hear a sample":"hear_a_sample","Start on open":"start_on_open","Prepares your day when you open Spark":"prepares_your_day_when","Conversation":"conversation","Clear":"clear","Read-only. Nothing stored on our servers.":"read_only_nothing_stored","Your sign-in stays in an encrypted cookie on this device.":"your_sign_in_stays2","Read":"read","Shortcuts":"shortcuts","Changes save automatically":"changes_save_automatically","Saved":"saved","Checking":"checking","Not set up yet":"not_set_up_yet","In use":"in_use","Paused":"paused","Not set up":"not_set_up","Disconnect":"disconnect","Connected":"connected","Sign-in is not set up on this server yet":"sign_in_is_not","Built-in assistant":"built_in_assistant","Could not reach the Spark server.":"could_not_reach_the","Could not disconnect. Try again.":"could_not_disconnect_try","You’re all set.":"youre_all_set","Nothing yet.":"nothing_yet","Your priorities appear once your assistant has read your day.":"your_priorities_appear_once","Your day appears here.":"your_day_appears_here","All clear.":"all_clear","Next":"next","Free.":"free","No engagements.":"no_engagements","Nothing pressing.":"nothing_pressing","Nothing waiting.":"nothing_waiting","Turn on at least one account below.":"turn_on_at_least","Connect an account first.":"connect_an_account_first","The AI service is not set up on this server yet.":"the_ai_service_is","Reading your day":"reading_your_day","Try again":"try_again","Stop":"stop","Connect an account below and I can read your day for you.":"connect_an_account_below","Please try again.":"please_try_again","Could not read your accounts. Try again.":"could_not_read_your","Too many requests. Try again later.":"too_many_requests_try","Request blocked.":"request_blocked","Outlook · Calendar · Teams":"outlook_calendar_teams","Outlook · Calendar":"outlook_calendar","Gmail · Calendar":"gmail_calendar","For sign-in, open Spark in its own tab: ":"for_sign_in_open","MENU":"c_menu","ABOUT":"c_about","CLOSE":"c_close","LISTEN":"c_listen","NEXT":"c_next","PREV":"c_prev","SEND":"c_send","SPEAK":"c_speak","START":"c_start","CONNECT":"c_connect","PAUSE":"c_pause","RESUME":"c_resume","Install Spark":"install_spark","Opens like an app, from your Home Screen":"install_desc","Install":"install","Tap Share, then Add to Home Screen":"install_ios","For IT teams":"for_it_teams","Tap again to disconnect":"tap_again_disconnect","Phone messages":"phone_messages","Allow notification access":"allow_access","Clear phone messages":"clear_phone","Phone messages cleared":"phone_cleared","Android app":"android_app","Messaging apps":"msg_apps","Link the chat apps on your phone. Spark adds their new messages to your summary, next to your mail and calendar.":"apps_lede","Notification access":"notif_access","Android shows Spark the message notifications on your phone. Spark can’t open your chats, see older messages or send anything.":"access_desc","Allowed":"allowed","Switch greyed out? Open Settings → Apps → Spark → ⋮ → Allow restricted settings, then try again.":"restricted_hint","Use phone messages in summaries":"use_phone_msgs","On this phone":"on_this_phone","Not on this phone":"not_on_phone","Linked":"linked","Not linked":"not_linked","Open":"open_app","No messages yet":"no_msgs_yet","Waiting for access":"waiting_access","No supported chat apps on this phone yet.":"no_chat_apps","Messages stay on your phone for 48 hours. They are sent only when you press the spark or ask a question, and are not stored on our servers.":"apps_privacy","Update Spark for Android to see messages for each app.":"update_android","Linking chat apps happens in Spark for Android.":"needs_android","Download for Android":"download_android","Already installed? Open in Spark":"open_in_spark","Install steps":"install_steps","iPhone can’t link chat apps: Apple doesn’t let apps read other apps’ notifications. Your mail and calendar still work in Spark.":"iphone_note","Scan with your Android phone to get Spark for Android.":"scan_qr","Text messages":"text_messages","Tap again to clear":"tap_again_clear","KakaoTalk, WhatsApp, LINE and more":"kakao_more","Manage":"manage","Back to Spark":"back_to_spark","OPEN":"c_open","QR code":"qr_code","Spark account":"spark_account","Welcome back":"welcome_back","Sign in to see your day. Your connected mail and calendar come with you on every device.":"login_lede","Sign in":"sign_in","Create account":"create_account","Password":"password","Show password":"show_password","Hide password":"hide_password","Keep me signed in":"keep_signed_in","Forgot password?":"forgot_password","Your name":"your_name","At least 8 characters":"min_8","Creating an account means you agree to our Terms and Privacy Policy.":"agree_terms","Recovery code":"recovery_code","New password":"new_password","Reset password":"reset_password","Back to sign in":"back_to_sign_in","Copy":"copy","Copied":"copied","Write it down or keep it somewhere safe. You won’t see it again.":"write_code_down","I saved it":"i_saved_it","Create your account":"create_your_account","One account keeps your connected mail, calendar and settings on every device.":"new_lede","Enter the recovery code you saved when you created your account.":"reset_lede","Save your recovery code":"save_code","If you forget your password, this code is the only way back in. Spark can’t email you a reset link.":"code_lede","Enter a valid email address.":"e_bad_email","Use at least 8 characters.":"e_short","An account with this email already exists.":"e_taken","Email or password is wrong.":"e_wrong","Email or recovery code is wrong.":"e_wrong_code","Too many tries. Try again in 15 minutes.":"e_locked","Could not reach your Spark account. Try again.":"e_accounts_down","Something went wrong. Try again.":"e_generic","Switch to light mode":"to_light","Switch to dark mode":"to_dark","Log out":"log_out","Change password":"change_password","Current password":"current_password","Password changed. Other devices were signed out.":"pw_changed","Delete account":"delete_account","Deletes your Spark account and Spark’s access to your mail accounts.":"delete_desc","Delete":"delete","Tap again to delete":"tap_again_delete","Wrong password.":"e_wrong_pw","Appearance":"appearance","Theme":"theme","Dark":"dark","Light":"light","Auto":"auto_theme","Read-only. Your mail is never stored.":"ro_never_stored","Your Spark account keeps only your name, email and links to your connected accounts.":"acct_keeps","Read-only access. Your mail is never stored on our servers. Your accounts stay yours, and only you see them.":"promise2","No mail stored":"no_mail_stored","Spark reads your mail when you ask and keeps none of it.":"keeps_none","Maintenance":"maintenance","Optimizing server":"optimizing_server","We’re making Spark simpler and faster. It opens again by itself in a little while.":"maint_lede","This page refreshes on its own when Spark is back.":"maint_refresh","Last 24 hours":"last_24h","What came in":"what_came_in","All":"all","Show all":"show_all","Emails that need you":"emails_need_you","Messages that need you":"messages_need_you","Press the blue button. Spark checks your mail, calendar and messages.":"idle_press_blue","Connect your mail below, then press the blue button.":"idle_connect_mail","Press the blue button, and every email and message that came in shows up here.":"feed_placeholder","Nothing new came in.":"nothing_new","Someone":"someone","Unread":"unread","Important":"important","Show":"show","Connect mail":"connect_mail","Connect your mail first. Then every email and message that came in shows up here.":"feed_connect","Confirm password":"confirm_password","Confirm new password":"confirm_new_password","The passwords don’t match.":"e_pw_mismatch"};      // English text → id
  const EN_EXTRA = {"g_m":"Good morning.","g_a":"Good afternoon.","g_e":"Good evening.","g_m_n":"Good morning, {name}.","g_a_n":"Good afternoon, {name}.","g_e_n":"Good evening, {name}.","p_until":"Until {t}","p_connected":"{name} connected","p_signin_fail":"{name} sign-in didn’t finish. Try again, or ask your IT team to approve Spark.","p_updated":"Updated {t}","p_ai_by":"AI by {name}","s_quiet":"A quiet day so far.","s_reply":"Reply to {who}","s_next":"Next: {title} at {time}","s_newmail":"New emails today: {n}","s_spoken":"Today: {e} events and {m} emails for you.","s_spoken_c":"Today: {e} events, {m} emails and {c} chat messages for you.","s_spoken_next":" Next is {title} at {time}.","s_from":"From {who}","s_meeting":"On your calendar","s_today":"Today","s_none":"I don't see that in your last few days of mail and calendar.","s_found":"Here is what I found:","s_events":"Coming up:","s_noevents":"I don't see anything on your calendar for the next week.","s_maillist":"Latest mail for you:","s_nomail":"I don't see new mail for you in the last few days.","s_draft":"Replies need the AI service to be switched on. For now, open the email to reply.","s_kw_meet":"meeting|meet|calendar|schedule|event|busy|free","s_kw_mail":"mail|email|inbox|message|unread","s_kw_draft":"reply|respond|draft|write","p_disconnected":"{name} disconnected","p_phone_n":"{n} messages in the last day","p_today":"Today {n}","p_last":"Last {time}","p_show_more":"Show {n} more"}; // English templates for ids used from scripts

  const norm = (code) => {
    const c = String(code || '').toLowerCase();
    if (c.startsWith('zh')) return /tw|hk|mo|hant/.test(c) ? 'zh-TW' : 'zh-CN';
    if (c === 'no' || c.startsWith('nb') || c.startsWith('nn')) return 'nb';
    if (c.startsWith('iw')) return 'he';
    if (c.startsWith('fil') || c.startsWith('tl')) return '';
    const base = c.split('-')[0];
    return LANGS[base] ? base : '';
  };
  const browserLangs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']).map(norm).filter(Boolean);
  const readCookie = (k) => (document.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]*)')) || [])[1] || '';

  let lang = '';
  try { const v = JSON.parse(localStorage.getItem('spark.lang')); if (LANGS[v]) lang = v; } catch { /* none saved */ }
  if (!lang) {
    const options = BY_COUNTRY[readCookie('spark_country').toUpperCase()];
    if (options) lang = browserLangs.find((l) => options.includes(l)) || options[0];
  }
  if (!lang) lang = browserLangs[0] || 'en';
  if (!LANGS[lang]) lang = 'en';

  let dict = {};
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const t = (en) => { const id = IDS[en]; return id && has(dict, id) ? dict[id] : en; };
  const tp = (id, vars = {}) => String(has(dict, id) ? dict[id] : (EN_EXTRA[id] ?? id)).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  const setLang = (l) => {
    try { localStorage.setItem('spark.lang', JSON.stringify(LANGS[l] ? l : 'en')); } catch { /* storage unavailable */ }
    location.reload();
  };
  // Split text for word-by-word animation. Returns pieces; whitespace pieces are spaces.
  // In scripts without spaces, punctuation stays with the word before it (a line never starts
  // with 。 or 、) and opening brackets stay with the word after.
  const OPEN = /^[「『（(〈《【〔"'“‘]+$/u;
  const PUNCT = /^[\p{P}\p{S}]+$/u;
  const pieces = (text) => {
    const s = String(text || '');
    if (!NOSPACE.has(lang)) return s.split(/(\s+)/);
    const raw = typeof Intl !== 'undefined' && Intl.Segmenter
      ? [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(s)].map((x) => x.segment)
      : (lang === 'th' ? [s] : Array.from(s));
    const out = [];
    let carry = '';
    for (const seg of raw) {
      if (/^\s+$/.test(seg)) { out.push(seg); continue; }
      if (OPEN.test(seg)) { carry += seg; continue; }
      const prev = out.length ? out[out.length - 1] : '';
      if (PUNCT.test(seg) && !carry && prev && !/^\s+$/.test(prev)) out[out.length - 1] = prev + seg;
      else { out.push(carry + seg); carry = ''; }
    }
    if (carry) out.push(carry);
    return out;
  };

  const api = {
    lang, t, tp, setLang, pieces, langs: LANGS,
    locale: LANGS[lang][1], rtl: RTL.has(lang), spaced: !NOSPACE.has(lang), latin: !NOLATIN.has(lang),
    ready: null,
  };
  window.SparkI18n = api;

  const root = document.documentElement;
  root.lang = lang;
  root.dir = RTL.has(lang) ? 'rtl' : 'ltr';
  root.classList.toggle('nolatin', NOLATIN.has(lang));
  root.classList.toggle('nospace', NOSPACE.has(lang));
  root.classList.toggle('rtl', RTL.has(lang));

  // Fonts: Pretendard (Latin and Korean) is on every page. Other scripts add their own Noto Sans,
  // and only this language's font is requested. Japanese and Chinese put theirs first for the right Han forms.
  const [, , sansF] = LANGS[lang];
  if (sansF && lang !== 'ko') {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${sansF.replace(/ /g, '+')}:wght@400;500;600;700&display=swap`;
    document.head.appendChild(link);
    const pret = '"Pretendard Variable",Pretendard';
    const stack = ['ja', 'zh-CN', 'zh-TW'].includes(lang) ? `"${sansF}",${pret}` : `${pret},"${sansF}"`;
    root.style.setProperty('--sans', `${stack},-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`);
    root.style.setProperty('--serif', 'var(--sans)');
  }

  function translatePage() {
    document.title = t(document.title);
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && /^(SCRIPT|STYLE|OPTION)$/.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const raw = n.nodeValue, key = raw.trim();
      if (!key || !IDS[key]) continue;
      const out = t(key);
      if (out !== key) n.nodeValue = raw.match(/^\s*/)[0] + out + raw.match(/\s*$/)[0];
    }
    for (const el of document.querySelectorAll('[aria-label], [placeholder], [title], [alt], [data-cursor]')) {
      for (const a of ['aria-label', 'placeholder', 'title', 'alt', 'data-cursor']) {
        const v = el.getAttribute(a);
        if (v && IDS[v]) el.setAttribute(a, t(v));
      }
    }
  }
  function fillPickers() {
    for (const sel of document.querySelectorAll('select[data-lang-select]')) {
      sel.innerHTML = Object.entries(LANGS).map(([code, [name]]) => `<option value="${code}" lang="${code}"${code === lang ? ' selected' : ''}>${name}</option>`).join('');
      sel.addEventListener('change', () => setLang(sel.value));
    }
  }

  api.ready = (lang === 'en'
    ? Promise.resolve()
    : fetch(`/lang/${lang}.json`, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('missing'))))
      .then((d) => { dict = d || {}; translatePage(); })
      .catch(() => { /* fall back to English text */ }))
    .then(() => { fillPickers(); root.classList.remove('i18n-wait'); });
})();
