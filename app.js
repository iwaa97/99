'use strict';

// ===== PDF.js 설정 =====
pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const MAX_PAGES = 50;
const MAX_CHARS = 25000;

// ===== 상태 =====
let state = {
  apiKey: '',
  pdfFile: null,
  worksheet: null, // 생성된 학습지 데이터
  xlsxBlob: null,
};

// ===== DOM =====
const $ = id => document.getElementById(id);

const ui = {
  apiKeyInput:   $('apiKeyInput'),
  toggleApiKey:  $('toggleApiKey'),
  dropZone:      $('dropZone'),
  fileInput:     $('fileInput'),
  fileInfo:      $('fileInfo'),
  fileName:      $('fileName'),
  removeFile:    $('removeFile'),
  generateBtn:   $('generateBtn'),
  generateBtnText: $('generateBtnText'),
  modelSelect:   $('modelSelect'),
  stepProgress:  $('step-progress'),
  stepResult:    $('step-result'),
  progExtract:   $('prog-extract'),
  progAI:        $('prog-ai'),
  progXlsx:      $('prog-xlsx'),
  progressMsg:   $('progressMsg'),
  resultSummary: $('resultSummary'),
  previewContent:$('previewContent'),
  downloadBtn:   $('downloadBtn'),
  resetBtn:      $('resetBtn'),
  errorBox:      $('errorBox'),
  errorMsg:      $('errorMsg'),
  closeError:    $('closeError'),
};

// ===== 유효성 검사 =====
function updateGenerateBtn() {
  const hasKey  = ui.apiKeyInput.value.trim().startsWith('sk-ant');
  const hasFile = state.pdfFile !== null;
  ui.generateBtn.disabled = !(hasKey && hasFile);
}

// ===== API 키 =====
ui.apiKeyInput.addEventListener('input', updateGenerateBtn);

ui.toggleApiKey.addEventListener('click', () => {
  const isPassword = ui.apiKeyInput.type === 'password';
  ui.apiKeyInput.type = isPassword ? 'text' : 'password';
  ui.toggleApiKey.textContent = isPassword ? '🙈' : '👁';
});

// ===== 파일 업로드 =====
ui.dropZone.addEventListener('click', () => ui.fileInput.click());

ui.dropZone.addEventListener('dragover', e => {
  e.preventDefault();
  ui.dropZone.classList.add('drag-over');
});

ui.dropZone.addEventListener('dragleave', () => {
  ui.dropZone.classList.remove('drag-over');
});

ui.dropZone.addEventListener('drop', e => {
  e.preventDefault();
  ui.dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type === 'application/pdf') {
    setFile(file);
  } else {
    showError('PDF 파일만 업로드할 수 있습니다.');
  }
});

ui.fileInput.addEventListener('change', () => {
  if (ui.fileInput.files[0]) setFile(ui.fileInput.files[0]);
});

ui.removeFile.addEventListener('click', () => {
  state.pdfFile = null;
  ui.fileInput.value = '';
  ui.fileInfo.classList.add('hidden');
  ui.dropZone.classList.remove('hidden');
  updateGenerateBtn();
});

function setFile(file) {
  state.pdfFile = file;
  ui.fileName.textContent = file.name;
  ui.fileInfo.classList.remove('hidden');
  ui.dropZone.classList.add('hidden');
  updateGenerateBtn();
}

// ===== 진행 상태 표시 =====
function setProgStep(stepEl, status) {
  // status: 'pending' | 'active' | 'done' | 'error'
  stepEl.className = `prog-step ${status}`;
}

function setProgressMsg(msg) {
  ui.progressMsg.textContent = msg;
}

// ===== 에러 표시 =====
function showError(msg) {
  ui.errorMsg.textContent = msg;
  ui.errorBox.classList.remove('hidden');
}

ui.closeError.addEventListener('click', () => {
  ui.errorBox.classList.add('hidden');
});

// ===== 옵션 읽기 =====
function getOptions() {
  const qtypes = [...document.querySelectorAll('input[name="qtype"]:checked')]
    .map(el => el.value);
  const level = document.querySelector('input[name="level"]:checked')?.value || 'middle';
  const model = ui.modelSelect.value;
  return { qtypes, level, model };
}

// ===== PDF 텍스트 추출 =====
async function extractPdfText(file) {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const totalPages = Math.min(pdf.numPages, MAX_PAGES);
  let text = '';

  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items.map(item => item.str).join(' ');
    text += pageText + '\n';
    if (text.length > MAX_CHARS) break;
  }

  text = text.slice(0, MAX_CHARS).trim();

  if (text.length < 100) {
    throw new Error(
      'PDF에서 텍스트를 추출할 수 없습니다. 이미지 기반(스캔) PDF는 지원하지 않습니다.'
    );
  }

  return { text, pages: totalPages, total: pdf.numPages };
}

// ===== Claude API 호출 =====
async function callClaudeAPI(apiKey, model, prompt) {
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    const msg = err?.error?.message || `API 오류 (${resp.status})`;
    throw new Error(msg);
  }

  const data = await resp.json();
  return data.content[0].text;
}

// ===== Claude 프롬프트 생성 =====
function buildPrompt(text, options) {
  const levelMap = {
    elementary: '초등학교',
    middle:     '중학교',
    high:       '고등학교',
  };
  const levelLabel = levelMap[options.level];

  const typeInstructions = [];
  if (options.qtypes.includes('fill')) {
    typeInstructions.push(`"fill_blank": 빈칸 채우기 문제 8개 배열. 각 항목: {"q": "문장 (빈칸은 ___ 로 표시)", "a": "정답"}`);
  }
  if (options.qtypes.includes('ox')) {
    typeInstructions.push(`"ox": OX 문제 8개 배열. 각 항목: {"q": "문장", "a": "O 또는 X", "exp": "간단한 해설"}`);
  }
  if (options.qtypes.includes('short')) {
    typeInstructions.push(`"short": 단답형 문제 6개 배열. 각 항목: {"q": "질문", "a": "정답"}`);
  }
  if (options.qtypes.includes('essay')) {
    typeInstructions.push(`"essay": 서술형 문제 3개 배열. 각 항목: {"q": "질문", "hint": "답안 힌트"}`);
  }

  return `아래는 ${levelLabel} 교과서의 일부 내용입니다. 이 내용을 바탕으로 학습지를 JSON 형식으로 작성하세요.

교과서 내용:
"""
${text}
"""

다음 JSON 구조로만 응답하세요. 다른 설명이나 마크다운 코드블록 없이 순수 JSON만 출력하세요:

{
  "title": "단원/주제 제목 (교과서 내용에서 추출)",
  "subject": "과목명 (국어/수학/과학/사회/영어/기타 중 하나)",
  "grade": "${levelLabel}",
  "objectives": ["학습 목표 1", "학습 목표 2", "학습 목표 3"],
  "key_terms": [
    {"term": "핵심 용어", "definition": "뜻"}
  ],
  ${typeInstructions.join(',\n  ')}
}

주의사항:
- 교과서 내용에 근거한 문제만 출제하세요
- ${levelLabel} 수준에 맞게 문제의 난이도를 조절하세요
- key_terms는 5~8개 포함하세요
- 모든 문자열은 한국어로 작성하세요`;
}

// ===== XLSX 생성 =====
function buildXlsx(ws) {
  const wb = XLSX.utils.book_new();

  // ===== 학습지 시트 =====
  const wsData = [];

  const addRow = (...cells) => wsData.push(cells);
  const addEmpty = () => wsData.push([]);

  addRow(`${ws.subject} 학습지 — ${ws.title}`);
  addRow(`학년: ${ws.grade}`, '', `이름: _______________`, '', `날짜: _______________`);
  addEmpty();

  // 학습 목표
  addRow('■ 학습 목표');
  (ws.objectives || []).forEach((obj, i) => addRow(`  ${i + 1}. ${obj}`));
  addEmpty();

  // 핵심 용어
  if (ws.key_terms?.length) {
    addRow('■ 핵심 용어 정리');
    addRow('용어', '뜻');
    ws.key_terms.forEach(({ term, definition }) => addRow(term, definition));
    addEmpty();
  }

  // 빈칸 채우기
  if (ws.fill_blank?.length) {
    addRow('■ 1. 빈칸 채우기');
    addRow('번호', '문제', '정답');
    ws.fill_blank.forEach((item, i) => addRow(`${i + 1}`, item.q, ''));
    addEmpty();
  }

  // OX 문제
  if (ws.ox?.length) {
    addRow('■ 2. OX 문제  (O 또는 X로 표시)');
    addRow('번호', '문제', '답', '해설');
    ws.ox.forEach((item, i) => addRow(`${i + 1}`, item.q, '', ''));
    addEmpty();
  }

  // 단답형
  if (ws.short?.length) {
    addRow('■ 3. 단답형');
    addRow('번호', '문제', '정답');
    ws.short.forEach((item, i) => addRow(`${i + 1}`, item.q, ''));
    addEmpty();
  }

  // 서술형
  if (ws.essay?.length) {
    addRow('■ 4. 서술형');
    ws.essay.forEach((item, i) => {
      addRow(`${i + 1}`, item.q);
      addRow('', `[힌트] ${item.hint}`);
      addRow('', '');
      addRow('', '');
    });
  }

  const sheet = XLSX.utils.aoa_to_sheet(wsData);

  // 열 너비 설정
  sheet['!cols'] = [
    { wch: 6 },   // A: 번호
    { wch: 60 },  // B: 문제
    { wch: 30 },  // C: 정답/답
    { wch: 6 },   // D
    { wch: 30 },  // E
  ];

  XLSX.utils.book_append_sheet(wb, sheet, '학습지');

  // ===== 정답지 시트 =====
  const ansData = [];
  const addAns = (...cells) => ansData.push(cells);

  addAns(`${ws.subject} 학습지 정답 — ${ws.title}`);
  ansData.push([]);

  if (ws.fill_blank?.length) {
    addAns('■ 빈칸 채우기 정답');
    addAns('번호', '문제', '정답');
    ws.fill_blank.forEach((item, i) => addAns(`${i + 1}`, item.q, item.a));
    ansData.push([]);
  }

  if (ws.ox?.length) {
    addAns('■ OX 문제 정답');
    addAns('번호', '문제', '정답', '해설');
    ws.ox.forEach((item, i) => addAns(`${i + 1}`, item.q, item.a, item.exp));
    ansData.push([]);
  }

  if (ws.short?.length) {
    addAns('■ 단답형 정답');
    addAns('번호', '문제', '정답');
    ws.short.forEach((item, i) => addAns(`${i + 1}`, item.q, item.a));
    ansData.push([]);
  }

  if (ws.essay?.length) {
    addAns('■ 서술형 예시 답안');
    ws.essay.forEach((item, i) => {
      addAns(`${i + 1}`, item.q);
      addAns('', `[힌트] ${item.hint}`);
      ansData.push([]);
    });
  }

  const ansSheet = XLSX.utils.aoa_to_sheet(ansData);
  ansSheet['!cols'] = [
    { wch: 6 },
    { wch: 60 },
    { wch: 30 },
    { wch: 40 },
  ];

  XLSX.utils.book_append_sheet(wb, ansSheet, '정답지');

  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}

// ===== 미리보기 HTML 생성 =====
function buildPreview(ws) {
  const sections = [];

  if (ws.objectives?.length) {
    sections.push(`<div class="prev-section">
      <h4>학습 목표</h4>
      <ul>${ws.objectives.map(o => `<li>${o}</li>`).join('')}</ul>
    </div>`);
  }

  if (ws.key_terms?.length) {
    const rows = ws.key_terms.map(t =>
      `<tr><td class="term-cell">${t.term}</td><td>${t.definition}</td></tr>`
    ).join('');
    sections.push(`<div class="prev-section">
      <h4>핵심 용어</h4>
      <table class="prev-table"><thead><tr><th>용어</th><th>뜻</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>`);
  }

  if (ws.fill_blank?.length) {
    const items = ws.fill_blank.map((item, i) =>
      `<li class="q-item"><span class="q-num">${i + 1}</span><span class="q-text">${item.q}</span></li>`
    ).join('');
    sections.push(`<div class="prev-section">
      <h4>빈칸 채우기</h4>
      <ul class="q-list">${items}</ul>
    </div>`);
  }

  if (ws.ox?.length) {
    const items = ws.ox.map((item, i) =>
      `<li class="q-item"><span class="q-num">${i + 1}</span><span class="q-text">${item.q}</span></li>`
    ).join('');
    sections.push(`<div class="prev-section">
      <h4>OX 문제</h4>
      <ul class="q-list">${items}</ul>
    </div>`);
  }

  if (ws.short?.length) {
    const items = ws.short.map((item, i) =>
      `<li class="q-item"><span class="q-num">${i + 1}</span><span class="q-text">${item.q}</span></li>`
    ).join('');
    sections.push(`<div class="prev-section">
      <h4>단답형</h4>
      <ul class="q-list">${items}</ul>
    </div>`);
  }

  if (ws.essay?.length) {
    const items = ws.essay.map((item, i) =>
      `<li class="q-item"><span class="q-num">${i + 1}</span><span class="q-text">${item.q}</span></li>`
    ).join('');
    sections.push(`<div class="prev-section">
      <h4>서술형</h4>
      <ul class="q-list">${items}</ul>
    </div>`);
  }

  return sections.join('');
}

// ===== 메인: 학습지 생성 =====
ui.generateBtn.addEventListener('click', async () => {
  const apiKey = ui.apiKeyInput.value.trim();
  const options = getOptions();

  if (options.qtypes.length === 0) {
    showError('문제 유형을 하나 이상 선택해주세요.');
    return;
  }

  // UI: 진행 화면으로 전환
  ui.stepProgress.classList.remove('hidden');
  ui.stepResult.classList.add('hidden');
  ui.generateBtn.disabled = true;
  ui.generateBtnText.textContent = '생성 중...';

  setProgStep(ui.progExtract, 'active');
  setProgStep(ui.progAI,      'pending');
  setProgStep(ui.progXlsx,    'pending');

  try {
    // Step 1: PDF 텍스트 추출
    setProgressMsg('PDF 텍스트를 추출하고 있습니다...');
    const { text, pages, total } = await extractPdfText(state.pdfFile);
    setProgStep(ui.progExtract, 'done');
    setProgressMsg(`${pages}/${total} 페이지 추출 완료 (${text.length.toLocaleString()}자)`);

    // Step 2: Claude API 호출
    setProgStep(ui.progAI, 'active');
    setProgressMsg('AI가 문제를 생성하고 있습니다... (30초~1분 소요)');
    const prompt = buildPrompt(text, options);
    const rawResponse = await callClaudeAPI(apiKey, options.model, prompt);
    setProgStep(ui.progAI, 'done');

    // JSON 파싱
    let worksheet;
    try {
      // JSON 블록 추출 (마크다운 코드블록 대응)
      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('JSON 형식을 찾을 수 없습니다.');
      worksheet = JSON.parse(jsonMatch[0]);
    } catch {
      throw new Error('AI 응답을 파싱할 수 없습니다. 다시 시도해 주세요.');
    }

    state.worksheet = worksheet;

    // Step 3: XLSX 생성
    setProgStep(ui.progXlsx, 'active');
    setProgressMsg('학습지 파일을 생성하고 있습니다...');
    const xlsxArray = buildXlsx(worksheet);
    state.xlsxBlob = new Blob([xlsxArray], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    setProgStep(ui.progXlsx, 'done');

    // 결과 표시
    const qCounts = [];
    if (worksheet.fill_blank?.length) qCounts.push(`빈칸채우기 ${worksheet.fill_blank.length}개`);
    if (worksheet.ox?.length)         qCounts.push(`OX ${worksheet.ox.length}개`);
    if (worksheet.short?.length)      qCounts.push(`단답형 ${worksheet.short.length}개`);
    if (worksheet.essay?.length)      qCounts.push(`서술형 ${worksheet.essay.length}개`);

    ui.resultSummary.innerHTML = `
      <div class="summary-chip">${worksheet.subject}</div>
      <div class="summary-chip">${worksheet.title}</div>
      ${qCounts.map(c => `<div class="summary-chip">${c}</div>`).join('')}
    `;

    ui.previewContent.innerHTML = buildPreview(worksheet);
    ui.stepResult.classList.remove('hidden');
    ui.stepResult.scrollIntoView({ behavior: 'smooth' });

  } catch (err) {
    setProgStep(ui.progExtract, 'error');
    setProgStep(ui.progAI,      'error');
    setProgStep(ui.progXlsx,    'error');
    showError(err.message || '알 수 없는 오류가 발생했습니다.');
  } finally {
    ui.generateBtn.disabled = false;
    ui.generateBtnText.textContent = '학습지 생성하기';
  }
});

// ===== 다운로드 =====
ui.downloadBtn.addEventListener('click', () => {
  if (!state.xlsxBlob) return;
  const ws = state.worksheet;
  const safeName = (ws?.title || 'worksheet').replace(/[/\\?%*:|"<>]/g, '_');
  const url = URL.createObjectURL(state.xlsxBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ws?.subject || ''}_${safeName}_학습지.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
});

// ===== 리셋 =====
ui.resetBtn.addEventListener('click', () => {
  state.pdfFile = null;
  state.worksheet = null;
  state.xlsxBlob = null;
  ui.fileInput.value = '';
  ui.fileInfo.classList.add('hidden');
  ui.dropZone.classList.remove('hidden');
  ui.stepProgress.classList.add('hidden');
  ui.stepResult.classList.add('hidden');
  updateGenerateBtn();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
