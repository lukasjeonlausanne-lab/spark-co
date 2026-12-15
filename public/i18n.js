/* Spark & Co: page language.
   Picks the language from (1) the person's own choice, (2) the country Cloudflare
   sees them in (cookie spark_country, set by worker.js), (3) the browser language.
   Korea → Korean, everywhere else → English. Runs before the page scripts and
   translates the page in place, so there is no flash of the other language. */
(() => {
  'use strict';
  const KO = {
    // ---- shared ----
    'Spark & Co home': 'Spark & Co 홈',
    'Open Spark': 'Spark 열기',
    'Privacy': '개인정보',
    'Terms': '이용약관',
    'Read-only': '읽기 전용',
    'Start my day': '하루 시작하기',
    'Good morning.': '좋은 아침입니다.',
    'Main': '메인',
    'Footer': '바닥글',
    'Skip to content': '본문으로 건너뛰기',
    'Language': '언어',

    // ---- landing ----
    'Spark & Co · Your day, in one breath': 'Spark & Co · 하루를 한눈에',
    'Spark is a private personal assistant. Connect Microsoft 365 or Google, press the spark, and hear what matters today: priorities, meetings, email and messages.':
      'Spark는 프라이빗한 개인 비서입니다. Microsoft 365나 Google을 연결하고 스파크를 누르면 오늘 중요한 일을 들려 드립니다. 우선순위, 회의, 이메일, 메시지까지.',
    'Your day, in one breath. A private, read-only assistant for email, meetings and messages.': '하루를 한눈에. 이메일, 회의, 메시지를 위한 프라이빗한 읽기 전용 비서.',
    'What it does': '기능',
    'How it works': '사용 방법',
    'A personal assistant by Spark & Co': 'Spark & Co의 개인 비서',
    'Your day,': '당신의 하루,',
    'in one breath.': '한눈에.',
    'Spark reads your email, calendar and messages, and tells you what matters. Out loud, in seconds.':
      'Spark가 이메일, 캘린더, 메시지를 읽고 중요한 것만 알려 드립니다. 몇 초 만에, 소리 내어.',
    'Example of a Spark summary': 'Spark 요약 예시',
    'Three things today. The contract comes first.': '오늘은 세 가지입니다. 계약서가 먼저예요.',
    'Sign the supplier contract': '공급 계약서 서명',
    'Email · from Mina': '이메일 · Mina',
    'BY 5 PM': '오후 5시까지',
    'Budget review': '예산 검토',
    'Meeting · Room 4B': '회의 · 4B 회의실',
    'TODAY': '오늘',
    'Reply about Thursday': '목요일 건 답장',
    'Message · from Daniel': '메시지 · Daniel',
    'An example summary with made-up names.': '가상의 이름으로 만든 요약 예시입니다.',
    'Works with': '연동 서비스',
    'Microsoft 365 Calendar': 'Microsoft 365 캘린더',
    'Google Calendar': 'Google 캘린더',
    'Less inbox.': '메일은 덜.',
    'More day.': '하루는 더.',
    'What matters': '중요한 일',
    'The few things that need you today, ranked. Newsletters and noise stay out of the way.':
      '오늘 꼭 챙겨야 할 몇 가지를 순서대로. 뉴스레터와 잡음은 뒤로 미룹니다.',
    'The day, in order': '순서대로 보는 하루',
    'Every meeting, with time and place, so nothing catches you off guard.': '모든 회의를 시간, 장소와 함께 보여 드려 놓치는 일이 없습니다.',
    'Just ask': '그냥 물어보세요',
    '“What did Mina send?” “Am I free at three?” Type it or say it, and Spark answers.':
      '“Mina가 뭘 보냈어?” “3시에 시간 돼?” 입력하거나 말하면 Spark가 답합니다.',
    'Three steps.': '단 세 단계.',
    'No setup.': '설정 없이.',
    'Connect': '연결',
    'Sign in with Microsoft 365 or Google. Spark asks for read-only access, nothing more.':
      'Microsoft 365 또는 Google로 로그인하세요. Spark는 읽기 권한만 요청합니다.',
    'Press the spark': '스파크 누르기',
    'Spark reads the last day of mail and messages and today’s calendar.': 'Spark가 최근 하루치 메일과 메시지, 오늘 일정을 읽습니다.',
    'Listen': '듣기',
    'Your day, summed up on one page and read aloud. Ask follow-up questions any time.':
      '하루를 한 페이지로 정리해 소리 내어 읽어 드립니다. 궁금한 건 언제든 물어보세요.',
    'Private': '처음부터',
    'by design.': '프라이빗하게.',
    'No database': '데이터베이스 없음',
    'Spark can’t send, change or delete anything.': 'Spark는 아무것도 보내거나 바꾸거나 지울 수 없습니다.',
    'Your sign-in stays encrypted in your own browser.': '로그인 정보는 암호화되어 내 브라우저에만 남습니다.',
    'Yours to end': '언제든 해제',
    'Disconnect an account any time, and Spark’s access goes with it.': '언제든 계정 연결을 끊으면 Spark의 접근 권한도 함께 사라집니다.',
    'Read the privacy policy': '개인정보 처리방침 보기',
    'Start': '오늘을',
    'your day.': '시작하세요.',
    'Works in your browser. Nothing to install.': '브라우저에서 바로. 설치할 것이 없습니다.',

    // ---- assistant page ----
    'Spark · Your assistant · Spark & Co': 'Spark · 나의 비서 · Spark & Co',
    'Spark is your personal assistant. Connect Microsoft 365 or Google and it tells you what matters today: priorities, meetings, email and messages, out loud.':
      'Spark는 나만의 비서입니다. Microsoft 365나 Google을 연결하면 오늘 중요한 일을 소리 내어 알려 드립니다. 우선순위, 회의, 이메일, 메시지까지.',
    'Your personal assistant for email, meetings and messages.': '이메일, 회의, 메시지를 위한 나만의 비서.',
    'Menu': '메뉴', 'Close': '닫기', 'Home': '홈', 'Assistant': '비서', 'Today': '오늘', 'Schedule': '일정',
    'Ask': '질문', 'Accounts': '계정', 'About': '소개', 'Settings': '설정',
    'Private · Read-only': '프라이빗 · 읽기 전용',
    'About Spark & Co': 'Spark & Co 소개',
    'Your day should begin with': '하루의 시작은',
    'clarity,': '명료하게,',
    'not clutter.': '어수선하지 않게.',
    'Who we are': '우리는',
    'Spark & Co builds calm, private tools for people with full inboxes and fuller days.':
      'Spark & Co는 메일함도 하루도 꽉 찬 사람들을 위해 차분하고 프라이빗한 도구를 만듭니다.',
    'What we make': '만드는 것',
    'Spark, a personal AI assistant. It reads your mail, calendars and work chats, then tells you what matters in thirty seconds.':
      '개인 AI 비서 Spark. 메일, 캘린더, 업무 채팅을 읽고 중요한 것을 30초 안에 알려 드립니다.',
    'Our promise': '우리의 약속',
    'Read-only access. Nothing stored on our servers. Your accounts stay yours, and only you see them.':
      '읽기 전용 권한만 씁니다. 서버에 아무것도 저장하지 않습니다. 계정은 온전히 당신의 것이고, 당신만 볼 수 있습니다.',
    'Start my day (S)': '하루 시작하기 (S)',
    'Your personal assistant': '나의 비서',
    'Connect your accounts below, then press the spark.': '아래에서 계정을 연결한 뒤 스파크를 누르세요.',
    'Press the spark. Your assistant will read your day.': '스파크를 누르세요. 비서가 하루를 읽어 드립니다.',
    'Scroll': '스크롤',
    'Today in numbers': '오늘의 숫자',
    'Emails': '이메일', 'Events': '일정', 'Messages': '메시지',
    'What': '오늘',
    'matters.': '중요한 일.',
    'The day,': '하루를,',
    'in order.': '순서대로.',
    'Earlier': '이전', 'Later': '다음', 'Today\'s events': '오늘 일정',
    'Correspondence': '메일과 메시지', 'Email': '이메일', 'Chat': '채팅',
    'Concierge': '컨시어지',
    'At your': '무엇이든',
    'service.': '물어보세요.',
    'Ask Spark anything': 'Spark에게 무엇이든 물어보세요',
    'Speak': '말하기', 'Send': '보내기',
    'Connected accounts': '연결된 계정',
    'Sign in with your work or school Microsoft account, or your Google account': '회사·학교 Microsoft 계정이나 Google 계정으로 로그인하세요',
    '© 2026 Spark & Co · Private · Read-only': '© 2026 Spark & Co · 프라이빗 · 읽기 전용',
    'Close settings': '설정 닫기',
    'Preferences': '환경설정', 'You': '나', 'Name': '이름', 'Used in your greeting': '인사말에 사용됩니다', 'Add name': '이름 입력',
    'Voice': '목소리', 'Voices come from your device': '기기에 설치된 목소리를 사용합니다', 'Automatic': '자동',
    'Speed': '속도', 'Slow': '느리게', 'Normal': '보통', 'Fast': '빠르게',
    'Read aloud': '소리 내어 읽기', 'Speak each update automatically': '새 소식을 자동으로 읽어 드립니다', 'Hear a sample': '샘플 듣기',
    'English': 'English', 'Korean': '한국어',
    'Start on open': '열 때 시작', 'Prepares your day when you open Spark': 'Spark를 열면 하루를 준비합니다',
    'Conversation': '대화', 'Clear': '지우기',
    'Read-only. Nothing stored on our servers.': '읽기 전용. 서버에 아무것도 저장하지 않습니다.',
    'Your sign-in stays in an encrypted cookie on this device.': '로그인 정보는 이 기기의 암호화된 쿠키에만 보관됩니다.',
    'Read': '읽기', 'Shortcuts': '단축키',
    'Changes save automatically': '변경 사항은 자동 저장됩니다', 'Saved': '저장됨',

    // ---- assistant messages (app.js) ----
    'Checking': '확인 중', 'Not set up yet': '아직 설정되지 않음', 'In use': '사용 중', 'Paused': '일시정지됨',
    'Not set up': '설정 안 됨', 'Disconnect': '연결 끊기', 'Connected': '연결됨',
    'Sign-in is not set up on this server yet': '이 서버에는 아직 로그인이 설정되지 않았습니다',
    'Built-in assistant': '기본 내장 비서',
    'Could not reach the Spark server.': 'Spark 서버에 연결할 수 없습니다.',
    'Could not disconnect. Try again.': '연결을 끊지 못했습니다. 다시 시도해 주세요.',
    'You’re all set.': '준비가 끝났습니다.',
    'Nothing yet.': '아직 없습니다.',
    'Your priorities appear once your assistant has read your day.': '비서가 하루를 읽으면 우선순위가 여기에 나타납니다.',
    'Your day appears here.': '하루 일정이 여기에 나타납니다.',
    'All clear.': '모두 처리됐습니다.',
    'Next': '다음',
    'Free.': '비어 있음.',
    'No engagements.': '일정이 없습니다.',
    'Nothing pressing.': '급한 메일이 없습니다.',
    'Nothing waiting.': '기다리는 메시지가 없습니다.',
    'Turn on at least one account below.': '아래에서 계정을 하나 이상 켜 주세요.',
    'Connect an account first.': '먼저 계정을 연결해 주세요.',
    'The AI service is not set up on this server yet.': '이 서버에는 아직 AI 서비스가 설정되지 않았습니다.',
    'Reading your day': '하루를 읽는 중',
    'Try again': '다시 시도',
    'Stop': '멈춤',
    'Connect an account below and I can read your day for you.': '아래에서 계정을 연결하면 하루를 읽어 드릴게요.',
    'Please try again.': '다시 시도해 주세요.',
    'Could not read your accounts. Try again.': '계정을 읽지 못했습니다. 다시 시도해 주세요.',
    'Too many requests. Try again later.': '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    'Request blocked.': '요청이 차단되었습니다.',
    'Outlook · Calendar · Teams': 'Outlook · 캘린더 · Teams',
    'Outlook · Calendar': 'Outlook · 캘린더',
    'Gmail · Calendar': 'Gmail · 캘린더',
    'For sign-in, open Spark in its own tab: ': '로그인하려면 Spark를 별도 탭에서 여세요: ',
    // cursor labels
    'MENU': '메뉴', 'ABOUT': '소개', 'CLOSE': '닫기', 'LISTEN': '듣기', 'NEXT': '다음', 'PREV': '이전',
    'SEND': '보내기', 'SPEAK': '말하기', 'START': '시작', 'CONNECT': '연결', 'PAUSE': '일시정지', 'RESUME': '다시 사용',
  };

  const readCookie = (k) => (document.cookie.match(new RegExp('(?:^|; )' + k + '=([^;]*)')) || [])[1] || '';
  let lang = '';
  try { const v = JSON.parse(localStorage.getItem('spark.lang')); if (v === 'ko' || v === 'en') lang = v; } catch { /* none saved */ }
  if (!lang) {
    const country = readCookie('spark_country').toUpperCase();
    if (country) lang = country === 'KR' ? 'ko' : 'en';
  }
  if (!lang) {
    const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']);
    lang = String(langs[0] || 'en').toLowerCase().startsWith('ko') ? 'ko' : 'en';
  }

  const t = (s) => (lang === 'ko' && Object.prototype.hasOwnProperty.call(KO, s) ? KO[s] : s);
  const setLang = (l) => {
    try { localStorage.setItem('spark.lang', JSON.stringify(l === 'ko' ? 'ko' : 'en')); } catch { /* storage unavailable */ }
    location.reload();
  };
  window.SparkI18n = { lang, t, setLang, locale: lang === 'ko' ? 'ko-KR' : 'en-US' };
  document.documentElement.lang = lang;

  if (lang === 'ko') {
    document.title = t(document.title);
    for (const m of document.querySelectorAll('meta[name="description"], meta[property="og:title"], meta[property="og:description"]')) {
      m.setAttribute('content', t(m.getAttribute('content')));
    }
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && /^(SCRIPT|STYLE)$/.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const raw = n.nodeValue;
      const key = raw.trim();
      if (!key || !Object.prototype.hasOwnProperty.call(KO, key)) continue;
      const lead = raw.match(/^\s*/)[0], tail = raw.match(/\s*$/)[0];
      n.nodeValue = lead + KO[key] + tail;
    }
    for (const el of document.querySelectorAll('[aria-label], [placeholder], [title], [alt], [data-cursor]')) {
      for (const a of ['aria-label', 'placeholder', 'title', 'alt', 'data-cursor']) {
        const v = el.getAttribute(a);
        if (v && Object.prototype.hasOwnProperty.call(KO, v)) el.setAttribute(a, KO[v]);
      }
    }
  }

  // Language switch buttons: <button data-lang-switch> shows the other language.
  for (const b of document.querySelectorAll('[data-lang-switch]')) {
    b.textContent = lang === 'ko' ? 'English' : '한국어';
    b.setAttribute('lang', lang === 'ko' ? 'en' : 'ko');
    b.addEventListener('click', () => setLang(lang === 'ko' ? 'en' : 'ko'));
  }
  document.documentElement.classList.remove('i18n-wait');
})();
