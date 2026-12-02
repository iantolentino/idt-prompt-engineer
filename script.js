const inputText = document.getElementById('inputText');
const outputText = document.getElementById('outputText');
const improveBtn = document.getElementById('improveBtn');
const inputMeta = document.getElementById('inputMeta');
const outputMeta = document.getElementById('outputMeta');
const usageBar = document.getElementById('usageBar');
const copyBtn = document.getElementById('copyBtn');
const clearBtn = document.getElementById('clearBtn');

// ---------- AI provider and API key ----------
// The key is entered once and saved in this browser. It is only asked for
// again when the provider rejects it (for example, a free key that expired).
const providerSelect = document.getElementById('providerSelect');
const modelInput = document.getElementById('modelInput');
const apiKeyInput = document.getElementById('apiKeyInput');
const keyField = document.getElementById('keyField');
const savedKeyField = document.getElementById('savedKeyField');
const savedKeyLabel = document.getElementById('savedKeyLabel');
const replaceKeyBtn = document.getElementById('replaceKeyBtn');
const saveKeyBtn = document.getElementById('saveKeyBtn');
const keyHint = document.getElementById('keyHint');

const DEFAULT_MODELS = {
  groq: 'openai/gpt-oss-20b',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-5-5',
  gemini: 'gemini-2.5-flash'
};
const PROVIDER_NAMES = { groq: 'Groq', openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini' };
const KEY_LINKS = {
  groq: 'console.groq.com/keys',
  openai: 'platform.openai.com/api-keys',
  anthropic: 'console.anthropic.com/settings/keys',
  gemini: 'aistudio.google.com/apikey'
};

function store(action, key, value) {
  try {
    if (action === 'get') return localStorage.getItem(key);
    if (action === 'set') localStorage.setItem(key, value);
    if (action === 'remove') localStorage.removeItem(key);
  } catch { /* storage may be blocked */ }
  return null;
}

function getSavedKey(provider) {
  const raw = store('get', `pi_key_${provider}`);
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw);
    return saved && saved.key ? saved : null;
  } catch {
    return null;
  }
}

function saveKey(provider, key) {
  store('set', `pi_key_${provider}`, JSON.stringify({ key, savedAt: new Date().toISOString() }));
}

function showKeyState(provider, message, warn) {
  const saved = getSavedKey(provider);
  keyField.hidden = !!saved;
  saveKeyBtn.hidden = !!saved;
  savedKeyField.hidden = !saved;
  if (saved) {
    const when = new Date(saved.savedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    savedKeyLabel.textContent = `${PROVIDER_NAMES[provider]} key saved ${when}`;
  }
  keyHint.classList.toggle('warn', !!warn);
  keyHint.textContent = message || (saved
    ? 'Your key stays saved in this browser. You will only be asked again if it expires or stops working.'
    : `Paste your key and press Save key. Get one at ${KEY_LINKS[provider]}. It is kept in this browser only, is never shown on the page, and is never stored or logged on the server.`);
}

function syncProvider() {
  const provider = providerSelect.value;
  const own = provider !== 'builtin';
  document.getElementById('modelField').hidden = !own;
  if (own) {
    modelInput.value = store('get', `pi_model_${provider}`) || DEFAULT_MODELS[provider];
    apiKeyInput.value = '';
    showKeyState(provider);
  } else {
    keyField.hidden = true;
    saveKeyBtn.hidden = true;
    savedKeyField.hidden = true;
    keyHint.classList.remove('warn');
    keyHint.textContent = 'No key needed. Uses the shared free tier, with the limits shown at the bottom of the page.';
  }
  store('set', 'pi_provider', provider);
}

// Returns the provider settings for a request, or null if a key is still needed.
function providerForRequest() {
  const provider = providerSelect.value;
  if (provider === 'builtin') return {};
  const model = modelInput.value.trim() || DEFAULT_MODELS[provider];
  store('set', `pi_model_${provider}`, model);
  const typed = apiKeyInput.value.trim();
  const saved = getSavedKey(provider);
  const apiKey = typed || (saved && saved.key);
  if (!apiKey) {
    showKeyState(provider, `Paste your ${PROVIDER_NAMES[provider]} API key first, or switch to Built-in.`, true);
    apiKeyInput.focus();
    return null;
  }
  return { provider, model, apiKey, typed: !!typed };
}

saveKeyBtn.addEventListener('click', () => {
  const provider = providerSelect.value;
  const key = apiKeyInput.value.trim();
  if (!key) {
    showKeyState(provider, `Paste your ${PROVIDER_NAMES[provider]} API key first.`, true);
    apiKeyInput.focus();
    return;
  }
  saveKey(provider, key);
  apiKeyInput.value = '';
  showKeyState(provider, `${PROVIDER_NAMES[provider]} key saved. You will only be asked again if it expires or stops working.`);
});
apiKeyInput.addEventListener('keydown', e => { if (e.key === 'Enter') saveKeyBtn.click(); });

replaceKeyBtn.addEventListener('click', () => {
  const provider = providerSelect.value;
  store('remove', `pi_key_${provider}`);
  showKeyState(provider);
  apiKeyInput.focus();
});

const savedProvider = store('get', 'pi_provider');
if (savedProvider && [...providerSelect.options].some(o => o.value === savedProvider)) providerSelect.value = savedProvider;
providerSelect.addEventListener('change', syncProvider);
syncProvider();

// ---------- Prompt improver ----------
function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(text.trim().split(/\s+/).length * 1.3);
}

function renderUsage(usage, limits) {
  usageBar.textContent =
    `Usage — this minute: ${usage.minute.requests}/${limits.reqPerMin} req, ${usage.minute.tokens}/${limits.tokPerMin} tok` +
    `  |  today: ${usage.day.requests}/${limits.reqPerDay} req, ${usage.day.tokens}/${limits.tokPerDay} tok`;
}

async function refreshUsage() {
  try {
    const res = await fetch('/api/usage');
    const data = await res.json();
    renderUsage(data, data.limits);
  } catch {
    usageBar.textContent = 'Usage unavailable';
  }
}

inputText.addEventListener('input', () => {
  inputMeta.textContent = `~${estimateTokens(inputText.value)} tokens (estimate)`;
});

improveBtn.addEventListener('click', async () => {
  const rough = inputText.value.trim();
  if (!rough) { outputText.textContent = 'Paste a prompt to improve first.'; return; }

  const ai = providerForRequest();
  if (!ai) return;

  improveBtn.disabled = true;
  improveBtn.classList.add('spinning');
  outputText.textContent = '';
  outputMeta.textContent = '';

  try {
    const body = { prompt: rough };
    if (ai.provider) Object.assign(body, { provider: ai.provider, model: ai.model, apiKey: ai.apiKey });

    const response = await fetch('/api/improve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    let data;
    const rawText = await response.text();
    try {
      data = JSON.parse(rawText);
    } catch {
      outputText.textContent = `Server error (not JSON): ${rawText.slice(0, 200)}`;
      return;
    }

    if (!response.ok) {
      if (data.code === 'invalid_key' && ai.provider) {
        // Key expired or was revoked: forget it and ask for a new one.
        store('remove', `pi_key_${ai.provider}`);
        apiKeyInput.value = '';
        showKeyState(ai.provider, `Your ${PROVIDER_NAMES[ai.provider]} key no longer works — it may have expired. Paste a new key to continue.`, true);
        apiKeyInput.focus();
        outputText.textContent = `API key rejected: ${data.error || 'invalid key'}`;
        return;
      }
      outputText.textContent = ai.provider
        ? `Error: ${data.error || 'unknown error'}`
        : `Free-tier limit or error: ${data.error || 'unknown error'}`;
      if (data.usage) renderUsage(data.usage, data.limits || {});
      return;
    }

    // The key worked: save it once so the user is not asked again.
    if (ai.provider && ai.typed) {
      saveKey(ai.provider, ai.apiKey);
      apiKeyInput.value = '';
      showKeyState(ai.provider);
    }

    outputText.textContent = data.improved;
    document.getElementById('outputBadge')?.classList.add('active');

    const before = estimateTokens(rough);
    const after = data.tokenUsage?.completionTokens ?? estimateTokens(data.improved);
    const diff = after - before;
    const diffLabel = diff === 0
      ? 'same length'
      : diff > 0
        ? `+${diff} tokens (more detail added)`
        : `${diff} tokens (tightened up)`;

    outputMeta.textContent =
      `Prompt tokens: ${data.tokenUsage?.promptTokens ?? 'n/a'} | ` +
      `Completion tokens: ${data.tokenUsage?.completionTokens ?? 'n/a'} | ` +
      `Rough input: ~${before} tokens → Improved: ~${after} tokens (${diffLabel})` +
      (data.model ? ` | Model: ${data.model}` : '');

    if (data && data.usage && data.limits) renderUsage(data.usage, data.limits);

  } catch (err) {
    outputText.textContent = `Error: ${err.message}`;
  } finally {
    improveBtn.disabled = false;
    improveBtn.classList.remove('spinning');
  }
});

copyBtn.addEventListener('click', async () => {
  const text = outputText.textContent;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const original = copyBtn.textContent;
    copyBtn.textContent = 'Copied!';
    setTimeout(() => { copyBtn.textContent = original; }, 1500);
  } catch {
    copyBtn.textContent = 'Select text to copy';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1500);
  }
});

clearBtn.addEventListener('click', () => {
  inputText.value = '';
  inputMeta.textContent = '~0 tokens (estimate)';
  outputText.textContent = '';
  outputMeta.textContent = '';
  document.getElementById('outputBadge')?.classList.remove('active');
  inputText.focus();
});

refreshUsage();
setInterval(refreshUsage, 15000);
