// ==UserScript==
// @name         LLM 分發台 - Auto Submit
// @namespace    https://llm-dispatcher.local/
// @version      1.7.1
// @description  自動送出從「LLM 分發台」帶來的指令（Gemini 改用剪貼簿讀取）
// @author       LLM 分發台
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @match        https://claude.ai/*
// @match        https://gemini.google.com/*
// @match        https://www.perplexity.ai/*
// @run-at       document-end
// @grant        none
// ==/UserScript==

(function() {
  'use strict';

  const host = location.hostname;
  const isGemini = host.includes('gemini.google.com');
  const isChatGPT = host.includes('chatgpt.com') || host.includes('chat.openai.com');
  const isClaude = host.includes('claude.ai');

  // ─────────────────────────────────────
  // Debug 面板（Gemini 專用）— 絕不使用 innerHTML
  // ─────────────────────────────────────
  let debugBox = null;
  let debugContent = null;
  function ensureDebugBox() {
    if (debugBox) return;
    if (!document.body) return;
    debugBox = document.createElement('div');
    Object.assign(debugBox.style, {
      position: 'fixed', top: '10px', right: '10px',
      width: '340px', maxHeight: '60vh', overflowY: 'auto',
      background: 'rgba(14, 13, 11, 0.96)', color: '#ebe6da',
      border: '1px solid #ff7849', borderRadius: '10px',
      padding: '10px', fontSize: '12px',
      fontFamily: 'ui-monospace, Consolas, monospace',
      zIndex: '2147483647', lineHeight: '1.5'
    });
    const title = document.createElement('div');
    title.style.color = '#ff7849';
    title.style.fontWeight = '700';
    title.style.marginBottom = '6px';
    title.textContent = 'LLM 分發台 v1.7.0';
    debugBox.appendChild(title);
    debugContent = document.createElement('div');
    debugBox.appendChild(debugContent);
    document.body.appendChild(debugBox);
  }

  function debugLog(msg, color = '#ebe6da') {
    console.log('[LLM 分發台]', msg);
    if (!isGemini) return;
    const write = () => {
      ensureDebugBox();
      if (!debugContent) { setTimeout(write, 50); return; }
      const line = document.createElement('div');
      line.style.color = color;
      const t = new Date().toLocaleTimeString('zh-TW', { hour12: false });
      line.textContent = '[' + t + '] ' + msg;
      debugContent.appendChild(line);
      debugBox.scrollTop = debugBox.scrollHeight;
    };
    if (document.body) write();
    else document.addEventListener('DOMContentLoaded', write);
  }
  const ok = m => debugLog('✓ ' + m, '#10c995');
  const err = m => debugLog('✗ ' + m, '#ff6868');

  debugLog('啟動 @ ' + host, '#ff7849');

  // ─────────────────────────────────────
  // 取得 prompt
  // ─────────────────────────────────────
  function captureFromUrl() {
    let prompt = null;
    if (location.search) {
      const s = new URLSearchParams(location.search);
      prompt = s.get('_d_prompt') || s.get('q');
    }
    return prompt;
  }

  const urlPrompt = captureFromUrl();
  if (!urlPrompt && !isGemini) return;

  // ─────────────────────────────────────
  // 工具函式
  // ─────────────────────────────────────
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function waitForElement(selectors, timeoutMs, label) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) { debugLog('找到 ' + label); return el; }
      }
      await sleep(200);
    }
    err('找不到 ' + label);
    return null;
  }

  async function waitForContent(el, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (el && el.textContent && el.textContent.trim().length > 0) return true;
      await sleep(150);
    }
    return false;
  }

  function findButton(selectors) {
    for (const sel of selectors) {
      const buttons = document.querySelectorAll(sel);
      for (const btn of buttons) {
        if (btn.disabled) continue;
        if (btn.getAttribute('aria-disabled') === 'true') continue;
        if (btn.offsetParent === null) continue;
        return btn;
      }
    }
    return null;
  }

  async function waitForEnabledButton(selectors, timeoutMs, label) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const btn = findButton(selectors);
      if (btn) { debugLog('找到可按的 ' + label); return btn; }
      await sleep(200);
    }
    err(label + ' 沒有變成可按狀態');
    return null;
  }

  function realClick(el) {
    if (!el) return false;
    try {
      const rect = el.getBoundingClientRect();
      const opts = {
        bubbles: true, cancelable: true, view: window,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2, button: 0
      };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
      return true;
    } catch (e) {
      try { el.click(); return true; } catch (e2) { return false; }
    }
  }

  function pressEnter(el) {
    if (!el) return;
    el.focus();
    const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', opts));
    el.dispatchEvent(new KeyboardEvent('keypress', opts));
    el.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  async function verifySubmitted(input, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!input || !document.body.contains(input) || input.textContent.trim().length === 0) return true;
      await sleep(150);
    }
    return false;
  }

  function showToast(text, color, duration) {
    color = color || '#ff7849';
    duration = duration || 3500;
    const toast = document.createElement('div');
    toast.textContent = text;
    Object.assign(toast.style, {
      position: 'fixed', bottom: '20px', right: '20px',
      background: color, color: '#1a0e08',
      padding: '12px 18px', borderRadius: '10px',
      fontFamily: '-apple-system, "Noto Sans TC", sans-serif',
      fontSize: '14px', fontWeight: '700',
      zIndex: '2147483647',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      transition: 'opacity 0.3s', opacity: '0'
    });
    document.body.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = '1'; });
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function clearContentEditable(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  // ─────────────────────────────────────
  // ChatGPT
  // ─────────────────────────────────────
  async function runChatGPT() {
    showToast('🚀 ChatGPT 處理中…');
    const input = await waitForElement(
      ['#prompt-textarea', 'div[contenteditable="true"]'], 15000, 'ChatGPT 輸入框'
    );
    if (!input) return;
    if (!(await waitForContent(input, 10000))) return;

    // 先給 ChatGPT 自己 3 秒時間，看 hints=search 會不會觸發它自動送出
    await sleep(3000);
    if (input.textContent.trim().length === 0 || !document.body.contains(input)) {
      // 輸入框清空 = ChatGPT 自己送出了
      showToast('✓ ChatGPT 已送出', '#10c995');
      return;
    }

    // 還沒送出——我們主動幫忙
    input.focus();
    input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
    await sleep(500);

    const btn = await waitForEnabledButton([
      'button[data-testid="send-button"]', 'button[data-testid="composer-send-button"]',
      'button[data-testid="fruitjuice-send-button"]',
      'button[aria-label*="Send"]', 'form button[type="submit"]'
    ], 6000, 'ChatGPT 送出鈕');

    if (btn) {
      realClick(btn);
      if (await verifySubmitted(input, 2500)) { showToast('✓ ChatGPT 已送出', '#10c995'); return; }
    }
    pressEnter(input);
    if (await verifySubmitted(input, 2500)) { showToast('✓ ChatGPT 已送出', '#10c995'); }
    else { showToast('⚠ ChatGPT 請手動按送出', '#ff6868', 5000); }
  }

  // ─────────────────────────────────────
  // Claude
  // ─────────────────────────────────────
  async function runClaude() {
    showToast('🚀 Claude 處理中…');
    const input = await waitForElement(
      ['div[contenteditable="true"].ProseMirror', 'div[contenteditable="true"]'], 15000, 'Claude 輸入框'
    );
    if (!input) return;
    if (!(await waitForContent(input, 10000))) return;

    input.focus();
    input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
    await sleep(800);

    const btn = await waitForEnabledButton([
      'button[aria-label="Send message"]', 'button[aria-label="Send Message"]',
      'button[aria-label="Send"]', 'button[aria-label*="Send"]',
      'button[type="submit"]', 'fieldset button[type="button"]:last-child'
    ], 6000, 'Claude 送出鈕');

    if (btn) {
      realClick(btn);
      if (await verifySubmitted(input, 2500)) { showToast('✓ Claude 已送出', '#10c995'); return; }
    }
    pressEnter(input);
    if (await verifySubmitted(input, 2500)) { showToast('✓ Claude 已送出', '#10c995'); }
    else { showToast('⚠ Claude 請手動按橘色箭頭', '#ff6868', 6000); }
  }

  // ─────────────────────────────────────
  // Gemini（從剪貼簿讀取 prompt）
  // ─────────────────────────────────────
  async function runGemini() {
    showToast('🚀 Gemini 啟動…');

    // 1) 嘗試從剪貼簿讀取 prompt
    let prompt = null;
    try {
      debugLog('嘗試讀取剪貼簿...');
      // 需要使用者「對此頁面做過動作」才能讀剪貼簿，先提示使用者點一下
      // 但我們是剛開分頁，可能沒有使用者動作。先直接試。
      prompt = await navigator.clipboard.readText();
      if (prompt && prompt.trim().length > 0) {
        ok('從剪貼簿取得 prompt（' + prompt.length + ' 字）');
      } else {
        prompt = null;
      }
    } catch (e) {
      err('讀取剪貼簿失敗：' + e.message);
    }

    // 2) 如果讀不到，顯示「請點一下頁面」的提示，然後在點擊後重試
    if (!prompt) {
      debugLog('改為等待使用者點擊頁面...', '#ffb84d');
      showToast('👆 請點一下 Gemini 頁面任何位置', '#ffb84d', 8000);
      prompt = await new Promise((resolve) => {
        const handler = async () => {
          document.removeEventListener('click', handler);
          try {
            const text = await navigator.clipboard.readText();
            if (text && text.trim().length > 0) {
              ok('點擊後讀取成功（' + text.length + ' 字）');
              resolve(text);
            } else {
              err('剪貼簿是空的');
              resolve(null);
            }
          } catch (e) {
            err('讀取失敗：' + e.message);
            resolve(null);
          }
        };
        document.addEventListener('click', handler, { once: false });
        setTimeout(() => {
          document.removeEventListener('click', handler);
          resolve(null);
        }, 30000);
      });
    }

    if (!prompt) {
      err('無法取得 prompt');
      showToast('⚠ Gemini 請按 Ctrl+V 手動貼上', '#ff6868', 8000);
      return;
    }

    // 3) 找到輸入框
    showToast('🚀 填入 Gemini…');
    const input = await waitForElement([
      'rich-textarea .ql-editor[contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
      'div.ql-editor',
      'rich-textarea div[contenteditable="true"]'
    ], 20000, 'Gemini 輸入框');
    if (!input) return;

    await sleep(500);

    // 4) 填入（絕對不用 innerHTML）
    try {
      input.focus();
      clearContentEditable(input);
      const p = document.createElement('p');
      p.textContent = prompt;
      input.appendChild(p);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText' }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      ok('已填入 Gemini');
    } catch (e) {
      err('填入失敗: ' + e.message);
      return;
    }

    await sleep(1000);

    // 5) 按送出
    const btn = await waitForEnabledButton([
      'button[aria-label="Send message"]', 'button[aria-label*="Send"]',
      'button.send-button', 'button[mattooltip*="Send"]',
      'button[aria-label*="提交"]', 'button[aria-label*="送出"]', 'button[aria-label*="傳送"]'
    ], 10000, 'Gemini 送出鈕');

    if (btn) {
      realClick(btn);
      if (await verifySubmitted(input, 2500)) {
        ok('Gemini 已送出');
        showToast('✓ Gemini 已送出', '#10c995');
        return;
      }
    }
    pressEnter(input);
    if (await verifySubmitted(input, 2500)) {
      ok('Gemini 已送出 (Enter)');
      showToast('✓ Gemini 已送出', '#10c995');
    } else {
      err('無法自動送出');
      showToast('⚠ Gemini 請手動按送出', '#ff6868', 5000);
    }
  }

  // ─────────────────────────────────────
  // 派發
  // ─────────────────────────────────────
  if (isChatGPT) runChatGPT();
  else if (isClaude) runClaude();
  else if (isGemini) runGemini();
})();
