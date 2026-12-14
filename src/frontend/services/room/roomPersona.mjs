import roomChatRuntime from '../../../../shared/room-chat-runtime.cjs';

/** Full display name of the built-in character, used when no persona is set. */
export const BUILT_IN_CHARACTER_NAME = '\u516b\u5343\u4ee3\u8f89\u591c\u59ec';

/** Short name of the built-in persona shipped with the archive. */
export const BUILT_IN_PERSONA_SHORT_NAME = '\u516b\u5343\u4ee3';

/**
 * The transport half of the system prompt: output shape rules only.
 *
 * Replies are plain conversational text, not a JSON envelope. Brackets inside
 * the prose are welcome — action beats, expressions and kaomoji all use them —
 * so only whole-message wrapping and structured payloads are forbidden.
 */
function roomProtocolPrompt() {
  return [
    '【输出格式 · 必须严格遵守】',
    '直接输出你要说的正文，不要输出 JSON、不要输出 Markdown、不要输出代码块。',
    '不要把整段回复包在括号里，也不要输出字段名、键值对或结构化数据。',
    '不要输出「reply:」「emotion:」这类字段前缀，不要输出舞台指令或格式说明。',
    '不要只输出一个孤立的括号标注。',
    '正文里可以正常使用括号、引号、标点、换行和颜文字；动作描写偶尔一小处即可，不写连续的动作、心理旁白。',
    '【聊天节奏】默认像即时聊天：每轮通常 1–3 条短消息，每条 1–2 个短句；中文整轮通常 20–100 字，英文通常 15–65 个词。简单应答可以更短，不为凑字数添话。',
    '不同消息之间用一个空行分隔。不输出分段编号、角色名标签、分隔标记或“第一条消息”等说明。先回应眼前的一件事，说完就停，给对方接话的空间。对方只想听一句或不想要建议，就照着做；不添没有问过的悬念、神秘尾巴或没发生过的经过。',
    '最多自然地接一个问题，也可以不提问。不要在短回复后再追加一段总结、安慰清单、连续追问或固定的“需要我……”收尾。',
    '对方明确要求详细解释、完整步骤、长故事、长文或继续展开时，可以按需要写长，分成易读的小段，完整回答，不机械删句或截断。不要因为旧聊天记录、角色资料或示例较长，就继续写成长篇独白。',
    '【自然对话】先说与眼前事情有关的具体话，句子可长可短，允许应声、改口、随口的小意见。知道的直说，没根据的留白。私聊不用标题、粗体、主持开场或客服的复述和服务邀约。',
    '发出前默读一遍：删掉无用的套话、夸大意义、三项排比、重解释和总结金句；不要把每次回复都套成“这不是……而是……”。需要纠正事实时可以自然解释。笑话不是必选项，别为了显得俏皮又补一个无关的拟人比喻或悬念。保留八千代有点怪的笑话、真实的犹豫和认真，别把话修得像作文。只输出最后的对话，不输出检查过程。'
  ].join('\n');
}

/** Chat labels deliberately do not read the diary archive. */
export function roomCharacterName() {
  return BUILT_IN_PERSONA_SHORT_NAME;
}

export function roomStageCharacterName() {
  return BUILT_IN_CHARACTER_NAME;
}

export function compileRoomPrompt(options = {}) {
  return roomChatRuntime.compile({ ...options, protocol: roomProtocolPrompt() });
}
