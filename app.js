'use strict';

// ===== 상수 =====
const CIRCUMFERENCE = 2 * Math.PI * 34; // r=34

// ===== 상태 =====
let state = {
  timeLimit: 30,
  selectedTables: [2, 3, 4, 5, 6, 7, 8, 9],

  // 게임 중
  score: 0,
  streak: 0,
  maxStreak: 0,
  correct: 0,
  total: 0,
  timeLeft: 30,
  timerId: null,
  questionStartTime: 0,
  responseTimes: [],

  // 현재 문제
  currentQ: null,
};

// ===== DOM =====
const screens = {
  start:  document.getElementById('screen-start'),
  game:   document.getElementById('screen-game'),
  result: document.getElementById('screen-result'),
};

const $  = id => document.getElementById(id);
const el = {
  startBtn:       $('startBtn'),
  selectAllBtn:   $('selectAllBtn'),
  timeButtons:    document.querySelectorAll('.time-btn'),
  tableCheckboxes: document.querySelectorAll('.table-checkboxes input[type="checkbox"]'),

  score:          $('score'),
  streak:         $('streak'),
  timerDisplay:   $('timerDisplay'),
  ringProgress:   $('ringProgress'),
  question:       $('question'),
  feedback:       $('feedback'),
  correctCount:   $('correctCount'),
  totalCount:     $('totalCount'),
  answerInput:    $('answerInput'),
  submitBtn:      $('submitBtn'),
  speedBonus:     $('speedBonus'),

  resultTitle:    $('resultTitle'),
  resultScore:    $('resultScore'),
  resultAccuracy: $('resultAccuracy'),
  resultAvgTime:  $('resultAvgTime'),
  resultMaxStreak:$('resultMaxStreak'),
  rankBadge:      $('rankBadge'),
  replayBtn:      $('replayBtn'),
  homeBtn:        $('homeBtn'),
};

// ===== 화면 전환 =====
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ===== 설정 화면 이벤트 =====
el.timeButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    el.timeButtons.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.timeLimit = parseInt(btn.dataset.time, 10);
  });
});

el.selectAllBtn.addEventListener('click', () => {
  const allChecked = [...el.tableCheckboxes].every(cb => cb.checked);
  el.tableCheckboxes.forEach(cb => { cb.checked = !allChecked; });
});

el.startBtn.addEventListener('click', () => {
  const selected = [...el.tableCheckboxes]
    .filter(cb => cb.checked)
    .map(cb => parseInt(cb.value, 10));

  if (selected.length === 0) {
    alert('최소 한 개의 단을 선택해주세요.');
    return;
  }

  state.selectedTables = selected;
  startGame();
});

// ===== 게임 시작 =====
function startGame() {
  state.score       = 0;
  state.streak      = 0;
  state.maxStreak   = 0;
  state.correct     = 0;
  state.total       = 0;
  state.timeLeft    = state.timeLimit;
  state.responseTimes = [];

  updateUI();
  setRingProgress(1);
  el.ringProgress.classList.remove('warning', 'danger');

  showScreen('game');
  nextQuestion();
  el.answerInput.focus();

  clearInterval(state.timerId);
  state.timerId = setInterval(tickTimer, 1000);
}

// ===== 타이머 =====
function tickTimer() {
  state.timeLeft--;
  el.timerDisplay.textContent = state.timeLeft;
  setRingProgress(state.timeLeft / state.timeLimit);

  const ring = el.ringProgress;
  ring.classList.remove('warning', 'danger');
  if (state.timeLeft <= 10) ring.classList.add('danger');
  else if (state.timeLeft <= state.timeLimit * 0.4) ring.classList.add('warning');

  if (state.timeLeft <= 0) {
    clearInterval(state.timerId);
    endGame();
  }
}

function setRingProgress(ratio) {
  const offset = CIRCUMFERENCE * (1 - Math.max(0, ratio));
  el.ringProgress.style.strokeDashoffset = offset;
}

// ===== 문제 생성 =====
function generateQuestion() {
  const table  = state.selectedTables[Math.floor(Math.random() * state.selectedTables.length)];
  const factor = Math.floor(Math.random() * 9) + 1; // 1~9
  return { table, factor, answer: table * factor };
}

function nextQuestion() {
  // 이전 문제와 중복 방지 (최소 2개 이상 선택 시)
  let q;
  do {
    q = generateQuestion();
  } while (
    state.currentQ &&
    state.selectedTables.length > 1 &&
    q.table === state.currentQ.table &&
    q.factor === state.currentQ.factor
  );

  state.currentQ = q;
  el.question.textContent = `${q.table} × ${q.factor} = ?`;
  el.question.style.animation = 'none';
  void el.question.offsetWidth; // reflow
  el.question.style.animation = '';

  el.answerInput.value = '';
  el.answerInput.focus();
  state.questionStartTime = Date.now();
}

// ===== 답 제출 =====
function submitAnswer() {
  const val = el.answerInput.value.trim();
  if (val === '') return;

  const userAnswer = parseInt(val, 10);
  const elapsed = (Date.now() - state.questionStartTime) / 1000;
  state.total++;

  if (userAnswer === state.currentQ.answer) {
    // 정답
    const points = calcPoints(elapsed);
    state.score  += points;
    state.correct++;
    state.streak++;
    if (state.streak > state.maxStreak) state.maxStreak = state.streak;
    state.responseTimes.push(elapsed);

    showFeedback(`정답! +${points}`, 'correct');
    if (elapsed < 3) showSpeedBonus();
  } else {
    // 오답
    state.streak = 0;
    showFeedback(`오답! 정답: ${state.currentQ.answer}`, 'wrong');
  }

  updateUI();
  nextQuestion();
}

// ===== 점수 계산 =====
// 기본 10점 + 속도 보너스 + 연속 정답 배율
function calcPoints(elapsed) {
  let base = 10;

  // 속도 보너스: 3초 미만이면 최대 10점 추가
  const speedBonus = Math.max(0, Math.round((3 - elapsed) / 3 * 10));

  // 연속 정답 배율 (3연속부터 +50%, 5연속 +100%)
  const streakMultiplier = state.streak >= 5 ? 2.0
                         : state.streak >= 3 ? 1.5
                         : 1.0;

  return Math.round((base + speedBonus) * streakMultiplier);
}

// ===== 피드백 =====
let feedbackTimer = null;
function showFeedback(msg, type) {
  el.feedback.textContent = msg;
  el.feedback.className   = `feedback ${type}`;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    el.feedback.textContent = '';
    el.feedback.className   = 'feedback';
  }, 800);
}

function showSpeedBonus() {
  el.speedBonus.classList.remove('hidden');
  el.speedBonus.style.animation = 'none';
  void el.speedBonus.offsetWidth;
  el.speedBonus.style.animation = '';
  setTimeout(() => el.speedBonus.classList.add('hidden'), 950);
}

// ===== UI 갱신 =====
function updateUI() {
  el.score.textContent        = state.score;
  el.streak.textContent       = state.streak;
  el.correctCount.textContent = state.correct;
  el.totalCount.textContent   = state.total;
}

// ===== 게임 종료 =====
function endGame() {
  clearInterval(state.timerId);
  showScreen('result');

  const accuracy = state.total > 0
    ? Math.round((state.correct / state.total) * 100)
    : 0;

  const avgTime = state.responseTimes.length > 0
    ? (state.responseTimes.reduce((a, b) => a + b, 0) / state.responseTimes.length).toFixed(1)
    : '—';

  el.resultScore.textContent     = state.score;
  el.resultAccuracy.textContent  = `${accuracy}%`;
  el.resultAvgTime.textContent   = avgTime === '—' ? '—' : `${avgTime}s`;
  el.resultMaxStreak.textContent = state.maxStreak;

  // 등급 결정
  const rank = calcRank(state.score, accuracy);
  el.rankBadge.textContent  = rank.label;
  el.rankBadge.className    = `rank-badge rank-${rank.grade}`;

  el.resultTitle.textContent = accuracy >= 90
    ? '완벽해요! 🎉'
    : accuracy >= 70
    ? '잘 했어요! 👍'
    : '더 연습해봐요! 💪';
}

function calcRank(score, accuracy) {
  if (score >= 300 && accuracy >= 90) return { grade: 'S', label: '🏆 S 등급 — 완벽한 마스터!' };
  if (score >= 200 && accuracy >= 75) return { grade: 'A', label: '🥇 A 등급 — 훌륭해요!' };
  if (score >= 100 && accuracy >= 60) return { grade: 'B', label: '🥈 B 등급 — 잘 하고 있어요!' };
  return { grade: 'C', label: '🥉 C 등급 — 조금 더 연습해봐요!' };
}

// ===== 입력 이벤트 =====
el.answerInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') submitAnswer();
});

el.submitBtn.addEventListener('click', submitAnswer);

// ===== 결과 화면 버튼 =====
el.replayBtn.addEventListener('click', startGame);
el.homeBtn.addEventListener('click', () => showScreen('start'));
