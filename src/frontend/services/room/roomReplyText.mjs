function stripControlTags(text) {
  return String(text || '')
    .replace(/<\|ACT:[\s\S]*?\|>/g, '')
    .replace(/<\|ACT:[\s\S]*$/g, '')
    .replace(/<\|DELAY:\d+(?:\.\d+)?\|>/g, '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
}

export function streamingVisibleText(text) {
  const visible = stripControlTags(text).replace(/<[^>]*$/u, '').trimStart();
  // Some models stream a JSON wrapper despite the plain-text instruction.
  // Wait for the completed response so readers never see half a JSON object.
  return /^(?:\{|```(?:json)?)/iu.test(visible) ? '' : visible;
}

/**
 * Normalises a visible reply without deleting the writer's own style.
 *
 * Bracketed action beats, expression cues and kaomoji are part of the prose for
 * role-play personas, so they are preserved. Only true protocol artefacts are
 * removed: control tags and labelled field lines such as `动作：...`.
 */
function stripActionHints(text) {
  let value = String(text || '').trim();

  return value
    // Labelled field lines the old JSON protocol produced.
    .replace(/^(?:\u52a8\u4f5c|\u8868\u60c5|\u59ff\u6001|\u8bed\u6c14|\u795e\u6001|\u52a8\u4f5c\u63d0\u793a|\u5fc3\u58f0|reply|emotion|live2d)\s*[:\uFF1A][^\n]{0,140}$/gimu, '')
    // Trailing machine annotations, e.g. <好感变化:+2> or [害羞变化:-3].
    .replace(/[<\u3010\[]\s*(?:\u597d\u611f\u53d8\u5316|\u4fe1\u4efb\u53d8\u5316|\u5bb3\u7f9e\u53d8\u5316|\u6027\u6b32\u53d8\u5316|\u597d\u611f\u5ea6|\u4fe1\u4efb\u5ea6)\s*[:\uFF1A][^>\u3011\]]*[>\u3011\]]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanReply(text) {
  return stripActionHints(stripControlTags(text));
}

function stripSpeechBrackets(text) {
  const pairs = { '(': ')', '（': '）', '[': ']', '【': '】', '{': '}' };
  const stack = [];
  let spoken = '';
  for (const char of String(text || '')) {
    if (pairs[char]) stack.push(pairs[char]);
    else if (stack.length && char === stack[stack.length - 1]) stack.pop();
    else if (!stack.length) spoken += char;
  }
  return spoken;
}

export function cleanTtsText(text) {
  const spoken = stripSpeechBrackets(text).trim();
  if (!spoken) return '';
  return cleanReply(spoken)
    .replace(/(?:^|\n)\s*(?:動作|表情|姿勢|口調|感情|リアクション|しぐさ|ト書き)\s*[:：][^\n]{1,140}(?=\n|$)/gu, '\n')
    .replace(/[\(\uFF08]([^()\uFF08\uFF09\n]{1,80})[\)\uFF09]/gu, (match, cue) => (
      /(?:微笑|笑う|うなず|首をかしげ|見つめ|手を振|ため息|囁|近づ|照れ|沈黙|目を伏せ|表情|動作|しぐさ)/u.test(cue) ? '' : match
    ))
    .replace(/[\[\u3010]([^[\]\u3010\u3011\n]{1,80})[\]\u3011]/gu, (match, cue) => (
      /(?:微笑|笑う|うなず|首をかしげ|見つめ|手を振|ため息|囁|近づ|照れ|沈黙|目を伏せ|表情|動作|しぐさ)/u.test(cue) ? '' : match
    ))
    .replace(/\*([^*\n]{1,80})\*/gu, (match, cue) => (
      /(?:微笑|笑う|うなず|首をかしげ|見つめ|手を振|ため息|囁|近づ|照れ|沈黙|目を伏せ|表情|動作|しぐさ)/u.test(cue) ? '' : match
    ))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Strips a JSON envelope if the model emits one anyway.
 *
 * The prompt asks for plain text, but models sometimes still answer with
 * {"reply":"..."}. When the whole message is such an object we unwrap it;
 * otherwise the text is returned untouched so ordinary braces in prose survive.
 */
export function unwrapJsonEnvelope(rawText) {
  const raw = String(rawText || '').trim();
  if (!raw) return raw;
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  if (!candidate.startsWith('{') || !candidate.endsWith('}')) return raw;
  try {
    const data = JSON.parse(candidate);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return raw;
    const inner = data.reply ?? data.text ?? data.message ?? data.content;
    if (typeof inner === 'string' && inner.trim()) return inner.trim();
    return raw;
  } catch (_) {
    return raw;
  }
}
