// Keep a bounded, text-only timeline. Tool arguments and output can contain secrets.
export const ACTIVITY_LABELS = {
  Read: 'Читает файл', Edit: 'Изменяет файл', Write: 'Создаёт файл', Bash: 'Выполняет команду',
  Glob: 'Ищет файлы', Grep: 'Ищет в коде', Task: 'Исследует задачу', WebSearch: 'Ищет в интернете',
  WebFetch: 'Открывает страницу', TodoWrite: 'Обновляет план', update_plan: 'Обновляет план',
  list_files: 'Изучает структуру проекта', find_files: 'Ищет файлы проекта',
  read_instructions: 'Читает правила проекта', read_file: 'Читает файл проекта',
  search_files: 'Ищет в коде', git_status: 'Проверяет состояние Git', git_diff: 'Проверяет изменения',
  edit_file: 'Редактирует файл', write_file: 'Записывает файл', run_command: 'Выполняет команду',
  spawn_subagents: 'Запускает субагентов', web_search: 'Ищет в интернете', web_fetch: 'Читает страницу',
  context_compaction: 'Сохраняет контекст', continue_generation: 'Продолжает ответ'
};

export function activityLabel(tool) {
  return Object.hasOwn(ACTIVITY_LABELS, tool) ? ACTIVITY_LABELS[tool] : 'Работает с инструментом';
}

export function mergeActivity(events, event) {
  const list = Array.isArray(events) ? events : [];
  const index = list.findIndex(item => item.id === event.id);
  if (index < 0) return [...list, event].slice(-200);
  return list.map((item, i) => i === index ? { ...item, ...event } : item);
}

export function activityDetail(tool, input = {}, isSecret = () => true) {
  const value = tool === 'run_command' ? input.command :
    ['read_file', 'edit_file', 'write_file', 'find_files', 'list_files'].includes(tool) ? input.path : '';
  if (typeof value !== 'string' || !value.trim() || isSecret(value) ||
      /(?:token|password|secret|api.?key|authorization|\.env\b|credential|private.?key)/i.test(value)) return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 1000);
}

// Offsets use JavaScript string indices, the same units as streamed text.
export function activityParts(content = '', events = []) {
  const text = typeof content === 'string' ? content : '';
  const groups = new Map();
  for (const event of events) {
    const offset = Number.isInteger(event.offset) ? Math.max(0, Math.min(text.length, event.offset)) : text.length;
    if (!groups.has(offset)) groups.set(offset, []);
    groups.get(offset).push(event);
  }
  const parts = [];
  let cursor = 0;
  for (const [offset, items] of [...groups].sort(([a], [b]) => a - b)) {
    if (offset > cursor) parts.push({ type: 'text', text: text.slice(cursor, offset) });
    parts.push({ type: 'activity', offset, items });
    cursor = offset;
  }
  if (cursor < text.length) parts.push({ type: 'text', text: text.slice(cursor) });
  return parts;
}
