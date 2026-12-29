import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { activityParts } from '../services/chat-activity.mjs';

const doneLabels = {
  read_file: 'Прочитал файл', read_instructions: 'Прочитал правила', list_files: 'Просмотрел файлы',
  find_files: 'Нашёл файлы', search_files: 'Выполнил поиск', git_status: 'Проверил Git',
  git_diff: 'Проверил изменения', run_command: 'Выполнена команда', edit_file: 'Изменил файл',
  write_file: 'Записал файл', spawn_subagents: 'Запустил субагентов'
};

function ActivityRows({ items }) {
  return <div className="chat-action-rows" aria-label="Действия агента">
    {items.map(event => {
      const label = event.status === 'completed' ? doneLabels[event.tool] || event.label : event.label;
      const status = event.status === 'failed' ? ' · ошибка' : event.status === 'waiting_approval' ? ' · ждёт подтверждения' : event.status === 'cancelled' ? ' · остановлено' : '';
      return <div className={`chat-action-row chat-action-${event.status}`} key={event.id}>
        <span className="chat-action-icon" aria-hidden="true">{event.tool === 'run_command' ? '›_' : event.tool === 'read_file' || event.tool === 'list_files' ? '▤' : '◇'}</span>
        <span className="chat-action-text" title={event.detail || label}>
          {event.tool === 'run_command' && event.detail ? <>{event.status === 'running' ? 'Выполняется ' : 'Выполнена команда '}{event.detail}</> :
            <>{label}{event.detail ? ` · ${event.detail}` : ''}</>}
          {status}
        </span>
        {event.summary && <details className="chat-action-result"><summary>Итог</summary><p>{event.summary}</p></details>}
      </div>;
    })}
  </div>;
}

export default function ChatActivity({ content = '', events = [] }) {
  return activityParts(content, events).map((part, index) => part.type === 'text'
    ? <div className="markdown-body" key={`text-${index}`}><ReactMarkdown remarkPlugins={[remarkGfm]}>{part.text}</ReactMarkdown></div>
    : <ActivityRows key={`actions-${part.offset}`} items={part.items}/>);
}
