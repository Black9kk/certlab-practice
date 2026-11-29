(() => {
  'use strict';

  const STATE_PREFIX = 'certlab-progress-v1:';
  const MOCK_PREFIX = 'certlab-mock-v1:';
  const PAGE_SIZE = 35;
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const manifest = [
    { code: 'CCA-F', title: 'Claude Certified Architect · Foundations', category: 'Kiến trúc · Cơ bản', count: 309 },
    { code: 'CCAO-F', title: 'Claude Certified Associate · Foundations', category: 'Kiến thức tổng quan · Cơ bản', count: 193 },
    { code: 'CCAR-P', title: 'Claude Certified Architect · Professional', category: 'Kiến trúc · Chuyên sâu', count: 160 },
    { code: 'CCD-F', title: 'Claude Certified Developer · Foundations', category: 'Phát triển · Cơ bản', count: 155 },
  ];
  const mockProfiles = {
    'CCA-F': { officialCode: 'CCAR-F', current: 60, guideCurrent: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946250/Claude_Certified_Architect_-_Foundations_Exam_Guide.pdf' },
    'CCAO-F': { officialCode: 'CCAO-F', current: 60, updated: 70, guideCurrent: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946524/Claude_Certified_Associate_-_Foundations_Exam_Guide.pdf', guideUpdated: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946609/Claude_Certified_Associate_-_Foundations_Exam_Guide_Updated_Dec_7.pdf' },
    'CCAR-P': { officialCode: 'CCAR-P', current: 63, updated: 70, guideCurrent: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946331/Claude_Certified_Architect_-_Professional_Exam_Guide.pdf', guideUpdated: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946420/Claude_Certified_Architect_-_Professional_Exam_Guide_Updated_Dec_7.pdf' },
    'CCD-F': { officialCode: 'CCDV-F', current: 53, updated: 70, guideCurrent: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946716/Claude_Certified_Developer_-_Foundations_Exam_Guide.pdf', guideUpdated: 'https://cc.sj-cdn.net/instructor/6nizmqk8tpzpfjvt6qmmav7rh/public/1794946771/Claude_Certified_Developer_-_Foundations_Exam_Guide_Updated_Dec_7.pdf' },
  };
  let exam = null;
  let questions = [];
  let progress = { current: 0, items: {} };
  let filter = 'all';
  let mapPage = 0;
  let inlineError = '';
  let session = null;
  let practiceRequest = 0;
  let mock = null;
  let mockQuestions = [];
  let mockCode = null;
  let mockPage = 0;
  let mockTimer = null;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  }

  function fromBase64(value) {
    return Uint8Array.from(atob(value), character => character.charCodeAt(0));
  }

  async function deriveKey(passwordKey, config) {
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(config.salt), iterations: config.iterations },
      passwordKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
  }
  async function decryptBlob(blob, key) {
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(blob.iv) }, key, fromBase64(blob.ciphertext));
    return new TextDecoder().decode(bytes);
  }
  function isAuthenticated() { return !!session; }
  async function fetchData(filename, salt, cache) {
    const url = new URL('data/' + filename, document.baseURI);
    if (salt) url.searchParams.set('v', salt);
    const response = await fetch(url, { cache });
    if (!response.ok) throw new Error('network');
    return response.json();
  }
  async function loadBank(code) {
    const active = session;
    const filename = encodeURIComponent(code) + '.enc.json';
    async function read(key, salt, cache) {
      const blob = await fetchData(filename, salt, cache);
      return JSON.parse(await decryptBlob(blob, key));
    }
    try {
      return await read(active.key, active.salt, 'default');
    } catch (error) {
      if (error.name !== 'OperationError' || active !== session) throw error;
      // A new release can replace the encrypted files while a study tab stays open.
      const config = await fetchData('config.json', null, 'reload');
      const key = await deriveKey(active.passwordKey, config);
      const bank = await read(key, config.salt, 'reload');
      active.key = key;
      active.salt = config.salt;
      return bank;
    }
  }
  function showAuth() {
    if ($('#wordbook').open) $('#wordbook').close();
    if ($('#word-add').open) $('#word-add').close();
    $('#word-form').reset();
    $('#book-list').replaceChildren();
    $('#login-screen').hidden = false;
    $('#app-screen').hidden = true;
    $('#password').value = '';
  }
  function showApp() {
    $('#login-screen').hidden = true;
    $('#app-screen').hidden = false;
    $('#dashboard').hidden = false;
    $('#practice').hidden = true;
    $('#mock-setup').hidden = true;
    $('#mock-exam').hidden = true;
    renderDashboard();
    const code = location.hash.slice(1);
    if (manifest.some(item => item.code === code)) openExam(code);
    else if (code.startsWith('mock/') && manifest.some(item => item.code === code.slice(5))) openMock(code.slice(5));
  }

  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const username = $('#username').value.trim();
    const password = $('#password').value;
    const error = $('#login-error');
    let valid = false;
    if (username === 'admin' && password) try {
      const config = await fetchData('config.json', null, 'no-cache');
      const passwordKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
      const candidateKey = await deriveKey(passwordKey, config);
      const check = await fetchData('check.enc.json', config.salt, 'no-cache');
      valid = await decryptBlob(check, candidateKey) === 'certlab-v1-auth';
      if (valid) session = { key: candidateKey, salt: config.salt, passwordKey };
    } catch (failure) {
      if (failure.message === 'network' || failure instanceof TypeError) {
        error.textContent = 'Không tải được dữ liệu mã hóa. Kiểm tra kết nối rồi thử lại.';
        error.hidden = false;
        return;
      }
    }
    if (!valid) {
      error.textContent = 'Tên đăng nhập hoặc mật khẩu không đúng.';
      error.hidden = false;
      return;
    }
    error.hidden = true;
    $('#password').value = '';
    showApp();
  });
  $('#logout-button').addEventListener('click', () => {
    session = null;
    exam = null;
    mock = null;
    mockQuestions = [];
    mockCode = null;
    clearInterval(mockTimer);
    location.hash = '';
    showAuth();
  });
  $('#home-link').addEventListener('click', closeExam);
  $('#back-button').addEventListener('click', closeExam);

  const book = $('#wordbook');
  const certificate = $('#book-cert');
  const addDialog = $('#word-add');
  const addCertificate = $('#word-cert');
  const word = $('#book-word');
  const meaning = $('#book-meaning');
  const bookStatus = $('#book-status');
  manifest.forEach(entry => certificate.add(new Option(entry.title, entry.code)));
  manifest.forEach(entry => addCertificate.add(new Option(entry.title, entry.code)));

  function termKey(term) { return term.trim().normalize('NFC').toLowerCase(); }
  function bookStorageKey(code) { return 'certlab-wordbook-v1:' + code; }
  function readWords(code) {
    const entries = JSON.parse(localStorage.getItem(bookStorageKey(code)) || '[]');
    if (!Array.isArray(entries) || entries.some(e => typeof e?.term !== 'string' || typeof e.meaning !== 'string')) {
      throw new Error('Invalid wordbook');
    }
    return entries;
  }
  function renderWordbook() {
    const list = $('#book-list');
    list.replaceChildren();
    try {
      const entries = readWords(certificate.value);
      $('#book-count').textContent = `Từ đã lưu (${entries.length})`;
      for (const entry of entries) {
        const row = document.createElement('li');
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'book-entry';
        edit.title = 'Chỉnh sửa nghĩa';
        const term = document.createElement('strong');
        term.textContent = entry.term;
        const definition = document.createElement('span');
        definition.textContent = entry.meaning;
        edit.append(term, definition);
        edit.addEventListener('click', () => {
          addCertificate.value = certificate.value;
          word.value = entry.term;
          meaning.value = entry.meaning;
          book.close();
          addDialog.showModal();
          meaning.focus();
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'text-button';
        remove.textContent = 'Xóa';
        remove.setAttribute('aria-label', 'Xóa từ ' + entry.term);
        remove.addEventListener('click', () => {
          if (!confirm(`Xóa “${entry.term}” khỏi sổ từ vựng này?`)) return;
          try {
            const remaining = readWords(certificate.value).filter(e => termKey(e.term) !== termKey(entry.term));
            localStorage.setItem(bookStorageKey(certificate.value), JSON.stringify(remaining));
            bookStatus.textContent = 'Đã xóa từ.';
            renderWordbook();
          } catch { bookStatus.textContent = 'Không xóa được từ trong bộ nhớ trình duyệt.'; }
        });
        row.append(edit, remove);
        list.append(row);
      }
    } catch {
      $('#book-count').textContent = 'Từ đã lưu';
      bookStatus.textContent = 'Không đọc được sổ từ vựng trên trình duyệt này.';
    }
  }
  function selectedQuestionText(container) {
    const selection = window.getSelection();
    if (!container || !selection || selection.isCollapsed || !container.contains(selection.anchorNode) || !container.contains(selection.focusNode)) return '';
    return selection.toString().trim();
  }
  const opener = $('#word-add-open');
  let pickedTerm = '';
  function captureTerm() {
    const panel = !$('#practice').hidden ? $('#question-panel') : !$('#mock-exam').hidden ? $('#mock-question-panel') : null;
    return selectedQuestionText(panel);
  }
  opener.addEventListener('pointerdown', () => { pickedTerm = captureTerm(); });
  opener.addEventListener('click', () => {
    const current = !$('#practice').hidden ? exam?.code : !$('#mock-exam').hidden || !$('#mock-setup').hidden ? mockCode : null;
    $('#word-form').reset();
    if (current) addCertificate.value = current;
    $('#word-status').textContent = '';
    const selection = pickedTerm || captureTerm();
    pickedTerm = '';
    if (selection && selection.length <= word.maxLength) {
      word.value = selection;
      try { meaning.value = readWords(addCertificate.value).find(e => termKey(e.term) === termKey(selection))?.meaning || ''; }
      catch { meaning.value = ''; }
    }
    addDialog.showModal();
    (word.value ? meaning : word).focus();
  });
  $('#word-add-close').addEventListener('click', () => addDialog.close());
  addCertificate.addEventListener('change', () => {
    meaning.value = '';
    $('#word-status').textContent = '';
  });
  $('#wordbook-open').addEventListener('click', () => {
    const current = !$('#practice').hidden ? exam?.code : !$('#mock-exam').hidden || !$('#mock-setup').hidden ? mockCode : null;
    if (current) certificate.value = current;
    bookStatus.textContent = '';
    renderWordbook();
    book.showModal();
  });
  $('#wordbook-close').addEventListener('click', () => book.close());
  certificate.addEventListener('change', () => {
    bookStatus.textContent = '';
    renderWordbook();
  });
  $('#word-form').addEventListener('submit', event => {
    event.preventDefault();
    const entry = { term: word.value.trim(), meaning: meaning.value.trim() };
    if (!entry.term || !entry.meaning) {
      $('#word-status').textContent = 'Hãy nhập cả từ tiếng Anh và nghĩa tiếng Việt.';
      return;
    }
    try {
      const entries = readWords(addCertificate.value);
      const index = entries.findIndex(e => termKey(e.term) === termKey(entry.term));
      if (index < 0) entries.unshift(entry);
      else entries[index] = entry;
      const savedCertificate = addCertificate.value;
      localStorage.setItem(bookStorageKey(savedCertificate), JSON.stringify(entries));
      $('#word-form').reset();
      addCertificate.value = savedCertificate;
      certificate.value = savedCertificate;
      renderWordbook();
      $('#word-status').textContent = index < 0 ? `Đã lưu “${entry.term}”.` : `Đã cập nhật “${entry.term}”.`;
      word.focus();
    } catch { $('#word-status').textContent = 'Không lưu được từ. Kiểm tra bộ nhớ trình duyệt rồi thử lại.'; }
  });

  function readProgress(code) {
    try {
      const value = JSON.parse(localStorage.getItem(STATE_PREFIX + code) || '{}');
      return { current: Number.isInteger(value.current) ? value.current : 0, items: value.items && typeof value.items === 'object' ? value.items : {} };
    } catch { return { current: 0, items: {} }; }
  }
  function saveProgress() {
    try { localStorage.setItem(STATE_PREFIX + exam.code, JSON.stringify(progress)); }
    catch { inlineError = 'Không lưu được tiến độ trên trình duyệt này.'; }
  }
  function item(index) { return progress.items[questions[index].id] || {}; }
  function selected(index) { return Array.isArray(item(index).selected) ? item(index).selected : []; }
  function checked(index) { return !!item(index).checked; }
  function correct(index) {
    const a = selected(index);
    const b = questions[index].correct;
    return a.length === b.length && a.every(value => b.includes(value));
  }
  function stats() {
    let answered = 0, right = 0, wrong = 0, flagged = 0;
    questions.forEach((_, index) => {
      if (selected(index).length) answered++;
      if (checked(index)) correct(index) ? right++ : wrong++;
      if (item(index).flagged) flagged++;
    });
    return { answered, right, wrong, flagged, unanswered: questions.length - answered };
  }

  function renderDashboard() {
    $('#exam-list').innerHTML = manifest.map(entry => {
      const stored = readProgress(entry.code);
      const done = Object.values(stored.items).filter(value => Array.isArray(value.selected) && value.selected.length).length;
      const percent = Math.round(done * 100 / entry.count);
      const savedMock = readMock(entry.code);
      const mockLabel = savedMock && !savedMock.submittedAt ? Date.now() >= savedMock.deadline ? 'Xem kết quả' : 'Tiếp tục thi thử' : 'Thi thử';
      const lastResult = savedMock?.submittedAt ? `<div class="exam-last-score">Lần thi thử gần nhất: ${scoreMock(savedMock).right}/${savedMock.questionIds.length} câu đúng</div>` : '';
      return `<article class="exam-card"><div class="exam-card-top"><span class="exam-code">${entry.code}</span><span class="exam-count">${entry.count} câu hỏi</span></div><h2>${escapeHtml(entry.title)}</h2><p>${escapeHtml(entry.category)}</p><div class="exam-card-bottom"><div class="exam-progress"><div class="exam-progress-label"><span>Tiến độ</span><strong>${percent}%</strong></div><div class="exam-progress-track"><div style="width:${percent}%"></div></div></div><div class="exam-card-actions"><button class="card-open" type="button" data-open-exam="${entry.code}">${done ? 'Tiếp tục học' : 'Luyện từng câu'} →</button><button class="card-mock" type="button" data-open-mock="${entry.code}">${mockLabel}</button></div>${lastResult}</div></article>`;
    }).join('');
  }
  $('#exam-list').addEventListener('click', event => {
    const mockButton = event.target.closest('[data-open-mock]');
    if (mockButton) { openMock(mockButton.dataset.openMock); return; }
    const button = event.target.closest('[data-open-exam]');
    if (button) openExam(button.dataset.openExam);
  });

  async function openExam(code) {
    if (!isAuthenticated()) return showAuth();
    const found = manifest.find(entry => entry.code === code);
    if (!found) return;
    const request = ++practiceRequest;
    mockCode = null;
    mock = null;
    exam = found;
    questions = [];
    clearInterval(mockTimer);
    $('#dashboard').hidden = true;
    $('#practice').hidden = false;
    $('#mock-setup').hidden = true;
    $('#mock-exam').hidden = true;
    $('#practice-title').textContent = found.title;
    $('#practice-category').textContent = found.category.toUpperCase();
    $('#question-panel').innerHTML = '<div class="question-card loading">Đang tải bộ câu hỏi…</div>';
    location.hash = code;
    try {
      const loaded = await loadBank(code);
      if (exam !== found || request !== practiceRequest) return;
      questions = loaded;
      progress = readProgress(code);
      progress.current = Math.min(Math.max(progress.current, 0), questions.length - 1);
      filter = 'all';
      mapPage = Math.floor(progress.current / PAGE_SIZE);
      inlineError = '';
      renderPractice();
    } catch (error) {
      if (exam !== found || request !== practiceRequest) return;
      const detail = error.name === 'OperationError' ? 'Không giải mã được bộ đề. Hãy đăng nhập lại rồi mở bộ đề.' : 'Hãy thử tải lại bộ đề. Tiến độ của bạn vẫn được giữ trong trình duyệt.';
      $('#question-panel').innerHTML = `<div class="question-card empty"><h2>Không tải được bộ đề</h2><p>${detail}</p><button class="button primary" type="button" id="retry-load">Thử lại</button></div>`;
      $('#retry-load').addEventListener('click', () => openExam(code));
    }
  }
  function closeExam() {
    exam = null;
    questions = [];
    mock = null;
    mockQuestions = [];
    mockCode = null;
    clearInterval(mockTimer);
    location.hash = '';
    $('#practice').hidden = true;
    $('#mock-setup').hidden = true;
    $('#mock-exam').hidden = true;
    $('#dashboard').hidden = false;
    renderDashboard();
  }
  window.addEventListener('hashchange', () => {
    if (!isAuthenticated()) return;
    const code = location.hash.slice(1);
    if (!code && (exam || mockCode)) closeExam();
    else if (manifest.some(entry => entry.code === code) && exam?.code !== code) openExam(code);
    else if (code.startsWith('mock/') && manifest.some(entry => entry.code === code.slice(5)) && mockCode !== code.slice(5)) openMock(code.slice(5));
  });

  function visibleIndices() {
    return questions.map((_, index) => index).filter(index => {
      if (filter === 'incorrect') return checked(index) && !correct(index);
      if (filter === 'flagged') return !!item(index).flagged;
      if (filter === 'unanswered') return !selected(index).length;
      return true;
    });
  }
  function renderPractice() {
    if (!questions.length) return;
    const summary = stats();
    $('#answered-count').textContent = summary.answered;
    $('#total-count').textContent = questions.length;
    $('#correct-count').textContent = summary.right;
    $('#incorrect-count').textContent = summary.wrong;
    $('#progress-fill').style.width = `${summary.answered * 100 / questions.length}%`;
    $('#map-total').textContent = `${questions.length} câu hỏi`;
    $('#filter-all-count').textContent = questions.length;
    $('#filter-incorrect-count').textContent = summary.wrong;
    $('#filter-flagged-count').textContent = summary.flagged;
    $('#filter-unanswered-count').textContent = summary.unanswered;
    $$('.filters [data-filter]').forEach(button => { button.classList.toggle('active', button.dataset.filter === filter); button.setAttribute('aria-pressed', button.dataset.filter === filter); });
    renderMap();
    renderQuestion();
  }
  function renderMap() {
    const indices = visibleIndices();
    const pageCount = Math.max(1, Math.ceil(indices.length / PAGE_SIZE));
    mapPage = Math.min(Math.max(mapPage, 0), pageCount - 1);
    $('#map-status').textContent = `Hiển thị ${indices.length}/${questions.length} câu`;
    $('#map-page').textContent = `${mapPage + 1} / ${pageCount}`;
    $('#map-prev').disabled = mapPage === 0;
    $('#map-next').disabled = mapPage === pageCount - 1;
    $('#question-map').innerHTML = indices.length ? indices.slice(mapPage * PAGE_SIZE, (mapPage + 1) * PAGE_SIZE).map(index => {
      const classes = [index === progress.current ? 'current' : '', checked(index) ? (correct(index) ? 'correct' : 'incorrect') : selected(index).length ? 'answered' : '', item(index).flagged ? 'flagged' : ''].join(' ');
      return `<button type="button" data-index="${index}" class="${classes}" aria-label="Câu ${index + 1}${checked(index) ? correct(index) ? ', đúng' : ', sai' : selected(index).length ? ', đã chọn' : ', chưa trả lời'}" aria-current="${index === progress.current ? 'step' : 'false'}">${index + 1}</button>`;
    }).join('') : '<p class="empty-map">Không có câu phù hợp.</p>';
  }
  function renderQuestion() {
    const index = progress.current;
    const question = questions[index];
    const values = selected(index);
    const result = checked(index);
    const isRight = result && correct(index);
    const rightLabels = question.correct.map(key => question.options.find(option => option.key === key)?.number).join(', ');
    const correctOptions = question.options.filter(option => question.correct.includes(option.key));
    const translatedAnswers = (question.answerTranslations || []).map((answer, answerIndex) => {
      const cleanAnswer = answer.replace(/^\s*\d+[.)]\s+/, '').trim();
      return `<li><span class="study-answer-number">${correctOptions[answerIndex]?.number ?? answerIndex + 1}</span><span>${escapeHtml(cleanAnswer)}</span></li>`;
    }).join('');
    const studyHtml = result ? `<section class="study-review" aria-label="Bản dịch và giải thích đáp án"><div class="study-heading"><h3>Hiểu đề và đáp án</h3><span>EN → VI</span></div><div class="study-translation"><h4>Bản dịch đề bài</h4><p>${escapeHtml(question.translation || '').replace(/\n/g, '<br>')}</p></div>${translatedAnswers ? `<div class="study-answer"><h4>Đáp án đúng bằng tiếng Việt</h4><ol>${translatedAnswers}</ol></div>` : ''}<div class="study-reason"><h4>Vì sao chọn đáp án này?</h4>${question.studyExplanation ? `<p>${escapeHtml(question.studyExplanation)}</p>` : `<div class="rich-text">${question.explanation}</div>`}</div>${question.studyCaveat ? `<p class="study-caveat"><strong>Lưu ý về đề gốc:</strong> ${escapeHtml(question.studyCaveat)}</p>` : ''}${question.studyExplanation ? `<details class="study-original"><summary>Xem lời giải gốc</summary><div class="rich-text">${question.explanation}</div></details>` : ''}</section>` : '';
    $('#question-panel').innerHTML = `<article class="question-card"><div class="question-top"><span class="question-kind">${question.limit > 1 ? `Chọn tối đa ${question.limit} đáp án` : 'Chọn một đáp án'}</span><div class="question-tools"><button class="tool-button ${item(index).flagged ? 'flagged' : ''}" id="flag-button" type="button">${item(index).flagged ? '⚑ Bỏ đánh dấu' : '⚑ Đánh dấu'}</button><button class="tool-button" id="reset-question" type="button">↺ Làm lại câu này</button></div></div><div class="question-title-row"><span class="question-number">${index + 1}</span><div class="rich-text">${question.prompt}</div></div><p class="selection-hint">${result ? 'Đã kiểm tra đáp án' : question.limit > 1 ? `Chọn ${question.correct.length} đáp án phù hợp · Đã chọn ${values.length}/${question.limit}` : 'Chọn 1 đáp án rồi kiểm tra'}</p><div class="options" role="group" aria-label="Các lựa chọn">${question.options.map(option => {
      const chosen = values.includes(option.key);
      const good = result && question.correct.includes(option.key);
      const bad = result && chosen && !good;
      const status = good ? 'Đúng' : bad ? 'Sai' : '';
      return `<button type="button" class="option ${question.limit > 1 ? 'multi' : ''} ${chosen ? 'selected' : ''} ${good ? 'correct' : ''} ${bad ? 'wrong' : ''}" data-option="${option.key}" aria-pressed="${chosen}" ${result ? 'disabled' : ''}><span class="option-marker">${chosen || good ? '✓' : ''}</span><span class="option-index">${option.number}</span><span class="option-content rich-text">${option.html}</span><span class="option-status">${status}</span></button>`;
    }).join('')}</div>${result ? `<div class="feedback ${isRight ? '' : 'wrong'}" role="status"><strong>${isRight ? '✓ Chính xác!' : '✕ Chưa đúng.'}</strong><div class="feedback-answer">Đáp án đúng: ${rightLabels}</div></div>` : ''}${studyHtml}${inlineError ? `<p class="inline-error" role="alert">${escapeHtml(inlineError)}</p>` : ''}<div class="question-actions"><button id="previous-button" class="button subtle" type="button" ${index === 0 ? 'disabled' : ''}>← Câu trước</button><div class="action-right">${result ? `<button id="next-button" class="button primary" type="button" ${index === questions.length - 1 ? 'disabled' : ''}>Câu tiếp theo →</button>` : `<button id="check-button" class="button primary" type="button">Kiểm tra đáp án</button>`}</div></div></article>`;
  }
  function updateItem(patch) {
    const id = questions[progress.current].id;
    progress.items[id] = { ...item(progress.current), ...patch };
    saveProgress();
    renderPractice();
  }
  function moveTo(index) {
    if (index < 0 || index >= questions.length) return;
    progress.current = index;
    if (filter === 'all') mapPage = Math.floor(index / PAGE_SIZE);
    else mapPage = Math.floor(visibleIndices().indexOf(index) / PAGE_SIZE);
    inlineError = '';
    saveProgress();
    renderPractice();
    $('#question-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#question-panel').addEventListener('click', event => {
    const option = event.target.closest('[data-option]');
    if (option && selectedQuestionText(option)) return;
    if (option && !checked(progress.current)) {
      const value = option.dataset.option;
      const old = selected(progress.current);
      const limit = questions[progress.current].limit;
      let next;
      if (limit === 1) next = [value];
      else if (old.includes(value)) next = old.filter(item => item !== value);
      else if (old.length < limit) next = [...old, value];
      else { inlineError = `Chỉ chọn tối đa ${limit} đáp án. Bỏ một lựa chọn trước khi chọn đáp án khác.`; renderQuestion(); return; }
      inlineError = '';
      updateItem({ selected: next });
      return;
    }
    if (event.target.closest('#check-button')) {
      if (!selected(progress.current).length) { inlineError = 'Hãy chọn ít nhất một đáp án trước khi kiểm tra.'; renderQuestion(); return; }
      inlineError = '';
      updateItem({ checked: true });
      return;
    }
    if (event.target.closest('#reset-question')) {
      delete progress.items[questions[progress.current].id];
      inlineError = '';
      saveProgress();
      renderPractice();
      return;
    }
    if (event.target.closest('#flag-button')) { updateItem({ flagged: !item(progress.current).flagged }); return; }
    if (event.target.closest('#previous-button')) moveTo(progress.current - 1);
    if (event.target.closest('#next-button')) moveTo(progress.current + 1);
  });
  $('#question-map').addEventListener('click', event => {
    const button = event.target.closest('[data-index]');
    if (button) moveTo(Number(button.dataset.index));
  });
  $$('.filters [data-filter]').forEach(button => button.addEventListener('click', () => { filter = button.dataset.filter; mapPage = 0; renderPractice(); }));
  $('#map-prev').addEventListener('click', () => { mapPage--; renderMap(); });
  $('#map-next').addEventListener('click', () => { mapPage++; renderMap(); });
  $('#reset-all-button').addEventListener('click', () => {
    if (!exam || !confirm(`Đặt lại toàn bộ ${questions.length} câu trong bộ đề này? Mọi lựa chọn, kết quả và đánh dấu sẽ bị xóa.`)) return;
    progress = { current: 0, items: {} };
    filter = 'all';
    mapPage = 0;
    inlineError = '';
    saveProgress();
    renderPractice();
  });

  function readMock(code) {
    try {
      const value = JSON.parse(localStorage.getItem(MOCK_PREFIX + code) || 'null');
      return value && Array.isArray(value.questionIds) && value.questionIds.length && Number.isFinite(value.deadline) && value.answers && typeof value.answers === 'object' ? value : null;
    } catch { return null; }
  }
  function saveMock() {
    try { localStorage.setItem(MOCK_PREFIX + mockCode, JSON.stringify(mock)); }
    catch { $('#mock-question-panel').innerHTML = '<div class="question-card empty">Không lưu được bài thi trên trình duyệt này. Hãy bật bộ nhớ trình duyệt rồi thử lại.</div>'; }
  }
  function scoreMock(state) { return state.result || { right: 0, wrong: 0, unanswered: 0 }; }
  function defaultMockVersion() { return Date.now() >= Date.parse('2026-12-06T17:00:00Z') ? 'updated' : 'current'; }
  function selectedMockVersion() { return $('input[name="mock-version"]:checked')?.value || 'current'; }
  function mockOfficialCount() {
    const profile = mockProfiles[mockCode];
    const version = profile.updated && selectedMockVersion() === 'updated' ? 'updated' : 'current';
    return version === 'updated' ? profile.updated : profile.current;
  }
  function mockMinutes(count) { return Math.max(1, Math.ceil(120 * count / mockOfficialCount())); }
  function updateMockSetupDetails() {
    const count = Number($('#mock-question-count').value);
    const validCount = Number.isInteger(count) && count >= 1 && count <= mockOfficialCount();
    $('#mock-setup-count').textContent = validCount ? count : '—';
    $('#mock-setup-minutes').textContent = validCount ? mockMinutes(count) : '—';
    $$('.mock-presets [data-mock-preset]').forEach(button => button.classList.toggle('active', button.dataset.mockPreset === 'full' ? count === mockOfficialCount() : count !== mockOfficialCount() && Number(button.dataset.mockPreset) === count));
    $('#mock-setup-error').hidden = true;
  }
  function updateMockSetupProfile(resetCount = false) {
    const profile = mockProfiles[mockCode];
    const version = profile.updated && selectedMockVersion() === 'updated' ? 'updated' : 'current';
    const countInput = $('#mock-question-count');
    const previousMax = Number(countInput.max);
    const wasFull = !countInput.value || Number(countInput.value) === previousMax;
    countInput.max = mockOfficialCount();
    if (resetCount || wasFull) countInput.value = mockOfficialCount();
    else if (Number(countInput.value) > mockOfficialCount()) countInput.value = mockOfficialCount();
    $('#mock-guide-link').href = version === 'updated' ? profile.guideUpdated : profile.guideCurrent;
    $('#mock-profile-note').textContent = version === 'updated' ? 'Bài thi thật gồm 70 câu, trong đó 10 câu không tính điểm và không được đánh dấu. Đề thi thử chấm tất cả các câu bạn chọn.' : mockCode === 'CCA-F' ? 'Bài thi thật gồm 4 tình huống, mỗi tình huống 15 câu. Đề thi thử trộn câu từ ngân hàng hiện có.' : '';
    updateMockSetupDetails();
  }
  function renderMockSetup(code) {
    const found = manifest.find(entry => entry.code === code);
    const profile = mockProfiles[code];
    const previous = readMock(code);
    $('#dashboard').hidden = true;
    $('#practice').hidden = true;
    $('#mock-exam').hidden = true;
    $('#mock-setup').hidden = false;
    $('#mock-setup-title').textContent = found.title;
    $('#mock-setup-intro').textContent = profile.updated ? `Mã bài thi chính thức: ${profile.officialCode}. Chọn phiên bản theo ngày thi của bạn.` : `Mã bài thi chính thức: ${profile.officialCode}.`;
    $('#mock-version-field').hidden = !profile.updated;
    $('#mock-current-count').textContent = `${profile.current} câu`;
    $('#mock-updated-count').textContent = profile.updated ? `${profile.updated} câu` : '';
    $(`input[name="mock-version"][value="${profile.updated ? previous?.version || defaultMockVersion() : 'current'}"]`).checked = true;
    updateMockSetupProfile(true);
    $('#mock-question-count').value = Math.min(previous?.questionIds.length || mockOfficialCount(), mockOfficialCount());
    $('#mock-range-start').max = found.count;
    $('#mock-range-end').max = found.count;
    $('#mock-range-start').value = previous?.sourceStart || 1;
    $('#mock-range-end').value = previous?.sourceEnd || found.count;
    $('#mock-range-total').textContent = `Ngân hàng ${found.count} câu; số thứ tự như trong bộ luyện từng câu.`;
    $('#mock-shuffle-answers').checked = !!previous?.shuffleAnswers;
    updateMockSetupDetails();
    $('#mock-last-result').hidden = !previous?.submittedAt;
    $('#mock-review-last').hidden = !previous?.submittedAt;
    if (previous?.submittedAt) $('#mock-last-result').textContent = `Lần trước: ${scoreMock(previous).right}/${previous.questionIds.length} câu đúng. Bạn có thể xem lại hoặc tạo đề ngẫu nhiên mới.`;
  }
  function openMock(code) {
    if (!isAuthenticated()) return showAuth();
    if (!mockProfiles[code]) return;
    exam = null;
    questions = [];
    mockCode = code;
    clearInterval(mockTimer);
    location.hash = `mock/${code}`;
    const previous = readMock(code);
    if (previous && !previous.submittedAt) resumeMock(previous);
    else renderMockSetup(code);
  }
  function shuffledMockPool(bank, rangeStart, rangeEnd) {
    const seen = new Set();
    const pool = bank.slice(rangeStart - 1, rangeEnd).filter(question => {
      const text = question.prompt.includes('<img') ? question.id : question.prompt.replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (seen.has(text) || question.options.every(option => /^Option [A-D]$/.test(option.html.replace(/<[^>]*>/g, '').trim()))) return false;
      seen.add(text);
      return true;
    });
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool;
  }
  async function startMock() {
    const code = mockCode;
    const profile = mockProfiles[code];
    const version = profile.updated && selectedMockVersion() === 'updated' ? 'updated' : 'current';
    const count = Number($('#mock-question-count').value);
    const rangeStart = Number($('#mock-range-start').value);
    const rangeEnd = Number($('#mock-range-end').value);
    const bankCount = manifest.find(entry => entry.code === code).count;
    const error = $('#mock-setup-error');
    if (!Number.isInteger(count) || count < 1 || count > mockOfficialCount()) {
      error.textContent = `Chọn từ 1 đến ${mockOfficialCount()} câu cho phiên bản bài thi này.`;
      error.hidden = false;
      return;
    }
    if (!Number.isInteger(rangeStart) || !Number.isInteger(rangeEnd) || rangeStart < 1 || rangeEnd > bankCount || rangeStart > rangeEnd) {
      error.textContent = `Khoảng câu phải nằm từ 1 đến ${bankCount}, với số bắt đầu không lớn hơn số kết thúc.`;
      error.hidden = false;
      return;
    }
    if (count > rangeEnd - rangeStart + 1) {
      error.textContent = `Khoảng câu ${rangeStart}–${rangeEnd} chỉ có ${rangeEnd - rangeStart + 1} vị trí. Hãy giảm số câu hoặc mở rộng khoảng.`;
      error.hidden = false;
      return;
    }
    error.hidden = true;
    const button = $('#mock-start-button');
    button.disabled = true;
    button.textContent = 'Đang tạo đề…';
    try {
      const bank = await loadBank(code);
      if (mockCode !== code) return;
      const pool = shuffledMockPool(bank, rangeStart, rangeEnd);
      if (pool.length < count) throw new Error(`Trong khoảng câu ${rangeStart}–${rangeEnd} chỉ có ${pool.length} câu dùng được sau khi bỏ câu trùng hoặc thiếu nội dung. Hãy giảm số câu hoặc mở rộng khoảng.`);
      const previousIds = new Set(readMock(code)?.questionIds || []);
      const ordered = [...pool.filter(question => !previousIds.has(question.id)), ...pool.filter(question => previousIds.has(question.id))];
      mockQuestions = ordered.slice(0, count);
      const startedAt = Date.now();
      const shuffleAnswers = $('#mock-shuffle-answers').checked;
      const optionOrders = {};
      if (shuffleAnswers) mockQuestions.forEach(question => {
        const keys = question.options.map(option => option.key);
        for (let i = keys.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [keys[i], keys[j]] = [keys[j], keys[i]];
        }
        if (keys.length > 1 && keys.every((key, index) => key === question.options[index].key)) [keys[0], keys[1]] = [keys[1], keys[0]];
        optionOrders[question.id] = keys;
      });
      const minutes = mockMinutes(count);
      mock = { version, questionIds: mockQuestions.map(question => question.id), sourceStart: rangeStart, sourceEnd: rangeEnd, shuffleAnswers, optionOrders, minutes, startedAt, deadline: startedAt + minutes * 60000, current: 0, answers: {}, flags: {}, submittedAt: null, result: null };
      mockPage = 0;
      saveMock();
      showMockExam();
    } catch (cause) {
      error.textContent = cause.message?.startsWith('Trong khoảng câu') ? cause.message : 'Không tạo được đề thi thử. Kiểm tra kết nối rồi thử lại.';
      error.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = 'Bắt đầu thi thử →';
    }
  }
  async function resumeMock(saved) {
    const code = mockCode;
    $('#dashboard').hidden = true;
    $('#practice').hidden = true;
    $('#mock-setup').hidden = true;
    $('#mock-exam').hidden = false;
    $('#mock-question-panel').innerHTML = '<div class="question-card loading">Đang mở đề thi thử…</div>';
    try {
      const bank = await loadBank(code);
      if (mockCode !== code) return;
      const byId = new Map(bank.map(question => [question.id, question]));
      mockQuestions = saved.questionIds.map(id => byId.get(id));
      if (mockQuestions.some(question => !question)) throw new Error('missing question');
      mock = saved;
      mock.current = Math.min(Math.max(mock.current || 0, 0), mockQuestions.length - 1);
      mockPage = Math.floor(mock.current / PAGE_SIZE);
      showMockExam();
    } catch {
      $('#mock-question-panel').innerHTML = '<div class="question-card empty">Không mở được đề thi thử đã lưu. Kiểm tra kết nối rồi tải lại trang.</div>';
    }
  }
  function showMockExam() {
    $('#dashboard').hidden = true;
    $('#practice').hidden = true;
    $('#mock-setup').hidden = true;
    $('#mock-exam').hidden = false;
    $('#mock-title').textContent = manifest.find(entry => entry.code === mockCode).title;
    $('#mock-official-code').textContent = mockProfiles[mockCode].officialCode;
    clearInterval(mockTimer);
    if (!mock.submittedAt) mockTimer = setInterval(updateMockTimer, 1000);
    renderMock();
  }
  function formatClock(seconds) {
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function updateMockTimer() {
    if (!mock || mock.submittedAt) return;
    const now = Date.now();
    const seconds = Math.max(0, Math.ceil((mock.deadline - now) / 1000));
    $('#mock-timer').textContent = formatClock(seconds);
    $('#mock-timer').classList.toggle('urgent', seconds <= 300);
    if (!seconds) submitMock(true);
  }
  function mockAnswer(index) { return Array.isArray(mock.answers[mockQuestions[index].id]) ? mock.answers[mockQuestions[index].id] : []; }
  function mockCorrect(index) {
    const answer = mockAnswer(index);
    const correctKeys = mockQuestions[index].correct;
    return answer.length === correctKeys.length && answer.every(key => correctKeys.includes(key));
  }
  function mockStats() {
    let answered = 0, right = 0;
    mockQuestions.forEach((_, index) => {
      if (mockAnswer(index).length) answered++;
      if (mockCorrect(index)) right++;
    });
    return { answered, right, wrong: answered - right, unanswered: mockQuestions.length - answered };
  }
  function submitMock(automatic = false) {
    if (!mock || mock.submittedAt) return;
    const result = mockStats();
    if (!automatic && !confirm(`Nộp bài thi thử? ${result.unanswered} câu chưa trả lời. Sau khi nộp, bạn sẽ xem được đáp án và bản dịch.`)) return;
    mock.submittedAt = Date.now();
    mock.timedOut = automatic;
    mock.result = result;
    clearInterval(mockTimer);
    saveMock();
    renderMock();
  }
  function renderMock() {
    if (!mock || !mockQuestions.length) return;
    const result = mock.submittedAt ? scoreMock(mock) : mockStats();
    $('#mock-progress-text').textContent = `${result.answered}/${mockQuestions.length} câu đã trả lời`;
    $('#mock-progress-fill').style.width = `${result.answered / mockQuestions.length * 100}%`;
    $('#mock-map-total').textContent = `${mockQuestions.length} câu hỏi`;
    $('#mock-submit-button').hidden = !!mock.submittedAt;
    $('#mock-new-button').hidden = !mock.submittedAt;
    $('#mock-summary').hidden = !mock.submittedAt;
    $('#mock-legend-answered').hidden = !!mock.submittedAt;
    $('#mock-legend-correct').hidden = !mock.submittedAt;
    $('#mock-legend-incorrect').hidden = !mock.submittedAt;
    $('#mock-map-help').textContent = mock.submittedAt ? 'Chọn số câu để xem đáp án và bản dịch.' : 'Chọn số câu để chuyển nhanh. Chấm điểm sau khi nộp bài.';
    if (mock.submittedAt) {
      const seconds = Math.floor(Math.max(0, Math.min(mock.submittedAt, mock.deadline) - mock.startedAt) / 1000);
      $('#mock-timer').classList.remove('urgent');
      $('#mock-timer').textContent = mock.timedOut ? 'Hết giờ' : 'Đã nộp';
      $('#mock-summary').innerHTML = `<strong>${result.right}/${mockQuestions.length} câu đúng · ${Math.round(result.right / mockQuestions.length * 100)}%</strong><p id="mock-elapsed">Thời gian làm bài: ${Math.floor(seconds / 60)} phút ${seconds % 60} giây</p><p>${result.wrong} câu sai · ${result.unanswered} câu chưa trả lời. Đây là tỷ lệ đúng của đề thi thử; bài thi thật dùng thang điểm quy đổi 100–1.000.</p>`;
    } else {
      updateMockTimer();
    }
    renderMockMap();
    renderMockQuestion();
  }
  function renderMockMap() {
    const pageCount = Math.ceil(mockQuestions.length / PAGE_SIZE);
    mockPage = Math.min(Math.max(mockPage, 0), pageCount - 1);
    $('#mock-map-page').textContent = `${mockPage + 1} / ${pageCount}`;
    $('#mock-map-prev').disabled = mockPage === 0;
    $('#mock-map-next').disabled = mockPage === pageCount - 1;
    $('#mock-map').innerHTML = mockQuestions.slice(mockPage * PAGE_SIZE, (mockPage + 1) * PAGE_SIZE).map((question, offset) => {
      const index = mockPage * PAGE_SIZE + offset;
      const classes = [index === mock.current ? 'current' : '', mock.submittedAt ? mockCorrect(index) ? 'correct' : 'incorrect' : mockAnswer(index).length ? 'answered' : '', mock.flags?.[question.id] ? 'flagged' : ''].join(' ');
      return `<button type="button" data-mock-index="${index}" class="${classes}" aria-label="Câu ${index + 1}" aria-current="${index === mock.current ? 'step' : 'false'}">${index + 1}</button>`;
    }).join('');
  }
  function renderMockQuestion() {
    const index = mock.current;
    const question = mockQuestions[index];
    const answer = mockAnswer(index);
    const finished = !!mock.submittedAt;
    const isRight = finished && mockCorrect(index);
    const savedOrder = mock.optionOrders?.[question.id];
    const options = Array.isArray(savedOrder) && savedOrder.length === question.options.length && savedOrder.every(key => question.options.some(option => option.key === key)) && new Set(savedOrder).size === savedOrder.length
      ? savedOrder.map(key => question.options.find(option => option.key === key)) : question.options;
    const correctOptions = question.options.filter(option => question.correct.includes(option.key));
    const displayNumber = key => options.findIndex(option => option.key === key) + 1;
    const translatedAnswers = (question.answerTranslations || []).map((value, answerIndex) => `<li><span class="study-answer-number">${correctOptions[answerIndex] ? displayNumber(correctOptions[answerIndex].key) : answerIndex + 1}</span><span>${escapeHtml(value.replace(/^\s*\d+[.)]\s+/, '').trim())}</span></li>`).join('');
    const studyHtml = finished ? `<section class="study-review" aria-label="Bản dịch và giải thích đáp án"><div class="study-heading"><h3>Hiểu đề và đáp án</h3><span>EN → VI</span></div><div class="study-translation"><h4>Bản dịch đề bài</h4><p>${escapeHtml(question.translation || '').replace(/\n/g, '<br>')}</p></div>${translatedAnswers ? `<div class="study-answer"><h4>Đáp án đúng bằng tiếng Việt</h4><ol>${translatedAnswers}</ol></div>` : ''}<div class="study-reason"><h4>Vì sao chọn đáp án này?</h4><p>${escapeHtml(question.studyExplanation || '')}</p></div>${question.studyCaveat ? `<p class="study-caveat"><strong>Lưu ý về đề gốc:</strong> ${escapeHtml(question.studyCaveat)}</p>` : ''}</section>` : '';
    const optionsHtml = options.map((option, optionIndex) => {
      const chosen = answer.includes(option.key);
      const good = finished && question.correct.includes(option.key);
      const bad = finished && chosen && !good;
      return `<button type="button" class="option ${question.limit > 1 ? 'multi' : ''} ${chosen ? 'selected' : ''} ${good ? 'correct' : ''} ${bad ? 'wrong' : ''}" data-mock-option="${option.key}" aria-pressed="${chosen}" ${finished ? 'disabled' : ''}><span class="option-marker">${chosen || good ? '✓' : ''}</span><span class="option-index">${optionIndex + 1}</span><span class="option-content rich-text">${option.html}</span><span class="option-status">${good ? 'Đúng' : bad ? 'Sai' : ''}</span></button>`;
    }).join('');
    $('#mock-question-panel').innerHTML = `<article class="question-card"><div class="question-top"><span class="question-kind">Câu ${index + 1}/${mockQuestions.length} · ${question.limit > 1 ? `Chọn ${question.correct.length} đáp án` : 'Chọn một đáp án'}</span><div class="question-tools"><button id="mock-flag-button" class="tool-button ${mock.flags?.[question.id] ? 'flagged' : ''}" type="button">${mock.flags?.[question.id] ? '⚑ Bỏ đánh dấu' : '⚑ Đánh dấu'}</button></div></div><div class="question-title-row"><span class="question-number">${index + 1}</span><div class="rich-text">${question.prompt}</div></div><p class="selection-hint">${finished ? 'Đã nộp bài · Xem đáp án và bản dịch bên dưới' : question.limit > 1 ? `Đã chọn ${answer.length}/${question.limit} đáp án` : 'Chọn đáp án rồi chuyển câu; bạn có thể quay lại trước khi nộp'}</p><div class="options" role="group" aria-label="Các lựa chọn">${optionsHtml}</div>${finished ? `<div class="feedback ${isRight ? '' : 'wrong'}" role="status"><strong>${isRight ? '✓ Chính xác!' : '✕ Chưa đúng.'}</strong><div class="feedback-answer">Đáp án đúng: ${correctOptions.map(option => displayNumber(option.key)).join(', ')}</div></div>` : ''}${studyHtml}<div class="question-actions"><button id="mock-previous" class="button subtle" type="button" ${index === 0 ? 'disabled' : ''}>← Câu trước</button><div class="action-right"><button id="mock-next" class="button primary" type="button" ${index === mockQuestions.length - 1 ? 'disabled' : ''}>Câu tiếp theo →</button></div></div></article>`;
  }
  function moveMock(index) {
    if (!mock || index < 0 || index >= mockQuestions.length) return;
    mock.current = index;
    mockPage = Math.floor(index / PAGE_SIZE);
    saveMock();
    renderMock();
    $('#mock-question-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#mock-setup-back').addEventListener('click', closeExam);
  $('#mock-back-button').addEventListener('click', closeExam);
  $$('#mock-version-field input').forEach(input => input.addEventListener('change', () => updateMockSetupProfile()));
  $('#mock-question-count').addEventListener('input', updateMockSetupDetails);
  $$('.mock-presets [data-mock-preset]').forEach(button => button.addEventListener('click', () => {
    $('#mock-question-count').value = button.dataset.mockPreset === 'full' ? mockOfficialCount() : button.dataset.mockPreset;
    updateMockSetupDetails();
  }));
  $$('#mock-range-start, #mock-range-end').forEach(input => input.addEventListener('input', () => { $('#mock-setup-error').hidden = true; }));
  $('#mock-start-button').addEventListener('click', startMock);
  $('#mock-review-last').addEventListener('click', () => { const saved = readMock(mockCode); if (saved?.submittedAt) resumeMock(saved); });
  $('#mock-submit-button').addEventListener('click', () => submitMock());
  $('#mock-new-button').addEventListener('click', () => renderMockSetup(mockCode));
  $('#mock-map-prev').addEventListener('click', () => { mockPage--; renderMockMap(); });
  $('#mock-map-next').addEventListener('click', () => { mockPage++; renderMockMap(); });
  $('#mock-map-jump').addEventListener('click', () => $('#mock-sidebar').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  $('#mock-question-jump').addEventListener('click', () => $('#mock-question-panel').scrollIntoView({ behavior: 'smooth', block: 'start' }));
  $('#mock-map').addEventListener('click', event => { const button = event.target.closest('[data-mock-index]'); if (button) moveMock(Number(button.dataset.mockIndex)); });
  $('#mock-question-panel').addEventListener('click', event => {
    if (!mock) return;
    const option = event.target.closest('[data-mock-option]');
    if (option && selectedQuestionText(option)) return;
    if (option && !mock.submittedAt) {
      const question = mockQuestions[mock.current];
      const value = option.dataset.mockOption;
      const old = mockAnswer(mock.current);
      if (old.includes(value)) mock.answers[question.id] = old.filter(key => key !== value);
      else if (question.limit === 1) mock.answers[question.id] = [value];
      else if (old.length < question.limit) mock.answers[question.id] = [...old, value];
      saveMock();
      renderMock();
      return;
    }
    if (event.target.closest('#mock-flag-button')) {
      const id = mockQuestions[mock.current].id;
      mock.flags = mock.flags || {};
      mock.flags[id] = !mock.flags[id];
      saveMock(); renderMock(); return;
    }
    if (event.target.closest('#mock-previous')) moveMock(mock.current - 1);
    if (event.target.closest('#mock-next')) moveMock(mock.current + 1);
  });

  showAuth();
})();
